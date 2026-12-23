param([long]$handle,[int]$x,[int]$y,[int]$owner)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ClickProbe {
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h,int index);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h,ref long xy);
 [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(long xy);
 [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h,int type);
 [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
}
"@
[void][ClickProbe]::SetThreadDpiAwarenessContext([intptr](-4))
$h=[intptr]$handle
[uint32]$process=0
[void][ClickProbe]::GetWindowThreadProcessId($h,[ref]$process)
if ($process -ne $owner -or $owner -le 0) {throw 'Unexpected process'}
[long]$point=([long]$y -shl 32) -bor $x
if (![ClickProbe]::ClientToScreen($h,[ref]$point)) {throw 'No window'}
$screen=[intptr](($point -band 65535) -bor (($point -shr 16) -band 4294901760L))

$target=[ClickProbe]::GetAncestor([ClickProbe]::WindowFromPoint($point),2)
$hit=[ClickProbe]::SendMessage($h,132,[intptr]0,$screen)
$style=[ClickProbe]::GetWindowLong($h,-20)
Write-Output "style=$($style.ToString('X')) hit=$hit ownerHit=$($target -eq $h)"
if ($target -ne $h -or $hit.ToInt32() -ne 1) {throw 'No client hit'}
$before=[ClickProbe]::GetForegroundWindow()
$activate=[ClickProbe]::SendMessage($h,33,$h,[intptr]0x02010001)
Write-Output "activation=$activate"
if ($activate.ToInt32() -eq 4) { Write-Output "unchanged=$($before -eq [ClickProbe]::GetForegroundWindow())"; exit 0 }
if ($activate.ToInt32() -ne 3) {throw 'Activation unsafe'}
$client=[intptr](($y -shl 16) -bor $x)
[void][ClickProbe]::SendMessage($h,512,[intptr]0,$client)
[void][ClickProbe]::SendMessage($h,513,[intptr]1,$client)
[void][ClickProbe]::SendMessage($h,514,[intptr]0,$client)
Write-Output "unchanged=$($before -eq [ClickProbe]::GetForegroundWindow())"
