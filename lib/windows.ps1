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

# Gives the app window and the shortcuts their own taskbar identity. Without it Windows groups the
# window with Chrome: the taskbar shows the page's small favicon, and pinning it pins Chrome.
#   window:   AppUserModel.ID plus relaunch command, name and icon, so a pin starts AppLauncher
#   shortcut: the same AppUserModel.ID, so the pinned shortcut and the window share one button
#   icon:     the big .ico sent to the window with WM_SETICON, sharp at any display scale
if (-not ('AppLauncherIdentity' -as [type])) {
  Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;

[StructLayout(LayoutKind.Sequential, Pack = 4)]
public struct ALPropKey { public Guid fmtid; public uint pid; public ALPropKey(Guid g, uint p) { fmtid = g; pid = p; } }

[StructLayout(LayoutKind.Sequential)]
public struct ALPropVariant { public ushort vt; ushort r1, r2, r3; public IntPtr p; public IntPtr p2; }

[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IALPropertyStore {
  void GetCount(out uint c);
  void GetAt(uint i, out ALPropKey k);
  void GetValue(ref ALPropKey k, out ALPropVariant v);
  void SetValue(ref ALPropKey k, ref ALPropVariant v);
  void Commit();
}

public static class AppLauncherIdentity {
  static readonly Guid Fmt = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IALPropertyStore store);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadImage(IntPtr inst, string name, uint type, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);

  static void Set(IALPropertyStore s, uint pid, string value) {
    var k = new ALPropKey(Fmt, pid);
    var v = new ALPropVariant { vt = 31, p = Marshal.StringToCoTaskMemUni(value) };   // VT_LPWSTR
    try { s.SetValue(ref k, ref v); } finally { Marshal.FreeCoTaskMem(v.p); }
  }

  public static void SetWindow(IntPtr h, string appId, string relaunch, string name, string icon) {
    var iid = typeof(IALPropertyStore).GUID;
    IALPropertyStore s;
    if (SHGetPropertyStoreForWindow(h, ref iid, out s) == 0 && s != null) {
      Set(s, 2, relaunch);   // RelaunchCommand
      Set(s, 4, name);       // RelaunchDisplayNameResource
      Set(s, 3, icon);       // RelaunchIconResource
      Set(s, 5, appId);      // ID, last, once the relaunch details are in place
      Marshal.ReleaseComObject(s);
    }
    SetIcon(h, icon);
  }

  // read one AppUserModel property back from a window (5 = ID), for checking
  public static string Get(IntPtr h, uint pid) {
    var iid = typeof(IALPropertyStore).GUID;
    IALPropertyStore s;
    if (SHGetPropertyStoreForWindow(h, ref iid, out s) != 0 || s == null) return null;
    var k = new ALPropKey(Fmt, pid);
    ALPropVariant v;
    s.GetValue(ref k, out v);
    Marshal.ReleaseComObject(s);
    return v.vt == 31 ? Marshal.PtrToStringUni(v.p) : null;
  }

  public static void SetIcon(IntPtr h, string icon) {
    string file = icon.Contains(",") ? icon.Substring(0, icon.LastIndexOf(',')) : icon;
    uint dpi = 96; try { dpi = GetDpiForWindow(h); } catch { }
    if (dpi == 0) dpi = 96;
    int big = (int)Math.Round(32 * dpi / 96.0), small = (int)Math.Round(16 * dpi / 96.0);
    IntPtr hb = LoadImage(IntPtr.Zero, file, 1, big, big, 0x10);     // IMAGE_ICON, LR_LOADFROMFILE
    IntPtr hs = LoadImage(IntPtr.Zero, file, 1, small, small, 0x10);
    if (hb != IntPtr.Zero) SendMessage(h, 0x80, (IntPtr)1, hb);       // WM_SETICON ICON_BIG
    if (hs != IntPtr.Zero) SendMessage(h, 0x80, IntPtr.Zero, hs);     // WM_SETICON ICON_SMALL
  }

  public static void SetShortcut(string lnk, string appId) {
    var link = (IPersistFile)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046")));
    link.Load(lnk, 2);   // STGM_READWRITE
    var s = (IALPropertyStore)link;
    Set(s, 5, appId);
    s.Commit();
    link.Save(lnk, true);
    Marshal.ReleaseComObject(link);
  }
}
'@
}

$LauncherAppId = 'AppLauncher.Launcher'

# Stamp every open AppLauncher window with its own identity and icon.
function Set-LauncherIdentity([string]$Root) {
  . (Join-Path $Root 'lib\shortcuts.ps1')
  $start = Get-HiddenStart $Root 'open-launcher.ps1'
  $relaunch = '"' + $start.Target + '" ' + $start.Arguments
  $ico = (Join-Path $Root 'www\brand\icon.ico') + ',0'
  foreach ($h in Get-LauncherWindows) {
    try { [AppLauncherIdentity]::SetWindow($h, $LauncherAppId, $relaunch, 'AppLauncher', $ico) } catch { }
  }
}

function Get-LauncherWindows {
  $pids = @(Get-Process -Name chrome, msedge -ErrorAction SilentlyContinue | ForEach-Object { [uint32]$_.Id })
  if (-not $pids.Count) { return @() }
  return @([AppLauncherWindows]::Find('AppLauncher', [uint32[]]$pids))
}
