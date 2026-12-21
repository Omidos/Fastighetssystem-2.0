#!/usr/bin/env bash
# Starta-Fastighetssystem.sh – den enda startfilen för Linux.
# Utan flagga väljs läge automatiskt efter filerna bredvid startfilen:
# team, SQLite, OneDrive, lokal källkod eller fristående release.
# Se --help för alla lägen. Windows-motsvarigheten heter
# Starta-Fastighetssystem.bat och har samma flaggor.
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
SELF="$(realpath -- "${BASH_SOURCE[0]}" 2>/dev/null || printf '%s/%s' "$ROOT" "$(basename -- "${BASH_SOURCE[0]}")")"
export HOST="${HOST:-127.0.0.1}"
BASE="$ROOT"
NODE_BIN=""

usage() {
  cat <<'EOF'
Fastighetssystem – en startfil för Linux: Starta-Fastighetssystem.sh

Användning:
  ./Starta-Fastighetssystem.sh [flaggor]
      Startar automatiskt rätt läge efter filerna bredvid startfilen:
      team, SQLite, OneDrive eller lokal källkod. Fristående utan
      programfiler bredvid hämtas en verifierad release. I källkoden
      förbereds projektet första gången med --prepare.
  ./Starta-Fastighetssystem.sh --team [flaggor]
      Teamstart via team.cjs, till exempel --stop eller --check.
  ./Starta-Fastighetssystem.sh --skapa-team
      Skapa nytt team. Endast teamägaren, en enda gång.
  ./Starta-Fastighetssystem.sh --sqlite [flaggor]
      Portabel SQLite-start, till exempel --check, --login eller --stop.
  ./Starta-Fastighetssystem.sh --onedrive [flaggor]
      Start från OneDrive-mappen. Installerar automatiskt vid behov.
  ./Starta-Fastighetssystem.sh --install
      Hämta portabel Node 24 vid behov, installera och starta OneDrive-läget.
  ./Starta-Fastighetssystem.sh --genvag
      Skapa skrivbordsgenväg till OneDrive-starten.
  ./Starta-Fastighetssystem.sh --release [--check | --choose-json]
      Fristående release-nedladdare för JSON-databas.
  ./Starta-Fastighetssystem.sh --lokal-overgang
      Engångsövergång från äldre installation. Endast för Windows.
  ./Starta-Fastighetssystem.sh --watch
      Självläkning: övervaka systemet och starta om automatiskt vid
      krasch eller hängning. Kollegor dubbelklickar bara på ikonen.
  ./Starta-Fastighetssystem.sh --autostart
      Skapa autostart (systemd user service) så systemet startar
      självt vid inloggning, med watchdog.
  ./Starta-Fastighetssystem.sh --help
      Visa denna hjälp.

Servern lyssnar som standard bara på den egna datorn (127.0.0.1).
EOF
}

# Node-uppslagning i alla tidigare platser, annars PATH. Sätter NODE_BIN.
find_node() {
  local candidate
  for candidate in \
    "$BASE/runtime/node/bin/node" \
    "$BASE/data/runtime/node" \
    "$BASE/runtime/linux-x64/bin/node" \
    "$BASE/runtime/node" \
    "$ROOT/runtime/node/bin/node" \
    "$ROOT/data/runtime/node" \
    "$ROOT/runtime/linux-x64/bin/node" \
    "$ROOT/runtime/node"; do
    if [[ -x "$candidate" ]]; then
      NODE_BIN="$candidate"
      return 0
    fi
  done
  if command -v node >/dev/null 2>&1; then
    NODE_BIN="$(command -v node)"
    return 0
  fi
  return 1
}

missing_node() {
  printf '%s\n' 'Node.js saknas. Installera Node.js 22.12 eller senare från https://nodejs.org eller använd det kompletta startpaketet med portabel Node bredvid startfilen (runtime/node/bin/node, data/runtime/node, runtime/linux-x64/bin/node eller runtime/node). Se README.md för mer information.' >&2
  exit 2
}

