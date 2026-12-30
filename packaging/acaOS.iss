; Compiled by packaging/build.py. Per-user install, no administrator rights.
[Setup]
AppId={{6E0B4C1D-52B7-4F0E-9C1A-ACA05F2B7D31}
AppName=acaOS
AppVersion={#Version}
AppPublisher=acaFly
AppCopyright=Copyright (c) 2026 acaFly. All rights reserved.
VersionInfoVersion={#Version}
DefaultDirName={localappdata}\acaOS-App
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
LicenseFile={#Out}\LICENSE.txt
SetupIconFile={#Out}\payload\desktop\src\fennec\brand-icon.ico
UninstallDisplayIcon={app}\desktop\src\fennec\brand-icon.ico
OutputDir={#Out}
OutputBaseFilename=acaOS-Setup
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[Files]
Source: "{#Out}\payload\*"; DestDir: "{app}"; Excludes: "\config\*,\context\*,\data\*,\memory\*,\acaBrain\*"; Flags: ignoreversion recursesubdirs createallsubdirs
; Core files kept inside the user's folders.
Source: "{#Out}\payload\config\prompts\*"; DestDir: "{app}\config\prompts"; Flags: ignoreversion
Source: "{#Out}\payload\context\os-voice.md"; DestDir: "{app}\context"; Flags: ignoreversion
Source: "{#Out}\payload\acaBrain\00-DOCTRINE.md"; DestDir: "{app}\acaBrain"; Flags: ignoreversion
; The user's own files: written once, never overwritten nor removed.
Source: "{#Out}\payload\config\*.yaml"; DestDir: "{app}\config"; Flags: onlyifdoesntexist uninsneveruninstall
Source: "{#Out}\payload\context\*"; DestDir: "{app}\context"; Excludes: "os-voice.md"; Flags: onlyifdoesntexist uninsneveruninstall
Source: "{#Out}\payload\data\*"; DestDir: "{app}\data"; Flags: onlyifdoesntexist uninsneveruninstall recursesubdirs createallsubdirs
Source: "{#Out}\payload\memory\*"; DestDir: "{app}\memory"; Flags: onlyifdoesntexist uninsneveruninstall recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\acaFly\acaOS"; Filename: "{app}\Lancer acaOS.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\desktop\src\fennec\brand-icon.ico"
Name: "{autodesktop}\acaOS (acaFly)"; Filename: "{app}\Lancer acaOS.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\desktop\src\fennec\brand-icon.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\Lancer acaOS.cmd"; Description: "{cm:LaunchProgram,acaOS}"; Flags: postinstall nowait skipifsilent shellexec

[UninstallDelete]
Type: filesandordirs; Name: "{app}\runtime"
Type: filesandordirs; Name: "{app}\.acaos"
