"""Holt Kennzahlen, Analystenurteile und Quartalsüberraschungen und schreibt data/fundamentals.json.

Aufruf:  FINNHUB_KEY=... python scripts/update_fundamentals.py
Format:  {"updated": ISO, "pt": bool, "f": {"AAPL": {"m": {...}, "r": [...], "e": [...], "pt": [...]}}}
  m  : Kennzahlen (nur vorhandene Felder)
  r  : [strongBuy, buy, hold, sell, strongSell, Periode]
  e  : bis zu 4 Quartale: [Periode, Ist, Erwartung, Überraschung_%]
  pt : [Mittel, Tief, Hoch, Anzahl, Datum] (nur wenn der Gratisplan Kursziele liefert)
"""
import sys
import time

from common import Finnhub, get_key, load, log, now_iso, save

MAX_SECONDS = 110 * 60
M_KEYS = [
    "52WeekHigh", "52WeekLow", "forwardPE", "peTTM", "peBasicExclExtraTTM", "peNormalizedAnnual",
    "revenueGrowthQuarterlyYoy", "revenueGrowthTTMYoy", "epsGrowthTTMYoy", "marketCapitalization",
    "dividendYieldIndicatedAnnual", "beta",
]


def num(v, nd=4):
    return round(v, nd) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def parse_metric(d):
    m = (d or {}).get("metric") or {}
    return {k: num(m[k]) for k in M_KEYS if num(m.get(k)) is not None}


def parse_reco(d):
    if not isinstance(d, list) or not d:
        return None
    r = sorted(d, key=lambda x: x.get("period", ""), reverse=True)[0]
    return [int(r.get(k) or 0) for k in ("strongBuy", "buy", "hold", "sell", "strongSell")] + [r.get("period", "")]


def parse_earnings(d):
    if not isinstance(d, list) or not d:
        return None
    rows = sorted(d, key=lambda x: x.get("period", ""), reverse=True)[:4]
    return [[r.get("period", ""), num(r.get("actual")), num(r.get("estimate")), num(r.get("surprisePercent"), 2)]
            for r in rows]


def parse_target(d):
    if not isinstance(d, dict) or not d.get("targetMean"):
        return None
    return [num(d.get("targetMean"), 2), num(d.get("targetLow"), 2), num(d.get("targetHigh"), 2),
            d.get("numberOfAnalysts"), d.get("lastUpdated", "")]


def main(client=None):
    uni = load("universe.json")
    if not uni:
        sys.exit("universe.json fehlt")
    client = client or Finnhub(get_key(), per_minute=50)
    stocks = [e["s"] for e in uni["items"] if e["t"] == "stock"]
    cur = [s["tk"] for s in (load("curated.json", {"stocks": []}) or {}).get("stocks", [])]
    symbols = [c for c in cur if c in set(stocks)] + [s for s in stocks if s not in set(cur)]
    wanted = set(symbols)
    old = load("fundamentals.json", {}) or {}
    result = {}
    use_pt = True
    t0, done = time.time(), 0
    for sym in symbols:
        if time.time() - t0 > MAX_SECONDS:
            log("Zeitlimit erreicht, Rest bleibt auf altem Stand.")
            break
        entry = {}
        st, d = client.get("stock/metric", symbol=sym, metric="all")
        if st in (401, 403) and done == 0:
            sys.exit(f"Finnhub lehnt den Schlüssel ab (HTTP {st}).")
        entry["m"] = parse_metric(d)
        st, d = client.get("stock/recommendation", symbol=sym)
        r = parse_reco(d)
        if r:
            entry["r"] = r
        st, d = client.get("stock/earnings", symbol=sym)
        e = parse_earnings(d)
        if e:
            entry["e"] = e
        if use_pt:
            st, d = client.get("stock/price-target", symbol=sym)
            if st == 403:
                use_pt = False
                log("Kursziele sind im Gratisplan nicht enthalten (HTTP 403), werden übersprungen.")
            else:
                p = parse_target(d)
                if p:
                    entry["pt"] = p
        empty = not entry.get("m") and "r" not in entry and "e" not in entry and "pt" not in entry
        if empty and sym in (old.get("f") or {}):
            log(f"  {sym}: keine neuen Daten, alter Stand bleibt")
        else:
            result[sym] = entry
        done += 1
        if done % 100 == 0:
            log(f"  {done}/{len(symbols)}")
            save("fundamentals.json", {"updated": now_iso(), "pt": use_pt, "f": {**(old.get("f") or {}), **result}})
    merged = {k: v for k, v in {**(old.get("f") or {}), **result}.items() if k in wanted}
    log(f"Fertig: {done} Titel, {client.calls} Aufrufe, Kursziele {'ja' if use_pt else 'nein'}.")
    if done == 0:
        sys.exit("Nichts geholt.")
    save("fundamentals.json", {"updated": now_iso(), "pt": use_pt, "f": merged})


if __name__ == "__main__":
    main()
