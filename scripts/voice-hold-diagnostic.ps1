[CmdletBinding()]
param([switch]$SelfTest, [ValidateSet('13b13', '13b14')][string]$CandidateStage = '13b13')

$ErrorActionPreference = 'Stop'

function Read-VoiceTrace([string]$TracePath) {
    if (-not (Test-Path -LiteralPath $TracePath)) { return }
    foreach ($line in (Get-Content -LiteralPath $TracePath -Encoding UTF8 -ErrorAction SilentlyContinue)) {
        if ($line -match '^\{.*\}$') { $line | ConvertFrom-Json -ErrorAction Stop }
    }
}

function Get-VoiceCapture($Rows, [string]$Run, [int]$MainPid, [int]$BeginAfter, [int]$EndAfter) {
    $ready = $Rows | Select-Object -First 1
    $verified = $ready.step -ceq 'diagnostic-ready' -and $ready.run -ceq $Run -and
        $ready.pid -eq $MainPid -and $ready.packaged -eq $true -and $ready.fixture -eq $false -and
        $ready.electron -match '^\d+\.\d+\.\d+$'

    $contiguous = $true
    for ($i = 0; $i -lt $Rows.Count; $i++) {
        if ($Rows[$i].seq -ne ($i + 1)) { $contiguous = $false; break }
    }
    $runtime = @($Rows | Where-Object step -CEQ 'runtime-ready').Count -gt 0
    $end = $Rows | Where-Object { $_.step -ceq 'diagnostic-pulse' -and $_.seq -gt $EndAfter } | Select-Object -First 1
    $startup = @()
    $attempt = @()
    $callbacks = 0
    $result = 'missing-logging'
    if ($verified -and $contiguous) {
        if (-not $runtime) {
            $result = 'startup-incomplete'
        } elseif ($end) {
            $window = @($Rows | Where-Object { $_.seq -gt $BeginAfter -and $_.seq -lt $end.seq })
            $observed = @($window | Where-Object step -CEQ 'shortcut-callback')
            $callbacks = $observed.Count
            $result = 'no-callback-observed'
            if ($callbacks -gt 0) {
                $result = 'callback-observed'
                $attempt = @($window | Where-Object callback -EQ $observed[0].callback |
                    Select-Object seq,sinceReadyMs,step,code,callback,attempt,phase,elapsedMs,session,nativeMs)
            }
        }
        $startup = @($Rows | Where-Object {
            -not $_.callback -and $_.step -cin @(
                'app-ready', 'runtime-ready', 'helper-readiness', 'voice-enabled', 'shortcut-registration', 'overlay-renderer'
            )
        } | Select-Object seq,sinceReadyMs,step,code)
    }
    $electronVersion = if ($verified) { $ready.electron }
    [pscustomobject]@{
        result = $result
        startupVerified = [bool]($verified -and $contiguous)
        runtimeReady = $runtime
        endPulseVerified = [bool]($verified -and $contiguous -and $end)
        electron = $electronVersion
        callbacksObserved = $callbacks
        startup = $startup
        firstCallback = $attempt
    }
}

if ($SelfTest) {
    $run = 'a' * 32
    $ready = [pscustomobject]@{ seq=1; step='diagnostic-ready'; run=$run; pid=410; packaged=$true; fixture=$false; electron='45.6.1' }
    $runtime = [pscustomobject]@{ seq=2; step='runtime-ready' }
    $pulse = [pscustomobject]@{ seq=3; step='diagnostic-pulse' }
    if ((Get-VoiceCapture @() $run 410 0 0).result -ne 'missing-logging') { throw 'Missing handshake was accepted.' }
    if ((Get-VoiceCapture @($ready) $run 410 0 0).result -ne 'startup-incomplete') { throw 'Incomplete startup was accepted.' }
    if ((Get-VoiceCapture @($ready,$runtime) $run 410 2 2).result -ne 'missing-logging') { throw 'Missing end pulse was accepted.' }
    if ((Get-VoiceCapture @($ready,$runtime,$pulse) $run 411 2 2).result -ne 'missing-logging') { throw 'Wrong process was accepted.' }
    if ((Get-VoiceCapture @($ready,$runtime,$pulse) $run 410 2 2).result -ne 'no-callback-observed') { throw 'No-callback case was misclassified.' }
    $callback = [pscustomobject]@{ seq=3; step='shortcut-callback'; callback=1 }
    $guard = [pscustomobject]@{ seq=4; step='activation-guard'; code='window-focused'; callback=1; ignored='private' }
    $second = [pscustomobject]@{ seq=5; step='shortcut-callback'; callback=2 }
    $pulse.seq = 6
    $report = Get-VoiceCapture @($ready,$runtime,$callback,$guard,$second,$pulse) $run 410 2 5
    if ($report.result -ne 'callback-observed' -or $report.callbacksObserved -ne 2 -or
        $report.firstCallback.Count -ne 2 -or ($report | ConvertTo-Json -Depth 5) -match 'private') {
        throw 'First-callback isolation or output filtering failed.'
    }
    if ((Get-VoiceCapture @($ready,$runtime,$guard,$pulse) $run 410 2 4).result -ne 'missing-logging') { throw 'Sequence gap was accepted.' }
    Write-Output 'Seven diagnostic collector checks passed.'
    return
}

