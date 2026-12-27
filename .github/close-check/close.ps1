# Temporary: installs the released game on this throwaway machine, cuts it off from the
# internet, closes its window in several ways and says what is left running.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$dir = 'C:\ssfgame'
Add-Type -Namespace W -Name U -MemberDefinition @'
[DllImport("user32.dll", SetLastError=true)] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
'@
function Say($t) { Write-Host ("[{0:HH:mm:ss}] {1}" -f (Get-Date), $t) }
$tag = 'v0.61.0'
Invoke-WebRequest "https://github.com/Bella-Addormentata/StarStationFurlong/releases/download/$tag/StarStationFurlong_0.61.0_x64-setup.exe" -OutFile C:\setup.exe
Start-Process C:\setup.exe -ArgumentList '/S', "/D=$dir" -Wait
Say "installed: $((Get-ChildItem $dir -Filter *.exe).Name -join ', ')"
# No packet of this test leaves the machine: the game must not reach anybody's room.
foreach ($exe in Get-ChildItem $dir -Filter *.exe) {
  New-NetFirewallRule -DisplayName "cut $($exe.Name)" -Direction Outbound -Program $exe.FullName -Action Block -Profile Any | Out-Null
}
Set-NetFirewallProfile -Profile Domain, Public, Private -Enabled True
Say "firewall: $((Get-NetFirewallRule -DisplayName 'cut *' | Where-Object Enabled -eq True | Measure-Object).Count) rules cut the game off"
$env:SSF_NO_DHT = '1'

$app = (Get-ChildItem $dir -Filter *.exe | Where-Object { $_.Name -notmatch 'p2p|uninst' } | Select-Object -First 1).FullName
Say "app: $app"
function Left {
  Get-CimInstance Win32_Process -Filter "Name='ssf-node.exe' OR Name='ssf-p2p-node.exe' OR Name='msedgewebview2.exe'" |
    Group-Object Name | ForEach-Object { "$($_.Count)x $($_.Name)" }
}
function StartGame($seconds) {
  $p = Start-Process $app -PassThru
  $t = Get-Date
  while (((Get-Date) - $t).TotalSeconds -lt 60) { $p.Refresh(); if ($p.MainWindowHandle -ne 0) { break }; Start-Sleep -Milliseconds 300 }
  $http = 'no answer'
  while (((Get-Date) - $t).TotalSeconds -lt 60) {
    try { $http = (Invoke-WebRequest http://127.0.0.1:8080/api/fingerprint -TimeoutSec 3).StatusCode; break } catch { Start-Sleep -Milliseconds 500 }
  }
  Say "started, window $($p.MainWindowHandle) '$($p.MainWindowTitle)', node says $http; it runs for $seconds s"
  Start-Sleep $seconds
  return $p
}
function Watch($p, $h, $seconds, $what) {
  $t = Get-Date
  $gone = $null
  while (((Get-Date) - $t).TotalSeconds -lt $seconds) {
    if ($null -eq $gone -and -not [W.U]::IsWindow($h)) { $gone = ((Get-Date) - $t).TotalSeconds }
    if ($p.HasExited -and -not (Get-Process ssf-p2p-node -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 200
  }
  $dt = [math]::Round(((Get-Date) - $t).TotalSeconds, 1)
  Say "RESULT ${what}: after $dt s the window is $(if ($null -ne $gone) { 'gone since {0:n1} s' -f $gone } else { 'still there' }); app $(if ($p.HasExited) { "ended ($($p.ExitCode))" } else { 'STILL RUNS' }); left: $((Left) -join ', ')"
}
function Evidence($p) {
  $p.Refresh()
  Say "threads of the app: $($p.Threads.Count); first: $($p.Threads[0].ThreadState) $($p.Threads[0].WaitReason)"
  $cdb = 'C:\Program Files (x86)\Windows Kits\10\Debuggers\x64\cdb.exe'
  if (Test-Path $cdb) {
    Say 'stacks:'
    & $cdb -pv -p $p.Id -c '.symfix; .reload; ~0k 60; ~*k 14; q' 2>&1 | Select-Object -Last 420 | Out-Host
  } else { Say 'no cdb here' }
}
function Clean {
  Get-Process ssf-node, ssf-p2p-node -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep 3
}

Say '--- A: a normal window, WM_CLOSE'
$p = StartGame 45; $h = $p.MainWindowHandle
Say "posted: $([W.U]::PostMessage($h, 0x0010, 0, 0))"
Watch $p $h 40 'A'
if (-not $p.HasExited) { Evidence $p }
Clean

Say '--- B: minimized for 20 s, WM_CLOSE, then restored and SC_CLOSE'
$p = StartGame 45; $h = $p.MainWindowHandle
[W.U]::ShowWindowAsync($h, 6) | Out-Null; Start-Sleep 20
Say "minimized: $([W.U]::IsIconic($h)); posted: $([W.U]::PostMessage($h, 0x0010, 0, 0))"
Watch $p $h 45 'B1'
if (-not $p.HasExited) {
  if ([W.U]::IsWindow($h)) {
    [W.U]::ShowWindowAsync($h, 9) | Out-Null
    Say "restored; posted: $([W.U]::PostMessage($h, 0x0112, 0xF060, 0))"
    Watch $p $h 40 'B2'
  }
  if (-not $p.HasExited) { Evidence $p }
}
Clean

Say '--- C: a second normal close, this time after two minutes'
$p = StartGame 120; $h = $p.MainWindowHandle
Say "posted: $([W.U]::PostMessage($h, 0x0112, 0xF060, 0))"
Watch $p $h 40 'C'
if (-not $p.HasExited) { Evidence $p }
Clean
$rooms = Get-ChildItem "$env:LOCALAPPDATA\StarStationFurlong\rooms" -ErrorAction SilentlyContinue
Say "room files on this machine: $(($rooms | ForEach-Object { "$($_.Length) bytes" }) -join ', ')"
