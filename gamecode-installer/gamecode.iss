; GameCode installer (Inno Setup 6) → Output\GameCode-Setup.exe (+ unins000.exe for uninstall)
;
; What it does
;   1. Asks for the OpenCode Console / Zen API key and checks it online (401 = rejected). It can be left empty:
;      GameCode then installs with only the default Build and Plan agents.
;   2. Installs gamecode.exe, the encrypted prompt vault (prompts.enc) and the bundled skills, and adds them to the user PATH.
;   3. Installs Python 3.12 if no Python >= 3.11 is present, then pip-installs graphifyy and mcp-server-fetch.
;   4. Runs `gamecode activate` (once per install), which checks that the key unlocks GameCode, stores it
;      (machine-bound, encrypted) and starts the 2-day license.
; Steps 3–4 run from [Code] so their exit codes are checked and failures are reported, never silently ignored.
; Uninstall removes the program, PATH entry, license, key, activation marker, logs, GameCode data folders, the pip
; packages, and Python itself if GameCode installed it, so a fresh reinstall works.

#define AppName "GameCode"
#define AppVersion "1.0.0"
#define PythonInstaller "python-3.12.10-amd64.exe"

[Setup]
AppId={{6B7C2E14-9A3D-4F51-8E2B-1C0D5A7F9E31}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=GameCode
AppComments=Locked-down C++/C# game-development coding assistant
DefaultDirName={localappdata}\Programs\GameCode
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=Output
OutputBaseFilename=GameCode-Setup
Compression=lzma2/ultra64
SolidCompression=yes
ChangesEnvironment=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayName={#AppName}
UninstallDisplayIcon={app}\gamecode.exe
; No automatic setup log: the API key must never be written to disk in plain text.
SetupLogging=no

[Files]
Source: "payload\gamecode.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "payload\prompts.enc"; DestDir: "{app}"; Flags: ignoreversion
Source: "payload\skills\*"; DestDir: "{app}\skills"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "payload\README.txt"; DestDir: "{app}"; Flags: ignoreversion isreadme
Source: "redist\{#PythonInstaller}"; DestDir: "{app}\redist"; Flags: ignoreversion; Check: PythonMissing

[Registry]
Root: HKCU; Subkey: "Environment"; ValueType: expandsz; ValueName: "Path"; ValueData: "{olddata};{app}"; Check: NeedsAddPath(ExpandConstant('{app}'))
Root: HKCU; Subkey: "Software\GameCode"; ValueType: string; ValueName: "InstallDir"; ValueData: "{app}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\GameCode"; ValueType: dword; ValueName: "PythonInstalledByGameCode"; ValueData: "1"; Check: PythonMissing

[Run]
Filename: "{cmd}"; Parameters: "/k ""cd /d %USERPROFILE% && ""{app}\gamecode.exe"" license && echo. && echo Type  gamecode  to start."""; Description: "Open a terminal with GameCode"; Flags: postinstall nowait skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /T /IM gamecode.exe"; Flags: runhidden waituntilterminated; RunOnceId: "KillGameCode"
Filename: "{code:PythonExe}"; Parameters: "-m pip uninstall -y graphifyy mcp-server-fetch"; Flags: runhidden waituntilterminated; RunOnceId: "PipUninstall"

[UninstallDelete]
Type: filesandordirs; Name: "{userappdata}\GameCode"
Type: filesandordirs; Name: "{localappdata}\GameCode"
Type: filesandordirs; Name: "{%USERPROFILE}\.config\gamecode"
Type: filesandordirs; Name: "{%USERPROFILE}\.local\share\gamecode"
Type: filesandordirs; Name: "{%USERPROFILE}\.local\state\gamecode"
Type: filesandordirs; Name: "{%USERPROFILE}\.cache\gamecode"
Type: filesandordirs; Name: "{%TEMP}\gamecode"
Type: filesandordirs; Name: "{app}"

[Code]
var
  KeyPage: TInputQueryWizardPage;
  PythonWasMissing: Boolean;
  FoundPython: String;
  PythonUninstaller: String;

function TryPython(Root: Integer; Version: String; var Exe: String): Boolean;
var
  Dir: String;
begin
  Result := False;
  if RegQueryStringValue(Root, 'Software\Python\PythonCore\' + Version + '\InstallPath', 'ExecutablePath', Exe) and FileExists(Exe) then
    Result := True
  else if RegQueryStringValue(Root, 'Software\Python\PythonCore\' + Version + '\InstallPath', '', Dir) and FileExists(AddBackslash(Dir) + 'python.exe') then
  begin
    Exe := AddBackslash(Dir) + 'python.exe';
    Result := True;
  end;
end;

function FindPython(var Exe: String): Boolean;
var
  Versions: TArrayOfString;
  I: Integer;
begin
  SetArrayLength(Versions, 4);
  Versions[0] := '3.14'; Versions[1] := '3.13'; Versions[2] := '3.12'; Versions[3] := '3.11';
  Result := False;
  for I := 0 to 3 do
  begin
    if TryPython(HKCU, Versions[I], Exe) or TryPython(HKLM64, Versions[I], Exe) or TryPython(HKLM32, Versions[I], Exe) then
    begin
      Result := True;
      Exit;
    end;
  end;
end;

function InitializeSetup(): Boolean;
begin
  PythonWasMissing := not FindPython(FoundPython);
  Result := True;
end;

function PythonMissing(): Boolean;
begin
  Result := PythonWasMissing;
end;

function PythonExe(Param: String): String;
begin
  if FindPython(FoundPython) then
    Result := FoundPython
  else
    Result := ExpandConstant('{localappdata}\Programs\Python\Python312\python.exe');
end;

function NeedsAddPath(Dir: String): Boolean;
var
  Path: String;
begin
  if not RegQueryStringValue(HKCU, 'Environment', 'Path', Path) then
    Result := True
  else
    Result := Pos(';' + Uppercase(Dir) + ';', ';' + Uppercase(Path) + ';') = 0;
end;

procedure InitializeWizard();
begin
  KeyPage := CreateInputQueryPage(wpSelectDir,
    'GameCode API key',
    'Enter the API key of the GameCode workspace in OpenCode Console.',
    'GameCode unlocks its custom agents, encrypted prompts, skills and tools only with the GameCode workspace API key ' +
    '(it starts with oc_sk_). The key is checked online and stored encrypted on this PC.' + #13#10#13#10 +
    'Leave it empty to install without the custom work: only the default Build and Plan agents will be available.');
  KeyPage.Add('API key:', True);
  // Silent installs pass the key as /KEY=oc_sk_...
  KeyPage.Values[0] := ExpandConstant('{param:KEY|}');
end;

// 1 = accepted, 0 = rejected by OpenCode Zen, -1 = network error
function ValidateKey(Key: String): Integer;
var
  Http: Variant;
begin
  try
    Http := CreateOleObject('WinHttp.WinHttpRequest.5.1');
    Http.Open('GET', 'https://opencode.ai/zen/v1/models', False);
    Http.SetRequestHeader('Authorization', 'Bearer ' + Key);
    Http.Send('');
    if (Http.Status = 401) or (Http.Status = 403) then
      Result := 0
    else
      Result := 1;
  except
    Result := -1;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Key: String;
  Verdict: Integer;
begin
  Result := True;
  if CurPageID <> KeyPage.ID then Exit;
  Key := Trim(KeyPage.Values[0]);
  if Key = '' then
  begin
    Result := SuppressibleMsgBox('No API key entered.' + #13#10#13#10 +
      'GameCode will be installed with only the default Build and Plan agents. Continue?', mbConfirmation, MB_YESNO, IDYES) = IDYES;
    Exit;
  end;
  if (Copy(Key, 1, 6) <> 'oc_sk_') or (Length(Key) < 26) then
  begin
    SuppressibleMsgBox('That does not look like an OpenCode API key (it should start with oc_sk_).', mbError, MB_OK, IDOK);
    Result := False;
    Exit;
  end;
  Verdict := ValidateKey(Key);
  if Verdict = 0 then
  begin
    SuppressibleMsgBox('OpenCode Zen rejected this API key. Please check it in the OpenCode Console.', mbError, MB_OK, IDOK);
    Result := False;
  end
  else if Verdict < 0 then
  begin
    SuppressibleMsgBox('Could not reach OpenCode Zen to verify the key. Check your internet connection and try again.', mbError, MB_OK, IDOK);
    Result := False;
  end;
end;

procedure SetStatus(Text: String);
begin
  WizardForm.StatusLabel.Caption := Text;
  WizardForm.Refresh;
end;

function RunHidden(Exe, Params: String): Integer;
begin
  if not Exec(Exe, Params, '', SW_HIDE, ewWaitUntilTerminated, Result) then
    Result := -1;
end;

// Python, pip and activation run here (not in [Run]) so their order is fixed and every exit code is checked.
procedure CurStepChanged(CurStep: TSetupStep);
var
  Key, Problems: String;
  Code: Integer;
begin
  if CurStep <> ssPostInstall then Exit;
  Problems := '';

  if PythonWasMissing then
  begin
    SetStatus('Installing Python 3.12 (required by graphifyy)...');
    Code := RunHidden(ExpandConstant('{app}\redist\{#PythonInstaller}'), '/quiet InstallAllUsers=0 PrependPath=1 Include_test=0 Include_launcher=0 Shortcuts=0');
    // A Python 3.12 that Windows still lists as installed but whose files were deleted makes the installer a no-op.
    // A repair restores the files.
    if not FindPython(FoundPython) then
    begin
      SetStatus('Repairing an incomplete Python 3.12 installation...');
      Code := RunHidden(ExpandConstant('{app}\redist\{#PythonInstaller}'), '/repair /quiet');
    end;
    if not FindPython(FoundPython) then
      Problems := Problems + '- Python 3.12 could not be installed (exit code ' + IntToStr(Code) + ').' + #13#10;
  end;

  SetStatus('Installing Python packages (graphifyy, mcp-server-fetch)...');
  Code := RunHidden(PythonExe(''), '-m pip install --disable-pip-version-check --upgrade graphifyy mcp-server-fetch');
  if Code <> 0 then Problems := Problems + '- pip could not install graphifyy / mcp-server-fetch (exit code ' + IntToStr(Code) + '). Code-graph and fetch tools will be unavailable.' + #13#10;
  // GameCode starts the fetch MCP server with exactly this Python (plain `python` on PATH may be another version).
  SaveStringToFile(ExpandConstant('{app}\python-path.txt'), PythonExe(''), False);

  SetStatus('Activating the GameCode license...');
  Key := Trim(KeyPage.Values[0]);
  if Key = '' then
    Code := RunHidden(ExpandConstant('{app}\gamecode.exe'), 'activate --no-key')
  else
  begin
    Code := RunHidden(ExpandConstant('{app}\gamecode.exe'), 'activate --key "' + Key + '"');
    if Code = 4 then
    begin
      // Valid OpenCode key, but not the GameCode workspace key: install in stock mode and say so.
      RunHidden(ExpandConstant('{app}\gamecode.exe'), 'activate --no-key');
      Problems := Problems + '- The API key is valid but is not the GameCode workspace key, so the custom agents stay locked (only Build and Plan). Use the key provided with GameCode.' + #13#10;
      Code := 0;
    end;
  end;
  if Code = 3 then Code := 0; // already activated (re-install over an existing install): keep the current license
  if Code <> 0 then Problems := Problems + '- GameCode could not be activated (exit code ' + IntToStr(Code) + ').' + #13#10;

  if Problems <> '' then
    SuppressibleMsgBox('GameCode was installed, but some steps need attention:' + #13#10#13#10 + Problems, mbInformation, MB_OK, IDOK);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  // An older GameCode background service would lock gamecode.exe during an upgrade.
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM gamecode.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;

procedure RemoveFromPath(Dir: String);
var
  Path: String;
  P: Integer;
begin
  if not RegQueryStringValue(HKCU, 'Environment', 'Path', Path) then Exit;
  P := Pos(';' + Uppercase(Dir), Uppercase(Path));
  if P > 0 then
  begin
    Delete(Path, P, Length(Dir) + 1);
    RegWriteExpandStringValue(HKCU, 'Environment', 'Path', Path);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Flag: Cardinal;
  Code: Integer;
begin
  if CurUninstallStep = usUninstall then
  begin
    RemoveFromPath(ExpandConstant('{app}'));
    // Python is removed only if GameCode installed it (never a Python the user already had). Its installer is copied
    // out of {app} now and run at the very end, after [UninstallRun] has pip-uninstalled the packages.
    PythonUninstaller := '';
    if RegQueryDWordValue(HKCU, 'Software\GameCode', 'PythonInstalledByGameCode', Flag) and (Flag = 1) then
    begin
      PythonUninstaller := AddBackslash(GetTempDir) + '{#PythonInstaller}';
      if not FileCopy(ExpandConstant('{app}\redist\{#PythonInstaller}'), PythonUninstaller, False) then
        PythonUninstaller := '';
    end;
  end;
  if (CurUninstallStep = usPostUninstall) and (PythonUninstaller <> '') then
  begin
    Exec(PythonUninstaller, '/uninstall /quiet', '', SW_HIDE, ewWaitUntilTerminated, Code);
    DeleteFile(PythonUninstaller);
    // Python's uninstaller leaves the packages pip added (graphifyy's dependencies) and its registry entry behind.
    DelTree(ExpandConstant('{localappdata}\Programs\Python\Python312'), True, True, True);
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Python\PythonCore\3.12');
  end;
end;
