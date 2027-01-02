' Runs the print server in the background, with no window.
' If the print server ever stops, it is started again after 3 seconds.
' Used by the "Print Server" shortcut in the Windows Startup folder.

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = folder

nodeExe = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeExe) Then nodeExe = "node"

Do
  exitCode = sh.Run("""" & nodeExe & """ """ & folder & "\print-server.js""", 0, True)
  ' 2 = another print server is already running
  If exitCode = 2 Then Exit Do
  WScript.Sleep 3000
Loop
