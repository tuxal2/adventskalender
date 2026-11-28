#!/usr/bin/env bash
# Legt eine Kalender-Instanz als Podman-Quadlet an (oder aktualisiert sie).
#
#   sudo deploy/new-instance.sh --base /podman/adventskalender --name familie --port 8081 \
#        --title "Familien-Adventskalender"
#
# Ergebnis:
#   /podman/adventskalender/
#   └── instanzen/familie/            ← Instanz-Ordner (gleiche Struktur wie lokal instances/familie)
#       ├── kalender.env              Titel, Jahr, Demo, Musik …
#       ├── images/01.jpg … 24.jpg
#       ├── messages.json             (optional)
#       ├── music/                    (optional) Hintergrundmusik
#       ├── door-music/07.mp3         (optional) Musik zu einer Tür
#       └── door-music.json           (optional) eingebautes Lied je Tür
#   /etc/containers/systemd/
#   ├── adventskalender@.container                   Vorlage
#   ├── adventskalender@familie.container  → adventskalender@.container
#   └── adventskalender@familie.container.d/10-instanz.conf
#
# Optionen:
#   --base DIR         Basisordner der Podman-Umgebung, z. B. /podman/adventskalender
#   --name NAME        Name der Instanz (a-z, 0-9, - _)
#   --port PORT        Port auf dem Host
#   --dir DIR          Instanz-Ordner (Default: <base>/instanzen/<name>)
#   --title TITEL      Titel (nur beim ersten Anlegen der kalender.env)
#   --bind ADRESSE     Bind-Adresse (Default: 127.0.0.1)
#   --from DIR         Inhalte aus DIR übernehmen, z. B. instances/familie
#                      (vorhandene Dateien werden nicht überschrieben)
#   --build            Container-Image vorher aus diesem Repo bauen
#   --rootless         Quadlets für den aktuellen Benutzer (~/.config/containers/systemd)
#                      – Standard, wenn das Skript NICHT als root läuft
#   --system           systemweite Quadlets (/etc/containers/systemd) – Standard als root
#   --quadlet-dir DIR  Quadlet-Ordner explizit setzen
#   --no-start         nur Dateien anlegen, systemd nicht anfassen
#   -h, --help         diese Hilfe
#
# Mindestens --name, --port und entweder --base oder --dir sind nötig.
set -euo pipefail

usage() { sed -n '2,/^set -euo/{/^set -euo/d;s/^# \{0,1\}//;p}' "$0"; }
die() { echo "Fehler: $*" >&2; exit 1; }

base="" name="" port="" dir="" title="Adventskalender" bind="127.0.0.1"
from="" build=0 rootless="${ROOTLESS:-}" qdir="" start=1

while [[ $# -gt 0 ]]; do
  case $1 in
    --base)        base=${2:?}; shift 2 ;;
    --name)        name=${2:?}; shift 2 ;;
    --port)        port=${2:?}; shift 2 ;;
    --dir)         dir=${2:?}; shift 2 ;;
    --title)       title=${2:?}; shift 2 ;;
    --bind)        bind=${2:?}; shift 2 ;;
    --from)        from=${2:?}; shift 2 ;;
    --build)       build=1; shift ;;
    --rootless)    rootless=1; shift ;;
    --system)      rootless=0; shift ;;
    --quadlet-dir) qdir=${2:?}; shift 2 ;;
    --no-start)    start=0; shift ;;
    -h|--help)     usage; exit 0 ;;
    *)             usage >&2; die "unbekannte Option: $1" ;;
  esac
done

[[ -n $name ]] || die "--name fehlt"
[[ $name =~ ^[a-z0-9][a-z0-9_-]*$ ]] || die "Name nur a-z, 0-9, - und _"
[[ $port =~ ^[0-9]+$ ]] && (( port > 0 && port < 65536 )) || die "--port fehlt oder ungültig"
[[ -n $dir || -n $base ]] || die "--base oder --dir angeben"
[[ -z $from || -d $from ]] || die "--from: Ordner $from gibt es nicht"

dir=${dir:-$base/instanzen/$name}
dir=$(realpath -m "$dir")
[[ $dir != *[[:space:]]* ]] || die "Pfade mit Leerzeichen gehen in Quadlets nicht: $dir"
here=$(cd "$(dirname "$0")" && pwd)
repo=$(dirname "$here")

# rootless/system automatisch nach Benutzer wählen
if [[ -z $rootless ]]; then
  if (( EUID == 0 )); then rootless=0; else rootless=1; fi
