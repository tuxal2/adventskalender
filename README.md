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

Unten rechts sitzt ein ♫-Knopf (Musik an/aus, ⏭ nächstes Lied). Die Musik läuft
standardmäßig: Erlaubt der Browser Autoplay, startet sie sofort, sonst bei der ersten
Aktion (Klick, Tippen, Rubbeln, Taste). Wer sie über ♫ ausschaltet, bleibt auf „aus“.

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
`instances/*/music/` und `instances/*/door-music/` sind deshalb in `.gitignore`.

`KALENDER_MUSIC=auto` (Standard) | `builtin` | `off`

### Musik zu einzelnen Türen

Eine Tür kann ihr eigenes Lied bekommen. Beim Freirubbeln öffnet sich die Tür dann groß
und das Lied startet; die Hintergrundmusik pausiert so lange und läuft weiter, sobald das
Fenster geschlossen wird. Auch beim späteren Anklicken der offenen Tür spielt ihr Lied.

- **Eigene Datei:** `<daten>/door-music/07.mp3` – oder mit Titel `07_Last_Christmas.mp3`
- **Eingebautes Lied:** `<daten>/door-music.json`

  ```json
  { "6": "Jingle Bells", "24": "Stille Nacht" }
  ```

Eine Datei hat Vorrang vor dem Eintrag in `door-music.json`. Die Türmusik wird wie die
Bilder erst ab dem jeweiligen Tag ausgeliefert. In der Demo hat `familie` Musik an Tür 6
und 24.

## Instanz-Daten

```
<daten>/
├── images/01.jpg … 24.jpg   (auch .png .webp .gif .avif; "1.jpg" geht auch)
├── messages.json            optional: {"1": "Text zu Tag 1", "24": "Frohe Weihnachten!"}
├── music/                   optional: eigene Hintergrundmusik (*.mp3, *.ogg, …)
├── door-music/07.mp3        optional: Musik zu einer Tür
└── door-music.json          optional: {"24": "Stille Nacht"} – eingebautes Lied je Tür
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

Alles Instanzspezifische liegt unter einem frei wählbaren **Basisordner**, z. B.
`/podman/adventskalender`. Jede Instanz hat dort einen eigenen Ordner mit derselben
Struktur wie lokal `instances/<name>/` – man kann ihn also 1:1 vorbereiten und kopieren.
In `/etc/containers/systemd` liegen nur die Quadlet-Dateien (dort sucht Podman sie).

```
/podman/adventskalender/
└── instanzen/
    ├── familie/
    │   ├── kalender.env
    │   ├── images/01.jpg … 24.jpg
    │   ├── messages.json   music/   door-music/   door-music.json
    └── freunde/ …
/etc/containers/systemd/
├── adventskalender@.container                              Vorlage (für alle gleich)
├── adventskalender@familie.container -> adventskalender@.container
└── adventskalender@familie.container.d/10-instanz.conf     Env-Datei, Volume, Port
```

### Instanz anlegen

Image bauen und erste Instanz anlegen (im Repo-Verzeichnis auf dem Server):

```bash
sudo deploy/new-instance.sh --build --base /podman/adventskalender --name familie --port 8081 --title "Familien-Adventskalender"
```

Weitere Instanz, Inhalte aus einem lokal vorbereiteten Ordner übernehmen:

```bash
sudo deploy/new-instance.sh --base /podman/adventskalender --name freunde --port 8082 --from instances/freunde
```

Instanz-Ordner an beliebiger Stelle statt unter `<base>/instanzen/`:

```bash
sudo deploy/new-instance.sh --dir /podman/adventskalender/instanzen/familie --name familie --port 8081
```

| Option              | Bedeutung                                                         |
|---------------------|-------------------------------------------------------------------|
| `--base DIR`        | Basisordner, Instanz landet in `DIR/instanzen/<name>`             |
| `--dir DIR`         | Instanz-Ordner direkt angeben (statt `--base`)                    |
| `--name NAME`       | Name der Instanz → Dienst `adventskalender@NAME`                  |
| `--port PORT`       | Port auf dem Host                                                 |
| `--title TITEL`     | Titel, nur beim ersten Anlegen von `kalender.env`                 |
| `--bind ADRESSE`    | Bind-Adresse (Default `127.0.0.1`)                                |
| `--from DIR`        | Inhalte übernehmen, z. B. `instances/familie` (überschreibt nichts) |
| `--build`           | Image `localhost/adventskalender:latest` vorher bauen             |
| `--rootless`        | Quadlets nach `~/.config/containers/systemd`, `systemctl --user` – **Standard ohne root** |
| `--system`          | Quadlets nach `/etc/containers/systemd` – **Standard mit sudo/root** |
| `--quadlet-dir DIR` | Quadlet-Ordner explizit setzen                                    |
| `--no-start`        | nur Dateien anlegen, systemd nicht anfassen                       |

Erneuter Aufruf für eine bestehende Instanz ist unproblematisch: Quadlet-Drop-in
(Port, Pfade) wird neu geschrieben, `kalender.env` und Inhalte bleiben erhalten.

> **Achtung bei `--from instances/…`:** die Demo-Env-Dateien enthalten `KALENDER_DEMO=1`.
> Für den Echtbetrieb in `kalender.env` auf `0` setzen und `KALENDER_TODAY` entfernen.

**Rootless oder systemweit?** Das Skript entscheidet nach dem Benutzer: mit `sudo`
systemweit, als normaler Benutzer rootless (Image, Quadlets und Dienst gehören dann
diesem Benutzer). Für rootless einmalig Linger aktivieren, sonst stoppt der Kalender
beim Abmelden – das Skript weist darauf hin:

```bash
sudo loginctl enable-linger $USER
```

Rootless-Dienste steuert man mit `systemctl --user …` und `journalctl --user -u …`.
Der Benutzer muss per SSH/Login angemeldet sein (nicht nur `su`), damit
`systemctl --user` funktioniert.

### Betrieb

- Bilder, Texte, Musik im Instanz-Ordner ändern → wirkt sofort.
- `kalender.env` ändern → `sudo systemctl restart adventskalender@familie`
- Update → `deploy/build.sh --pull`: holt den neuen Stand, baut das Image und startet
  alle Instanzen neu (rootless/system wie bei `new-instance.sh` automatisch;
  `--only familie` nur eine Instanz, `--no-restart` nur bauen)
- Logs → `journalctl -u adventskalender@familie -f` (rootless: `journalctl --user -u …`)

Die Ports sind standardmäßig nur an `127.0.0.1` gebunden – davor gehört ein
Reverse-Proxy (Caddy/nginx/Traefik) mit TLS, z. B. `familie.example.org → 127.0.0.1:8081`.
