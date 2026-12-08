' Runs an AppLauncher script without a console window (fallback for Windows 10 before 2004).
'   wscript.exe applauncher.vbs          -> open AppLauncher (starts the server if needed)
'   wscript.exe applauncher.vbs server   -> start the server only
Dim sh, fso, dir, script
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
script = "open-launcher.ps1"
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "server" Then script = "server.ps1"
End If
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dir & "\" & script & """", 0, False
