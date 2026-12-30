; NSIS hooks for the Tauri installer (spec 06 "Færdigpakkede forbindelser"):
; put the folder with ppm-mcp.exe on the user's PATH (HKCU, the app installs per user)
; and remove it again on uninstall. Only the plugins that come with NSIS (System, nsExec).

; Sharp images at any display scaling. NSIS stretches sidebar.bmp and header.bmp (100 % size) to the
; dialog without smoothing, so the symbol gets jagged edges at 125 %, 150 % and so on. Instead the
; 4x images (sidebar.png, header.png, drawn from symbol.svg) are scaled with GDI+ to the exact
; pixel size of the dialog. If anything fails, the BMP that NSIS already loaded is kept.
; $R0 = PNG, $R1 = BMP to write, $R2 x $R3 = size in pixels, $R4 = background (ARGB)  ->  $R5 = "0" if written.
!macro PPM_IMAGE_FNS PREFIX
Function ${PREFIX}PPM_ScaleImage
  Push $0 ; GDI+ token
  Push $1 ; source image
  Push $2 ; scaled bitmap
  Push $3 ; graphics
  Push $4 ; startup input
  StrCpy $R5 "error"
  StrCpy $1 0
  StrCpy $2 0
  StrCpy $3 0
  System::Call '*(i 1, p 0, i 0, i 0) p .r4'
  System::Call 'gdiplus::GdiplusStartup(*p .r0, p r4, p 0) i .R5'
  System::Free $4
  ${If} $R5 == "0"
    System::Call 'gdiplus::GdipLoadImageFromFile(w R0, *p .r1) i .R5'
    ${If} $R5 == "0"
      ; 0x21808 = PixelFormat24bppRGB
      System::Call 'gdiplus::GdipCreateBitmapFromScan0(i R2, i R3, i 0, i 0x21808, p 0, *p .r2) i .R5'
    ${EndIf}
    ${If} $R5 == "0"
      System::Call 'gdiplus::GdipGetImageGraphicsContext(p r2, *p .r3) i .R5'
    ${EndIf}
    ${If} $R5 == "0"
      System::Call 'gdiplus::GdipGraphicsClear(p r3, i R4)'
      System::Call 'gdiplus::GdipSetInterpolationMode(p r3, i 7)' ; high quality bicubic
      System::Call 'gdiplus::GdipSetPixelOffsetMode(p r3, i 2)' ; high quality
      System::Call 'gdiplus::GdipDrawImageRectI(p r3, p r1, i 0, i 0, i R2, i R3) i .R5'
    ${EndIf}
    ${If} $R5 == "0"
      ; The GUID is the built-in BMP encoder.
      System::Call 'gdiplus::GdipSaveImageToFile(p r2, w R1, g "{557CF400-1A04-11D3-9A73-0000F81EF32E}", p 0) i .R5'
    ${EndIf}
    ${If} $3 P<> 0
      System::Call 'gdiplus::GdipDeleteGraphics(p r3)'
    ${EndIf}
    ${If} $2 P<> 0
      System::Call 'gdiplus::GdipDisposeImage(p r2)'
    ${EndIf}
    ${If} $1 P<> 0
      System::Call 'gdiplus::GdipDisposeImage(p r1)'
    ${EndIf}
    System::Call 'gdiplus::GdiplusShutdown(p r0)'
  ${EndIf}
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Runs at the end of (un).onGUIInit, after MUI has unpacked and loaded the BMPs.
Function ${PREFIX}PPM_SharpImages
  Push $0
  Push $1
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  InitPluginsDir

  ; Header: control 1046 on the main window.
  GetDlgItem $0 $HWNDPARENT 1046
  System::Call '*(i 0, i 0, i 0, i 0) p .r1'
  System::Call 'user32::GetClientRect(p r0, p r1)'
  System::Call '*$1(i, i, i .R2, i .R3)'
  System::Free $1
  File "/oname=$PLUGINSDIR\ppm-header.png" "${__FILEDIR__}\header.png"
  StrCpy $R0 "$PLUGINSDIR\ppm-header.png"
  StrCpy $R1 "$PLUGINSDIR\ppm-header.bmp"
  StrCpy $R4 0xFFFFFFFF
  Call ${PREFIX}PPM_ScaleImage
  ${If} $R5 == "0"
    SetBrandingImage /IMGID=1046 /RESIZETOFIT "$PLUGINSDIR\ppm-header.bmp"
  ${EndIf}

!if "${PREFIX}" == ""
  ; Sidebar on the welcome and finish pages: MUI creates it as 109u x 193u when the page opens and
  ; loads modern-wizard.bmp then, so replacing that file is enough. The uninstaller has no sidebar.
  System::Call '*(i 0, i 0, i 109, i 193) p .r1'
  System::Call 'user32::MapDialogRect(p $HWNDPARENT, p r1)'
  System::Call '*$1(i, i, i .R2, i .R3)'
  System::Free $1
  File "/oname=$PLUGINSDIR\ppm-sidebar.png" "${__FILEDIR__}\sidebar.png"
  StrCpy $R0 "$PLUGINSDIR\ppm-sidebar.png"
  StrCpy $R1 "$PLUGINSDIR\ppm-sidebar.bmp"
  StrCpy $R4 0xFFF5F0E8
  Call PPM_ScaleImage
  ${If} $R5 == "0"
    CopyFiles /SILENT "$PLUGINSDIR\ppm-sidebar.bmp" "$PLUGINSDIR\modern-wizard.bmp"
  ${EndIf}
!endif

  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
  Pop $1
  Pop $0
