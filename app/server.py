#!/usr/bin/env python3
"""Adventskalender – kleiner Webserver ohne externe Abhängigkeiten.

Eine Instanz = ein Prozess/Container mit eigenem Datenverzeichnis.
Konfiguration ausschließlich über Umgebungsvariablen:

  KALENDER_TITLE      Titel der Seite                  (Default: "Adventskalender")
  KALENDER_INSTANCE   Kurzname der Instanz             (Default: "default")
  KALENDER_DATA       Datenverzeichnis                 (Default: /data)
                      erwartet  images/01.jpg … images/24.jpg  (jpg/jpeg/png/webp/gif/avif)
                      optional  messages.json  {"1": "Text zu Tag 1", ...}
                      optional  music/*.mp3|ogg|opus|m4a|wav  eigene Hintergrundmusik
                      optional  door-music/07.mp3 (oder 07_Titel.mp3)  Musik zu Tür 7
                      optional  door-music.json  {"24": "Stille Nacht"}  eingebautes Lied je Tür
  KALENDER_YEAR       Jahr des Kalenders               (Default: aktuelles Jahr)
  KALENDER_MONTH      Monat, in dem geöffnet wird      (Default: 12)
  KALENDER_TZ         Zeitzone                         (Default: Europe/Berlin)
  KALENDER_DEMO       1 = Demo: Datum im Browser simulierbar (?today=YYYY-MM-DD)
                      + Zufallsbilder für fehlende Bilder
  KALENDER_TODAY      feste Vorgabe für "heute" (YYYY-MM-DD), z. B. 2026-12-13.
                      Im Demo-Modus Startwert der Simulation.
  KALENDER_MUSIC      auto    = eigene Musik aus music/, sonst eingebaute Lieder (Default)
                      builtin = immer die eingebauten Lieder
                      off     = keine Musik
  KALENDER_HOST       Bind-Adresse                     (Default: 0.0.0.0)
  KALENDER_PORT       Port                             (Default: 8080)

Das Öffnen wird serverseitig geprüft: Bilder zukünftiger Tage werden nicht
ausgeliefert, auch wenn jemand die URL errät.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import mimetypes
import os
import random
import sys
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
from urllib.parse import parse_qs, quote, unquote, urlsplit
from zoneinfo import ZoneInfo

STATIC_DIR = Path(__file__).resolve().parent / "static"
IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif")
AUDIO_TYPES = {
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".opus": "audio/ogg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
}


def track_title(p: Path) -> str:
    """'07_Last_Christmas.mp3' → 'Last Christmas'"""
    return re.sub(r"^\d+[\s._-]*", "", p.stem).replace("_", " ").strip()


def env_bool(name: str, default: bool = False) -> bool:
    val = os.environ.get(name)
    if val is None:
        return default
    return val.strip().lower() in ("1", "true", "yes", "on", "ja")


class Config:
    def __init__(self) -> None:
        self.title = os.environ.get("KALENDER_TITLE", "Adventskalender")
        self.instance = os.environ.get("KALENDER_INSTANCE", "default")
        self.data = Path(os.environ.get("KALENDER_DATA", "/data"))
        self.tz = ZoneInfo(os.environ.get("KALENDER_TZ", "Europe/Berlin"))
        self.year = int(os.environ.get("KALENDER_YEAR", dt.datetime.now(self.tz).year))
        self.month = int(os.environ.get("KALENDER_MONTH", "12"))
        self.demo = env_bool("KALENDER_DEMO")
        fixed = os.environ.get("KALENDER_TODAY", "").strip()
        self.fixed_today = dt.date.fromisoformat(fixed) if fixed else None
        self.music = os.environ.get("KALENDER_MUSIC", "auto").strip().lower()
        self.host = os.environ.get("KALENDER_HOST", "0.0.0.0")
        self.port = int(os.environ.get("KALENDER_PORT", "8080"))

    def today(self, simulated: str | None = None) -> dt.date:
        """'Heute' – im Demo-Modus per ?today=YYYY-MM-DD überschreibbar."""
        if self.demo and simulated:
            try:
                return dt.date.fromisoformat(simulated)
            except ValueError:
                pass
        if self.fixed_today:
            return self.fixed_today
        return dt.datetime.now(self.tz).date()

    def is_unlocked(self, day: int, today: dt.date) -> bool:
        return today >= dt.date(self.year, self.month, day)

    def image_path(self, day: int) -> Path | None:
        img_dir = self.data / "images"
        for stem in (f"{day:02d}", str(day)):
            for ext in IMAGE_EXTS:
                p = img_dir / f"{stem}{ext}"
                if p.is_file():
                    return p
        return None

    def music_files(self) -> list[Path]:
        d = self.data / "music"
        if not d.is_dir():
            return []
        return sorted(p for p in d.iterdir() if p.is_file() and p.suffix.lower() in AUDIO_TYPES)

    def music_mode(self) -> str:
        if self.music in ("off", "0", "false", "no", "aus"):
            return "off"
        if self.music == "builtin":
            return "builtin"
        return "custom" if self.music_files() else "builtin"

    def door_music_file(self, day: int) -> Path | None:
        d = self.data / "door-music"
        if not d.is_dir():
            return None
        for p in sorted(d.iterdir()):
            m = re.match(r"^(\d+)(?:[\s._-]|$)", p.stem)
            if m and int(m.group(1)) == day and p.is_file() and p.suffix.lower() in AUDIO_TYPES:
                return p
        return None

    def door_music_map(self) -> dict[str, str]:
        p = self.data / "door-music.json"
        if not p.is_file():
            return {}
        try:
            return {str(k): str(v) for k, v in json.loads(p.read_text("utf-8")).items()}
        except (OSError, ValueError) as exc:
            print(f"door-music.json nicht lesbar: {exc}", file=sys.stderr)
            return {}

    def door_music(self, day: int, mapping: dict[str, str]) -> dict | None:
        """Musik für eine Tür: eigene Datei hat Vorrang vor eingebautem Lied."""
        if self.music_mode() == "off":
            return None
        f = self.door_music_file(day)
        if f is not None:
            return {"type": "file", "title": track_title(f) or f"Tür {day}", "url": f"api/door-music/{day}"}
        if str(day) in mapping:
            return {"type": "builtin", "title": mapping[str(day)]}
        return None

    def messages(self) -> dict[str, str]:
        p = self.data / "messages.json"
        if not p.is_file():
            return {}
        try:
            return {str(k): str(v) for k, v in json.loads(p.read_text("utf-8")).items()}
        except (OSError, ValueError) as exc:
            print(f"messages.json nicht lesbar: {exc}", file=sys.stderr)
            return {}

    def door_order(self) -> list[int]:
        """Deterministisch gemischte Reihenfolge – pro Instanz anders, aber stabil."""
        seed = int(hashlib.sha256(f"{self.instance}-{self.year}".encode()).hexdigest(), 16)
        order = list(range(1, 25))
        random.Random(seed).shuffle(order)
        return order


CFG = Config()


class Handler(SimpleHTTPRequestHandler):
    server_version = "Adventskalender/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC_DIR), **kwargs)

    # --- helpers -----------------------------------------------------------
    def send_json(self, payload: object, status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:  # kompaktere Logs
        sys.stderr.write(f"[{CFG.instance}] {self.address_string()} {fmt % args}\n")

    # --- routing -----------------------------------------------------------
    def do_GET(self) -> None:
        url = urlsplit(self.path)
        path = url.path
        self.sim_today = parse_qs(url.query).get("today", [None])[0]
        if path == "/healthz":
            return self.send_json({"ok": True})
        if path == "/api/calendar":
            return self.api_calendar()
        if path == "/api/music":
            return self.api_music_list()
        if path.startswith("/api/music/"):
            return self.api_music_file(unquote(path.removeprefix("/api/music/")))
        if path.startswith("/api/door-music/"):
            return self.api_door_music(path.removeprefix("/api/door-music/"))
        if path.startswith("/api/door/"):
            return self.api_door(path.removeprefix("/api/door/"))
        if path.startswith("/api/"):
            return self.send_json({"error": "not found"}, HTTPStatus.NOT_FOUND)
        return super().do_GET()

    def api_calendar(self) -> None:
        msgs = CFG.messages()
        music_map = CFG.door_music_map()
        today = CFG.today(self.sim_today)
        days = []
        for day in CFG.door_order():
            unlocked = CFG.is_unlocked(day, today)
            days.append({
                "day": day,
                "unlocked": unlocked,
                "message": msgs.get(str(day)) if unlocked else None,
                "music": CFG.door_music(day, music_map) if unlocked else None,
            })
        self.send_json({
            "title": CFG.title,
            "instance": CFG.instance,
            "year": CFG.year,
            "month": CFG.month,
            "today": today.isoformat(),
            "demo": CFG.demo,
            "days": days,
        })

    def api_music_list(self) -> None:
        mode = CFG.music_mode()
        tracks = []
        if mode == "custom":
            for p in CFG.music_files():
                title = track_title(p) or p.stem
                tracks.append({"title": title, "url": f"api/music/{quote(p.name)}"})
        self.send_json({"mode": mode, "tracks": tracks})

    def api_music_file(self, name: str) -> None:
        if CFG.music_mode() != "custom":
            return self.send_json({"error": "not found"}, HTTPStatus.NOT_FOUND)
        # nur Dateien aus der Liste – kein Path-Traversal möglich
        match = next((p for p in CFG.music_files() if p.name == name), None)
        if match is None:
            return self.send_json({"error": "not found"}, HTTPStatus.NOT_FOUND)
        self.send_audio(match)

    def api_door_music(self, raw: str) -> None:
        try:
            day = int(raw)
        except ValueError:
            return self.send_json({"error": "bad day"}, HTTPStatus.BAD_REQUEST)
        if not 1 <= day <= 24:
            return self.send_json({"error": "bad day"}, HTTPStatus.NOT_FOUND)
        if not CFG.is_unlocked(day, CFG.today(self.sim_today)):
            return self.send_json({"error": "Noch nicht! Geduld 🎄"}, HTTPStatus.FORBIDDEN)
        f = CFG.door_music_file(day) if CFG.music_mode() != "off" else None
        if f is None:
            return self.send_json({"error": "not found"}, HTTPStatus.NOT_FOUND)
        self.send_audio(f)

    def send_audio(self, match: Path) -> None:
        """Audiodatei mit Range-Unterstützung (Springen im Lied)."""
        size = match.stat().st_size
        start, end = 0, size - 1
        status = HTTPStatus.OK
        rng = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", "").strip())
        if rng and (rng.group(1) or rng.group(2)):
            if rng.group(1):
                start = int(rng.group(1))
                end = min(int(rng.group(2)), size - 1) if rng.group(2) else size - 1
            else:  # Suffix: die letzten N Bytes
                start = max(0, size - int(rng.group(2)))
            if start > end or start >= size:
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            status = HTTPStatus.PARTIAL_CONTENT

        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", AUDIO_TYPES[match.suffix.lower()])
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == HTTPStatus.PARTIAL_CONTENT:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Cache-Control", "private, max-age=3600")
        self.end_headers()
        with match.open("rb") as f:
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(65536, remaining))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    return
                remaining -= len(chunk)

    def api_door(self, raw: str) -> None:
        try:
            day = int(raw)
        except ValueError:
            return self.send_json({"error": "bad day"}, HTTPStatus.BAD_REQUEST)
        if not 1 <= day <= 24:
            return self.send_json({"error": "bad day"}, HTTPStatus.NOT_FOUND)
        if not CFG.is_unlocked(day, CFG.today(self.sim_today)):
            return self.send_json({"error": "Noch nicht! Geduld 🎄"}, HTTPStatus.FORBIDDEN)

        img = CFG.image_path(day)
        if img is None:
            if CFG.demo:
                # Demo: zufälliges, aber pro Instanz/Tag stabiles Bild
                self.send_response(HTTPStatus.FOUND)
                self.send_header("Location", f"https://picsum.photos/seed/{CFG.instance}-{day}/800/800")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            return self.send_json({"error": "kein Bild hinterlegt"}, HTTPStatus.NOT_FOUND)

        data = img.read_bytes()
        ctype = mimetypes.guess_type(img.name)[0] or "application/octet-stream"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "private, max-age=3600")
        self.end_headers()
        self.wfile.write(data)


def main() -> None:
    srv = ThreadingHTTPServer((CFG.host, CFG.port), Handler)
    mode = "DEMO (Datum simulierbar)" if CFG.demo else f"live ({CFG.year}-{CFG.month:02d})"
    print(f"🎄 '{CFG.title}' [{CFG.instance}] {mode} auf http://{CFG.host}:{CFG.port}  Daten: {CFG.data}",
          flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