$candidate = Join-Path (Split-Path -Parent $PSScriptRoot) "release\stage$CandidateStage\win-unpacked"
$manifest = Get-Content -LiteralPath (Join-Path $candidate 'voice-build.json') -Raw | ConvertFrom-Json
if ($manifest.stage -ine $CandidateStage.Insert(3, '.')) { throw 'The diagnostic candidate stage does not match its receipt.' }
foreach ($file in @('TypeEase AI.exe', 'resources\app.asar', 'resources\native\TypeEase.Agent.exe', 'resources\native\TypeEase.Agent.dll')) {
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $candidate $file)).Hash
    if ($actual -ne $manifest.sha256.($file.Replace('\','/'))) { throw "The diagnostic build failed verification for $file." }
}
$developmentExe = Join-Path (Split-Path -Parent $PSScriptRoot) 'node_modules\electron\dist\electron.exe'
$typeEaseRunning = Get-Process -Name 'TypeEase AI','TypeEase.Agent','electron' -ErrorAction SilentlyContinue |
    Where-Object { $_.ProcessName -ne 'electron' -or $_.Path -eq $developmentExe }
if ($typeEaseRunning) {
    throw 'Exit TypeEase AI from its tray and close any TypeEase development run, then run this command again.'
}

$run = [Guid]::NewGuid().ToString('N')
$tracePath = Join-Path ([IO.Path]::GetTempPath()) "typeease-voice-$run.jsonl"
$exe = Join-Path $candidate 'TypeEase AI.exe'
$previousFlag = $env:TYPEEASE_VOICE_DIAGNOSTICS
$previousRun = $env:TYPEEASE_VOICE_DIAGNOSTIC_RUN
try {
    $env:TYPEEASE_VOICE_DIAGNOSTICS = '1'
    $env:TYPEEASE_VOICE_DIAGNOSTIC_RUN = $run
    $main = Start-Process -FilePath $exe -WorkingDirectory $candidate -PassThru
} finally {
    $env:TYPEEASE_VOICE_DIAGNOSTICS = $previousFlag
    $env:TYPEEASE_VOICE_DIAGNOSTIC_RUN = $previousRun
}

$until = [Diagnostics.Stopwatch]::StartNew()
do {
    Start-Sleep -Milliseconds 200
    $rows = @(Read-VoiceTrace $tracePath)
    $report = Get-VoiceCapture $rows $run $main.Id 0 ([int]::MaxValue)
} until ($main.HasExited -or ($report.startupVerified -and $report.runtimeReady) -or $until.Elapsed.TotalSeconds -ge 30)
if ($main.HasExited -or $main.Path -ne $exe -or -not $report.startupVerified -or -not $report.runtimeReady) {
    $report | ConvertTo-Json -Depth 5
    throw 'The diagnostic candidate did not confirm startup. Skip the shortcut and share the JSON.'
}
$beginAfter = $rows[-1].seq
Write-Host 'Diagnostics ready. In the empty local Firefox textarea, hold your configured shortcut once. Stay silent.'
Write-Host 'If Listening appears, keep holding, switch to this PowerShell window with the mouse, wait for Listening to stop, then release. Otherwise release after an error or 15 seconds.'
$null = Read-Host 'Back in PowerShell, press Enter to collect the trace'
$rows = @(Read-VoiceTrace $tracePath)
$endAfter = if ($rows.Count) { $rows[-1].seq } else { $beginAfter }
$until.Restart()
do {
    Start-Sleep -Milliseconds 200
    $rows = @(Read-VoiceTrace $tracePath)
    $report = Get-VoiceCapture $rows $run $main.Id $beginAfter $endAfter
} until ($report.endPulseVerified -or $main.HasExited -or $until.Elapsed.TotalSeconds -ge 4)
$helper = @(Get-Process -Name 'TypeEase.Agent' -ErrorAction SilentlyContinue)
$helperVerified = $helper.Count -eq 1 -and $helper[0].Path -eq (Join-Path $candidate 'resources\native\TypeEase.Agent.exe')
$report | Add-Member -NotePropertyName 'candidateHelperRunning' -NotePropertyValue ([bool]$helperVerified)
$report | Add-Member -NotePropertyName 'candidateStage' -NotePropertyValue $manifest.stage
$report | Add-Member -NotePropertyName 'candidateHelperDllSha256' -NotePropertyValue $manifest.sha256.'resources/native/TypeEase.Agent.dll'
$report | Add-Member -NotePropertyName 'candidateAsarSha256' -NotePropertyValue $manifest.sha256.'resources/app.asar'
$report | ConvertTo-Json -Depth 5