fi
if (( ! rootless && EUID != 0 )) && [[ -z $qdir ]]; then
  die "systemweite Quadlets brauchen root – mit sudo starten oder --rootless nutzen"
fi
if (( rootless && EUID == 0 )); then
  echo "Hinweis: --rootless als root – Quadlets landen in $HOME/.config/containers/systemd" >&2
fi

if [[ -z $qdir ]]; then
  if (( rootless )); then qdir=$HOME/.config/containers/systemd; else qdir=/etc/containers/systemd; fi
fi
if (( rootless )); then sysctl=(systemctl --user); else sysctl=(systemctl); fi

# --- Image ---------------------------------------------------------------
if (( build )); then
  echo "→ baue Image localhost/adventskalender:latest"
  podman build -t localhost/adventskalender:latest -f "$repo/Containerfile" "$repo"
fi

# --- Instanz-Ordner ------------------------------------------------------
echo "→ Instanz-Ordner $dir"
mkdir -p "$dir/images" "$dir/music" "$dir/door-music"
if [[ -n $from ]]; then
  echo "→ übernehme Inhalte aus $from"
  cp -rn "$from"/. "$dir"/
fi

envfile=$dir/kalender.env
if [[ ! -f $envfile ]]; then
  cat > "$envfile" <<ENV
KALENDER_TITLE=$title
KALENDER_TZ=Europe/Berlin
# KALENDER_YEAR=$(date +%Y)
# 1 = Demo: Datum im Browser simulierbar + Zufallsbilder für fehlende Bilder
KALENDER_DEMO=0
# Musik: auto (eigene aus music/, sonst eingebaute Lieder) | builtin | off
KALENDER_MUSIC=auto
ENV
fi
# Container läuft als UID 1000 (bzw. gemappt) → alles lesbar machen
chmod -R a+rX "$dir"

# --- Quadlets ------------------------------------------------------------
echo "→ Quadlets in $qdir"
mkdir -p "$qdir"
tmpl=$qdir/adventskalender@.container
if (( rootless )); then
  sed -e "s|^WantedBy=.*|WantedBy=default.target|" "$here/quadlets/adventskalender@.container" > "$tmpl"
else
  install -m 0644 "$here/quadlets/adventskalender@.container" "$tmpl"
fi
# Instanz aktivieren (Symlink → Autostart über [Install])
ln -sfn adventskalender@.container "$qdir/adventskalender@$name.container"

dropin=$qdir/adventskalender@$name.container.d
mkdir -p "$dropin"
rm -f "$dropin/10-port.conf"   # Altlast früherer Versionen
cat > "$dropin/10-instanz.conf" <<CONF
# erzeugt von deploy/new-instance.sh – wird bei erneutem Aufruf überschrieben
[Container]
EnvironmentFile=$envfile
Volume=$dir:/data:ro,Z
PublishPort=$bind:$port:8080
CONF

# --- Start ---------------------------------------------------------------
if (( start )); then
  if (( rootless )); then
    # systemctl --user braucht eine Benutzer-Session (nicht über "su" ohne Login)
    export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
    [[ -d $XDG_RUNTIME_DIR ]] || die "keine systemd-Benutzersession ($XDG_RUNTIME_DIR fehlt) – per SSH/Login als $(id -un) anmelden oder 'sudo loginctl enable-linger $(id -un)'"
  fi
  "${sysctl[@]}" daemon-reload
  "${sysctl[@]}" restart "adventskalender@$name.service"
  state=läuft
else
  state="angelegt (nicht gestartet)"
fi

mode=$( (( rootless )) && echo "rootless ($(id -un))" || echo system )
cat <<EOF

✔ [$mode] Instanz '$name' $state auf $bind:$port
  Ordner:   $dir
  Config:   $envfile
  Bilder:   $dir/images/01.jpg … 24.jpg
  Musik:    $dir/music/  ·  Türmusik: $dir/door-music/07.mp3 oder door-music.json
  Quadlet:  $dropin/10-instanz.conf
  Status:   ${sysctl[*]} status adventskalender@$name
EOF

if (( rootless )) && command -v loginctl >/dev/null \
   && [[ $(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null) != yes ]]; then
  cat <<EOF

⚠ Linger ist für $(id -un) aus – der Kalender stoppt beim Abmelden und startet nicht
  beim Booten. Einmalig aktivieren:
    sudo loginctl enable-linger $(id -un)
EOF
fi
