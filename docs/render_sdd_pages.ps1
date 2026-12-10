# Render every PDF page to PNG through the Windows PDF API for layout review.
# Run from repository root: powershell -ExecutionPolicy Bypass -File docs/render_sdd_pages.ps1
param(
  [string]$PdfPath = (Join-Path $PSScriptRoot 'TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf'),
  [string]$OutputDirectory = (Join-Path $PSScriptRoot '.pdf-page-review')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime

function Await-WinRt($operation, [Type]$resultType) {
  $method = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and $_.ReturnType.IsGenericType } |
    Select-Object -First 1
  $task = $method.MakeGenericMethod($resultType).Invoke($null, @($operation))
  $task.GetAwaiter().GetResult()
}

function Await-WinRtAction($operation) {
  $method = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq 'AsTask' -and !$_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 } |
    Select-Object -First 1
  $task = $method.Invoke($null, @($operation))
  $task.GetAwaiter().GetResult()
}

$resolvedPdf = (Resolve-Path -LiteralPath $PdfPath).Path
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$fileType = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$pdfType = [Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
$streamType = [Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$file = Await-WinRt ($fileType::GetFileFromPathAsync($resolvedPdf)) $fileType
$document = Await-WinRt ($pdfType::LoadFromFileAsync($file)) $pdfType
Write-Output "PAGES=$($document.PageCount)"
for ($i = 0; $i -lt $document.PageCount; $i++) {
  $page = $document.GetPage($i)
  $memory = New-Object $streamType
  Await-WinRtAction ($page.RenderToStreamAsync($memory))
  $memory.Seek(0)
  $netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($memory)
  $output = Join-Path $OutputDirectory ('page-{0:d2}.png' -f ($i+1))
  $fs = [System.IO.File]::OpenWrite($output)
  try { $netStream.CopyTo($fs) } finally { $fs.Dispose(); $netStream.Dispose(); $memory.Dispose(); $page.Dispose() }
  Write-Output ("PAGE={0} BYTES={1}" -f ($i+1), (Get-Item -LiteralPath $output).Length)
}
