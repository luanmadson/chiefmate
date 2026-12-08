' Opens Chiefmate in the default browser (an app window, with no browser bar, when it can), starting Chiefmate first if needed.
' Accepts "chiefmate:<section>", which comes from the Windows notifications: for example, chiefmate:operations.
Option Explicit
Dim fso, shell, folder, address, section, pattern, browser, name, i
section = ""

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
folder = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
address = "http://localhost:4747/"

If WScript.Arguments.Count > 0 Then
  section = LCase(WScript.Arguments(0))
  If Left(section, 10) = "chiefmate:" Then section = Mid(section, 11)
  section = Replace(section, "/", "")
  Set pattern = New RegExp
  pattern.Pattern = "^[a-z]{1,20}$"
  If pattern.Test(section) Then
    address = address & "#" & section
  Else
    section = ""
  End If
End If

Function IsRunning()
  Dim http, ok
  ok = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1000, 1000, 1000, 1000
  http.Open "GET", "http://localhost:4747/api/health", False
  http.Send
  If Err.Number = 0 Then ok = (http.Status = 200)
  On Error GoTo 0
  IsRunning = ok
End Function

' Chiefmate opens the window itself, with a code that lets the app act as the owner (src/owner.mjs).
' "wait": it opened one seconds ago (at its first start since Windows started, or a second click), so none more.
Function OpenedByChiefmate()
  Dim http, ok
  ok = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1000, 1000, 3000, 3000
  http.Open "POST", "http://localhost:4747/api/owner/window", False
  http.setRequestHeader "content-type", "application/json"
  http.setRequestHeader "x-chiefmate", "1"
  http.Send "{""section"":""" & section & """}"
  If Err.Number = 0 Then ok = (http.Status = 200 And (InStr(http.responseText, """opened"":true") > 0 Or InStr(http.responseText, """wait"":true") > 0))
  On Error GoTo 0
  OpenedByChiefmate = ok
End Function

If Not IsRunning() Then
  shell.Run "wscript.exe """ & folder & "\scripts\start-hidden.vbs""", 0, False
  For i = 1 To 40
    WScript.Sleep 500
    If IsRunning() Then Exit For
  Next
End If

If OpenedByChiefmate() Then WScript.Quit

' Chiefmate did not answer: the app opens in Windows' default browser (an app window in Chrome, Edge or Brave), never
' another browser installed beside it.
Function DefaultBrowser()
  Dim progId, command
  DefaultBrowser = ""
  On Error Resume Next
  progId = shell.RegRead("HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice\ProgId")
  If progId <> "" Then command = shell.RegRead("HKCR\" & progId & "\shell\open\command\")
  On Error GoTo 0
  If Left(command, 1) = """" And InStr(2, command, """") > 2 Then DefaultBrowser = Mid(command, 2, InStr(2, command, """") - 2)
End Function

browser = DefaultBrowser()
name = LCase(fso.GetFileName(browser))
If browser <> "" And (name = "chrome.exe" Or name = "msedge.exe" Or name = "brave.exe" Or name = "vivaldi.exe") And fso.FileExists(browser) Then
  shell.Run """" & browser & """ --app=" & address & " --window-size=1480,940", 1, False
Else
  shell.Run address, 1, False
End If
