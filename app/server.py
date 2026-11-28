#!/usr/bin/env python3
"""Adventskalender – kleiner Webserver ohne externe Abhängigkeiten.

Eine Instanz = ein Prozess/Container mit eigenem Datenverzeichnis.
Konfiguration ausschließlich über Umgebungsvariablen:

  KALENDER_TITLE      Titel der Seite                  (Default: "Adventskalender")
  KALENDER_INSTANCE   Kurzname der Instanz             (Default: "default")
  KALENDER_DATA       Datenverzeichnis                 (Default: /data)
                      erwartet  images/01.jpg … images/24.jpg  (jpg/jpeg/png/webp/gif/avif)
                      optional  messages.json  {"1": "Text zu Tag 1", ...}
  KALENDER_YEAR       Jahr des Kalenders               (Default: aktuelles Jahr)
  KALENDER_MONTH      Monat, in dem geöffnet wird      (Default: 12)
  KALENDER_TZ         Zeitzone                         (Default: Europe/Berlin)
  KALENDER_DEMO       1 = Demo: Datum im Browser simulierbar (?today=YYYY-MM-DD)
                      + Zufallsbilder für fehlende Bilder
  KALENDER_TODAY      feste Vorgabe für "heute" (YYYY-MM-DD), z. B. 2026-12-13.
                      Im Demo-Modus Startwert der Simulation.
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
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

STATIC_DIR = Path(__file__).resolve().parent / "static"
IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif")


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
        if path.startswith("/api/door/"):
            return self.api_door(path.removeprefix("/api/door/"))
        if path.startswith("/api/"):
            return self.send_json({"error": "not found"}, HTTPStatus.NOT_FOUND)
        return super().do_GET()

    def api_calendar(self) -> None:
        msgs = CFG.messages()
        today = CFG.today(self.sim_today)
        days = []
        for day in CFG.door_order():
            unlocked = CFG.is_unlocked(day, today)
            days.append({
                "day": day,
                "unlocked": unlocked,
                "message": msgs.get(str(day)) if unlocked else None,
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
