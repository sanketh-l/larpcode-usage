Option Explicit
' LarpCode Usage launcher (Windows Script Host, VBScript)
' Desktop shortcut target: wscript.exe "<root>\scripts\launch.vbs"
'
' 1. Preferred: Electron shell (node_modules\electron\dist\electron.exe "<root>").
'    The Electron main process starts and stops its own API server.
' 2. Fallback: Microsoft Edge in app mode pointing at http://127.0.0.1:4319.
'    If nothing answers on that port yet, the API server is started hidden with
'    output appended to %LOCALAPPDATA%\LarpCodeUsage\server.log. An already
'    running server (for example started by "npm start") is reused as-is.

Const APP_PORT = 4319
Const APP_URL = "http://127.0.0.1:4319"
Const MSG_ERROR = 16
Const MSG_INFO = 48
Const WAIT_LIMIT_SECONDS = 25

Dim fso, shell, scriptDir, root, electronExe
Dim edgeX86, edgeX64, edgeExe, dataDir, logPath, edgeProfile
Dim nodeCmd, serverCmd, ready, edgeCmd, startedAt, elapsed

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

' Resolve the project root: parent of the folder that holds this script.
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
root = fso.GetParentFolderName(scriptDir)

' --- 1. Preferred path: Electron shell -------------------------------------
electronExe = root & "\node_modules\electron\dist\electron.exe"
If fso.FileExists(electronExe) Then
    shell.CurrentDirectory = root
    shell.Run """" & electronExe & """ """ & root & """", 1, False
    WScript.Quit 0
End If

' --- 2. Fallback: Microsoft Edge app mode + hidden local server ------------
edgeX86 = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
edgeX64 = "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
edgeExe = ""
If fso.FileExists(edgeX86) Then
    edgeExe = edgeX86
ElseIf fso.FileExists(edgeX64) Then
    edgeExe = edgeX64
End If

If edgeExe = "" Then
    MsgBox "LarpCode Usage could not start." & vbCrLf & vbCrLf & _
        "The Electron runtime is missing from node_modules and Microsoft Edge was not found " & _
        "in its usual location. Run ""npm install"" in:" & vbCrLf & root & vbCrLf & _
        "or install Microsoft Edge, then try again.", MSG_ERROR, "LarpCode Usage"
    WScript.Quit 1
End If

dataDir = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\LarpCodeUsage"
logPath = dataDir & "\server.log"
edgeProfile = dataDir & "\edge-profile"

' Start the API server only when nothing is answering on 127.0.0.1:4319 yet.
If Not ServerReady() Then
    nodeCmd = FindNodeCommand()
    If nodeCmd = "" Then
        MsgBox "LarpCode Usage could not start its local server." & vbCrLf & vbCrLf & _
            "The Electron runtime is missing from node_modules and Node.js was not found. " & _
            "Run ""npm install"" in:" & vbCrLf & root & vbCrLf & _
            "or install Node.js 24+, then try again.", MSG_ERROR, "LarpCode Usage"
        WScript.Quit 1
    End If

    EnsureFolder dataDir

    ' Hidden server process; stdout/stderr append to the log under LOCALAPPDATA.
    serverCmd = "cmd /c set PORT=" & APP_PORT & "&& cd /d """ & root & """ && " & nodeCmd & _
        " src\server\server.js >> """ & logPath & """ 2>&1"
    shell.Run serverCmd, 0, False
End If

' Wait up to ~25 seconds for /api/status to answer 200. A failed probe takes
' about 2 s (one connect timeout), so this is roughly 10-12 attempts; a probe
' against a live server answers in well under 0.1 s.
ready = False
startedAt = Timer
Do
    If ServerReady() Then
        ready = True
        Exit Do
    End If
    elapsed = Timer - startedAt
    If elapsed < 0 Then elapsed = elapsed + 86400
    If elapsed >= WAIT_LIMIT_SECONDS Then Exit Do
    WScript.Sleep 250
Loop

If Not ready Then
    MsgBox "LarpCode Usage's local server did not respond at " & APP_URL & "." & vbCrLf & vbCrLf & _
        "The server may have failed to start. Check the log:" & vbCrLf & logPath & vbCrLf & vbCrLf & _
        "For a visible error, run ""npm start"" from a terminal in:" & vbCrLf & root, _
        MSG_ERROR, "LarpCode Usage"
    WScript.Quit 1
End If

EnsureFolder dataDir
EnsureFolder edgeProfile

edgeCmd = """" & edgeExe & """ --app=" & APP_URL & " --window-size=1480,960 --user-data-dir=""" & edgeProfile & """"
shell.Run edgeCmd, 1, False
WScript.Quit 0

' --- Helpers ----------------------------------------------------------------

Sub EnsureFolder(folderPath)
    On Error Resume Next
    If Not fso.FolderExists(folderPath) Then fso.CreateFolder folderPath
    Err.Clear
    On Error GoTo 0
End Sub

Function HasNodeOnPath()
    Dim rc
    rc = 1
    On Error Resume Next
    rc = shell.Run("cmd /c where node >nul 2>&1", 0, True)
    If Err.Number <> 0 Then rc = 1
    Err.Clear
    On Error GoTo 0
    HasNodeOnPath = (rc = 0)
End Function

Function FindNodeCommand()
    Dim pf
    FindNodeCommand = ""
    If HasNodeOnPath() Then
        FindNodeCommand = "node"
        Exit Function
    End If
    On Error Resume Next
    pf = shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs\node.exe"
    If Err.Number = 0 Then
        If fso.FileExists(pf) Then FindNodeCommand = """" & pf & """"
    End If
    Err.Clear
    On Error GoTo 0
End Function

' True when GET http://127.0.0.1:4319/api/status answers HTTP 200. Never throws.
' Only the first HTTP object that can be created is used (WinHttp normally),
' so an unreachable server costs one connect attempt instead of one per ProgID.
Function ServerReady()
    Dim progIds, progId, http, ok
    ServerReady = False
    ok = False
    progIds = Array("WinHttp.WinHttpRequest.5.1", "MSXML2.ServerXMLHTTP.6.0", "MSXML2.XMLHTTP")
    On Error Resume Next
    For Each progId In progIds
        Set http = Nothing
        Err.Clear
        Set http = CreateObject(progId)
        If Err.Number = 0 Then
            If progId <> "MSXML2.XMLHTTP" Then http.SetTimeouts 500, 500, 1500, 1500
            Err.Clear
            http.Open "GET", APP_URL & "/api/status", False
            If Err.Number = 0 Then
                http.Send
                If Err.Number = 0 Then
                    If http.Status = 200 Then ok = True
                End If
            End If
            Exit For
        End If
    Next
    ServerReady = ok
    Err.Clear
    On Error GoTo 0
End Function
