"""Holt EINMALIG den Tagesverlauf (5-Minuten-Kurse) des letzten Handelstags für die 10 Detail-Aktien.

Quelle: Yahoo-Chart-Schnittstelle (inoffiziell, nur privat nutzbar).
Ergebnis: data/intraday.json (Schlüssel = id der Aktie in data.json).
Je Aktie: sym, cur, tz, date (Handelstag in Börsenzeit), prev (Schlusskurs des Vortags), d = [[Unix-Sekunden, Kurs], ...].
"""
import datetime as dt
import sys
import time

import requests

from common import UA, log, now_iso, save, load

BASE = "https://query1.finance.yahoo.com/v8/finance/chart/"
SYMBOLS = {
    "tsla": "TSLA", "nvda": "NVDA", "amd": "AMD", "nvo": "NVO", "v": "V",
    "ma": "MA", "mcd": "MCD", "nke": "NKE", "ant": "ANT", "ftg": "FTG.VI",
}


def get(url, params=None):
    for attempt in range(4):
        try:
            r = requests.get(url, params=params, headers={"User-Agent": UA}, timeout=40)
        except requests.RequestException as exc:
            log("  Netzfehler:", type(exc).__name__)
            time.sleep(3 * (attempt + 1))
            continue
        if r.status_code == 200:
            return r.status_code, r.json()
        if r.status_code in (404, 400):
            return r.status_code, None
        log("  HTTP", r.status_code, "- Wiederholung")
        time.sleep(5 * (attempt + 1))
    return 0, None


def parse(js):
    """Gibt den Eintrag für data/intraday.json zurück oder None. Nur Punkte des letzten Handelstags."""
    res = (js or {}).get("chart", {}).get("result")
    if not res:
        return None
    res = res[0]
    meta = res.get("meta", {})
    ts = res.get("timestamp") or []
    closes = ((res.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    off = int(meta.get("gmtoffset") or 0)
    pts = []
    for t, c in zip(ts, closes):
        if c is None or c <= 0:
            continue
        pts.append((int(t), round(float(c), 4 if c < 10 else 2)))
    if len(pts) < 2:
        return None
    day = lambda t: dt.datetime.fromtimestamp(t + off, dt.timezone.utc).date().isoformat()
    last_day = day(pts[-1][0])
    pts = [p for p in pts if day(p[0]) == last_day]
    if len(pts) < 2:
        return None
    prev = meta.get("chartPreviousClose") or meta.get("previousClose")
    return {
        "cur": meta.get("currency"), "tz": meta.get("exchangeTimezoneName"), "date": last_day,
        "prev": round(float(prev), 4 if prev < 10 else 2) if prev else None,
        "d": [[t, c] for t, c in pts],
    }


def fetch(sym):
    code, js = get(BASE + sym, {"range": "1d", "interval": "5m", "includePrePost": "false"})
    entry = parse(js)
    if entry is None:
        log(f"{sym}: kein Tagesverlauf (HTTP {code})")
        return None
    entry["sym"] = sym
    d = entry["d"]
    log(f"{sym}: {len(d)} Punkte am {entry['date']} ({entry['tz']}), erster {d[0][1]}, letzter {d[-1][1]}, Vortag {entry['prev']} {entry['cur']}")
    return entry


def main():
    out, bad = {}, []
    base = load("charts.json", {}) or {}
    for sid, sym in SYMBOLS.items():
        sym = ((base.get("s") or {}).get(sid) or {}).get("sym") or sym
        entry = fetch(sym)
        time.sleep(1.2)
        if entry:
            out[sid] = entry
        else:
            bad.append(sid)
    save("intraday.json", {"fetched": now_iso(), "src": "Yahoo Finance (inoffizielle Schnittstelle), 5-Minuten-Kurse des letzten Handelstags", "s": out})
    log("fertig:", len(out), "von", len(SYMBOLS), "Aktien; ohne Daten:", bad or "keine")
    return 0 if out else 1


if __name__ == "__main__":
    sys.exit(main())
