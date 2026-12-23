!include "${__FILEDIR__}\upgrade.nsh"

; Only offer this on interactive machine-wide installs in Program Files.
; Never grant access to an executable in a user-selected writable directory.
!define SONORA_RULE_SCRIPT "${__FILEDIR__}\lyrics-firewall.ps1"

!macro SonoraRules Action
  InitPluginsDir
  File "/oname=$PLUGINSDIR\lyrics-firewall.ps1" "${SONORA_RULE_SCRIPT}"
  ; The x64 release uses 32-bit NSIS. Sysnative selects native PowerShell.
  nsExec::ExecToLog /TIMEOUT=45000 '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File "$PLUGINSDIR\lyrics-firewall.ps1" -Action ${Action}'
  Pop $0
  Delete "$PLUGINSDIR\lyrics-firewall.ps1"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $MultiUser.InstallMode == "AllUsers"
  ${AndIf} $INSTDIR == "$PROGRAMFILES64\SONORA"
  ${AndIf} $PassiveMode != 1
  ${AndIf} $UpdateMode != 1
  ${AndIfNot} ${Silent}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Does your network require explicit outbound firewall permissions?$\r$\n$\r$\nAllow SONORA only on outbound TCP 443 to addresses resolved for lrclib.net, api.liriqo-alfarrizi.my.id, api.betterlyrics.org and raw.githubusercontent.com?$\r$\n$\r$\nMost PCs should choose No. This does not override blocks or change Defender or DNS settings." IDNO sonora_skip_rules
    !insertmacro SonoraRules Install
    ${If} $0 == 0
      WriteRegDWORD HKLM "Software\SONORA\Lyrics" "FirewallRules" 1
    ${Else}
      MessageBox MB_OK|MB_ICONINFORMATION "Windows could not configure domain rules. SONORA is installed. Use Customize > Stage > Lyrics diagnostics to check access."
    ${EndIf}
    sonora_skip_rules:
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $MultiUser.InstallMode == "AllUsers"
  ${AndIf} $UpdateMode != 1
    ReadRegDWORD $0 HKLM "Software\SONORA\Lyrics" "FirewallRules"
    ${If} $0 == 1
      !insertmacro SonoraRules Remove
      ${If} $0 == 0
        DeleteRegKey HKLM "Software\SONORA\Lyrics"
      ${Else}
        DetailPrint "Could not remove SONORA lyrics firewall rules."
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
