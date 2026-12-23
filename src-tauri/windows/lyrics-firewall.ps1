# Machine-wide installer only. Do not accept arbitrary programs or destinations.
param([Parameter(Mandatory)][ValidateSet('Install','Remove')][string] $Action)
$ErrorActionPreference = 'Stop'
$program = Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'SONORA\sonora.exe'
$ruleName = 'Sonora-Lyrics-Out-443-v1'
$domains = [ordered]@{
    '{b9dbd828-3a6a-4481-94be-c39c78583f9d}' = 'lrclib.net'
    '{2dab2550-c1c8-4cc1-8b69-2cb896bff9d4}' = 'api.liriqo-alfarrizi.my.id'
    '{091546fe-3dae-46a3-98e9-57adc1dbef7e}' = 'api.betterlyrics.org'
    '{aacb2420-61a8-4261-9178-287d2d9a392c}' = 'raw.githubusercontent.com'
}

function Remove-SonoraRules {
    $rule = Get-NetFirewallRule -PolicyStore PersistentStore -Name $ruleName -ErrorAction SilentlyContinue
    if ($rule) {
        $app = $rule | Get-NetFirewallApplicationFilter
        if ($app.Program -ne $program) { throw 'Unexpected program for this rule.' }
        Remove-NetFirewallRule -PolicyStore PersistentStore -Name $ruleName
    }
    foreach ($id in $domains.Keys) {
        $entry = Get-NetFirewallDynamicKeywordAddress -Id $id -ErrorAction SilentlyContinue
        if ($entry -and $entry.Keyword -eq $domains[$id]) {
            Remove-NetFirewallDynamicKeywordAddress -Id $id
        }
    }
}

if ($Action -eq 'Remove') {
    Remove-SonoraRules
    exit 0
}

if (!(Test-Path -LiteralPath $program -PathType Leaf)) { throw 'Missing SONORA installation.' }
$status = Get-MpComputerStatus
if (!$status.AntivirusEnabled -or [version]$status.AMProductVersion -lt [version]'4.18.2209.7' -or
    (Get-MpPreference).EnableNetworkProtection -notin @(1,2)) {
    throw 'Domain-based firewall rules are unavailable on this PC.'
}
Get-Command New-NetFirewallDynamicKeywordAddress | Out-Null
if (!(Get-Command New-NetFirewallRule).Parameters.ContainsKey('RemoteDynamicKeywordAddresses')) {
    throw 'Unsupported firewall version.'
}
Remove-SonoraRules
try {
    foreach ($id in $domains.Keys) {
        New-NetFirewallDynamicKeywordAddress -Id $id -Keyword $domains[$id] -AutoResolve $true | Out-Null
    }
    New-NetFirewallRule -PolicyStore PersistentStore -Name $ruleName -DisplayName 'SONORA lyrics (HTTPS)' -Program $program `
        -Action Allow -Direction Outbound -Protocol TCP -RemotePort 443 -RemoteDynamicKeywordAddresses ([string[]]$domains.Keys) | Out-Null
} catch {
    Remove-SonoraRules
    throw
}