# Kör och behåll felmeddelandet synligt vid dubbelklick i terminal.
run_and_pause() {
  local status=0
  "$@" || status=$?
  if [[ "$status" != 0 && -t 0 && -t 1 ]]; then
    printf '\nFASTIGHET kunde inte starta. Tryck Enter för att stänga fönstret.\n' >&2
    read -r _ || true
  fi
  exit "$status"
}

# Explicit läge: bredvid startfilen eller i distribution/-mappen.
resolve_base() {
  # $1 = kännetecknande fil, $2 = undermapp i distribution/
  if [[ -e "$ROOT/$1" ]]; then
    BASE="$ROOT"
  elif [[ -e "$ROOT/distribution/$2/$1" ]]; then
    BASE="$ROOT/distribution/$2"
  else
    BASE="$ROOT"
  fi
}

run_team() {
  if [[ ! -f "$BASE/team.cjs" ]]; then
    echo "Programfilen team.cjs saknas. Kontrollera att hela teampaketet är nedladdat och tillgängligt offline." >&2
    exit 1
  fi
  if ! find_node; then
    echo "Kontrollera att hela FASTIGHETSSYSTEM-Team finns i OneDrive och är tillgänglig offline." >&2
    echo "Node.js saknas. Installera Node.js 22.12 eller senare från https://nodejs.org" >&2
    exit 1
  fi
  cd "$BASE"
  exec "$NODE_BIN" "$BASE/team.cjs" "$@"
}

run_skapa() {
  if [[ ! -f "$BASE/app/teamSeed.bundle.cjs" ]]; then
    echo "Programfilen app/teamSeed.bundle.cjs saknas. Kontrollera att hela teampaketet är nedladdat och tillgängligt offline." >&2
    exit 1
  fi
  if ! find_node; then
    echo "Kontrollera att hela FASTIGHETSSYSTEM-Team finns i OneDrive och är tillgänglig offline." >&2
    echo "Node.js saknas. Installera Node.js 22.12 eller senare från https://nodejs.org" >&2
    exit 1
  fi
  cd "$BASE"
  exec "$NODE_BIN" "$BASE/app/teamSeed.bundle.cjs" "$@"
}

run_sqlite() {
  if [[ ! -f "$BASE/fastighet-start.cjs" ]]; then
    echo "Fastighetssystem: fastighet-start.cjs saknas bredvid Starta-Fastighetssystem.sh. Använd det kompletta startpaketet." >&2
    exit 2
  fi
  if ! find_node; then
    echo "Fastighetssystem: Portabel Node 24 saknas i data/runtime/node och ingen Node hittades i PATH. Använd det kompletta startpaketet eller installera Node.js 24 från https://nodejs.org" >&2
    exit 2
  fi
  run_and_pause "$NODE_BIN" "$BASE/fastighet-start.cjs" "$@"
}

run_local() {
  if [[ ! -f "$BASE/fastighet-local.cjs" ]]; then
    printf '%s\n' 'Lägg alla filer från startpaketet i samma projektmapp som fastighet-local.cjs.' >&2
    exit 2
  fi
  find_node || missing_node
  # Servern lyssnar bara på den egna datorn (127.0.0.1) via fastighet-local.cjs.
  exec "$NODE_BIN" "$BASE/fastighet-local.cjs" "$@"
}

run_onedrive() {
  if [[ ! -f "$BASE/fastighet-onedrive-install.cjs" ]]; then
    echo "Fastighetssystem: fastighet-onedrive-install.cjs saknas. Använd det kompletta startpaketet eller kör i repomappen." >&2
    exit 2
  fi
  # Om något saknas i OneDrive-mappen, installera automatiskt lokalt utan root/admin.
  if [[ ! -x "$BASE/runtime/linux-x64/bin/node" || ! -f "$BASE/app/server.bundle.cjs" ]]; then
    echo "Fastighetssystem: Saknade komponenter i OneDrive-mappen — kör automatisk lokal installation..."
    run_install "$@"
    exit $?
  fi
  run_and_pause "$BASE/runtime/linux-x64/bin/node" "$BASE/fastighet-onedrive-install.cjs" start "$@"
}

