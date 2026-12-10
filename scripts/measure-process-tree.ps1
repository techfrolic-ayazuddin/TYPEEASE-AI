param(
  [Parameter(Mandatory=$true)][string]$PidFile,
  [int]$DurationSeconds = 28800,
  [int]$IntervalSeconds = 10,
  [Parameter(Mandatory=$true)][string]$OutputFile
)
# The isolated Electron QA harness refreshes this file with app.getAppMetrics PIDs
# plus its supervised native helper. Never samples arbitrary owner applications.
$ErrorActionPreference = 'Stop'
if ($DurationSeconds -lt 10 -or $IntervalSeconds -lt 1) { throw 'Invalid sample duration' }
$samples = [System.Collections.Generic.List[object]]::new()
$previousCpu = @{}
$elapsed = [Diagnostics.Stopwatch]::StartNew()
$previousTime = 0.0
do {
  $manifest = Get-Content -LiteralPath $PidFile -Raw | ConvertFrom-Json
  if (-not $manifest.isolated -or -not $manifest.profile) { throw 'Isolated QA PID manifest required' }
  if (@($manifest.pids).Count -lt 3) { throw 'Incomplete isolated process manifest' }
  $cpuDelta = 0.0; $working = 0L; $private = 0L; $processes = @()
  foreach ($samplePid in $manifest.pids) {
    $process = Get-Process -Id $samplePid -ErrorAction SilentlyContinue
    if (-not $process) { continue }
    $identity = "$($process.Id):$($process.StartTime.Ticks)"
    $electronMetric = @($manifest.metrics | Where-Object { $_.pid -eq $samplePid })
    $cpu = if ($electronMetric.Count -eq 1) { $electronMetric[0].cpuSeconds } else { $process.TotalProcessorTime.TotalSeconds }
    if ($null -eq $cpu) { throw "CPU counter unavailable for isolated PID $samplePid; cannot treat it as zero" }
    if ($previousCpu.ContainsKey($identity)) { $cpuDelta += [Math]::Max(0.0, [double]$cpu - [double]$previousCpu[$identity]) }
    $previousCpu[$identity] = $cpu
    $working += $process.WorkingSet64; $private += $process.PrivateMemorySize64
    $processes += @{ pid=$process.Id; name=$process.ProcessName; cpuSeconds=[double]$cpu; workingMiB=$process.WorkingSet64/1MB; privateMiB=$process.PrivateMemorySize64/1MB }
  }
  if ($processes.Count -ne @($manifest.pids).Count) { throw 'An isolated process exited during measurement; run is incomplete' }
  $at = $elapsed.Elapsed.TotalSeconds
  $normalized = if ($previousTime -gt 0) { 100*$cpuDelta/($at-$previousTime)/[Environment]::ProcessorCount } else { $null }
  $samples.Add(@{ elapsedSeconds=$at; normalizedCpuPercent=$normalized; workingMiB=$working/1MB; privateMiB=$private/1MB; processes=$processes })
  $previousTime = $at
  @{ durationSeconds=$at; logicalProcessors=[Environment]::ProcessorCount; cpuDefinition='sum process CPU seconds / wall seconds / logical processors * 100'; samples=$samples.ToArray() } | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $OutputFile -Encoding UTF8
  if ($at -ge $DurationSeconds) { break }
  Start-Sleep -Seconds $IntervalSeconds
} while ($true)
