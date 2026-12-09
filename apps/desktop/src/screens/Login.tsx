import { useEffect, useRef, useState, type FormEvent } from "react";
import { login, type Archive, type PublicUser } from "@ppm/core";
import { errorText } from "../app/session";

interface Props {
  archive: Archive;
  users: PublicUser[];
  /** The account shown first: the automatic sign-in account, otherwise the last one used. */
  initialUserId: string | null;
  onLogin(u: PublicUser): void;
}

const MAX_PIN = 8;
const MIN_PIN = 4;

/** Initials for the round avatar ("Anna Eksempel" → "AE"). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}

/**
 * Sign-in like Windows: one account in the middle, the others in the corner. With a PIN the account
 * signs in as soon as the PIN's number of digits is typed; without one, "Log på" (or Enter) is enough.
 */
export function Login({ archive, users, initialUserId, onLogin }: Props) {
  const [selected, setSelected] = useState<string>(users.find((u) => u.id === initialUserId)?.id ?? users[0]?.id ?? "");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const user = users.find((u) => u.id === selected);
  const pinRef = useRef<HTMLInputElement>(null);
  const signInRef = useRef<HTMLButtonElement>(null);
  // The PIN currently in the field, so a slow check of an older value does not show a stale error.
  const current = useRef("");
  const done = useRef(false);

  useEffect(() => {
    (user?.has_pin ? pinRef.current : signInRef.current)?.focus();
  }, [user]);

  async function attempt(value: string, showError: boolean) {
    if (!user || done.current) return;
    try {
      const ok = await login(archive.db, user.id, user.has_pin ? value : null);
      if (ok && !done.current) {
        done.current = true;
        onLogin(user);
      } else if (!ok && showError && current.current === value) {
        setError("PIN-koden er forkert. Prøv igen.");
        setPin("");
        current.current = "";
        pinRef.current?.focus();
      }
    } catch (err) {
      setError(errorText(err));
    }
  }

  function onPinChange(raw: string) {
    const value = raw.replace(/\D/g, "").slice(0, MAX_PIN);
    setPin(value);
    current.current = value;
    if (value) setError(null);
    if (!user) return;
    if (user.pin_length) {
      // Known length: check when the last digit is typed, like Windows.
      if (value.length === user.pin_length) void attempt(value, true);
    } else if (value.length >= MIN_PIN) {
      // A PIN set before the length was saved: try quietly from 4 digits; Enter says if it is wrong.
      void attempt(value, value.length === MAX_PIN);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (user.has_pin && pin.length < MIN_PIN) {
      setError("Skriv din PIN-kode.");
      return;
    }
    setBusy(true);
    await attempt(pin, true);
    setBusy(false);
  }

  function choose(u: PublicUser) {
    setSelected(u.id);
    setPin("");
    current.current = "";
    setError(null);
  }

  const others = users.filter((u) => u.id !== selected);

  return (
    <div className="login-screen">
      <form className="login-main" onSubmit={submit} aria-label="Log på">
        <div className="login-avatar" aria-hidden="true">
          {initials(user?.name ?? "")}
        </div>
        <h1>{user?.name ?? "Ingen bruger"}</h1>
        {archive.readOnly && (
          <p className="warning">Arkivet er lavet med en nyere version af programmet og er åbnet skrivebeskyttet.</p>
        )}
        {user?.has_pin ? (
          <div className="login-pin">
            <input
              ref={pinRef}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              aria-label="PIN-kode"
              placeholder="PIN-kode"
              maxLength={MAX_PIN}
              value={pin}
              onChange={(e) => onPinChange(e.target.value)}
            />
            <button type="submit" className="primary" aria-label="Log på" disabled={busy}>
              →
            </button>
          </div>
        ) : (
          <button ref={signInRef} type="submit" className="primary login-go" disabled={!user || busy}>
            Log på
          </button>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
      {others.length > 0 && (
        <ul className="login-users plain" aria-label="Andre brugere">
          {others.map((u) => (
            <li key={u.id}>
              <button type="button" className="login-user" onClick={() => choose(u)}>
                <span className="login-avatar small" aria-hidden="true">
                  {initials(u.name)}
                </span>
                {u.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
