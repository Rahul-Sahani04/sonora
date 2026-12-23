; Older currentUser installers did not write MultiUser's scope marker.
; Check both registrations before the wizard offers a fresh install.
!define MUI_CUSTOMFUNCTION_GUIINIT SonoraFindInstall
Var SonoraScope

!macro SonoraCheckScope Hive Scope
  ReadRegStr $0 ${Hive} "${UNINSTKEY}" "DisplayName"
  ReadRegStr $1 ${Hive} "${UNINSTKEY}" "Publisher"
  ReadRegStr $2 ${Hive} "${UNINSTKEY}" "MainBinaryName"
  ReadRegStr $3 ${Hive} "${MANUPRODUCTKEY}" ""
  ReadRegStr $4 ${Hive} "${UNINSTKEY}" "InstallLocation"
  ${If} $0 == "${PRODUCTNAME}"
  ${AndIf} $1 == "${MANUFACTURER}"
  ${AndIf} $2 == "${MAINBINARYNAME}.exe"
  ${AndIf} $3 != ""
  ${AndIf} $4 == '"$3"'
  ${AndIf} ${FileExists} "$3\${MAINBINARYNAME}.exe"
    ${If} $SonoraScope != ""
      MessageBox MB_ICONSTOP "SONORA is installed both for this account and for all users. Remove the extra copy in Windows Settings before updating." /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
    StrCpy $SonoraScope "${Scope}"
  ${EndIf}
!macroend

; Emit after Tauri declares the registry constants and MultiUser functions.
!macro NSIS_HOOK_PREFINISHPAGE
Function SonoraFindInstall
  !insertmacro SonoraCheckScope HKCU CurrentUser
  !insertmacro SonoraCheckScope HKLM AllUsers
  ${If} $SonoraScope == ""
    Return
  ${EndIf}

  ; Let Tauri restore the original directory, including custom paths.
  StrCpy $CmdLineInstallDir ""
  ${If} $SonoraScope == "CurrentUser"
    Call MultiUser.InstallMode.CurrentUser
  ${Else}
    Call MultiUser.InstallMode.AllUsers
  ${EndIf}
  ${If} $MultiUser.InstallMode != $SonoraScope
    MessageBox MB_ICONSTOP "Run setup as administrator to update SONORA for all users." /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}

  ; Tauri's initial downgrade check may have used the other registry hive.
  ReadRegStr $ExistingVersion SHCTX "${UNINSTKEY}" "DisplayVersion"
  nsis_tauri_utils::SemverCompare "${VERSION}" $ExistingVersion
  Pop $VersionCompareResult
  ${If} $VersionCompareResult == -1
    MessageBox MB_ICONSTOP "SONORA $ExistingVersion is newer than ${VERSION}. Setup will exit." /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
  ${IfNot} ${Silent}
  ${AndIf} $PassiveMode != 1
  ${AndIf} $UpdateMode != 1
    MessageBox MB_YESNO|MB_ICONQUESTION "Replace SONORA $ExistingVersion with ${VERSION} in $INSTDIR?$\r$\n$\r$\nSetup will close SONORA and keep your settings." IDYES sonora_replace
    SetErrorLevel 1
    Quit
    sonora_replace:
  ${EndIf}
  ; Skip the scope/directory pages and overwrite in place without uninstalling.
  StrCpy $UpdateMode 1
  StrCpy $PassiveMode 1
FunctionEnd
!macroend

!macro NSIS_HOOK_PREINSTALL
  ; Silent installs never initialize the GUI. Tauri already set the output path.
  ${If} ${Silent}
    Call SonoraFindInstall
    SetOutPath "$INSTDIR"
  ${EndIf}
!macroend
