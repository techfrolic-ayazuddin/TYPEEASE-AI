# Encode genuine captured Electron frames; no UI drawing or synthetic screenshots.
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Drawing
$projectRoot = (Get-Location).Path
$evidence = Join-Path $projectRoot 'docs/evidence/STAGE-13B'
$media = Join-Path $projectRoot 'docs/media'
$capture = Get-Content -LiteralPath (Join-Path $evidence 'fresh-profile.json') -Raw | ConvertFrom-Json
$inventory = @()
foreach ($group in ($capture.captures | Group-Object group)) {
    $encoder = New-Object System.Windows.Media.Imaging.GifBitmapEncoder
    $index = 0
    foreach ($entry in $group.Group) {
        $source = Join-Path $evidence $entry.name
        $bitmap = New-Object System.Windows.Media.Imaging.BitmapImage
        $bitmap.BeginInit()
        $bitmap.CacheOption = [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad
        $bitmap.UriSource = New-Object System.Uri($source)
        $bitmap.EndInit()
        $bitmap.Freeze()
        $metadata = New-Object System.Windows.Media.Imaging.BitmapMetadata('gif')
        $metadata.SetQuery('/grctlext/Delay', [UInt16]300)
        $metadata.SetQuery('/grctlext/Disposal', [Byte]2)
        if ($index -eq 0) {
            $metadata.SetQuery('/appext/application', [System.Text.Encoding]::ASCII.GetBytes('NETSCAPE2.0'))
            $metadata.SetQuery('/appext/data', [Byte[]](3,1,0,0,0))
        }
        $frame = [System.Windows.Media.Imaging.BitmapFrame]::Create($bitmap, $null, $metadata, $null)
        $encoder.Frames.Add($frame)
        $index++
    }
    $filename = $group.Name + '.gif'
    $target = Join-Path $media $filename
    $stream = [System.IO.File]::Open($target, [System.IO.FileMode]::Create)
    try { $encoder.Save($stream) } finally { $stream.Dispose() }
    node scripts/stage13b-gif-timing.mjs $target
    if ($LASTEXITCODE -ne 0) { throw 'GIF timing failed' }
    Copy-Item -LiteralPath (Join-Path $evidence $group.Group[0].name) -Destination (Join-Path $media ($group.Name + '.png'))
    $check = [System.IO.File]::OpenRead($target)
    try {
        $decoder = New-Object System.Windows.Media.Imaging.GifBitmapDecoder($check, [System.Windows.Media.Imaging.BitmapCreateOptions]::PreservePixelFormat, [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad)
        $delays = @($decoder.Frames | ForEach-Object { [int]$_.Metadata.GetQuery('/grctlext/Delay') })
        if ($decoder.Frames.Count -ne $index -or ($delays | Where-Object { $_ -ne 300 })) { throw "GIF frame/delay mismatch: $($group.Name), expected $index, actual $($decoder.Frames.Count), delays $delays" }
        $status = if ($group.Group[0].mocked) { 'real packaged popup; mocked presentation states; no capture, AI request, Apply or clipboard operation' } else { 'real packaged settings UI; isolated synthetic preferences; no provider response or hardware recording' }
        $inventory += @{ id=$group.Name; gif=('docs/media/'+$filename); poster=('docs/media/'+$group.Name+'.png'); width=$bitmap.PixelWidth; height=$bitmap.PixelHeight; frames=$index; durationSeconds=($index*3); bytes=(Get-Item -LiteralPath $target).Length; video=$null; status=$status }
    } finally { $check.Dispose() }
}
$inventory | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence 'media-metadata.json') -Encoding UTF8
# Private contact sheet for visual review only.
$sheet = New-Object System.Drawing.Bitmap(880, ([int][Math]::Ceiling($capture.captures.Count/4)*170))
$graphics = [System.Drawing.Graphics]::FromImage($sheet)
$graphics.Clear([System.Drawing.Color]::White)
$font = New-Object System.Drawing.Font('Arial',9)
$i=0
foreach($entry in $capture.captures) {
    $img=[System.Drawing.Image]::FromFile((Join-Path $evidence $entry.name))
    $x=($i%4)*220; $y=[int][Math]::Floor($i/4)*170
    $graphics.DrawImage($img,$x,$y,220,152)
    $graphics.DrawString($entry.name,$font,[System.Drawing.Brushes]::Black,$x,$y+152)
    $img.Dispose();$i++
}
$sheet.Save((Join-Path $evidence 'contact-sheet.png'))
$graphics.Dispose();$sheet.Dispose();$font.Dispose()
$inventory | Select-Object id,frames,durationSeconds,bytes | Format-Table
