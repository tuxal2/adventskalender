#!/usr/bin/env bash
# Baut das Container-Image neu und startet die laufenden Kalender-Instanzen neu.
#
#   deploy/build.sh                 Image bauen + alle Instanzen neu starten
#   deploy/build.sh --pull          vorher "git pull" im Repo
#   deploy/build.sh --no-restart    nur bauen
#
# Optionen:
#   --pull             vorher den aktuellen Stand per "git pull --ff-only" holen
#   --no-restart       Instanzen nicht neu starten
#   --only NAME        nur diese Instanz neu starten (mehrfach möglich)
#   --tag TAG          Image-Name (Default: localhost/adventskalender:latest)
#   --rootless         Instanzen des aktuellen Benutzers (systemctl --user)
#                      – Standard, wenn das Skript NICHT als root läuft
#   --system           systemweite Instanzen (systemctl) – Standard als root
#   -h, --help         diese Hilfe
set -euo pipefail

usage() { sed -n '2,/^set -euo/{/^set -euo/d;s/^# \{0,1\}//;p}' "$0"; }
die() { echo "Fehler: $*" >&2; exit 1; }

pull=0 restart=1 tag="localhost/adventskalender:latest" rootless="${ROOTLESS:-}"
only=()

while [[ $# -gt 0 ]]; do
  case $1 in
    --pull)       pull=1; shift ;;
    --no-restart) restart=0; shift ;;
    --only)       only+=("${2:?}"); shift 2 ;;
    --tag)        tag=${2:?}; shift 2 ;;
    --rootless)   rootless=1; shift ;;
    --system)     rootless=0; shift ;;
    -h|--help)    usage; exit 0 ;;
    *)            usage >&2; die "unbekannte Option: $1" ;;
  esac
done

here=$(cd "$(dirname "$0")" && pwd)
repo=$(dirname "$here")
command -v podman >/dev/null || die "podman nicht gefunden"

if [[ -z $rootless ]]; then
  if (( EUID == 0 )); then rootless=0; else rootless=1; fi
fi
if (( rootless )); then
  sysctl=(systemctl --user)
  export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
else
  (( EUID == 0 )) || die "--system braucht root – mit sudo starten oder --rootless nutzen"
  sysctl=(systemctl)
fi

# --- Quellstand ----------------------------------------------------------
if (( pull )); then
  echo "→ git pull in $repo"
  git -C "$repo" pull --ff-only
fi
rev=$(git -C "$repo" rev-parse --short HEAD 2>/dev/null || echo unbekannt)

# --- Image ---------------------------------------------------------------
echo "→ baue $tag (Stand $rev)"
podman build --label "org.opencontainers.image.revision=$rev" \
  -t "$tag" -f "$repo/Containerfile" "$repo"

# --- Neustart ------------------------------------------------------------
if (( ! restart )); then
  echo "✔ Image gebaut – Instanzen nicht neu gestartet"
  exit 0
fi

if (( rootless )) && [[ ! -d $XDG_RUNTIME_DIR ]]; then
  die "keine systemd-Benutzersession ($XDG_RUNTIME_DIR fehlt) – per SSH/Login als $(id -un) anmelden"
fi

if (( ${#only[@]} )); then
  units=()
  for n in "${only[@]}"; do units+=("adventskalender@$n.service"); done
else
  mapfile -t units < <("${sysctl[@]}" list-units --all --plain --no-legend \
    'adventskalender@*.service' | awk '{print $1}')
fi

if (( ${#units[@]} == 0 )); then
  echo "✔ Image gebaut – keine Instanzen gefunden (anlegen mit deploy/new-instance.sh)"
  exit 0
fi

failed=0
for u in "${units[@]}"; do
  printf '→ starte %s neu … ' "$u"
  if "${sysctl[@]}" restart "$u"; then echo ok; else echo FEHLER; failed=1; fi
done

# alte, nicht mehr benutzte Image-Schichten aufräumen
podman image prune -f >/dev/null 2>&1 || true

echo
"${sysctl[@]}" list-units --all --no-pager 'adventskalender@*.service' || true
(( ! failed )) || die "mindestens eine Instanz ließ sich nicht starten – ${sysctl[*]} status <unit>"
echo "✔ fertig (Stand $rev)"
