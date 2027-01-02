; ACT Vault Windows Setup Wizard (NSIS Modern UI2)
; Lets the user choose the exact installation folder, shortcuts, and portable vault mode.

Unicode true
!include "MUI2.nsh"

!define APP_NAME "ACT Vault"
!define APP_EXE "ACT Vault.exe"
!define APP_VERSION "0.7.4"
!define APP_PUBLISHER "ACT Vault"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ACTVault"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "..\release\ACT_Vault_Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\ACT Vault"
InstallDirRegKey HKCU "Software\ACTVault" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ABORTWARNING
!define MUI_ICON "..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\src-tauri\icons\icon.ico"

; Standard Wizard Pages — explicitly asks where the folder should be installed!
!define MUI_WELCOMEPAGE_TITLE "Welcome to ACT Vault Setup"
!define MUI_WELCOMEPAGE_TEXT "This wizard will install ACT Vault on your computer.$\r$\n$\r$\nIncludes SSH/SFTP, session-synced file explorer, FTP/TFTP client & servers, Serial COM, VNC, RDP, isolated browser, switch architecture diagrams, macros, tunnels, and network tools.$\r$\n$\r$\nClick Next to choose your installation folder."
!insertmacro MUI_PAGE_WELCOME

!define MUI_DIRECTORYPAGE_TEXT_TOP "Choose the folder where you want to install ACT Vault. Click Browse to select any drive or folder."
!insertmacro MUI_PAGE_DIRECTORY

!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Launch ACT Vault now"
!insertmacro MUI_PAGE_FINISH

; Uninstaller Pages
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "ACT Vault (Required)" SecCore
  SectionIn RO
  SetOutPath "$INSTDIR"

  ; Copy compiled standalone release executable
  File "/oname=${APP_EXE}" "..\src-tauri\target\release\act-vault.exe"
  File "..\README.md"

  ; Remember chosen install directory
  WriteRegStr HKCU "Software\ACTVault" "InstallDir" "$INSTDIR"

  ; Create uninstaller and register in Windows Apps & Features
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section "Start Menu Shortcut" SecStartMenu
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk" "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Desktop Shortcut" SecDesktop
  CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}"
SectionEnd

Section /o "Portable Vault Mode (store data\ next to exe)" SecPortable
  FileOpen $0 "$INSTDIR\portable.flag" w
  FileWrite $0 "1$\r$\n"
  FileClose $0
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecCore} "Core ACT Vault desktop application and uninstaller."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecStartMenu} "Add ACT Vault to your Windows Start Menu."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "Place a shortcut icon on your Desktop."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecPortable} "Optional: store the encrypted vault inside data\ inside the chosen install folder instead of AppData."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  Delete "$INSTDIR\${APP_EXE}"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\Uninstall.exe"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk"
  RMDir "$SMPROGRAMS\${APP_NAME}"
  ; Keep user's encrypted vault data safe (do NOT delete data\ automatically)
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKCU "Software\ACTVault"
SectionEnd
