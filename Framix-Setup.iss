[Setup]
AppId={{8E7B4F21-9A3C-4D5E-B6F0-1234567890AF}
AppName=Framix
AppVersion=0.5.0
AppPublisher=Rafa
DefaultDirName={autopf}\Framix
DefaultGroupName=Framix
AllowNoIcons=yes
OutputDir=.
OutputBaseFilename=Framix-Setup
SetupIconFile=source\assets\logo.ico
UninstallDisplayIcon={app}\framix.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "aplikasi\framix.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "aplikasi\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "aplikasi\logo.png"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "aplikasi\OFL-font.txt"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "aplikasi\ffmpeg.exe"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "aplikasi\yt-dlp.exe"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist

[Icons]
Name: "{group}\Framix"; Filename: "{app}\framix.exe"
Name: "{group}\{cm:UninstallProgram,Framix}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Framix"; Filename: "{app}\framix.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\framix.exe"; Description: "{cm:LaunchProgram,Framix}"; Flags: nowait postinstall skipifsilent