run_install() {
  if [[ ! -f "$BASE/fastighet-onedrive-install.cjs" ]]; then
    echo "Fastighetssystem: fastighet-onedrive-install.cjs saknas. Använd det kompletta startpaketet eller kör i repomappen." >&2
    exit 2
  fi
  local node_dir="$BASE/runtime/linux-x64"
  local node_bin="$node_dir/bin/node"

  echo "============================================================"
  echo " Fastighetssystem - One-Click OneDrive-installation"
  echo " (100% lokalt på Linux, inga root/admin-rättigheter krävs)"
  echo "============================================================"
  echo

  if [[ ! -x "$node_bin" ]]; then
    echo "[1/3] Portabel Node.js 24 LTS saknas i runtime/linux-x64/."
    echo "      Hämtar och installerar portabel Node.js lokalt (utan root)..."
    mkdir -p "$node_dir"

    local fetch_cmd=""
    if command -v curl >/dev/null 2>&1; then
      fetch_cmd="curl"
    elif command -v wget >/dev/null 2>&1; then
      fetch_cmd="wget"
    else
      echo "FEL: Varken curl eller wget hittades på datorn." >&2
      exit 1
    fi

    fetch_text() {
      if [[ "$fetch_cmd" == "curl" ]]; then
        curl -fsSL "$1"
      else
        wget -qO- "$1"
      fi
    }

    fetch_file() {
      if [[ "$fetch_cmd" == "curl" ]]; then
        curl -fsSL -o "$2" "$1"
      else
        wget -qO "$2" "$1"
      fi
    }

    INSTALL_TMP_DIR="$(mktemp -d)"
    trap 'rm -rf -- "${INSTALL_TMP_DIR:-}"' EXIT

    NODE_VER="$(fetch_text "https://nodejs.org/dist/index.tab" | awk '$1 ~ /^v24\./ {print $1; exit}')"
    if [[ -z "$NODE_VER" ]]; then
      echo "FEL: Kunde inte hitta Node.js 24 LTS linux-x64." >&2
      exit 1
    fi

    TAR_NAME="node-${NODE_VER}-linux-x64.tar.xz"
    echo "      Laddar ner ${TAR_NAME}..."
    fetch_file "https://nodejs.org/dist/${NODE_VER}/${TAR_NAME}" "$INSTALL_TMP_DIR/$TAR_NAME"
    fetch_file "https://nodejs.org/dist/${NODE_VER}/SHASUMS256.txt" "$INSTALL_TMP_DIR/SHASUMS256.txt"

    EXPECTED_HASH="$(awk -v f="$TAR_NAME" '$2 == f {print $1; exit}' "$INSTALL_TMP_DIR/SHASUMS256.txt")"
    ACTUAL_HASH="$(sha256sum "$INSTALL_TMP_DIR/$TAR_NAME" | awk '{print $1}')"
    if [[ -z "$EXPECTED_HASH" || "$EXPECTED_HASH" != "$ACTUAL_HASH" ]]; then
      echo "FEL: SHA-256-kontroll för Node.js misslyckades." >&2
      exit 1
    fi

    echo "      Packar upp Node.js (SHA-256 verifierad)..."
    tar -xJf "$INSTALL_TMP_DIR/$TAR_NAME" -C "$INSTALL_TMP_DIR"
    mkdir -p "$node_dir/bin"
    cp "$INSTALL_TMP_DIR/node-${NODE_VER}-linux-x64/bin/node" "$node_bin"
    chmod 0755 "$node_bin"
    if [[ -f "$INSTALL_TMP_DIR/node-${NODE_VER}-linux-x64/LICENSE" ]]; then
      cp "$INSTALL_TMP_DIR/node-${NODE_VER}-linux-x64/LICENSE" "$node_dir/NODE-LICENSE"
    fi
  fi

  echo "[2/3] Stoppar eventuell aktiv Fastighetssystem, installerar/uppdaterar app..."
  "$node_bin" "$BASE/fastighet-onedrive-install.cjs" install --start "$@"

  echo
  echo "[3/3] Klart! Alla kollegor behöver nu bara klicka på Starta-Fastighetssystem.sh (Linux) eller Starta-Fastighetssystem.bat (Windows)."
}

