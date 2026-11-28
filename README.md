# 🎄 Adventskalender zum Freirubbeln

![Screenshot: Demo am 13.12. – geöffnete, gesperrte und eine halb freigerubbelte Tür](docs/screenshot.jpg)

Webanwendung mit 24 Türchen, die man freirubbeln muss. Jede **Instanz** hat eigene
Bilder, einen eigenen Titel und eine eigene (gemischte) Türchen-Reihenfolge.

- Backend: `app/server.py` – nur Python-Standardbibliothek, keine Abhängigkeiten
- Frontend: `app/static/` – reines HTML/CSS/JS, Rubbeln per Canvas (Maus & Touch)
- Türen werden **serverseitig** erst ab dem jeweiligen Dezembertag ausgeliefert
- Geöffnete Türen merkt sich der Browser (localStorage, pro Instanz)
- Weihnachtsmusik per Knopf unten rechts – eingebaute Lieder oder eigene Dateien

## Lokale Demo

```bash
./run-demo.sh
```

Startet alle Instanzen aus `instances/` ab Port 8081:

| Instanz   | URL                     |
|-----------|-------------------------|
| familie   | http://127.0.0.1:8081/  |
| freunde   | http://127.0.0.1:8082/  |

In der Demo ist `KALENDER_DEMO=1` gesetzt:

- Oben erscheint eine **Datumsleiste**: Datum wählen (oder Schnellwahl 28.11. / 1.12. /
  6.12. / 13.12. / 24.12. / heute) – der Kalender zeigt dann genau die Türen offen, die
  an diesem Tag freigerubbelt werden dürfen. Das Datum steht auch in der URL
  (`?today=2026-12-13`) und lässt sich so verlinken.
- `KALENDER_TODAY=2026-12-06` in der Env-Datei setzt das Startdatum der Simulation.
- Für fehlende Bilder wird ein zufälliges (pro Instanz/Tag stabiles) Bild von
  picsum.photos geladen.

Ohne Demo-Modus ignoriert der Server `?today=` – im Live-Betrieb lässt sich nichts vorziehen.

## Mehrere Kalender = mehrere Instanzen

Jeder Kalender ist ein eigener Prozess bzw. Container mit **eigenem Datenordner**
(Bilder, Texte) und **eigener Env-Datei** (Titel, Jahr, Demo …). Der Code ist für alle
gleich, nur die Daten unterscheiden sich.

Lokal: einfach einen Ordner unter `instances/` anlegen – `run-demo.sh` startet jeden
Ordner automatisch auf dem nächsten freien Port (alphabetisch ab 8081).

```
instances/
├── familie/
│   ├── kalender.env        Titel, Demo, Startdatum …
│   ├── messages.json       optionale Texte pro Tag
│   └── images/01.jpg … 24.jpg
└── freunde/
    ├── kalender.env
    └── images/…
```

## Musik

Unten rechts sitzt ein ♫-Knopf (Musik an/aus, ⏭ nächstes Lied). Die Musik startet nie von
selbst – Browser erlauben Ton erst nach einem Klick. War sie zuletzt an, läuft sie beim
ersten Klick bzw. Rubbeln wieder los.

**Eingebaute Lieder** (Standard, wenn keine eigene Musik hinterlegt ist): gemeinfreie
Melodien, die der Browser live als Spieluhr per WebAudio erzeugt – keine Audiodateien,
keine Lizenzfragen:

- Stille Nacht
- Jingle Bells
- Morgen kommt der Weihnachtsmann
- Deck the Halls
- We Wish You a Merry Christmas

Weitere Lieder lassen sich in `app/static/music.js` als Notenfolge ergänzen.

**Eigene Musik** pro Instanz: Dateien nach `<daten>/music/` legen (`.mp3 .ogg .opus .m4a
.aac .wav .flac`). Sie laufen alphabetisch nacheinander; der Titel kommt aus dem Dateinamen
(`01_Last_Christmas.mp3` → „Last Christmas"). Achtung bei geschützter Musik: nur verwenden,
wenn die Rechte geklärt sind (privater Kreis), und nicht ins öffentliche Repo committen –
`instances/*/music/` ist deshalb in `.gitignore`.

`KALENDER_MUSIC=auto` (Standard) | `builtin` | `off`

## Instanz-Daten

```
<daten>/
├── images/01.jpg … 24.jpg   (auch .png .webp .gif .avif; "1.jpg" geht auch)
├── messages.json            optional: {"1": "Text zu Tag 1", "24": "Frohe Weihnachten!"}
└── music/                   optional: eigene Musik (*.mp3, *.ogg, …)
```

Konfiguration per Umgebungsvariablen (Env-Datei):

| Variable           | Default          | Bedeutung                                       |
|--------------------|------------------|-------------------------------------------------|
| `KALENDER_TITLE`   | Adventskalender  | Überschrift                                     |
| `KALENDER_INSTANCE`| default          | Kurzname (Quadlet setzt ihn automatisch)        |
| `KALENDER_YEAR`    | aktuelles Jahr   | Jahr, ab dem die Türen freigeschaltet werden    |
| `KALENDER_MONTH`   | 12               | Monat                                           |
| `KALENDER_TZ`      | Europe/Berlin    | Zeitzone für „heute"                            |
| `KALENDER_DEMO`    | 0                | 1 = Datum simulierbar + Zufallsbilder           |
| `KALENDER_TODAY`   | –                | festes „heute" (YYYY-MM-DD), Demo-Startdatum    |
| `KALENDER_MUSIC`   | auto             | auto = eigene Musik, sonst eingebaut; builtin; off |
| `KALENDER_DATA`    | /data            | Datenverzeichnis                                |
| `KALENDER_PORT`    | 8080             | Port im Container                               |

## Server: Podman Quadlets (Podman ≥ 5.0)

1. Image bauen (auf dem Server, im Repo-Verzeichnis):

   ```bash
   podman build -t localhost/adventskalender:latest -f Containerfile .
   ```

2. Instanz anlegen – installiert die Quadlet-Vorlage
   `deploy/quadlets/adventskalender@.container`, setzt den Port per Drop-in,
   legt Env-Datei und Datenverzeichnis an und startet den Dienst:

   ```bash
   sudo deploy/new-instance.sh familie 8081 "Familien-Adventskalender"
   ```

   ```bash
   sudo deploy/new-instance.sh freunde 8082 "Adventskalender für Freunde"
   ```

   Rootless stattdessen mit `ROOTLESS=1 deploy/new-instance.sh …`
   (dann `loginctl enable-linger $USER` für Autostart).

3. Bilder nach `/srv/adventskalender/<name>/images/` kopieren – fertig.
   Änderungen an Bildern/Texten wirken sofort, an der Env-Datei nach
   `systemctl restart adventskalender@<name>`.

Ergebnis auf dem Server:

```
/etc/containers/systemd/
├── adventskalender@.container                      Vorlage
├── adventskalender@familie.container -> adventskalender@.container
└── adventskalender@familie.container.d/10-port.conf   PublishPort=127.0.0.1:8081:8080
/etc/adventskalender/familie.env
/srv/adventskalender/familie/images/…
```

Die Ports sind standardmäßig nur an `127.0.0.1` gebunden – davor gehört ein
Reverse-Proxy (Caddy/nginx/Traefik) mit TLS, z. B. `familie.example.org → 127.0.0.1:8081`.
Als 4. Argument von `new-instance.sh` lässt sich eine andere Bind-Adresse angeben.

Image-Update: neu bauen, dann `systemctl restart 'adventskalender@*'`.
