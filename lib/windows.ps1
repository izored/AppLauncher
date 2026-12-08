# Finds the AppLauncher app window (a Chrome or Edge window titled "AppLauncher") and brings it back.
if (-not ('AppLauncherWindows' -as [type])) {
  Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class AppLauncherWindows {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  public static List<IntPtr> Find(string title, uint[] pids) {
    var found = new List<IntPtr>();
    var set = new HashSet<uint>(pids);
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(256);
      GetWindowText(h, sb, 256);
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (sb.ToString() == title && set.Contains(pid)) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static void BringToFront(IntPtr h) { if (IsIconic(h)) ShowWindow(h, 9); SetForegroundWindow(h); }
}
'@
}

function Get-LauncherWindows {
  $pids = @(Get-Process -Name chrome, msedge -ErrorAction SilentlyContinue | ForEach-Object { [uint32]$_.Id })
  if (-not $pids.Count) { return @() }
  return @([AppLauncherWindows]::Find('AppLauncher', [uint32[]]$pids))
}
