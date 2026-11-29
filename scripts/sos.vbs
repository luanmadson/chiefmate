' The owner's SOS: calls the watchdog's rescuer now (node src\cli.mjs sos, src/watch.mjs), apart from Chiefmate's process.
' With no argument (the desktop shortcut "Chiefmate SOS", scripts/install.ps1): in a window of its own, which shows
' what the rescuer found and did, even with Chiefmate stopped. With "app" or "telegram" (Chiefmate's server, for its
' SOS button and for "socorro"): with no window, and this script ends at once, so the rescue is no process of
' Chiefmate's and a restart of Chiefmate doesn't stop it.
Option Explicit
Dim fso, shell, from
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
If WScript.Arguments.Count > 0 Then
  from = LCase(WScript.Arguments(0))
  If from <> "telegram" Then from = "app"
  shell.Run "node src\cli.mjs sos --from " & from & " --claimed", 0, False
Else
  shell.Run "node src\cli.mjs sos --from shortcut --pause", 1, False
End If