run_genvag() {
  if [[ ! -f "$BASE/fastighet-onedrive-install.cjs" ]]; then
    echo "Fastighetssystem: fastighet-onedrive-install.cjs saknas. Använd det kompletta startpaketet eller kör i repomappen." >&2
    exit 2
  fi
  local target="$SELF"
  chmod +x "$target" 2>/dev/null || true
  local desktop_dir="${XDG_DESKTOP_DIR:-$HOME/Desktop}"
  if [[ ! -d "$desktop_dir" && -d "$HOME/Skrivbord" ]]; then
    desktop_dir="$HOME/Skrivbord"
  fi
  mkdir -p "$desktop_dir"
  local shortcut="$desktop_dir/Fastighetssystem.desktop"
  cat > "$shortcut" <<EOF
[Desktop Entry]
Type=Application
Name=Fastighetssystem
Comment=Starta Fastighetssystem lokalt från OneDrive (utan installation)
Exec=bash "$target" --onedrive
Path=$ROOT
Terminal=true
Categories=Office;
EOF
  chmod +x "$shortcut"
  echo "Skapade skrivbordslänk: $shortcut"
}

run_watch() {
  find_node || missing_node
  if [[ -f "$ROOT/fastighet-start.cjs" ]]; then
    exec "$NODE_BIN" "$ROOT/fastighet-start.cjs" --watch
  elif [[ -f "$ROOT/distribution/sqlite/fastighet-start.cjs" && -f "$ROOT/server.ts" ]]; then
    exec "$NODE_BIN" "$ROOT/scripts/watchdog.mjs" --port "${PORT:-3000}" --open -- "$NODE_BIN" --import tsx "$ROOT/server.ts"
  elif [[ -f "$ROOT/scripts/watchdog.mjs" && -f "$ROOT/fastighet-local.cjs" ]]; then
    exec "$NODE_BIN" "$ROOT/scripts/watchdog.mjs" --port "${PORT:-3086}" --open -- "$NODE_BIN" "$ROOT/fastighet-local.cjs"
  else
    echo "Fastighetssystem: hittade ingen server att övervaka bredvid startfilen." >&2
    exit 2
  fi
}

run_autostart() {
  local unit_dir="$HOME/.config/systemd/user"
  mkdir -p "$unit_dir"
  cat > "$unit_dir/fastighetssystem.service" <<EOF
[Unit]
Description=Fastighetssystem (självläkande watchdog)
After=network.target

[Service]
Type=simple
WorkingDirectory=$ROOT
ExecStart=/bin/bash "$SELF" --watch
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF
  echo "Autostart skapad: $unit_dir/fastighetssystem.service"
  echo "Aktivera med:  systemctl --user enable --now fastighetssystem"
  echo "Stäng av med:  systemctl --user disable --now fastighetssystem"
  echo "Kollegorna behöver sedan bara öppna favoriten i webbläsaren."
}

run_lokal() {
  echo "Fastighetssystem: --lokal-overgang är en engångsövergång som bara finns för Windows. Kör Starta-Fastighetssystem.bat --lokal-overgang på Windows-datorn." >&2
  exit 2
}

