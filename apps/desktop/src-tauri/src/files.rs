//! Scoped file operations and zip handling.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use crate::scope::{Access, Scope};

#[derive(Serialize)]
pub struct Stat {
    pub size: u64,
    #[serde(rename = "isDir")]
    pub is_dir: bool,
    #[serde(rename = "mtimeMs")]
    pub mtime_ms: f64,
}

#[derive(Serialize)]
pub struct DirEntry {
    pub name: String,
    #[serde(rename = "isDir")]
    pub is_dir: bool,
}

#[derive(Deserialize)]
pub struct ZipEntry {
    pub src: String,
    pub name: String,
}

fn e(err: io::Error) -> String {
    err.to_string()
}

pub fn read(scope: &Scope, p: &str) -> Result<Vec<u8>, String> {
    fs::read(scope.check(p, Access::Read)?).map_err(e)
}

pub fn write(scope: &Scope, p: &str, data: &[u8]) -> Result<(), String> {
    let path = scope.check(p, Access::Write)?;
    // Write-then-rename so readers never see a half-written file.
    let name = path
        .file_name()
        .ok_or("Ugyldig sti")?
        .to_string_lossy()
        .into_owned();
    let tmp = path.with_file_name(format!("{name}.tmp-{}", std::process::id()));
    {
        let mut f = File::create(&tmp).map_err(e)?;
        f.write_all(data).map_err(e)?;
        f.sync_all().map_err(e)?;
    }
    fs::rename(&tmp, &path).map_err(e)
}

pub fn create_exclusive(scope: &Scope, p: &str, text: &str) -> Result<bool, String> {
    let path = scope.check(p, Access::Write)?;
    match OpenOptions::new().write(true).create_new(true).open(&path) {
        Ok(mut f) => {
            f.write_all(text.as_bytes()).map_err(e)?;
            Ok(true)
        }
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => Ok(false),
        Err(err) => Err(e(err)),
    }
}

pub fn exists(scope: &Scope, p: &str) -> Result<bool, String> {
    Ok(scope.check(p, Access::Read)?.exists())
}

pub fn stat(scope: &Scope, p: &str) -> Result<Option<Stat>, String> {
    let path = scope.check(p, Access::Read)?;
    match fs::metadata(&path) {
        Ok(m) => Ok(Some(Stat {
            size: m.len(),
            is_dir: m.is_dir(),
            mtime_ms: m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as f64)
                .unwrap_or(0.0),
        })),
        Err(_) => Ok(None),
    }
}

pub fn mkdirp(scope: &Scope, p: &str) -> Result<(), String> {
    fs::create_dir_all(scope.check(p, Access::Write)?).map_err(e)
}

pub fn list_dir(scope: &Scope, p: &str) -> Result<Vec<DirEntry>, String> {
    let path = scope.check(p, Access::Read)?;
    let mut out = Vec::new();
    for entry in fs::read_dir(path).map_err(e)? {
        let entry = entry.map_err(e)?;
        out.push(DirEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            is_dir: entry.file_type().map(|t| t.is_dir()).unwrap_or(false),
        });
    }
    Ok(out)
}

pub fn rename(scope: &Scope, from: &str, to: &str) -> Result<(), String> {
    let a = scope.check(from, Access::Write)?;
    let b = scope.check(to, Access::Write)?;
    fs::rename(a, b).map_err(e)
}

pub fn remove(scope: &Scope, p: &str, recursive: bool) -> Result<(), String> {
    let path = scope.check(p, Access::Write)?;
    if recursive && scope.is_rw_root(&path) {
        return Err("En valgt rodmappe kan ikke slettes".into());
    }
    match fs::symlink_metadata(&path) {
        Err(_) => Ok(()),
        Ok(m) if m.is_dir() => {
            if recursive {
                fs::remove_dir_all(&path).map_err(e)
            } else {
                fs::remove_dir(&path).map_err(e)
            }
        }
        Ok(_) => fs::remove_file(&path).map_err(e),
    }
}

pub fn copy(scope: &Scope, from: &str, to: &str) -> Result<(), String> {
    let a = scope.check(from, Access::Read)?;
    let b = scope.check(to, Access::Write)?;
    let mut src = BufReader::new(File::open(a).map_err(e)?);
    let mut dst = BufWriter::new(File::create(&b).map_err(e)?);
    io::copy(&mut src, &mut dst).map_err(e)?;
    dst.into_inner()
        .map_err(|x| x.to_string())?
        .sync_all()
        .map_err(e)
}

pub fn sha256(scope: &Scope, p: &str) -> Result<String, String> {
    let path = scope.check(p, Access::Read)?;
    let mut f = BufReader::new(File::open(path).map_err(e)?);
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut buf).map_err(e)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(hex::encode(h.finalize()))
}

const STORED_EXT: [&str; 6] = ["jpg", "jpeg", "png", "heic", "pdf", "zip"];

