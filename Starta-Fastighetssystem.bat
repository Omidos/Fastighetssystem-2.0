@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul 2>&1
rem Starta-Fastighetssystem.bat - den enda startfilen för Windows.
rem Utan flagga väljs läge automatiskt efter filerna bredvid startfilen:
rem team, SQLite, OneDrive, lokal källkod eller fristående release.
rem Se --help för alla lägen. Linux-motsvarigheten heter
rem Starta-Fastighetssystem.sh och har samma flaggor.
set "ROOT=%~dp0"
set "SELF=%~f0"
if not defined HOST set "HOST=127.0.0.1"
set "MODE=%~1"
set "SECOND=%~2"
if /i "%MODE%"=="--help" goto help
if /i "%MODE%"=="-h" goto help
if /i "%MODE%"=="--hjalp" goto help
set "EXPLICIT="
if /i "%MODE%"=="--team" set "EXPLICIT=team"
if /i "%MODE%"=="--skapa-team" set "EXPLICIT=skapa"
if /i "%MODE%"=="--sqlite" set "EXPLICIT=sqlite"
if /i "%MODE%"=="--onedrive" set "EXPLICIT=onedrive"
if /i "%MODE%"=="--install" set "EXPLICIT=install"
if /i "%MODE%"=="--genvag" set "EXPLICIT=genvag"
if /i "%MODE%"=="--release" set "EXPLICIT=release"
if /i "%MODE%"=="--lokal-overgang" set "EXPLICIT=lokal"
if /i "%MODE%"=="--watch" goto run_watch
if /i "%MODE%"=="--autostart" goto run_autostart
if defined EXPLICIT goto collect
rem ---- Automatiskt läge efter filerna bredvid startfilen ----
set "REST=%*"
set "BASE=%ROOT%"
if exist "%ROOT%team.cjs" if exist "%ROOT%runtime\node.exe" goto run_team
if exist "%ROOT%team.cjs" if exist "%ROOT%runtime\node\node.exe" goto run_team
if exist "%ROOT%fastighet-start.cjs" goto run_sqlite
if exist "%ROOT%fastighet-onedrive-install.cjs" goto run_onedrive
if exist "%ROOT%fastighet-local.cjs" goto run_local
rem Fristående startfil utan programfiler bredvid: hämta verifierad release.
set "FASTIGHET_LAUNCH_MODE=%MODE%"
goto run_release

:collect
rem Samla argumenten efter lägesflaggan, var och en citerad.
set "REST="
shift
:collectloop
if "%~1"=="" goto mode_%EXPLICIT%
set "REST=%REST% "%~1""
shift
goto collectloop

rem ---- Explicita lägen: bredvid startfilen eller i distribution\-mappen ----
:mode_team
set "BASE=%ROOT%"
if not exist "%ROOT%team.cjs" if exist "%ROOT%distribution\team\team.cjs" set "BASE=%ROOT%distribution\team\"
goto run_team
:mode_skapa
set "BASE=%ROOT%"
if not exist "%ROOT%app\teamSeed.bundle.cjs" if exist "%ROOT%distribution\team\app\teamSeed.bundle.cjs" set "BASE=%ROOT%distribution\team\"
if not exist "%BASE%app\teamSeed.bundle.cjs" if exist "%ROOT%distribution\team\team.cjs" set "BASE=%ROOT%distribution\team\"
goto run_skapa
:mode_sqlite
set "BASE=%ROOT%"
if not exist "%ROOT%fastighet-start.cjs" if exist "%ROOT%distribution\sqlite\fastighet-start.cjs" set "BASE=%ROOT%distribution\sqlite\"
goto run_sqlite
:mode_onedrive
set "BASE=%ROOT%"
if not exist "%ROOT%fastighet-onedrive-install.cjs" if exist "%ROOT%distribution\onedrive\fastighet-onedrive-install.cjs" set "BASE=%ROOT%distribution\onedrive\"
goto run_onedrive
:mode_install
set "BASE=%ROOT%"
if not exist "%ROOT%fastighet-onedrive-install.cjs" if exist "%ROOT%distribution\onedrive\fastighet-onedrive-install.cjs" set "BASE=%ROOT%distribution\onedrive\"
goto run_install
:mode_genvag
set "BASE=%ROOT%"
if not exist "%ROOT%fastighet-onedrive-install.cjs" if exist "%ROOT%distribution\onedrive\fastighet-onedrive-install.cjs" set "BASE=%ROOT%distribution\onedrive\"
goto run_genvag
:mode_lokal
set "BASE=%ROOT%"
if not exist "%ROOT%lokal-overgang.cjs" if exist "%ROOT%distribution\onedrive\lokal-overgang.cjs" set "BASE=%ROOT%distribution\onedrive\"
goto run_lokal
:mode_release
set "FASTIGHET_LAUNCH_MODE=%SECOND%"
goto run_release


rem ---- Självläkning (watchdog) + autostart ----
:run_watch
call :findnode
if not defined NODE_EXE goto missingnode
if exist "%ROOT%fastighet-start.cjs" (
  "%NODE_EXE%" "%ROOT%fastighet-start.cjs" --watch
  exit /b %ERRORLEVEL%
)
if exist "%ROOT%scripts\watchdog.mjs" if exist "%ROOT%fastighet-local.cjs" (
  "%NODE_EXE%" "%ROOT%scripts\watchdog.mjs" --port 3086 --open -- "%NODE_EXE%" "%ROOT%fastighet-local.cjs"
  exit /b %ERRORLEVEL%
)
echo Fastighetssystem: hittade ingen server att övervaka bredvid startfilen.
pause
exit /b 2

