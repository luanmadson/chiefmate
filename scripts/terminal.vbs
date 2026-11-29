' The owner's free Claude Code on Chiefmate itself (node src\cli.mjs terminal, src/terminal.mjs), from the desktop
' shortcut "Chiefmate terminal" (scripts/install.ps1): it opens in a window of its own even when Chiefmate's app or
' server is stopped or stuck. This script opens no window itself: the command opens Claude Code's, and a failure
' comes as a Windows notification.
Option Explicit
Dim fso, shell
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
shell.Run "node src\cli.mjs terminal --from shortcut", 0, False
