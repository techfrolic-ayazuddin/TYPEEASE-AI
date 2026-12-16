[CmdletBinding()]
param(
    [switch]$SelfTest,
    [ValidateSet('13b13', '13b14')][string]$CandidateStage = '13b13',
    [switch]$VerifyRelease,
    [ValidatePattern('^[a-f0-9]{32}$')][string]$TraceRun,
    [int]$TracePid, [int]$BeginAfter, [int]$EndAfter
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
# Read the writer's closed vocabulary without evaluating source or echoing unknown values.
$writer = Get-Content -Raw -LiteralPath (Join-Path $root 'src\main\voice\hold-diagnostics.ts')
function Get-TraceVocabulary([string]$Name) {
    $body = [regex]::Match($writer, "const $Name = [^\[]*\[([^\]]+)\]").Groups[1].Value
    if (-not $body) { throw 'Cannot verify diagnostic vocabulary.' }
    [regex]::Matches($body, '"([a-z0-9-]+)"') | ForEach-Object { $_.Groups[1].Value }
}
$steps = @(Get-TraceVocabulary 'steps')
$codes = @(Get-TraceVocabulary 'codes')
$phases = @(Get-TraceVocabulary 'phases')

function ConvertFrom-VoiceLine([string]$Line) {
    if ($Line.Length -le 1024 -and $Line -cmatch '^\{.*\}$') {
        try { return ($Line | ConvertFrom-Json -ErrorAction Stop) } catch {}
    }
    # Keep a bad row in place. Silently skipping a torn last append could imply no callback.
    [pscustomobject]@{ seq = -1 }
}

function Read-VoiceTrace([string]$TracePath) {
    if (-not (Test-Path -LiteralPath $TracePath)) { return }
    $raw = Get-Content -Raw -LiteralPath $TracePath -Encoding UTF8 -ErrorAction SilentlyContinue
    if (-not $raw -or -not $raw.EndsWith("`n")) { return }
    foreach ($line in ($raw.Substring(0,$raw.Length-1) -split '\r?\n')) {
        ConvertFrom-VoiceLine ($line.TrimEnd("`r"))
    }
}

function Test-VoiceSequence($Rows) {
    $last = -1
    $callbacks = 0
    $attempts = 0
    $seen = @{}
    $sessions = @{}
    foreach ($row in $Rows) {
        foreach ($key in 'seq','sinceReadyMs','callback','attempt','elapsedMs','nativeMs') {
            $v = $row.$key
            if ($null -ne $v -and (($v -isnot [int] -and $v -isnot [long]) -or $v -lt 0)) { return $false }
        }
        if ($null -eq $row.sinceReadyMs -or $row.sinceReadyMs -lt $last -or
            $row.step -isnot [string] -or $row.step -cnotin $steps -or
            ($null -ne $row.code -and ($row.code -isnot [string] -or $row.code -cnotin $codes)) -or
            ($null -ne $row.phase -and ($row.phase -isnot [string] -or $row.phase -cnotin $phases)) -or
            ($row.step -ceq 'diagnostic-ready' -and $row.seq -ne 1)) { return $false }
        $last = $row.sinceReadyMs
        $id = [string]$row.callback
        if ($row.step -ceq 'shortcut-callback') {
            $callbacks++
            if ($row.callback -ne $callbacks) { return $false }
            $seen[$id] = @{ elapsed = 0 }
        }
        if ($id -and -not $seen.ContainsKey($id)) { return $false }
        if ($row.step -ceq 'activation-guard') {
            if (-not $id -or $seen[$id].guard -or -not $row.code) { return $false }
            $seen[$id].guard = $row.code
        }
        if ($row.step -ceq 'controller-arming') {
            $attempts++
            if (-not $id -or $seen[$id].guard -cne 'allowed' -or $seen[$id].attempt -or
                $row.attempt -ne $attempts) { return $false }
            $seen[$id].attempt = $attempts
        }
        if ($row.step -ceq 'session-created') {
            if (-not $id -or -not $row.attempt -or $seen[$id].session -or $row.session -isnot [string] -or
                $row.session -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' -or
                $sessions.ContainsKey($row.session)) { return $false }
            $sessions[$row.session] = $true
            $seen[$id].session = $row.session
        }
        if ($id) {
            $ctx = $seen[$id]
            if ($ctx.attempt -ne $row.attempt -or $ctx.session -cne $row.session -or
                ($ctx.attempt -and ($null -eq $row.elapsedMs -or $row.elapsedMs -lt $ctx.elapsed))) { return $false }
            if ($ctx.attempt) { $ctx.elapsed = $row.elapsedMs }
        } elseif ($null -ne $row.session -or $null -ne $row.attempt) { return $false }
    }
    return $true
}

function Get-VoiceCapture($Rows, [string]$Run, [int]$MainPid, [int]$BeginAfter, [int]$EndAfter) {
    $ready = $Rows | Select-Object -First 1
    $verified = $ready.step -ceq 'diagnostic-ready' -and $ready.run -is [string] -and $ready.run -ceq $Run -and
        ($ready.pid -is [int] -or $ready.pid -is [long])
    $verified = $verified -and $ready.pid -eq $MainPid -and $ready.packaged -is [bool] -and $ready.packaged -and
        $ready.fixture -is [bool] -and -not $ready.fixture -and $ready.electron -is [string] -and
        $ready.electron -match '^\d+\.\d+\.\d+\z' -and (Test-VoiceSequence $Rows)

    $contiguous = $true
    for ($i = 0; $i -lt $Rows.Count; $i++) {
        if ($Rows[$i].seq -ne ($i + 1)) { $contiguous = $false; break }
    }
    $runtime = $verified -and $contiguous -and @($Rows | Where-Object {
        $_.step -ceq 'runtime-ready' -and ($BeginAfter -eq 0 -or $_.seq -le $BeginAfter)
    }).Count -eq 1
    $end = $Rows | Where-Object { $_.step -ceq 'diagnostic-pulse' -and $_.seq -gt $EndAfter } | Select-Object -First 1
    $startup = @()
    $attempt = @()
    $callbacks = 0
    $result = 'missing-logging'
    if ($verified -and $contiguous) {
        if (-not $runtime) {
            $result = 'startup-incomplete'
        } elseif ($end -and $BeginAfter -ge 1 -and $EndAfter -ge $BeginAfter) {
            $window = @($Rows | Where-Object { $_.seq -gt $BeginAfter -and $_.seq -le $EndAfter })
            $observed = @($window | Where-Object step -CEQ 'shortcut-callback')
            $callbacks = $observed.Count
            $result = 'no-callback-observed'
            if ($callbacks -gt 0) {
                $result = 'callback-observed'
                $events = @($window | Where-Object callback -EQ $observed[0].callback)
                if ($events[1].step -cne 'activation-guard' -or
                    ($events[1].code -ceq 'allowed' -and $events[2].step -cnotin @('controller-arming','controller-rejected','activation-dispatch-failed'))) {
                    $result = 'callback-incomplete'
                }
                $attempt = @($events | Select-Object seq,sinceReadyMs,step,code,callback,attempt,phase,elapsedMs,nativeMs)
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
    $ready = [pscustomobject]@{ seq=1; sinceReadyMs=0; step='diagnostic-ready'; run=$run; pid=410; packaged=$true; fixture=$false; electron='45.6.1' }
    $runtime = [pscustomobject]@{ seq=2; sinceReadyMs=10; step='runtime-ready' }
    $pulse = [pscustomobject]@{ seq=3; sinceReadyMs=1000; step='diagnostic-pulse' }
    if ((Get-VoiceCapture @() $run 410 0 0).result -ne 'missing-logging') { throw 'Missing handshake was accepted.' }
    if ((Get-VoiceCapture @($ready) $run 410 0 0).result -ne 'startup-incomplete') { throw 'Incomplete startup was accepted.' }
    if ((Get-VoiceCapture @($ready,$runtime) $run 410 2 2).result -ne 'missing-logging') { throw 'Missing end pulse was accepted.' }
    if ((Get-VoiceCapture @($ready,$runtime,$pulse) $run 411 2 2).result -ne 'missing-logging') { throw 'Wrong process was accepted.' }
    if ((Get-VoiceCapture @($ready,$runtime,$pulse) $run 410 2 2).result -ne 'no-callback-observed') { throw 'No-callback case was misclassified.' }
    $callback = [pscustomobject]@{ seq=3; sinceReadyMs=20; step='shortcut-callback'; callback=1 }
    $guard = [pscustomobject]@{ seq=4; sinceReadyMs=21; step='activation-guard'; code='window-focused'; callback=1; ignored='private' }
    $second = [pscustomobject]@{ seq=5; sinceReadyMs=25; step='shortcut-callback'; callback=2 }
    $pulse.seq = 6
    $report = Get-VoiceCapture @($ready,$runtime,$callback,$guard,$second,$pulse) $run 410 2 5
    if ($report.result -ne 'callback-observed' -or $report.callbacksObserved -ne 2 -or
        $report.firstCallback.Count -ne 2 -or ($report | ConvertTo-Json -Depth 5) -match 'private') {
        throw 'First-callback isolation or output filtering failed.'
    }
    if ((Get-VoiceCapture @($ready,$runtime,$guard,$pulse) $run 410 2 4).result -ne 'missing-logging') { throw 'Sequence gap was accepted.' }
    $pulse.seq = 4
    if ((Get-VoiceCapture @($ready,$runtime,$callback,$pulse) $run 410 2 3).result -ne 'callback-incomplete') { throw 'Missing guard was accepted.' }
    foreach ($bad in '{"seq":3','{broken}', '{"seq":3,"step":"diagnostic-pulse","sinceReadyMs":9}', '{"seq":3,"step":"diagnostic-pulse","sinceReadyMs":20,"code":"private"}') {
        if ((Get-VoiceCapture @($ready,$runtime,(ConvertFrom-VoiceLine $bad),$pulse) $run 410 2 3).result -ne 'missing-logging') { throw 'Invalid row was accepted.' }
    }
    $guard.code = 'allowed'
    $session = [guid]::NewGuid().ToString()
    $arm = [pscustomobject]@{ seq=5; sinceReadyMs=22; step='controller-arming'; callback=1; attempt=1; elapsedMs=0 }
    $created = [pscustomobject]@{ seq=6; sinceReadyMs=23; step='session-created'; callback=1; attempt=1; elapsedMs=1; session=$session }
    $cancel = [pscustomobject]@{ seq=7; sinceReadyMs=44; step='native-cancelled'; code='focus-monitor-veto'; callback=1; attempt=1; elapsedMs=22; session=$session; nativeMs=13 }
    $pulse.seq = 8
    $rows = @($ready,$runtime,$callback,$guard,$arm,$created,$cancel,$pulse)
    $capture = Get-VoiceCapture $rows $run 410 2 7
    if ($capture.result -ne 'callback-observed' -or $capture.firstCallback[-1].code -ne 'focus-monitor-veto' -or
        $capture.firstCallback[-1].nativeMs -ne 13 -or ($capture | ConvertTo-Json -Depth 5) -match $session) { throw 'Native cancellation attribution failed.' }
    $cancel.session = [guid]::NewGuid().ToString()
    if ((Get-VoiceCapture $rows $run 410 2 7).result -ne 'missing-logging') { throw 'Stale session was accepted.' }
    $cancel.session = $session
    $cancel.elapsedMs = 0
    if ((Get-VoiceCapture $rows $run 410 2 7).result -ne 'missing-logging') { throw 'Elapsed clock reversed.' }
    $cancel.elapsedMs = 22
    $arm.attempt = 2
    if ((Get-VoiceCapture $rows $run 410 2 7).result -ne 'missing-logging') { throw 'Attempt gap was accepted.' }
    Write-Output '16 diagnostic collector checks passed.'
    return
}

# Read-only release verification and optional local replay. Never launch the release with owner settings.
if ($VerifyRelease -or $TraceRun -or $PSBoundParameters.ContainsKey('TracePid') -or
    $PSBoundParameters.ContainsKey('BeginAfter') -or $PSBoundParameters.ContainsKey('EndAfter')) {
    if (-not $VerifyRelease -or $PSBoundParameters.ContainsKey('CandidateStage')) { throw 'Use -VerifyRelease separately from candidate launch.' }
    $receipt = Join-Path $root 'docs\evidence\STAGE-13B.15\payload-files.json'
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $receipt).Hash -ne 'e5992bcbb877010d35630b97c0d8f179db0134373e6b9825c39cef9f3c1a7335') {
        throw 'The release payload receipt is missing or has changed.'
    }
    $hashes = Get-Content -Raw -LiteralPath $receipt | ConvertFrom-Json
    $build = Join-Path $root 'release\win-unpacked'
    $verifiedFiles = [ordered]@{}
    foreach ($file in 'TypeEase AI.exe','resources/app.asar','resources/native/TypeEase.Agent.exe','resources/native/TypeEase.Agent.dll') {
        $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $build $file)).Hash
        if ($digest -ne $hashes.$file) { throw "Release identity mismatch for $file." }
        $verifiedFiles[$file] = $digest
    }
    $review = [ordered]@{ release='13B.15'; launched=$false; sha256=$verifiedFiles }
    if ($TraceRun -or $TracePid -or $BeginAfter -or $EndAfter) {
        if (-not $TraceRun -or $TracePid -le 0 -or $BeginAfter -lt 1 -or $EndAfter -lt $BeginAfter) {
            throw 'For replay supply TraceRun, TracePid, BeginAfter and EndAfter from one observed window.'
        }
        $path = Join-Path ([IO.Path]::GetTempPath()) "typeease-voice-$TraceRun.jsonl"
        $review.replay = Get-VoiceCapture @(Read-VoiceTrace $path) $TraceRun $TracePid $BeginAfter $EndAfter
    }
    $review | ConvertTo-Json -Depth 6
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