:run_autostart
rem Skapa genväg i Windows Autostart-mapp som kör watchdog vid inloggning.
powershell.exe -NoProfile -NonInteractive -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Startup'),'Fastighetssystem.lnk')); $s.TargetPath='%SELF%'; $s.Arguments='--watch'; $s.WorkingDirectory='%ROOT%'; $s.Description='Fastighetssystem - startar sjalvt och lagar sig sjalvt vid fel'; $s.Save()"
if errorlevel 1 (
  echo Kunde inte skapa autostart. Skapa en genvag till den har filen med --watch i Autostart-mappen manuellt.
  pause
  exit /b 1
)
echo Autostart skapad. Systemet startar sjalvt vid inloggning och startar om sig sjalvt vid fel.
echo Kollegorna behover sedan bara oppna favoriten i webblasaren.
pause
exit /b 0

rem ---- Team ----
:run_team
if not exist "%BASE%team.cjs" goto missing_team
call :findnode
if not defined NODE_EXE goto missingnode_team
cd /d "%BASE%" || exit /b 1
"%NODE_EXE%" "%BASE%team.cjs" %REST%
set "EXITCODE=%ERRORLEVEL%"
if not "%EXITCODE%"=="0" pause
exit /b %EXITCODE%
:missing_team
echo Programfilen team.cjs saknas. Kontrollera att hela teampaketet är nedladdat och tillgängligt offline.
pause
exit /b 1
:missingnode_team
echo Kontrollera att hela FASTIGHETSSYSTEM-Team finns i OneDrive och är tillgänglig offline.
echo Node.js saknas. Installera Node.js 22.12 eller senare från https://nodejs.org
pause
exit /b 1

rem ---- Skapa team (endast teamägaren, en gång) ----
:run_skapa
if not exist "%BASE%app\teamSeed.bundle.cjs" goto missing_skapa
call :findnode
if not defined NODE_EXE goto missingnode_team
cd /d "%BASE%" || exit /b 1
"%NODE_EXE%" "%BASE%app\teamSeed.bundle.cjs" %REST%
set "EXITCODE=%ERRORLEVEL%"
if not "%EXITCODE%"=="0" pause
exit /b %EXITCODE%
:missing_skapa
echo Programfilen app\teamSeed.bundle.cjs saknas. Kontrollera att hela teampaketet är nedladdat och tillgängligt offline.
pause
exit /b 1

rem ---- Portabel SQLite-start ----
:run_sqlite
if not exist "%BASE%fastighet-start.cjs" goto missing_sqlite
call :findnode
if not defined NODE_EXE goto missingnode_sqlite
"%NODE_EXE%" "%BASE%fastighet-start.cjs" %REST%
set "EXITCODE=%ERRORLEVEL%"
if not "%EXITCODE%"=="0" pause
exit /b %EXITCODE%
:missing_sqlite
echo Fastighetssystem: fastighet-start.cjs saknas bredvid Starta-Fastighetssystem.bat. Använd det kompletta startpaketet.
pause
exit /b 2
:missingnode_sqlite
echo Fastighetssystem: Portabel Node 24 saknas i data\runtime\node.exe och ingen Node hittades i PATH.
echo Använd det kompletta startpaketet eller installera Node.js 24 från https://nodejs.org
pause
exit /b 2

rem ---- Lokal källkod ----
:run_local
if not exist "%BASE%fastighet-local.cjs" goto missingfiles
call :findnode
if not defined NODE_EXE goto missingnode
rem Servern lyssnar bara på den egna datorn (127.0.0.1) via fastighet-local.cjs.
"%NODE_EXE%" "%BASE%fastighet-local.cjs" %REST%
set "EXITCODE=%ERRORLEVEL%"
if "%EXITCODE%"=="0" exit /b 0
echo.
echo Starten avbröts. Läs felmeddelandet ovan och README.md.
echo Tips: första gången behöver projektet förberedas med:
echo   Starta-Fastighetssystem.bat --prepare
pause
exit /b %EXITCODE%
:missingfiles
echo Lägg alla filer från startpaketet i samma projektmapp som fastighet-local.cjs.
pause
exit /b 2

rem ---- OneDrive-start (installerar automatiskt vid behov) ----
:run_onedrive
if not exist "%BASE%fastighet-onedrive-install.cjs" goto missing_onedrive
if exist "%BASE%runtime\win-x64\node.exe" goto onedrive_node_ok
echo Fastighetssystem: Portabel Node.js saknas — kör automatisk lokal installation...
goto run_install
:onedrive_node_ok
if exist "%BASE%app\server.bundle.cjs" goto onedrive_app_ok
echo Fastighetssystem: Programfiler saknas — kör automatisk lokal installation...
goto run_install
:onedrive_app_ok
"%BASE%runtime\win-x64\node.exe" "%BASE%fastighet-onedrive-install.cjs" start %REST%
set "EXITCODE=%ERRORLEVEL%"
if "%EXITCODE%"=="0" exit /b 0
echo.
echo Fastighetssystem kunde inte starta (kod %EXITCODE%).
pause
exit /b %EXITCODE%
:missing_onedrive
echo Fastighetssystem: fastighet-onedrive-install.cjs saknas. Använd det kompletta startpaketet eller kör i repomappen.
pause
exit /b 2

