Set WshShell = CreateObject("WScript.Shell")
' Get the path to the folder where this VBScript is located
strPath = Wscript.ScriptFullName
Set objFSO = CreateObject("Scripting.FileSystemObject")
Set objFile = objFSO.GetFile(strPath)
strFolder = objFSO.GetParentFolderName(objFile)

' Run the start_server.bat file completely hidden (0 means hidden window)
WshShell.Run chr(34) & strFolder & "\start_server.bat" & Chr(34), 0
Set WshShell = Nothing
