# Temporary: cuts the game in $Dir off from the internet on this throwaway machine, asks it to
# close in three ways and says what is left running.
param([string]$Dir)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class U {
  delegate bool Proc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Proc p, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool PostThreadMessageW(uint t, uint m, IntPtr w, IntPtr l);
  public static uint ThreadOf(IntPtr h) { uint p; return GetWindowThreadProcessId(h, out p); }
  // Front to back, as EnumWindows gives them.
  public static string[] List(int pid) {
    var all = new List<string>();
    EnumWindows((h, l) => {
      uint p; uint t = GetWindowThreadProcessId(h, out p);
      if (p == (uint)pid) {
        var c = new StringBuilder(200); GetClassNameW(h, c, 200);
        var s = new StringBuilder(200); GetWindowTextW(h, s, 200);
        all.Add(String.Format("{0} thread {1} class '{2}' title '{3}' visible {4} minimized {5}", h, t, c, s, IsWindowVisible(h), IsIconic(h)));
      }
      return true;
    }, IntPtr.Zero);
    return all.ToArray();
  }
}
'@
function Say($t) { Write-Host ("[{0:HH:mm:ss.f}] {1}" -f (Get-Date), $t) }
# No packet of this test leaves the machine: the game must not reach anybody's room.
foreach ($exe in Get-ChildItem $Dir -Filter *.exe) {
  New-NetFirewallRule -DisplayName "cut $($exe.Name)" -Direction Outbound -Program $exe.FullName -Action Block -Profile Any | Out-Null
}
Set-NetFirewallProfile -Profile Domain, Public, Private -Enabled True
$env:SSF_NO_DHT = '1'
$app = "$Dir\ssf-node.exe"
Say "$((Get-NetFirewallRule -DisplayName 'cut *' | Where-Object Enabled -eq True | Measure-Object).Count) rules cut the game off"

function Left { (Get-CimInstance Win32_Process -Filter "Name='ssf-node.exe' OR Name='ssf-p2p-node.exe' OR Name='msedgewebview2.exe'" | Group-Object Name | ForEach-Object { "$($_.Count)x $($_.Name)" }) -join ', ' }
function Windows($p) { foreach ($w in [U]::List($p.Id)) { Say "   window $w" } }
function Watch($p, $h, $seconds, $what) {
  $t = Get-Date; $gone = $null
  while (((Get-Date) - $t).TotalSeconds -lt $seconds) {
    if ($null -eq $gone -and -not [U]::IsWindow($h)) { $gone = ((Get-Date) - $t).TotalSeconds }
    if ($p.HasExited -and -not (Get-Process ssf-p2p-node -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 100
  }
  $dt = [math]::Round(((Get-Date) - $t).TotalSeconds, 1)
  Say "RESULT ${what}: after $dt s the game's window is $(if ($null -ne $gone) { 'gone since {0:n1} s' -f $gone } else { 'still there' }); app $(if ($p.HasExited) { "ended ($($p.ExitCode))" } else { 'STILL RUNS' }); left: $(Left)"
}

foreach ($way in 'CloseMainWindow while minimized', 'the X', 'taskkill without /F') {
  Say "--- $way"
  $p = Start-Process $app -PassThru
  $t = Get-Date
  $h = [IntPtr]::Zero
  while (((Get-Date) - $t).TotalSeconds -lt 60 -and $h -eq [IntPtr]::Zero) {
    $line = [U]::List($p.Id) | Where-Object { $_ -match "title 'StarStation" } | Select-Object -First 1
    if ($line) { $h = [IntPtr][long]($line -split ' ')[0] } else { Start-Sleep -Milliseconds 300 }
  }
  Start-Sleep 20
  $http = try { (Invoke-WebRequest http://127.0.0.1:8080/api/fingerprint -TimeoutSec 3).StatusCode } catch { 'no answer' }
  Say "started, the game's window is $h, its node says $http; left: $(Left)"
  if ($way -eq 'the X') {
    Say "SC_CLOSE to the game's own window: $([U]::PostMessageW($h, 0x0112, 0xF060, 0))"
  } elseif ($way -match 'taskkill') {
    & taskkill /IM ssf-node.exe 2>&1 | ForEach-Object { Say "   $_" }
  } else {
    [U]::ShowWindowAsync($h, 6) | Out-Null; Start-Sleep 4; Windows $p
    $p.Refresh(); Say ".NET takes $($p.MainWindowHandle) for the main window; CloseMainWindow: $($p.CloseMainWindow())"
  }
  Watch $p $h 20 $way
  if (-not $p.HasExited) { Windows $p; Stop-Process -Id $p.Id -Force; Get-Process ssf-p2p-node -ErrorAction SilentlyContinue | Stop-Process -Force }
  Start-Sleep 3
}
$log = "$env:LOCALAPPDATA\StarStationFurlong\logs\game.log"
if (Test-Path $log) { Get-Content $log -Encoding utf8 | Select-String '🚪|🛑|🏠' | ForEach-Object { Say "log: $_" } }
