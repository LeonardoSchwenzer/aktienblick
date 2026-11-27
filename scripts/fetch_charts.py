"""Holt einmalig Kursverläufe für die 10 Detail-Aktien (Yahoo-Chart-Schnittstelle, inoffiziell).

Je Aktie: Tagesschlusskurse der letzten 12 Monate ("d") und Monatskurse seit Börsenstart ("m").
Ergebnis: data/charts.json (Schlüssel = id der Aktie in data.json).
"""
import datetime as dt
import sys
import time

import requests

from common import UA, log, now_iso, save

BASE = "https://query1.finance.yahoo.com/v8/finance/chart/"
SEARCH = "https://query2.finance.yahoo.com/v1/finance/search"
SYMBOLS = {
    "tsla": ["TSLA"], "nvda": ["NVDA"], "amd": ["AMD"], "nvo": ["NVO"], "v": ["V"],
    "ma": ["MA"], "mcd": ["MCD"], "nke": ["NKE"], "ant": ["ANT"],
    "ftg": ["FTG.VI", "FTG.DE", "FTG.F"],
}
ISO = lambda t: dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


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


def parse(js, monthly=False):
    """Gibt (meta, punkte) zurück; punkte = [[Datum, Schluss], ...] aufsteigend, ohne Lücken."""
    res = js["chart"]["result"][0]
    meta = res.get("meta", {})
    ts = res.get("timestamp") or []
    closes = res["indicators"]["quote"][0].get("close") or []
    off = int(meta.get("gmtoffset") or 0)
    by = {}
    for t, c in zip(ts, closes):
        if c is None or c <= 0:
            continue
        day = dt.datetime.fromtimestamp(t + off, dt.timezone.utc).date().isoformat()
        by[day[:7] if monthly else day] = round(float(c), 4 if c < 10 else 2)
    return meta, [[k, by[k]] for k in sorted(by)]


def find_ftg():
    """Sucht das Yahoo-Kürzel der Fit Group AG über die Suche (ISIN, dann Name)."""
    out = []
    for q in ("DE000A426PD9", "Fit Group AG"):
        code, js = get(SEARCH, {"q": q, "quotesCount": 8, "newsCount": 0})
        for it in (js or {}).get("quotes", []):
            log("  Suche", q, "->", it.get("symbol"), it.get("shortname"), it.get("exchDisp"))
            if it.get("quoteType") == "EQUITY" and "fit" in str(it.get("shortname", "")).lower() + str(it.get("longname", "")).lower():
                out.append(it["symbol"])
        time.sleep(1)
    return out


def fetch(sym):
    code, js = get(BASE + sym, {"range": "1y", "interval": "1d"})
    if not js or not js.get("chart", {}).get("result"):
        log(f"{sym}: kein Tagesverlauf (HTTP {code})")
        return None
    meta, d = parse(js)
    time.sleep(1.2)
    code2, js2 = get(BASE + sym, {"range": "max", "interval": "1mo"})
    m = []
    if js2 and js2.get("chart", {}).get("result"):
        m = parse(js2, monthly=True)[1]
    else:
        log(f"{sym}: kein Monatsverlauf (HTTP {code2})")
    first = meta.get("firstTradeDate")
    entry = {
        "sym": sym, "name": meta.get("longName") or meta.get("shortName") or "", "cur": meta.get("currency"),
        "first": ISO(first)[:10] if first else None, "last": meta.get("regularMarketPrice"),
        "lt": ISO(meta["regularMarketTime"]) if meta.get("regularMarketTime") else None, "d": d, "m": m,
    }
    log(f"{sym}: {len(d)} Tage ({d[0][0] if d else '-'} bis {d[-1][0] if d else '-'}), {len(m)} Monate, "
        f"letzter Schluss {d[-1][1] if d else '-'}, Börsenpreis {entry['last']} {entry['cur']}, Name '{entry['name']}', erster Handel {entry['first']}")
    return entry


def main():
    out, bad = {}, []
    for sid, syms in SYMBOLS.items():
        cand = list(syms)
        entry = None
        for sym in cand:
            entry = fetch(sym)
            time.sleep(1.2)
            if entry and entry["d"]:
                break
            entry = None
        if entry is None and sid == "ftg":
            for sym in find_ftg():
                entry = fetch(sym)
                if entry and entry["d"]:
                    break
                entry = None
        if entry:
            out[sid] = entry
        else:
            bad.append(sid)
    save("charts.json", {"fetched": now_iso(), "src": "Yahoo Finance (inoffizielle Schnittstelle), Tagesschlusskurse", "s": out})
    log("fertig:", len(out), "von", len(SYMBOLS), "Aktien; ohne Daten:", bad or "keine")
    return 0 if out else 1


if __name__ == "__main__":
    sys.exit(main())
