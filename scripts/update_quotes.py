"""Holt Kurse für alle Titel aus data/universe.json und schreibt data/quotes.json.

Aufruf:  FINNHUB_KEY=... python scripts/update_quotes.py
Format:  {"updated": ISO, "ok": n, "fail": n, "q": {"AAPL": [Kurs, Änderung_%, Unix-Zeit]}}
"""
import sys
import time

from common import Finnhub, fetch_live, get_key, load, log, now_iso, save

MAX_SECONDS = 40 * 60


def ordered_symbols():
    uni = load("universe.json")
    if not uni:
        sys.exit("universe.json fehlt")
    cur = [s["tk"] for s in (load("curated.json", {"stocks": []}) or {}).get("stocks", [])]
    items = uni["items"]
    stocks = [e["s"] for e in items if e["t"] == "stock"]
    etfs = [e["s"] for e in items if e["t"] == "etf"]
    seen, out = set(), []
    for sym in [c for c in cur if c in set(stocks)] + stocks + etfs:
        if sym not in seen:
            seen.add(sym)
            out.append(sym)
    return out


def main(client=None, base=None):
    symbols = ordered_symbols()
    client = client or Finnhub(get_key(), per_minute=50)
    if base is None:
        base = fetch_live("quotes.json") or load("quotes.json") or {}
    wanted = set(symbols)
    quotes = {k: v for k, v in (base.get("q") or {}).items() if k in wanted}
    t0, ok, fail = time.time(), 0, 0
    for i, sym in enumerate(symbols):
        if time.time() - t0 > MAX_SECONDS:
            log("Zeitlimit erreicht, Rest bleibt auf altem Stand.")
            break
        status, d = client.get("quote", symbol=sym)
        if status in (401, 403) and ok == 0:
            sys.exit(f"Finnhub lehnt den Schlüssel ab (HTTP {status}).")
        if d and d.get("c"):
            quotes[sym] = [round(float(d["c"]), 4), round(float(d.get("dp") or 0), 3), int(d.get("t") or 0)]
            ok += 1
        else:
            fail += 1
        if (i + 1) % 100 == 0:
            log(f"  {i + 1}/{len(symbols)} (ok {ok}, ohne Daten {fail})")
    log(f"Fertig: {ok} Kurse neu, {fail} ohne Daten, {len(quotes)} insgesamt, {client.calls} Aufrufe.")
    if ok == 0:
        sys.exit("Kein einziger Kurs erhalten, alte Daten bleiben.")
    save("quotes.json", {"updated": now_iso(), "ok": ok, "fail": fail, "q": quotes})


if __name__ == "__main__":
    main()
