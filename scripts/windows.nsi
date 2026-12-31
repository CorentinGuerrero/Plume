; Installs Plume for the current user, without administrator rights.
; The notes live in %APPDATA%\Plume and are never touched here.
Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
Name "Plume"
OutFile "${SETUP}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Plume"
VIAddVersionKey "FileDescription" "Installation de Plume"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Licence MIT"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Plume.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Ouvrir Plume"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Plume"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"

; Always this folder: it is emptied below, so nobody may choose another one.
!macro Folder
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Plume"
!macroend
; Windows refuses to write to a program that is running.
!macro Closed
  ${Do}
    ${IfNot} ${FileExists} "$INSTDIR\Plume.exe"
      ${ExitDo}
    ${EndIf}
    ClearErrors
    FileOpen $0 "$INSTDIR\Plume.exe" a
    ${IfNot} ${Errors}
      FileClose $0
      ${ExitDo}
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Plume est ouverte. Quitte-la, puis réessaie." /SD IDCANCEL IDRETRY +2
    Abort "Plume est ouverte."
  ${Loop}
!macroend

Function .onInit
  !insertmacro Folder
FunctionEnd
Function un.onInit
  !insertmacro Folder
FunctionEnd

Section
  !insertmacro Closed
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${APP}\*"
  WriteUninstaller "$INSTDIR\Désinstaller Plume.exe"
  CreateShortcut "$SMPROGRAMS\Plume.lnk" "$INSTDIR\Plume.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Plume"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Plume.exe"
  WriteRegStr HKCU "${KEY}" "Publisher" "Plume"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Désinstaller Plume.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Désinstaller Plume.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  !insertmacro Closed
  SetOutPath "$TEMP"
  RMDir /r "$INSTDIR"
  Delete "$SMPROGRAMS\Plume.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.plume.notes"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