pub fn zip_create(scope: &Scope, entries: &[ZipEntry], dest: &str) -> Result<(), String> {
    let dest = scope.check(dest, Access::Write)?;
    let file = File::create(&dest).map_err(e)?;
    let mut zip = zip::ZipWriter::new(BufWriter::new(file));
    for entry in entries {
        let src = scope.check(&entry.src, Access::Read)?;
        let ext = entry.name.rsplit('.').next().unwrap_or("").to_lowercase();
        let method = if STORED_EXT.contains(&ext.as_str()) {
            zip::CompressionMethod::Stored
        } else {
            zip::CompressionMethod::Deflated
        };
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(method)
            .large_file(true);
        zip.start_file(entry.name.as_str(), opts)
            .map_err(|x| x.to_string())?;
        let mut f = BufReader::new(File::open(src).map_err(e)?);
        io::copy(&mut f, &mut zip).map_err(e)?;
    }
    zip.finish()
        .map_err(|x| x.to_string())?
        .into_inner()
        .map_err(|x| x.to_string())?
        .sync_all()
        .map_err(e)
}

/// Rejects absolute names, `..`, drive prefixes and backslashes (zip slip).
fn safe_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.contains('\\') || name.contains('\0') {
        return Err(format!("Ugyldigt filnavn i zip: {name}"));
    }
    for c in Path::new(name).components() {
        match c {
            Component::Normal(_) => {}
            _ => return Err(format!("Ugyldigt filnavn i zip: {name}")),
        }
    }
    Ok(())
}

pub fn zip_extract(scope: &Scope, src: &str, dest_dir: &str) -> Result<Vec<String>, String> {
    let src = scope.check(src, Access::Read)?;
    let dest = scope.check(dest_dir, Access::Write)?;
    fs::create_dir_all(&dest).map_err(e)?;
    let mut archive = zip::ZipArchive::new(BufReader::new(File::open(src).map_err(e)?))
        .map_err(|x| x.to_string())?;
    let mut names = Vec::new();
    for i in 0..archive.len() {
        let mut f = archive.by_index(i).map_err(|x| x.to_string())?;
        let name = f.name().to_string();
        if name.ends_with('/') {
            continue;
        }
        safe_name(&name)?;
        let out = dest.join(&name);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(e)?;
        }
        let mut w = BufWriter::new(File::create(&out).map_err(e)?);
        io::copy(&mut f, &mut w).map_err(e)?;
        names.push(name);
    }
    Ok(names)
}

/// Extensions the app may hand to the operating system's default program ("Åbn originalt
/// dokument"): the document types the archive imports, plus bank files. Anything else,
/// such as programs and scripts, is refused, even inside the archive.
const OPENABLE_EXT: &[&str] = &[
    "pdf", "jpg", "jpeg", "png", "heic", "eml", "msg", "csv", "txt",
];

/// An existing file in scope; directories and missing files are refused.
fn existing_file(scope: &Scope, p: &str) -> Result<PathBuf, String> {
    let path = scope.check(p, Access::Read)?;
    if !path.is_file() {
        return Err(format!("Filen findes ikke: {p}"));
    }
    Ok(path)
}