rem ---- OneDrive-installation: portabel Node 24 (SHA-256) + install --start ----
:run_install
if not exist "%BASE%fastighet-onedrive-install.cjs" goto missing_onedrive
set "NODE_EXE=%NODE_DIR%\node.exe"

echo ============================================================
echo  Fastighetssystem - One-Click OneDrive-installation
echo  (100%% lokalt, inga admin-rättigheter kravs)
echo ============================================================
echo.

if exist "%NODE_EXE%" goto :run_installer

echo [1/3] Portabel Node.js 24 LTS saknas i runtime\win-x64\.
echo       Hämtar och installerar portabel Node.js lokalt (utan admin)...
if not exist "%NODE_DIR%" mkdir "%NODE_DIR%"

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$ProgressPreference = 'SilentlyContinue';" ^
  "$nodeDir = '%NODE_DIR%';" ^
  "$index = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json';" ^
  "$release = $index | Where-Object { $_.version -like 'v24.*' -and $_.files -contains 'win-x64-zip' } | Select-Object -First 1;" ^
  "if (-not $release) { throw 'Kunde inte hitta Node.js 24 LTS win-x64.' }" ^
  "$ver = $release.version;" ^
  "$zipName = \"node-$ver-win-x64.zip\";" ^
  "$zipUrl = \"https://nodejs.org/dist/$ver/$zipName\";" ^
  "$sumUrl = \"https://nodejs.org/dist/$ver/SHASUMS256.txt\";" ^
  "$tmp = Join-Path $env:TEMP (\"fastighet-node-\" + [guid]::NewGuid().ToString('N'));" ^
  "New-Item -ItemType Directory -Path $tmp -Force | Out-Null;" ^
  "try {" ^
  "  $zipPath = Join-Path $tmp $zipName;" ^
  "  Write-Host \"      Laddar ner $zipName...\";" ^
  "  Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -UseBasicParsing;" ^
  "  $sums = (Invoke-WebRequest -Uri $sumUrl -UseBasicParsing).Content -split \"`n\";" ^
  "  $expectedLine = $sums | Where-Object { $_ -match (\"\\s\" + [regex]::Escape($zipName) + \"$\") } | Select-Object -First 1;" ^
  "  if (-not $expectedLine) { throw 'SHA-256 saknas för Node-paketet.' }" ^
  "  $expected = ($expectedLine.Trim() -split '\\s+')[0].ToLower();" ^
  "  $actual = (Get-FileHash -Path $zipPath -Algorithm SHA256).Hash.ToLower();" ^
  "  if ($actual -ne $expected) { throw 'SHA-256-kontroll for Node.js misslyckades.' }" ^
  "  Write-Host '      Packar upp node.exe (SHA-256 verifierad)...';" ^
  "  Expand-Archive -Path $zipPath -DestinationPath $tmp -Force;" ^
  "  $inner = Join-Path $tmp (\"node-$ver-win-x64\");" ^
  "  Copy-Item (Join-Path $inner 'node.exe') (Join-Path $nodeDir 'node.exe') -Force;" ^
  "  if (Test-Path (Join-Path $inner 'LICENSE')) { Copy-Item (Join-Path $inner 'LICENSE') (Join-Path $nodeDir 'NODE-LICENSE') -Force }" ^
  "} finally { Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue }"

if errorlevel 1 (
  echo.
  echo FEL: Kunde inte hämta portabel Node.js 24 LTS. Kontrollera nätverksåtkomst till nodejs.org.
  pause
  exit /b 1
)

:run_installer
echo [2/3] Stoppar eventuell aktiv Fastighetssystem, installerar/uppdaterar app...
"%NODE_EXE%" "%BASE%fastighet-onedrive-install.cjs" install --start %REST%
set "EXITCODE=%ERRORLEVEL%"

if not "%EXITCODE%"=="0" (
  echo.
  echo FEL: Installationen avbröts med kod %EXITCODE%.
  pause
  exit /b %EXITCODE%
)

echo.
echo [3/3] Klart! Alla kollegor behöver nu bara dubbelklicka på Starta-Fastighetssystem.bat.
timeout /t 4 >nul 2>&1
exit /b 0

rem ---- Skrivbordsgenväg till OneDrive-starten ----
:run_genvag
if not exist "%BASE%fastighet-onedrive-install.cjs" goto missing_onedrive
set "TARGET=%SELF%"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$desktop = [Environment]::GetFolderPath('Desktop');" ^
  "$lnkPath = Join-Path $desktop 'Fastighetssystem.lnk';" ^
  "$ws = New-Object -ComObject WScript.Shell;" ^
  "$sc = $ws.CreateShortcut($lnkPath);" ^
  "$sc.TargetPath = '%TARGET%';" ^
  "$sc.Arguments = '--onedrive';" ^
  "$sc.WorkingDirectory = '%ROOT%';" ^
  "$sc.Description = 'Starta Fastighetssystem lokalt från OneDrive (utan installation)';" ^
  "$sc.Save();" ^
  "Write-Host ('Skapade skrivbordsgenväg: ' + $lnkPath);"
