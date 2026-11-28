#!/usr/bin/env bash
# Legt eine neue Kalender-Instanz auf dem Server an.
#
#   sudo ./new-instance.sh <name> <port> "<Titel>" [bind-adresse]
#
# Beispiel:
#   sudo ./new-instance.sh familie 8081 "Familien-Adventskalender"
#
# Rootless: ROOTLESS=1 ./new-instance.sh …  (Quadlets in ~/.config/containers/systemd,
#           Daten/Env unter ~/.local/share/adventskalender)
set -euo pipefail

name=${1:?Name fehlt}
port=${2:?Port fehlt}
title=${3:-Adventskalender}
bind=${4:-127.0.0.1}

[[ $name =~ ^[a-z0-9][a-z0-9_-]*$ ]] || { echo "Name nur a-z, 0-9, - und _" >&2; exit 1; }

here=$(cd "$(dirname "$0")" && pwd)

if [[ ${ROOTLESS:-0} == 1 ]]; then
  qdir=$HOME/.config/containers/systemd
  envdir=$HOME/.local/share/adventskalender/env
  datadir=$HOME/.local/share/adventskalender/$name
  sysctl=(systemctl --user)
else
  qdir=/etc/containers/systemd
  envdir=/etc/adventskalender
  datadir=/srv/adventskalender/$name
  sysctl=(systemctl)
fi

mkdir -p "$qdir" "$envdir" "$datadir/images" "$datadir/music"

# Vorlage installieren (für Rootless Pfade anpassen)
tmpl=$qdir/adventskalender@.container
if [[ ${ROOTLESS:-0} == 1 ]]; then
  sed -e "s|/etc/adventskalender/%i.env|$envdir/%i.env|" \
      -e "s|/srv/adventskalender/%i|$HOME/.local/share/adventskalender/%i|" \
      -e "s|^WantedBy=.*|WantedBy=default.target|" \
      "$here/quadlets/adventskalender@.container" > "$tmpl"
else
  install -m 0644 "$here/quadlets/adventskalender@.container" "$tmpl"
fi

# Instanz aktivieren (Symlink → Autostart via [Install])
ln -sfn adventskalender@.container "$qdir/adventskalender@$name.container"

# Port per Drop-in
mkdir -p "$qdir/adventskalender@$name.container.d"
cat > "$qdir/adventskalender@$name.container.d/10-port.conf" <<CONF
[Container]
PublishPort=$bind:$port:8080
CONF

# Env-Datei nur anlegen, wenn noch nicht vorhanden
envfile=$envdir/$name.env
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

chmod -R a+rX "$datadir"

"${sysctl[@]}" daemon-reload
"${sysctl[@]}" restart "adventskalender@$name.service"

echo "✔ Instanz '$name' läuft auf $bind:$port"
echo "  Bilder:  $datadir/images/01.jpg … 24.jpg"
echo "  Texte:   $datadir/messages.json (optional)"
echo "  Musik:   $datadir/music/*.mp3 (optional, sonst eingebaute Lieder)"
echo "  Config:  $envfile"
echo "  Status:  ${sysctl[*]} status adventskalender@$name"