# Fristående release-nedladdare: hämtar färdig plattformsrelease, inte källkod.
run_release() {
umask 077
file="$(realpath -- "${BASH_SOURCE[0]}")"
root="$(dirname -- "$file")"
repo="Omidos/Fastighetssystem-2.0"
if [[ -f "$root/FASTIGHETSSYSTEM-repo.txt" ]]; then repo="$(tr -d '\r\n' < "$root/FASTIGHETSSYSTEM-repo.txt")"; fi
[[ "$repo" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || { echo "Ogiltigt repo i FASTIGHETSSYSTEM-repo.txt." >&2; exit 1; }
key="$(printf '%s\0%s' "$root" "$repo" | sha256sum | cut -c1-24)"
state="${XDG_DATA_HOME:-$HOME/.local/share}/Fastighetssystem/$key"
mkdir -p -- "$state/releases" "$state/tools"
export GH_PROMPT_DISABLED=1 GH_PAGER=cat
check=0; choose=0
for arg in "$@"; do case "$arg" in --check) check=1;; --choose-json) choose=1;; *) echo "Använd --release, --release --check eller --release --choose-json." >&2; exit 1;; esac; done
case "$(uname -m)" in x86_64|amd64) arch=x64;; aarch64|arm64) arch=arm64;; *) echo "Den här Linux-arkitekturen stöds inte." >&2; exit 1;; esac
asset="fastighet-linux-$arch.tar.gz"
die() { printf 'Fastighetssystem: %s\n' "$*" >&2; exit 1; }
conf="$state/json-path"
stamp="$state/current-tag"
gh_bin=gh
if [[ -x "$root/runtime/github/bin/gh" ]]; then gh_bin="$root/runtime/github/bin/gh"; fi
exec 9>"$state/start.lock"
flock -n 9 || die "Fastighetssystem körs redan från den här mappen. Stäng den körningen för att uppdatera."
have_release() { [[ -x "$1/runtime/node/bin/node" && -f "$1/app/fastighet-local.cjs" && -f "$1/app/dist/index.html" && -f "$1/.verified" ]]; }
stage=""
clean() { [[ -z "$stage" ]] || rm -rf -- "$stage"; }
trap clean EXIT
saved=""
if [[ -f "$stamp" ]]; then read -r saved < "$stamp" || true; fi
valid_tag() { [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$ ]]; }
local_app=""
if valid_tag "$saved" && have_release "$state/releases/$saved"; then local_app="$state/releases/$saved"; fi
# Första körningen behöver en terminal för den officiella enhetsinloggningen.
# Öppna en när filen startats från filhanteraren utan terminal.
open_auth_terminal() {
  [[ ! -t 0 && -z "${FASTIGHET_AUTH_TERMINAL:-}" && -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]] || return 0
  local terminal="" opt="-e" runner
  if command -v gnome-terminal >/dev/null 2>&1; then terminal=gnome-terminal; opt="--"
  elif command -v konsole >/dev/null 2>&1; then terminal=konsole
  elif command -v xfce4-terminal >/dev/null 2>&1; then terminal=xfce4-terminal; opt="-x"
  elif command -v x-terminal-emulator >/dev/null 2>&1; then terminal=x-terminal-emulator
  elif command -v xterm >/dev/null 2>&1; then terminal=xterm
  fi
  [[ -n "$terminal" ]] || return 0
  runner='bash "$@"; rc=$?; if (( rc != 0 )); then read -r -p "Tryck Enter för att stänga." _ || true; fi; exit "$rc"'
  exec 9>&-
  exec env FASTIGHET_AUTH_TERMINAL=1 "$terminal" "$opt" /bin/bash -c "$runner" fastighet "$file" --release "$@"
}
install_portable_gh() {
  local ver=2.107.0 gh_arch digest bundle downloaded bin
  case "$arch" in
    x64) gh_arch=amd64; digest=3ff57ee1d323cf8ccb836f8fa4e59b9490aec0ebf596478e90f2ddd796bbb270;;
    arm64) gh_arch=arm64; digest=2aa49071b5cc4665ae6f3af7d513f874fa9a648daf0aa4107f0630444ffbca1f;;
  esac
  command -v curl >/dev/null 2>&1 || die "GitHub CLI (gh) saknas och curl finns inte. Använd en godkänd portabel gh i runtime/github/bin/gh."
  bundle="gh_${ver}_linux_${gh_arch}"
  stage="$(mktemp -d "$state/stage.XXXXXXXX")"
  downloaded="$stage/$bundle.tar.gz"
  bin="$stage/gh"
  printf '%s\n' 'Hämtar officiell portabel GitHub CLI (ingen systeminstallation) ...'
  curl --disable --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 12 --max-time 150 \
    "https://github.com/cli/cli/releases/download/v$ver/$bundle.tar.gz" -o "$downloaded" ||
    die "Kunde inte hämta GitHub CLI. Kontrollera nätet eller använd en godkänd portabel gh."
  [[ "$(sha256sum -- "$downloaded" | cut -d' ' -f1)" == "$digest" ]] ||
    die "Kontrollsumman för GitHub CLI stämmer inte. Filen körs inte."
  tar -xOzf "$downloaded" -- "$bundle/bin/gh" > "$bin" || die "GitHub CLI kunde inte packas upp."
  [[ -s "$bin" ]] || die "GitHub CLI-filen är tom."
  chmod 700 -- "$bin"
  mv -f -- "$bin" "$state/tools/gh"
  gh_bin="$state/tools/gh"
  clean; stage=""
}
latest_tag() {
  timeout 20 "$gh_bin" release view -R "$repo" --json tagName --jq .tagName 2>/dev/null || true
}
# Publikt repo: senaste release utan användarnamn/lösenord/token.
latest_tag_public() {
  command -v curl >/dev/null 2>&1 || return 0
  curl --disable --fail --silent --max-time 15 -H 'Accept: application/vnd.github+json' \
    "https://api.github.com/repos/$repo/releases/latest" 2>/dev/null \
    | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1
}
download_release_public() {
  command -v curl >/dev/null 2>&1 || return 1
  curl --disable --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 480 \
    "https://github.com/$repo/releases/download/$tag/$asset" -o "$stage/$asset" &&
  curl --disable --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 60 \
    "https://github.com/$repo/releases/download/$tag/$asset.sha256" -o "$stage/$asset.sha256"
}
if [[ "$gh_bin" == gh && -x "$state/tools/gh" ]] && ! command -v gh >/dev/null 2>&1; then
  gh_bin="$state/tools/gh"
