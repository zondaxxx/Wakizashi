; Wakizashi (脇差) Custom Sakura GUI Installer Bootstrapper + Uninstaller (NSIS 3)
Unicode True
SetCompressor /SOLID lzma

!ifndef APP_VERSION
  !define APP_VERSION "1.1.0"
!endif
!ifndef BUILD_DIR
  !define BUILD_DIR "..\dist\Wakizashi-win32-x64"
!endif
!ifndef ICON_FILE
  !define ICON_FILE "..\assets\icon.ico"
!endif
!ifndef OUT_FILE
  !define OUT_FILE "..\dist\Wakizashi-Setup-${APP_VERSION}.exe"
!endif

!define APP_NAME "Wakizashi"
!define APP_PUBLISHER "Wakizashi"
!define APP_EXE "Wakizashi.exe"
!define REG_UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}"
!define REG_APP "Software\${APP_NAME}"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "${OUT_FILE}"
RequestExecutionLevel admin
SilentInstall silent
ShowUninstDetails show

!include "MUI2.nsh"

!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Russian"

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=${LANG_RUSSIAN} "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=${LANG_RUSSIAN} "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey /LANG=${LANG_RUSSIAN} "FileDescription" "Установщик Wakizashi"
VIAddVersionKey /LANG=${LANG_RUSSIAN} "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=${LANG_RUSSIAN} "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=${LANG_RUSSIAN} "LegalCopyright" "${APP_PUBLISHER}"

Section "Bootstrap" SecMain
  SectionIn RO
  SetShellVarContext all
  StrCpy $0 "$APPDATA\WakizashiSetup"
  RMDir /r "$0"

  Banner::show /NOUNLOAD /set 76 "Подготовка установщика Wakizashi ${APP_VERSION}..." "Распаковка модулей..."
  SetOutPath "$0"
  File /r "${BUILD_DIR}\*"
  WriteUninstaller "$0\Uninstall.exe"
  Banner::destroy

  ExecWait '"$0\Wakizashi.exe" --installer "--payload-dir=$0"'
  SetOutPath "$TEMP"
  RMDir /r "$0"
SectionEnd

Function un.onInit
  SetSilent normal
FunctionEnd

Section "Uninstall"
  nsExec::ExecToLog 'taskkill /F /IM "${APP_EXE}"'
  Pop $0
  nsExec::ExecToLog 'taskkill /F /IM "winws2.exe"'
  Pop $0
  nsExec::ExecToLog 'taskkill /F /IM "winws.exe"'
  Pop $0
  nsExec::ExecToLog 'schtasks /Delete /TN "WakizashiAutoStart" /F'
  Pop $0
  nsExec::ExecToLog 'schtasks /Delete /TN "WakuzashiAutoStart" /F'
  Pop $0
  Sleep 350

  SetShellVarContext all
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Удалить ${APP_NAME}.lnk"
  RMDir "$SMPROGRAMS\${APP_NAME}"

  RMDir /r "$INSTDIR"

  DeleteRegKey HKLM "${REG_UNINSTALL}"
  DeleteRegKey HKLM "${REG_APP}"
SectionEnd