if errorlevel 1 goto genvag_failed
echo.
echo Klart! Nu har du en genväg på Skrivbordet som startar Fastighetssystem direkt från OneDrive.
timeout /t 3 >nul 2>&1
exit /b 0
:genvag_failed
echo Kunde inte skapa skrivbordsgenväg. Du kan alltid dubbelklicka direkt på Starta-Fastighetssystem.bat.
pause
exit /b 1

rem ---- Engångsövergång från äldre Windows-installation (1432) ----
:run_lokal
if not exist "%BASE%lokal-overgang.cjs" goto missing_lokal
set "NODE_EXE="
if exist "%BASE%data\runtime\node.exe" set "NODE_EXE=%BASE%data\runtime\node.exe"
if not defined NODE_EXE for %%I in (node.exe) do set "NODE_EXE=%%~$PATH:I"
if not defined NODE_EXE goto missingnode
set "NODE_OPTIONS="
set "NODE_PATH="
cd /d "%BASE%" || exit /b 1
"%NODE_EXE%" "%BASE%lokal-overgang.cjs" %REST%
set "EXITCODE=%ERRORLEVEL%"
if not "%EXITCODE%"=="0" pause
exit /b %EXITCODE%
:missing_lokal
echo Hjälpfilen lokal-overgang.cjs saknas. Lägg den bredvid Starta-Fastighetssystem.bat i den gamla startmappen.
pause
exit /b 2

rem ---- Fristående release-nedladdare (inbäddad PowerShell nedan) ----
:run_release
set "FASTIGHET_ENTRY=%SELF%"
if not defined FASTIGHET_LAUNCH_MODE set "FASTIGHET_LAUNCH_MODE="
powershell.exe -NoLogo -NoProfile -STA -Command "$ErrorActionPreference='Stop'; $p=$env:FASTIGHET_ENTRY; $t=[IO.File]::ReadAllText($p); $m=':FASTIGHET_'+'POWERSHELL'; $i=$t.IndexOf($m,[StringComparison]::Ordinal); if ($i -lt 0) {exit 1}; & ([ScriptBlock]::Create($t.Substring($i+$m.Length))); exit $LASTEXITCODE"
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" pause
exit /b %RC%

:missingnode
echo Node.js saknas. Installera Node.js 22.12 eller senare från https://nodejs.org
echo eller använd det kompletta startpaketet med portabel Node bredvid startfilen
echo (runtime\node\node.exe, data\runtime\node.exe, runtime\win-x64\node.exe
echo eller runtime\node.exe). Se README.md för mer information.
pause
exit /b 2

rem ---- Hjälp ----
:help
echo Fastighetssystem - en startfil för Windows: Starta-Fastighetssystem.bat
echo.
echo Användning:
echo   Starta-Fastighetssystem.bat [flaggor]
echo       Startar automatiskt rätt läge efter filerna bredvid startfilen:
echo       team, SQLite, OneDrive eller lokal källkod. Fristående utan
echo       programfiler bredvid hämtas en verifierad release. I källkoden
echo       förbereds projektet första gången med --prepare.
echo   Starta-Fastighetssystem.bat --team [flaggor]
echo       Teamstart via team.cjs, till exempel --stop eller --check.
echo   Starta-Fastighetssystem.bat --skapa-team
echo       Skapa nytt team. Endast teamägaren, en enda gång.
echo   Starta-Fastighetssystem.bat --sqlite [flaggor]
echo       Portabel SQLite-start, till exempel --check, --login eller --stop.
echo   Starta-Fastighetssystem.bat --onedrive [flaggor]
echo       Start från OneDrive-mappen. Installerar automatiskt vid behov.
echo   Starta-Fastighetssystem.bat --install
echo       Hämta portabel Node 24 vid behov, installera och starta OneDrive-läget.
echo   Starta-Fastighetssystem.bat --genvag
echo       Skapa skrivbordsgenväg till OneDrive-starten.
echo   Starta-Fastighetssystem.bat --release [--check eller --choose-json eller --stop]
echo       Fristående release-nedladdare för JSON-databas.
echo   Starta-Fastighetssystem.bat --lokal-overgang
echo       Engångsövergång från äldre Windows-installation (1432).
echo   Starta-Fastighetssystem.bat --help
echo       Visa denna hjälp.
echo.
echo Servern lyssnar som standard bara på den egna datorn (127.0.0.1).
exit /b 0

