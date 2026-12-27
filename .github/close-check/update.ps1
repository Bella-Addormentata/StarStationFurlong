# Temporary: on this throwaway machine, cut off from the internet: v0.60.0 runs while the
# installer of v0.61.0 is started, silently or as a player does. What becomes of the node?
param([string]$How)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class U {
  delegate bool Proc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Proc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr w, Proc p, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SendMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  static string Text(IntPtr h) { var s = new StringBuilder(600); GetWindowTextW(h, s, 600); return s.ToString().Replace("\r", " ").Replace("\n", " "); }
  static string Class(IntPtr h) { var s = new StringBuilder(200); GetClassNameW(h, s, 200); return s.ToString(); }
  // The visible windows of a program: handle, title, and the texts and buttons in it.
  public static List<string[]> Dialogs(int pid) {
    var all = new List<string[]>();
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p == (uint)pid && IsWindowVisible(h)) {
        var parts = new List<string>();
        EnumChildWindows(h, (c, m) => { if (IsWindowVisible(c) && Text(c) != "") parts.Add(c + "|" + Class(c) + "|" + Text(c)); return true; }, IntPtr.Zero);
        var row = new List<string> { h.ToString(), Text(h) }; row.AddRange(parts); all.Add(row.ToArray());
      }
      return true;
    }, IntPtr.Zero);
    return all;
  }
}
'@
function Say($t) { Write-Host ("[{0:HH:mm:ss.f}] {1}" -f (Get-Date), $t) }
$dir = 'C:\ssfgame'
$base = 'https://github.com/Bella-Addormentata/StarStationFurlong/releases/download'
Invoke-WebRequest "$base/v0.60.0/StarStationFurlong_0.60.0_x64-setup.exe" -OutFile C:\old.exe
Invoke-WebRequest "$base/v0.61.0/StarStationFurlong_0.61.0_x64-setup.exe" -OutFile C:\new.exe
Start-Process C:\old.exe -ArgumentList '/S', "/D=$dir" -Wait
foreach ($exe in 'ssf-node.exe', 'ssf-p2p-node.exe') {
  New-NetFirewallRule -DisplayName "cut $exe" -Direction Outbound -Program "$dir\$exe" -Action Block -Profile Any | Out-Null
}
Set-NetFirewallProfile -Profile Domain, Public, Private -Enabled True
$env:SSF_NO_DHT = '1'
function Files { foreach ($exe in 'ssf-node.exe', 'ssf-p2p-node.exe') { Say "   file $exe $((Get-FileHash "$dir\$exe").Hash.Substring(0, 12)) $((Get-Item "$dir\$exe").Length)" } }
function Running { foreach ($q in Get-Process ssf-node, ssf-p2p-node -ErrorAction SilentlyContinue) { Say "   runs $($q.Name) $($q.Id) since $($q.StartTime.ToString('HH:mm:ss'))" } }
Say 'v0.60.0 is installed'; Files
Start-Process "$dir\ssf-node.exe" | Out-Null
Start-Sleep 15; Running
if ($How -eq 'silently') {
  $s = Start-Process C:\new.exe -ArgumentList '/S', "/D=$dir" -PassThru
  if (-not $s.WaitForExit(60000)) { Say 'the installer has not ended after 60 s' } else { Say "the installer ended: $($s.ExitCode)" }
} else {
  $s = Start-Process C:\new.exe -ArgumentList '/P', "/D=$dir" -PassThru
  $t = Get-Date; $seen = @{}
  while (-not $s.HasExited -and ((Get-Date) - $t).TotalSeconds -lt 40) {
    foreach ($w in [U]::Dialogs($s.Id)) {
      $said = ($w | Select-Object -Skip 1) -join ' / '
      if (-not $seen[$said]) { $seen[$said] = 1; Say "   window: $($said.Substring(0, [math]::Min(700, $said.Length)))" }
    }
    Start-Sleep -Milliseconds 400
  }
  Say "the installer $(if ($s.HasExited) { "ended: $($s.ExitCode)" } else { 'still waits' })"
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $i = New-Object Drawing.Bitmap $b.Width, $b.Height
  [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
  $i.Save('C:\screen.png')
}
Say 'afterwards:'; Files; Running
