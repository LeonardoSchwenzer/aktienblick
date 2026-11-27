"""Gemeinsame Helfer für die Aktienblick-Skripte."""
import datetime as dt
import json
import os
import sys
import time

import requests

UA = "Mozilla/5.0 (compatible; AktienblickBot/1.0; +https://github.com/LeonardoSchwenzer/aktienblick)"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
SITE_URL = "https://leonardoschwenzer.github.io/aktienblick"


def now_iso():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def log(*args):
    print(*args, flush=True)


def load(name, default=None):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save(name, obj):
    path = os.path.join(DATA, name)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def fetch_live(name):
    """Holt eine Datendatei von der veröffentlichten Seite.

    Dient als Basis, falls ein Lauf nur teilweise klappt (die Datei liegt nicht im Repo).
    """
    try:
        r = requests.get(f"{SITE_URL}/data/{name}", headers={"User-Agent": UA}, timeout=20)
        if r.ok:
            return r.json()
    except (requests.RequestException, ValueError):
        pass
    return None


def get_key():
    key = os.environ.get("FINNHUB_KEY", "").strip()
    if not key:
        sys.exit("FINNHUB_KEY fehlt (Repo-Secret nicht gesetzt oder nicht durchgereicht).")
    return key


class Finnhub:
    """Dünner Finnhub-Client mit Tempolimit. Der Schlüssel geht nur im Header raus, nie in die Logs."""

    BASE = "https://finnhub.io/api/v1"

    def __init__(self, key, per_minute=50):
        self.gap = 60.0 / per_minute
        self.last = 0.0
        self.calls = 0
        self.session = requests.Session()
        self.session.headers.update({"X-Finnhub-Token": key, "User-Agent": UA})

    def get(self, path, **params):
        """Gibt (status, daten) zurück. status 0 = Netzwerkfehler, daten None bei Fehlern."""
        status = 0
        for attempt in range(4):
            wait = self.gap - (time.time() - self.last)
            if wait > 0:
                time.sleep(wait)
            self.last = time.time()
            self.calls += 1
            try:
                r = self.session.get(f"{self.BASE}/{path}", params=params, timeout=25)
            except requests.RequestException as exc:
                status = 0
                log("  Netzwerkfehler:", type(exc).__name__)
                time.sleep(3 * (attempt + 1))
                continue
            status = r.status_code
            if status == 429:
                log("  Limit erreicht (429), warte 30 s")
                time.sleep(30)
                continue
            if status in (401, 403, 404):
                return status, None
            if r.ok:
                try:
                    return status, r.json()
                except ValueError:
                    return status, None
            time.sleep(3 * (attempt + 1))
        return status, None