rem ---- Node-uppslagning i alla tidigare platser, annars PATH ----
:findnode
set "NODE_EXE="
if exist "%BASE%runtime\node\node.exe" set "NODE_EXE=%BASE%runtime\node\node.exe"
if not defined NODE_EXE if exist "%BASE%data\runtime\node.exe" set "NODE_EXE=%BASE%data\runtime\node.exe"
if not defined NODE_EXE if exist "%BASE%runtime\win-x64\node.exe" set "NODE_EXE=%BASE%runtime\win-x64\node.exe"
if not defined NODE_EXE if exist "%BASE%runtime\node.exe" set "NODE_EXE=%BASE%runtime\node.exe"
if not defined NODE_EXE if exist "%ROOT%runtime\node\node.exe" set "NODE_EXE=%ROOT%runtime\node\node.exe"
if not defined NODE_EXE if exist "%ROOT%data\runtime\node.exe" set "NODE_EXE=%ROOT%data\runtime\node.exe"
if not defined NODE_EXE if exist "%ROOT%runtime\win-x64\node.exe" set "NODE_EXE=%ROOT%runtime\win-x64\node.exe"
if not defined NODE_EXE if exist "%ROOT%runtime\node.exe" set "NODE_EXE=%ROOT%runtime\node.exe"
if not defined NODE_EXE for %%I in (node.exe) do set "NODE_EXE=%%~$PATH:I"
exit /b 0
:FASTIGHET_POWERSHELL
$ErrorActionPreference='Stop'
$exitCode = 0
$stage = $null
$ownLock = $false
$lock = $null
function Is-Release([string]$p) {
    return (Test-Path -LiteralPath (Join-Path $p '.verified') -PathType Leaf) -and
      (Test-Path -LiteralPath (Join-Path $p 'runtime\node\node.exe') -PathType Leaf) -and
      (Test-Path -LiteralPath (Join-Path $p 'app\fastighet-local.cjs') -PathType Leaf) -and
      (Test-Path -LiteralPath (Join-Path $p 'app\dist\index.html') -PathType Leaf)
}
function Is-FastighetJson([string]$p) {
    & $node -e 'try{const x=JSON.parse(require(''fs'').readFileSync(process.argv[1],''utf8'').replace(/^\uFEFF/,''''));process.exit(Array.isArray(x?.data?.properties)?0:1)}catch{process.exit(1)}' $p
    return ($LASTEXITCODE -eq 0)
}
function Get-FastighetSystemTar {
    $dirs=@()
    if ([Environment]::SystemDirectory) { $dirs+=([Environment]::SystemDirectory) }
    $windowsFolder=[Environment]::GetFolderPath('Windows')
    if ($windowsFolder) { $dirs+=(Join-Path $windowsFolder 'Sysnative') }
    foreach ($dir in $dirs) {
        $exe=Join-Path $dir 'tar.exe'
        if (Test-Path -LiteralPath $exe -PathType Leaf) { return $exe }
    }
    return $null
}
function Expand-FastighetZip([string]$Archive,[string]$Destination) {
    $tar=Get-FastighetSystemTar
    if ($tar) {
        New-Item -ItemType Directory -Path $Destination | Out-Null
        Write-Host 'Packar upp med Windows tar ...'
        $prior=$ErrorActionPreference; $ErrorActionPreference='Continue'
        try { & $tar -xf $Archive -C $Destination; $unpackedOk=($LASTEXITCODE -eq 0) }
        finally { $ErrorActionPreference=$prior }
        if (-not $unpackedOk) { throw 'Windows kunde inte packa upp ZIP-paketet. Kontakta pilotansvarig.' }
    } else {
        Write-Host 'Packar upp med PowerShell. Forsta starten kan ta en stund ...'
        Expand-Archive -LiteralPath $Archive -DestinationPath $Destination
    }
}
function Save-LocalSetting([string]$p,[string]$value) {
    [IO.File]::WriteAllText($p,$value + [Environment]::NewLine,[Text.UTF8Encoding]::new($false))
}
try {
    $entry = $env:FASTIGHET_ENTRY
    $root = Split-Path -LiteralPath $entry
    $mode = [string]$env:FASTIGHET_LAUNCH_MODE
    if ($mode -notin @('','--check','--choose-json','--stop')) { throw 'Anvand Starta-Fastighetssystem.bat --release, --release --check, --release --choose-json eller --release --stop.' }
    $repo = 'Omidos/Fastighetssystem-2.0'
    $repoFile = Join-Path $root 'FASTIGHETSSYSTEM-repo.txt'
    if (Test-Path -LiteralPath $repoFile -PathType Leaf) { $repo=(Get-Content -LiteralPath $repoFile -Raw).Trim() }
    if ($repo -notmatch '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$') { throw 'Ogiltigt repo i FASTIGHETSSYSTEM-repo.txt.' }
    $hex = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()+'|'+$repo))).Replace('-','').Substring(0,24)
    $state = Join-Path $env:LOCALAPPDATA ("Fastighetssystem\"+$hex)
    $releases = Join-Path $state 'releases'
    New-Item -ItemType Directory -Force -Path $releases | Out-Null
    $lock = [Threading.Mutex]::new($false,"Local\FASTIGHETSSYSTEM-Pilot-$hex")
    try { $ownLock = $lock.WaitOne(0) } catch [Threading.AbandonedMutexException] { $ownLock=$true }
    if (-not $ownLock) { throw 'Fastighetssystem kors redan från den har mappen. Stang den korningen for att uppdatera.' }
    $runFile=Join-Path $state 'running.json'
    $runs=Join-Path $state 'runs'
    function Get-FastighetRunning {
        if (-not (Test-Path -LiteralPath $runFile -PathType Leaf)) { return $null }
        try {
            $r=Get-Content -LiteralPath $runFile -Raw | ConvertFrom-Json
            $id=[string]$r.runId
            if ($id -notmatch '^[a-f0-9]{32}$') { return $null }
            $exe=[string]$r.node
            if (-not $exe.StartsWith($releases+'\',[StringComparison]::OrdinalIgnoreCase)) { return $null }
            $p=Get-Process -Id ([int]$r.processId) -ErrorAction Stop
            if ($p.Path -ne $exe -or [string]$p.StartTime.ToUniversalTime().Ticks -ne [string]$r.started) { return $null }
            return @{ process=$p; control=(Join-Path $runs $id) }
        } catch { return $null }
    }
    $running=Get-FastighetRunning
    if ($mode -eq '--stop') {
        if ($running) {
            Save-LocalSetting (Join-Path $running.control 'stop') 'stop'
            if (-not $running.process.WaitForExit(20000)) { throw 'Fastighetssystem stanger fortfarande. Ingen process tvangsstoppades.' }
            Write-Host 'Fastighetssystem har stangts.'
        } else { Write-Host 'Ingen bakgrundsstart från den har mappen ar aktiv.' }
        exit 0
    }
    if ($running) {
        if ($mode -eq '--choose-json') { throw 'Stang Fastighetssystem med --release --stop innan du valjer en annan databas.' }
        if ($mode -eq '--check') { Write-Host 'Fastighetssystem ar redan startad från den har mappen.'; exit 0 }
        $ready=Join-Path $running.control 'ready'
        if (-not (Test-Path -LiteralPath $ready -PathType Leaf) -or
            (Get-Content -LiteralPath $ready -Raw).Trim() -ne [string]$running.process.Id) {
            throw 'Fastighetssystem startar redan. Vanta eller se startloggen.'
        }
        Start-Process 'http://127.0.0.1:3086/'
        exit 0
    }

    $cpu = if ($env:PROCESSOR_ARCHITEW6432) {$env:PROCESSOR_ARCHITEW6432} else {$env:PROCESSOR_ARCHITECTURE}
    $arch = switch ($cpu) { 'AMD64' {'x64'} 'ARM64' {'arm64'} default { throw 'Windows-arkitekturen stods inte.' } }
    $asset = "fastighet-windows-$arch.zip"
    $stamp = Join-Path $state 'current-tag'
    $conf = Join-Path $state 'json-path'
    $valid = '^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$'
    $saved = if(Test-Path -LiteralPath $stamp -PathType Leaf){(Get-Content -LiteralPath $stamp -Raw).Trim()}else{''}
    $localApp = $null
    if ($saved -match $valid) { $old=Join-Path $releases $saved; if (Is-Release $old) {$localApp=$old} }
    $gh = Join-Path $root 'runtime\github\gh.exe'
    $tools = Join-Path $state 'tools'
    $cachedGh = Join-Path $tools 'gh.exe'
    if (-not (Test-Path -LiteralPath $gh -PathType Leaf)) {
        $tool=Get-Command gh.exe -CommandType Application -ErrorAction SilentlyContinue
        $gh=if($tool){$tool.Source}elseif(Test-Path -LiteralPath $cachedGh -PathType Leaf){$cachedGh}else{$null}
    }
    $env:GH_PROMPT_DISABLED = '1'
    $env:GH_PAGER='cat'
    function Read-LatestTag([string]$Cli) {
        if (-not $Cli) { return '' }
        $prior=$ErrorActionPreference; $ErrorActionPreference='Continue'
        try {
            $response= & $Cli release view -R $repo --json tagName --jq .tagName 2>$null
            if ($LASTEXITCODE -eq 0) { return ("$response").Trim() }
            return ''
        } finally { $ErrorActionPreference=$prior }
    }
    function Read-LatestTagPublic {
        # Publikt repo: senaste release utan anvandarnamn/losenord/token.
        try {
            $r = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/latest" -Headers @{'Accept'='application/vnd.github+json';'User-Agent'='Fastighetssystem-update'} -TimeoutSec 15
            if ($r.tag_name) { return ("$($r.tag_name)").Trim() }
        } catch { }
        return ''
    }
    $tag = Read-LatestTagPublic
    if ($tag -notmatch $valid) { $tag = Read-LatestTag $gh }
    if ($tag -notmatch $valid -and -not $localApp -and $mode -ne '--check') {
        if (-not $gh) {
            $v='2.107.0'
            if ($arch -eq 'x64') {
                $platform='amd64'
                $known='c3614688f33174151507c695fecdcf6cb66455106a6c6bcd765d6b1ef71c2135'
            } else {
                $platform='arm64'
                $known='1c5eb26bb083ac483871170dfeefb535803b69a327bbebee9b0baa0ca83b3a20'
            }
            $stage=Join-Path $state ('gh-stage-'+[Guid]::NewGuid().ToString('N'))
            New-Item -ItemType Directory -Path $stage | Out-Null
            $name="gh_${v}_windows_${platform}.zip"
            $download=Join-Path $stage $name
            Write-Host 'Hämtar officiell portabel GitHub CLI (ingen systeminstallation) ...'
            Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/cli/cli/releases/download/v$v/$name" -OutFile $download -TimeoutSec 120 -MaximumRedirection 5
            if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $known) {
                throw 'Kontrollsumman for GitHub CLI stammer inte. Filen kors inte.'
            }
            $unpacked=Join-Path $stage 'gh'
            Expand-FastighetZip $download $unpacked
            $bins=@(Get-ChildItem -LiteralPath $unpacked -File -Recurse -Filter 'gh.exe')
            if ($bins.Count -ne 1) { throw 'GitHub CLI-paketet ar ofullstandigt.' }
            New-Item -ItemType Directory -Force -Path $tools | Out-Null
            [IO.File]::Move($bins[0].FullName,$cachedGh)
            Remove-Item -LiteralPath $stage -Recurse -Force
            $stage=$null
            $gh=$cachedGh
            $tag=Read-LatestTag $gh
        }
        if ($tag -notmatch $valid) {
            $prior=$ErrorActionPreference; $ErrorActionPreference='Continue'
            try { & $gh auth status --hostname github.com *> $null; $hasAuth=($LASTEXITCODE -eq 0) }
            finally { $ErrorActionPreference=$prior }
            if (-not $hasAuth) {
                if ($env:GH_TOKEN -or $env:GITHUB_TOKEN) { throw 'GitHub-token från terminalen saknar atkomst. Forsok i en terminal utan den miljoinstallningen.' }
                Write-Host 'Ansluter till GitHub. Folj anvisningen i detta fonster och godkann i webblasaren.'
                $prior=$ErrorActionPreference; $ErrorActionPreference='Continue'
                try {
                    Remove-Item Env:\GH_PROMPT_DISABLED -ErrorAction SilentlyContinue
                    & $gh auth login --hostname github.com --web --git-protocol https --skip-ssh-key
                    $loggedIn=($LASTEXITCODE -eq 0)
                } finally {
                    $env:GH_PROMPT_DISABLED='1'
                    $ErrorActionPreference=$prior
                }
                if (-not $loggedIn) { throw 'GitHub-inloggningen blev inte klar.' }
                $tag=Read-LatestTag $gh
            }
        }
    }
    if ($tag -notmatch $valid) {
        if (-not $localApp) { throw 'Ingen Windows-release kunde lasas. Releasen ar publik (inget konto behovs) - kontrollera natet. Kor --release utan --check for forsta anslutningen.' }
        Write-Warning 'Uppdatering kunde inte kontrolleras. Startar den senast verifierade lokala versionen.'
    } elseif ($tag -ne $saved -or -not $localApp) {
        $dest = Join-Path $releases $tag
        if (-not (Is-Release $dest)) {
            $stage = Join-Path $state ('stage-'+[Guid]::NewGuid().ToString('N'))
            New-Item -ItemType Directory -Path $stage | Out-Null
            Write-Host "Hämtar $asset ($tag) ..."
            $downloaded=$false
            try {
                Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/$repo/releases/download/$tag/$asset" -OutFile (Join-Path $stage $asset) -TimeoutSec 480 -MaximumRedirection 5
                Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/$repo/releases/download/$tag/$asset.sha256" -OutFile (Join-Path $stage "$asset.sha256") -TimeoutSec 60 -MaximumRedirection 5
                $downloaded=$true
            } catch { $downloaded=$false }
            if (-not $downloaded -and $gh) {
                $prior=$ErrorActionPreference; $ErrorActionPreference='Continue'
                try { & $gh release download $tag -R $repo --pattern $asset --pattern "$asset.sha256" --dir $stage; $downloaded=($LASTEXITCODE -eq 0) }
                finally {$ErrorActionPreference=$prior}
            }
            $archive=Join-Path $stage $asset
            $hash=Join-Path $stage "$asset.sha256"
            if ($downloaded -and (Test-Path -LiteralPath $archive) -and (Test-Path -LiteralPath $hash)) {
                $expected=((Get-Content -LiteralPath $hash -Raw).Trim() -split '\s+')[0]
                if ($expected -notmatch '^[a-fA-F0-9]{64}$' -or (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) {
                    throw 'Kontrollsumman for den nya releasen stammer inte. Ingen app startas.'
                }
                $payload = Join-Path $stage 'payload'
                Expand-FastighetZip $archive $payload
                Save-LocalSetting (Join-Path $payload '.verified') $tag
                if (-not (Is-Release $payload)) { throw 'Releasen ar ofullstandig.' }
                [IO.Directory]::Move($payload,$dest)
            } else {
                if (-not $localApp) { throw "Forsta releasen kunde inte hamtas: $asset saknas eller gick inte att ladda ner fran https://github.com/$repo/releases (tag $tag). Kontrollera att releasen har $asset + $asset.sha256 under Assets." }
                Write-Warning 'Den nya releasen gick inte att hämta. Startar den senast verifierade versionen.'
            }
        }
        if (Is-Release $dest) {$localApp=$dest}
    }
    if (-not $localApp) { throw 'Ingen verifierad release.' }
    $node = Join-Path $localApp 'runtime\node\node.exe'
    $launcher = Join-Path $localApp 'app\fastighet-local.cjs'
    $env:PATH = (Split-Path -LiteralPath $node)+';'+$env:PATH
    $db = ''
    if ($mode -ne '--choose-json' -and (Test-Path -LiteralPath $conf -PathType Leaf)) {
        $db=[IO.File]::ReadAllText($conf,[Text.Encoding]::UTF8).TrimEnd([char[]]@([char]13,[char]10))
        if (-not (Test-Path -LiteralPath $db -PathType Leaf)) { throw 'Den sparade JSON-filen ar inte tillganglig. Synka mappen eller kor med --release --choose-json.' }
    }
    if (-not $db) {
        $candidates=@(Get-ChildItem -LiteralPath $root -File -Filter '*.json' | Where-Object { Is-FastighetJson $_.FullName })
        if ($mode -ne '--choose-json' -and $candidates.Count -eq 1) { $db=$candidates[0].FullName }
        else {
            Add-Type -AssemblyName System.Windows.Forms
            $dlg=New-Object Windows.Forms.OpenFileDialog
            try {
                $dlg.Title='Valj FASTIGHETSSYSTEM-pilotens JSON'
                $dlg.InitialDirectory=$root
                $dlg.Filter='JSON (*.json)|*.json'
                if ($dlg.ShowDialog() -eq 'OK') { $db=$dlg.FileName }
            } finally { $dlg.Dispose() }
        }
    }
    if (-not $db -or -not (Test-Path -LiteralPath $db -PathType Leaf) -or -not (Is-FastighetJson $db)) { throw 'Ingen giltig FASTIGHETSSYSTEM-JSON valdes.' }
    $db=(Get-Item -LiteralPath $db).FullName
    if($db.StartsWith($state+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Hall JSON-filen utanfor kodcachen.' }
    foreach($name in @('GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN')) { [Environment]::SetEnvironmentVariable($name,$null,'Process') }
    & $node $launcher --check --data-file $db --port 3086
    if ($LASTEXITCODE -ne 0) { throw 'Startkontrollen misslyckades. Ingen databas skrevs.' }
    Save-LocalSetting $stamp ([IO.Path]::GetFileName($localApp))
    if ($mode -ne '--check') {
        Save-LocalSetting $conf $db
        $backupDir=Join-Path (Split-Path -LiteralPath $db) 'Backup'
        New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
        $daily=Join-Path $backupDir ([IO.Path]::GetFileNameWithoutExtension($db)+'-start-'+(Get-Date -Format yyyy-MM-dd)+'.json')
        if (-not (Test-Path -LiteralPath $daily -PathType Leaf)) {
            $tmp=Join-Path $backupDir ('.fastighet-'+[Guid]::NewGuid().ToString('N'))
            try {
                [IO.File]::Copy($db,$tmp,$false)
                if ((Get-FileHash -LiteralPath $db).Hash -ne (Get-FileHash -LiteralPath $tmp).Hash) { throw 'Pilotfilen andrades under backup. Appen startades inte.' }
                try { [IO.File]::Move($tmp,$daily) } catch {
                   if(-not (Test-Path -LiteralPath $daily -PathType Leaf)){throw}
                }
            } finally { if (Test-Path -LiteralPath $tmp) {Remove-Item -LiteralPath $tmp -Force} }
        }
        try {
            $desk=[Environment]::GetFolderPath('DesktopDirectory')
            if ($desk -and (Test-Path -LiteralPath $desk -PathType Container)) {
                $wsh=New-Object -ComObject WScript.Shell
                $link=$wsh.CreateShortcut((Join-Path $desk 'Fastighetssystem.lnk'))
                $link.TargetPath=$entry
                $link.Arguments='--release'
                $link.WorkingDirectory=$root
                $link.Save()
            }
        } catch { Write-Warning 'Genvägen kunde inte skapas. Anvand startfilen direkt.' }
        if (-not (Select-String -LiteralPath $launcher -SimpleMatch 'FASTIGHET_WINDOWS_CONTROL_DIR' -Quiet)) {
            Write-Host 'Det sparade paketet ar aldre och kors i startfonstret.'
            & $node $launcher --data-file $db --port 3086
            $exitCode=$LASTEXITCODE
        } else {
            $runId=[Guid]::NewGuid().ToString('N')
            $control=Join-Path $runs $runId
            New-Item -ItemType Directory -Force -Path $control | Out-Null
            $log=Join-Path $control 'start.log'
            $errLog=Join-Path $control 'start-error.log'
            $prevControl=$env:FASTIGHET_WINDOWS_CONTROL_DIR
            $env:FASTIGHET_WINDOWS_CONTROL_DIR=$control
            try {
                $argsText='"{0}" --data-file "{1}" --port 3086 --no-browser' -f $launcher,$db
                $p=Start-Process -FilePath $node -ArgumentList $argsText -WorkingDirectory (Split-Path -LiteralPath $launcher) -WindowStyle Hidden -PassThru -RedirectStandardOutput $log -RedirectStandardError $errLog
            } finally { $env:FASTIGHET_WINDOWS_CONTROL_DIR=$prevControl }
            try {
                $stateJson=@{runId=$runId;processId=$p.Id;node=$node;started=[string]$p.StartTime.ToUniversalTime().Ticks} | ConvertTo-Json -Compress
                Save-LocalSetting $runFile $stateJson
            } catch {
                Save-LocalSetting (Join-Path $control 'stop') 'stop'
                throw "Kunde inte bekrafta bakgrundsstart. Se $errLog"
            }
            $ready=Join-Path $control 'ready'
            $started=$false
            for ($i=0; $i -lt 140; $i++) {
                if ($p.HasExited) { break }
                if ((Test-Path -LiteralPath $ready -PathType Leaf) -and (Get-Content -LiteralPath $ready -Raw).Trim() -eq [string]$p.Id) {
                    $started=$true; break
                }
                Start-Sleep -Milliseconds 250
            }
            if (-not $started) {
                if (-not $p.HasExited) { Save-LocalSetting (Join-Path $control 'stop') 'stop' }
                throw "Appen kunde inte bekrafta start. Se $errLog"
            }
            Start-Process 'http://127.0.0.1:3086/'
        }
    }
} catch {
    Write-Host ('Fastighetssystem: '+$_.Exception.Message) -ForegroundColor Red
    $exitCode=1
} finally {
    if($stage -and (Test-Path -LiteralPath $stage)){Remove-Item -LiteralPath $stage -Recurse -Force}
    if($ownLock){$lock.ReleaseMutex()}
    if($lock){$lock.Dispose()}
}
exit $exitCode