fi
tag="$(latest_tag_public)"
if ! valid_tag "$tag" && command -v "$gh_bin" >/dev/null 2>&1; then tag="$(latest_tag)"; fi
if ! valid_tag "$tag" && [[ -z "$local_app" ]] && (( check==0 )); then
  if ! command -v "$gh_bin" >/dev/null 2>&1; then
    open_auth_terminal "$@"
    [[ -t 0 ]] || die "Öppna mappen i en terminal och kör bash Starta-Fastighetssystem.sh --release första gången."
    install_portable_gh
    tag="$(latest_tag)"
  fi
  if ! valid_tag "$tag"; then
    if ! timeout 12 "$gh_bin" auth status --hostname github.com >/dev/null 2>&1; then
      open_auth_terminal "$@"
      [[ -t 0 ]] || die "Öppna mappen i en terminal och kör bash Starta-Fastighetssystem.sh --release för GitHub-inloggning."
      [[ -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}" ]] ||
        die "En GitHub-token från terminalen har inte åtkomst. Öppna en terminal utan den miljöinställningen och försök igen."
      printf '%s\n' 'Ansluter till GitHub. Följ anvisningen i terminalen och godkänn med ditt eget konto i webbläsaren.'
      env -u GH_PROMPT_DISABLED "$gh_bin" auth login --hostname github.com --web --git-protocol https --skip-ssh-key ||
        die "GitHub-inloggningen blev inte klar."
      tag="$(latest_tag)"
    fi
  fi
fi
if ! valid_tag "$tag"; then
  [[ -n "$local_app" ]] || die "Ingen release kunde läsas från $repo. Releasen är publik (inget konto behövs) — kontrollera nätet, eller kör starten normalt om du använde --check."
  printf '%s\n' 'Uppdatering kunde inte kontrolleras. Startar den senast verifierade lokala versionen.' >&2
elif [[ "$tag" != "$saved" || -z "$local_app" ]]; then
  dest="$state/releases/$tag"
  if ! have_release "$dest"; then
    stage="$(mktemp -d "$state/stage.XXXXXXXX")"
    echo "Hämtar $asset ($tag) ..."
    if { download_release_public || timeout 180 "$gh_bin" release download "$tag" -R "$repo" --pattern "$asset" --pattern "$asset.sha256" --dir "$stage"; } &&
       [[ -f "$stage/$asset" && -f "$stage/$asset.sha256" ]]; then
      read -r expected _ < "$stage/$asset.sha256" || true
      actual="$(sha256sum -- "$stage/$asset" | cut -d' ' -f1)"
      [[ "${expected:-}" =~ ^[0-9a-fA-F]{64}$ && "${expected,,}" == "$actual" ]] || die "Kontrollsumman för den nya releasen stämmer inte. Ingen app startas."
      mkdir -- "$stage/payload"
      tar -xzf "$stage/$asset" -C "$stage/payload" --no-same-owner --no-same-permissions || die "Releasen gick inte att packa upp."
      printf '%s\n' "$tag" > "$stage/payload/.verified"
      have_release "$stage/payload" || die "Releasen är ofullständig."
      if [[ -e "$dest" ]]; then die "Katalogen för den nya releasen är redan upptagen. Kontakta pilotansvarig."; fi
      mv -- "$stage/payload" "$dest"
    else
      [[ -n "$local_app" ]] || die "Första releasen kunde inte hämtas: $asset saknas eller gick inte att ladda ner från https://github.com/$repo/releases (tagg $tag). Kontrollera att releasen har $asset + $asset.sha256 under Assets."
      printf '%s\n' 'Den nya releasen gick inte att hämta. Startar den senast verifierade versionen.' >&2
    fi
  fi
  if have_release "$dest"; then local_app="$dest"; fi
fi
[[ -n "$local_app" ]] || die "Ingen verifierad release."
node_bin="$local_app/runtime/node/bin/node"
launcher="$local_app/app/fastighet-local.cjs"
export PATH="$local_app/runtime/node/bin:$PATH"
# Ett pålitligt förval är valt en gång per källmapp/användare.
db=""
if (( choose==0 )) && [[ -f "$conf" ]]; then
  IFS= read -r db < "$conf" || true
  [[ -f "$db" ]] || die "Den sparade JSON-filen är inte tillgänglig. Synka mappen eller kör med --release --choose-json."
fi
is_fastighet() {
  "$node_bin" -e 'try{const x=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8").replace(/^\uFEFF/,""));process.exit(Array.isArray(x?.data?.properties)?0:1)}catch{process.exit(1)}' "$1"
}
if [[ -z "$db" ]]; then
  shopt -s nullglob nocaseglob
  candidates=()
  for f in "$root"/*.json; do
    [[ -f "$f" ]] && is_fastighet "$f" && candidates+=("$f")
  done
  if (( choose==0 && ${#candidates[@]}==1 )); then db="${candidates[0]}"
  elif (( check==1 && choose==0 )) && [[ ! -t 0 ]]; then die "Välj först en FASTIGHETSSYSTEM-JSON."
  elif command -v zenity >/dev/null 2>&1 && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
    db="$(zenity --file-selection --title='Välj FASTIGHETSSYSTEM-pilotens JSON' --filename="$root/" --file-filter='JSON | *.json' || true)"
  elif command -v kdialog >/dev/null 2>&1 && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
    db="$(kdialog --getopenfilename "$root" '*.json' || true)"
  elif [[ -t 0 ]]; then
    read -r -e -p 'Sökväg till FASTIGHETSSYSTEM-pilotens JSON: ' db || true
    if [[ -n "$db" && "$db" != /* ]]; then db="$root/$db"; fi
  else die "Ingen entydig JSON i mappen. Kör första gången i en terminal eller med zenity/kdialog."; fi
fi
[[ -n "$db" && -f "$db" ]] || die "Ingen giltig fil valdes."
db="$(realpath -- "$db")"
[[ "$db" != *$'\n'* && "$db" != *$'\r'* ]] || die "Radbrytningar i filsökvägen stöds inte."
is_fastighet "$db" || die "Filen är inte en FASTIGHETSSYSTEM-databas."
case "$db" in "$state"/*) die "Håll JSON-filen utanför kodcachen.";; esac
app_run() {
  # Lägg inte GitHub-token i app-processen.
  env -u GH_TOKEN -u GITHUB_TOKEN -u GH_ENTERPRISE_TOKEN -u GITHUB_ENTERPRISE_TOKEN \
    "$node_bin" "$launcher" --data-file "$db" --port 3086 "$@"
}
app_run --check
printf '%s\n' "${local_app##*/}" > "$stamp.tmp"; mv -f -- "$stamp.tmp" "$stamp"
(( check==0 )) || exit 0
printf '%s\n' "$db" > "$conf.tmp"; mv -f -- "$conf.tmp" "$conf"
backup_dir="$(dirname -- "$db")/Backup"
mkdir -p -- "$backup_dir"
stem="$(basename -- "$db")"; stem="${stem%.*}"
daily="$backup_dir/$stem-start-$(date +%F).json"
if [[ ! -f "$daily" ]]; then
  tmp="$(mktemp "$backup_dir/.fastighet-backup.XXXXXXXX")"
  if ! cp -- "$db" "$tmp" || ! cmp -s -- "$db" "$tmp" || ! mv -n -- "$tmp" "$daily"; then
    rm -f -- "$tmp"; die "Backup kunde inte verifieras. Appen startades inte."
  fi
  rm -f -- "$tmp"
