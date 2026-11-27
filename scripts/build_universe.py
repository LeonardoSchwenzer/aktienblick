"""Baut data/universe.json: S&P 500, Nasdaq-100, ETF-Liste und die Detail-Aktien.

Aufruf:  python scripts/build_universe.py [--if-missing]
"""
import io
import os
import sys

import pandas as pd
import requests

from common import DATA, UA, load, log, now_iso, save

WIKI_SP = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"
NDX_URLS = ["https://en.wikipedia.org/wiki/Nasdaq-100", "https://en.wikipedia.org/wiki/List_of_Nasdaq-100_companies"]
NO_QUOTE = {"FTG"}  # Fit Group (Wien): Finnhub deckt die Börse gratis nicht ab


def tables(url):
    r = requests.get(url, headers={"User-Agent": UA}, timeout=40)
    r.raise_for_status()
    return pd.read_html(io.StringIO(r.text))


def flat(t):
    t.columns = [str(c[-1]) if isinstance(c, tuple) else str(c) for c in t.columns]
    return t


def clean(sym):
    return str(sym).strip().upper().replace(" ", "")


def parse_index(tabs, sym_col, min_rows, max_rows):
    for t in tabs:
        t = flat(t)
        if sym_col in t.columns and min_rows <= len(t) <= max_rows:
            name_col = next((c for c in ("Security", "Company") if c in t.columns), t.columns[0])
            sec_col = "GICS Sector" if "GICS Sector" in t.columns else None
            rows = []
            for _, r in t.iterrows():
                sym = clean(r[sym_col])
                if not sym or sym == "NAN":
                    continue
                rows.append({"s": sym, "n": str(r[name_col]).strip(),
                             "sec": str(r[sec_col]).strip() if sec_col else ""})
            return rows
    raise RuntimeError(f"Tabelle mit Spalte {sym_col} nicht gefunden")


def fetch_ndx():
    for url in NDX_URLS:
        try:
            return parse_index(tables(url), "Ticker", 90, 130)
        except Exception as exc:  # noqa: BLE001
            log("Nasdaq-100 nicht lesbar aus", url, "-", type(exc).__name__, str(exc)[:100])
    log("WARNUNG: Nasdaq-100 nicht gefunden, es gibt nur S&P 500 und ETFs.")
    return []


def etf_list():
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "etfs.txt")
    out = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and "|" in line:
                sym, name = line.split("|", 1)
                out.append((clean(sym), name.strip()))
    return out


def merge(sp, ndx, etfs, curated_stocks):
    items = {}

    def add(sym, name, typ, idx, sec=""):
        e = items.setdefault(sym, {"s": sym, "n": name, "t": typ, "i": [], "sec": sec})
        if idx and idx not in e["i"]:
            e["i"].append(idx)

    for r in sp:
        add(r["s"], r["n"], "stock", "sp500", r["sec"])
    for r in ndx:
        add(r["s"], r["n"], "stock", "ndx", r["sec"])
    for sym, name in etfs:
        add(sym, name, "etf", "etf")
    for s in curated_stocks:
        if s["tk"] not in NO_QUOTE:
            add(s["tk"], s["name"], "stock", None, s.get("sector", ""))
    return sorted(items.values(), key=lambda e: e["s"])


def build():
    sp = parse_index(tables(WIKI_SP), "Symbol", 400, 600)
    ndx = fetch_ndx()
    curated = (load("curated.json", {"stocks": []}) or {}).get("stocks", [])
    items = merge(sp, ndx, etf_list(), curated)
    log(f"S&P 500: {len(sp)}, Nasdaq-100: {len(ndx)}, gesamt mit ETFs: {len(items)}")
    return {"updated": now_iso(), "items": items}


def main():
    if "--if-missing" in sys.argv and load("universe.json"):
        log("universe.json vorhanden, nichts zu tun.")
        return
    try:
        save("universe.json", build())
    except Exception as exc:  # noqa: BLE001
        log("Universum konnte nicht gebaut werden:", type(exc).__name__, str(exc)[:200])
        if load("universe.json"):
            log("Alte universe.json bleibt bestehen.")
            return
        sys.exit(1)


if __name__ == "__main__":
    os.makedirs(DATA, exist_ok=True)
    main()
