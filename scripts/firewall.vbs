' Ask for administrator rights and allow the given TCP port through Windows Firewall. Called by menu.mjs.
Dim port
port = CLng(WScript.Arguments(0))
CreateObject("Shell.Application").ShellExecute "netsh", "advfirewall firewall add rule name=""BigWalk " & port & """ dir=in action=allow protocol=TCP localport=" & port, "", "runas", 0