fi
desk="$(xdg-user-dir DESKTOP 2>/dev/null || true)"; [[ -n "$desk" ]] || desk="$HOME/Desktop"
mkdir -p -- "$desk"
# Exec följer freedesktop-regler för den citerade sökvägen.
esc="${file//\\/\\\\}"; esc="${esc//\"/\\\"}"; esc="${esc//\$/\\\$}"; esc="${esc//\`/\\\`}"; esc="${esc//%/%%}"
printf '[Desktop Entry]\nType=Application\nName=Fastighetssystem\nExec=/bin/bash "%s" --release\nIcon=applications-office\nTerminal=true\n' "$esc" > "$desk/Fastighetssystem.desktop"
chmod u+x -- "$desk/Fastighetssystem.desktop"
clean; stage=""
exec env -u GH_TOKEN -u GITHUB_TOKEN -u GH_ENTERPRISE_TOKEN -u GITHUB_ENTERPRISE_TOKEN "$node_bin" "$launcher" --data-file "$db" --port 3086
}

case "${1:-}" in
  --help|-h|--hjalp)
    usage
    ;;
  --team)
    shift
    resolve_base team.cjs team
    run_team "$@"
    ;;
  --skapa-team)
    shift
    resolve_base app/teamSeed.bundle.cjs team
    if [[ ! -e "$BASE/app/teamSeed.bundle.cjs" && -e "$ROOT/distribution/team/team.cjs" ]]; then
      BASE="$ROOT/distribution/team"
    fi
    run_skapa "$@"
    ;;
  --sqlite)
    shift
    resolve_base fastighet-start.cjs sqlite
    run_sqlite "$@"
    ;;
  --onedrive)
    shift
    resolve_base fastighet-onedrive-install.cjs onedrive
    run_onedrive "$@"
    ;;
  --install)
    shift
    resolve_base fastighet-onedrive-install.cjs onedrive
    run_install "$@"
    ;;
  --watch)
    shift
    run_watch "$@"
    ;;
  --autostart)
    shift
    run_autostart "$@"
    ;;
  --genvag)
    shift
    resolve_base fastighet-onedrive-install.cjs onedrive
    run_genvag "$@"
    ;;
  --release)
    shift
    run_release "$@"
    ;;
  --lokal-overgang)
    shift
    run_lokal "$@"
    ;;
  *)
    # Automatiskt läge efter filerna bredvid startfilen.
    BASE="$ROOT"
    if [[ -f "$ROOT/team.cjs" && ( -x "$ROOT/runtime/node" || -x "$ROOT/runtime/node/bin/node" ) ]]; then
      run_team "$@"
    elif [[ -f "$ROOT/fastighet-start.cjs" ]]; then
      run_sqlite "$@"
    elif [[ -f "$ROOT/fastighet-onedrive-install.cjs" ]]; then
      run_onedrive "$@"
    elif [[ -f "$ROOT/fastighet-local.cjs" ]]; then
      run_local "$@"
    else
      # Fristående startfil utan programfiler bredvid: verifierad release.
      run_release "$@"
    fi
    ;;
esac