/// The file to open with the default program, if it is in scope and of a document type.
pub fn openable(scope: &Scope, p: &str) -> Result<PathBuf, String> {
    let path = existing_file(scope, p)?;
    let ext = path
        .extension()
        .map(|x| x.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !OPENABLE_EXT.contains(&ext.as_str()) {
        return Err(format!("Filtypen kan ikke åbnes fra PPM: {p}"));
    }
    Ok(path)
}

/// The file to show selected in the file manager, if it is in scope.
pub fn revealable(scope: &Scope, p: &str) -> Result<PathBuf, String> {
    existing_file(scope, p)
}

/// A folder to open in the file manager (e.g. the archive's indbakke), if it is in scope.
pub fn openable_dir(scope: &Scope, p: &str) -> Result<PathBuf, String> {
    let path = scope.check(p, Access::Read)?;
    if !path.is_dir() {
        return Err(format!("Mappen findes ikke: {p}"));
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zip_roundtrip_and_slip() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("arkiv");
        fs::create_dir_all(root.join("bilag")).unwrap();
        let scope = Scope::default();
        scope.allow_dir(&root);
        let a = root.join("bilag/a.pdf");
        fs::write(&a, b"%PDF test").unwrap();
        let z = root.join("b.zip");
        zip_create(
            &scope,
            &[ZipEntry {
                src: a.to_string_lossy().into(),
                name: "bilag/a.pdf".into(),
            }],
            &z.to_string_lossy(),
        )
        .unwrap();
        let out = root.join("out");
        let names = zip_extract(&scope, &z.to_string_lossy(), &out.to_string_lossy()).unwrap();
        assert_eq!(names, vec!["bilag/a.pdf"]);
        assert_eq!(fs::read(out.join("bilag/a.pdf")).unwrap(), b"%PDF test");
        assert_eq!(sha256(&scope, &a.to_string_lossy()).unwrap().len(), 64);
        assert!(safe_name("../x").is_err());
        assert!(safe_name("/etc/passwd").is_err());
        assert!(safe_name("a\\b").is_err());
        assert!(safe_name("bilag/ab/x.pdf").is_ok());
    }

    #[test]
    fn root_cannot_be_removed() {
        let dir = tempfile::tempdir().unwrap();
        let scope = Scope::default();
        scope.allow_dir(dir.path());
        assert!(remove(&scope, &dir.path().to_string_lossy(), true).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn file_commands_respect_scope() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("arkiv");
        fs::create_dir_all(&root).unwrap();
        fs::write(dir.path().join("hemmelig.txt"), b"x").unwrap();
        let scope = Scope::default();
        scope.allow_dir(&root);
        let outside = dir.path().join("hemmelig.txt");
        let traversal = format!("{}/../hemmelig.txt", root.display());
        assert!(read(&scope, &outside.to_string_lossy()).is_err());
        assert!(read(&scope, &traversal).is_err());
        assert!(sha256(&scope, &traversal).is_err());
        assert!(write(&scope, &outside.to_string_lossy(), b"y").is_err());
        assert!(copy(
            &scope,
            &outside.to_string_lossy(),
            &root.join("x").to_string_lossy()
        )
        .is_err());
        assert!(rename(
            &scope,
            &root.join("a").to_string_lossy(),
            &outside.to_string_lossy()
        )
        .is_err());
        assert!(list_dir(&scope, &dir.path().to_string_lossy()).is_err());
        assert!(zip_create(
            &scope,
            &[ZipEntry {
                src: outside.to_string_lossy().into(),
                name: "x".into()
            }],
            &root.join("z.zip").to_string_lossy()
        )
        .is_err());
        // A dropped/picked file is readable but not writable.
        scope.allow_read_file(&outside);
        assert!(read(&scope, &outside.to_string_lossy()).is_ok());
        assert!(write(&scope, &outside.to_string_lossy(), b"y").is_err());
        assert_eq!(fs::read(&outside).unwrap(), b"x");
    }

    #[cfg(unix)]
    #[test]
    fn open_and_reveal_respect_scope_and_type() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("arkiv");
        fs::create_dir_all(root.join("bilag/ab")).unwrap();
        let pdf = root.join("bilag/ab/abc.PDF");
        let exe = root.join("bilag/ab/evil.exe");
        let outside = dir.path().join("x.pdf");
        for f in [&pdf, &exe, &outside] {
            fs::write(f, b"x").unwrap();
        }
        let scope = Scope::default();
        scope.allow_dir(&root);
        let s = |p: &Path| p.to_string_lossy().into_owned();
        assert_eq!(openable(&scope, &s(&pdf)).unwrap(), pdf);
        assert!(openable(&scope, &s(&exe)).is_err());
        assert!(openable(&scope, &s(&outside)).is_err());
        assert!(openable(&scope, &s(&root.join("bilag/ab/missing.pdf"))).is_err());
        assert!(openable(&scope, &s(&root.join("bilag"))).is_err());
        assert_eq!(revealable(&scope, &s(&exe)).unwrap(), exe);
        assert!(revealable(&scope, &s(&outside)).is_err());
        assert_eq!(
            openable_dir(&scope, &s(&root.join("bilag"))).unwrap(),
            root.join("bilag")
        );
        assert!(openable_dir(&scope, &s(&pdf)).is_err());
        assert!(openable_dir(&scope, &s(dir.path())).is_err());
        let traversal = format!("{}/../x.pdf", root.display());
        assert!(revealable(&scope, &traversal).is_err());
    }

    /// Streaming check for spec 07 nr. 15 – run manually with
    /// `PPM_BIG_MB=500 cargo test --release large_archive_zip_streams -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn large_archive_zip_streams() {
        let mb: usize = std::env::var("PPM_BIG_MB")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(500);
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("arkiv");
        fs::create_dir_all(root.join("bilag")).unwrap();
        let scope = Scope::default();
        scope.allow_dir(&root);
        let mut entries = Vec::new();
        let chunk: Vec<u8> = (0..1024 * 1024).map(|i| (i * 7 % 251) as u8).collect();
        for i in 0..mb / 10 {
            let p = root.join(format!("bilag/f{i}.jpg"));
            let mut f = File::create(&p).unwrap();
            for _ in 0..10 {
                f.write_all(&chunk).unwrap();
            }
            entries.push(ZipEntry {
                src: p.to_string_lossy().into(),
                name: format!("bilag/f{i}.jpg"),
            });
        }
        let z = root.join("backup.zip");
        zip_create(&scope, &entries, &z.to_string_lossy()).unwrap();
        let out = root.join("restore");
        let names = zip_extract(&scope, &z.to_string_lossy(), &out.to_string_lossy()).unwrap();
        assert_eq!(names.len(), entries.len());
        for e in &entries {
            assert_eq!(
                sha256(&scope, &e.src).unwrap(),
                sha256(&scope, &out.join(&e.name).to_string_lossy()).unwrap()
            );
        }
        println!("zipped and extracted {} MB in {} files", mb, entries.len());
    }
}