FunctionEnd
!macroend
!insertmacro PPM_IMAGE_FNS ""
!insertmacro PPM_IMAGE_FNS "un."
!define MUI_CUSTOMFUNCTION_GUIINIT PPM_SharpImages
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.PPM_SharpImages

; $R0 = haystack, $R1 = needle  ->  $R2 = "1" if found, else "0" (case-insensitive).
!macro PPM_STR_CONTAINS_FN PREFIX
Function ${PREFIX}PPM_StrContains
  Push $R3
  Push $R4
  Push $R5
  StrLen $R3 $R1
  StrCpy $R4 0
  StrCpy $R2 0
  loop:
    StrCpy $R5 $R0 $R3 $R4
    StrCmp $R5 "" done
    StrCmp $R5 $R1 found
    IntOp $R4 $R4 + 1
    Goto loop
  found:
    StrCpy $R2 1
  done:
  Pop $R5
  Pop $R4
  Pop $R3
FunctionEnd
!macroend
!insertmacro PPM_STR_CONTAINS_FN ""

; $R0 = PATH value, $R1 = entry to remove  ->  $R2 = PATH without that entry.
Function un.PPM_RemoveFromPath
  Push $R3
  Push $R4
  Push $R5
  Push $R6
  StrCpy $R2 ""
  StrCpy $R3 ""
  StrCpy $R4 0
  StrLen $R6 $R0
  loop:
    IntCmp $R4 $R6 flush 0 flush
    StrCpy $R5 $R0 1 $R4
    StrCmp $R5 ";" flush
    StrCpy $R3 "$R3$R5"
    IntOp $R4 $R4 + 1
    Goto loop
  flush:
    StrCmp $R3 "" next
    StrCmp $R3 $R1 next
    StrCmp $R2 "" 0 +3
      StrCpy $R2 $R3
      Goto next
    StrCpy $R2 "$R2;$R3"
  next:
    StrCpy $R3 ""
    IntCmp $R4 $R6 done 0 done
    IntOp $R4 $R4 + 1
    Goto loop
  done:
  Pop $R6
  Pop $R5
  Pop $R4
  Pop $R3
FunctionEnd

; A running ppm-mcp.exe (started by Claude Desktop, Claude Code or Codex) locks
; better_sqlite3.node, so files cannot be replaced. Stop it before copying or removing files;
; the AI client starts it again when needed.
!macro PPM_STOP_MCP
  nsExec::Exec 'taskkill /F /T /IM ppm-mcp.exe'
  Pop $0
  Sleep 500
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro PPM_STOP_MCP
!macroend

; Failsafe (ønske 14.12.2026): "Slet programdata" on the uninstall page is easy to tick by mistake.
; When it is ticked, ask the user to type SLET in a small box (PowerShell's InputBox: no NSIS plugins).
; Anything else, Cancel, or a box that cannot be shown keeps the data. The archive itself (database and
; documents) lies in the folder the user chose and is never touched by the uninstaller.
!macro PPM_CONFIRM_DELETE_APPDATA
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    nsExec::ExecToStack `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Add-Type -AssemblyName Microsoft.VisualBasic; $$a = [Microsoft.VisualBasic.Interaction]::InputBox('Du har valgt at slette programdata (indstillinger og cache for PPM).' + [char]10 + [char]10 + 'Dit arkiv med database og bilag ligger i den mappe, du selv har valgt, og slettes ikke.' + [char]10 + [char]10 + 'Skriv SLET for at slette programdata. Ellers bevares de.', 'PPM – bekræft sletning', ''); if ($$a.Trim().ToUpper() -eq 'SLET') { 'OK' } else { 'NO' }"`
    Pop $0 ; exit code
    Pop $1 ; output
    StrCpy $1 $1 2
    ${If} $0 != 0
    ${OrIf} $1 != "OK"
      StrCpy $DeleteAppDataCheckboxState 0
      MessageBox MB_OK|MB_ICONINFORMATION "Programdata bevares. PPM afinstalleres uden at slette dine indstillinger."
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro PPM_STOP_MCP
  !insertmacro PPM_CONFIRM_DELETE_APPDATA
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $R0
  Push $R1
  Push $R2
  ReadRegStr $R0 HKCU "Environment" "Path"
  StrCpy $R1 "$INSTDIR\resources\mcp"
  Push $R0
  StrCpy $R0 ";$R0;"
  Push $R1
  StrCpy $R1 ";$R1;"
  Call PPM_StrContains
  Pop $R1
  Pop $R0
  StrCmp $R2 1 ppm_path_done
  StrCmp $R0 "" 0 +3
    WriteRegExpandStr HKCU "Environment" "Path" "$R1"
    Goto ppm_path_notify
  WriteRegExpandStr HKCU "Environment" "Path" "$R0;$R1"
  ppm_path_notify:
  ; WM_SETTINGCHANGE to all windows so new terminals and AI clients see the new PATH.
  SendMessage 0xFFFF 0x1A 0 "STR:Environment" /TIMEOUT=5000
  ppm_path_done:
  Pop $R2
  Pop $R1
  Pop $R0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Push $R0
  Push $R1
  Push $R2
  ReadRegStr $R0 HKCU "Environment" "Path"
  StrCpy $R1 "$INSTDIR\resources\mcp"
  Call un.PPM_RemoveFromPath
  StrCmp $R2 $R0 +3
    WriteRegExpandStr HKCU "Environment" "Path" "$R2"
    SendMessage 0xFFFF 0x1A 0 "STR:Environment" /TIMEOUT=5000
  Pop $R2
  Pop $R1
  Pop $R0
!macroend
