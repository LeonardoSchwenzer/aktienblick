"""Prüft auf dem GitHub-Runner, welche Datenquellen erreichbar sind und was der Gratis-Schlüssel liefert.

Gibt nur Statuscodes und kleine Stichproben aus, nie den Schlüssel. Ausgabe landet in logs/probe.txt.
"""
import io
import os
import sys

import requests

from common import UA, Finnhub, log


def section(title):
    log("")
    log("== " + title)


def short(obj, n=400):
    s = repr(obj)
    return s if len(s) <= n else s[:n] + " …"


def probe_wikipedia():
    section("Wikipedia-Listen")
    import pandas as pd
    for name, url in (("S&P 500", "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"),
                      ("Nasdaq-100", "https://en.wikipedia.org/wiki/Nasdaq-100")):
        try:
            r = requests.get(url, headers={"User-Agent": UA}, timeout=40)
            log(name, "HTTP", r.status_code)
            tabs = pd.read_html(io.StringIO(r.text))
            for i, t in enumerate(tabs):
                cols = [str(c[-1]) if isinstance(c, tuple) else str(c) for c in t.columns]
                if len(t) >= 80 or name == "Nasdaq-100":
                    log(f"  Tabelle {i}: {len(t)} Zeilen, Spalten {cols[:6]}")
        except Exception as exc:  # noqa: BLE001
            log(name, "FEHLER", type(exc).__name__, str(exc)[:150])


def probe_finnhub():
    section("Finnhub (Gratisschlüssel)")
    key = os.environ.get("FINNHUB_KEY", "").strip()
    log("Schlüssel gesetzt:", "ja" if key else "NEIN")
    if not key:
        return
    c = Finnhub(key, per_minute=50)
    for sym in ("AAPL", "SPY", "NVO", "SAP.DE", "7203.T", "NESN.SW", "ASML.AS"):
        st, d = c.get("quote", symbol=sym)
        log(f"quote {sym}: HTTP {st}, {short(d, 160)}")
    st, d = c.get("stock/metric", symbol="AAPL", metric="all")
    m = (d or {}).get("metric") or {}
    log(f"stock/metric AAPL: HTTP {st}, {len(m)} Felder")
    for k in ("52WeekHigh", "52WeekLow", "forwardPE", "peTTM", "peBasicExclExtraTTM", "peNormalizedAnnual",
              "revenueGrowthQuarterlyYoy", "revenueGrowthTTMYoy", "epsGrowthTTMYoy", "marketCapitalization",
              "dividendYieldIndicatedAnnual", "beta"):
        log(f"  {k}: {m.get(k)}")
    for path in ("stock/recommendation", "stock/earnings", "stock/price-target", "stock/profile2"):
        st, d = c.get(path, symbol="AAPL")
        log(f"{path} AAPL: HTTP {st}, {short(d[0] if isinstance(d, list) and d else d, 300)}")
    st, d = c.get("stock/metric", symbol="SPY", metric="all")
    log(f"stock/metric SPY (ETF): HTTP {st}, {len(((d or {}).get('metric') or {}))} Felder")


def probe_other():
    section("Andere Quellen für internationale Titel")
    tests = [
        ("Yahoo chart SAP.DE", "https://query1.finance.yahoo.com/v8/finance/chart/SAP.DE?range=1d&interval=1h"),
        ("Yahoo chart 7203.T", "https://query1.finance.yahoo.com/v8/finance/chart/7203.T?range=1d&interval=1h"),
        ("Stooq sap.de", "https://stooq.com/q/l/?s=sap.de&f=sd2t2ohlcv&h&e=csv"),
        ("iShares URTH Holdings",
         "https://www.ishares.com/us/products/239696/ishares-msci-world-etf/1467271812596.ajax"
         "?fileType=csv&fileName=URTH_holdings&dataType=fund"),
    ]
    for name, url in tests:
        try:
            r = requests.get(url, headers={"User-Agent": UA}, timeout=40)
            body = r.text[:300].replace("\n", " | ")
            log(f"{name}: HTTP {r.status_code}, {len(r.text)} Zeichen, Anfang: {body}")
        except Exception as exc:  # noqa: BLE001
            log(f"{name}: FEHLER {type(exc).__name__}")


def probe_more():
    import re
    import time
    section("Nasdaq-100 über Nasdaq-Schnittstelle")
    try:
        r = requests.get("https://api.nasdaq.com/api/quote/list-type/nasdaq100",
                         headers={"User-Agent": UA, "Accept": "application/json"}, timeout=40)
        log("api.nasdaq.com HTTP", r.status_code, short(r.text[:300], 300))
        rows = (((r.json().get("data") or {}).get("data") or {}).get("rows")) or []
        log("  Zeilen:", len(rows), short(rows[:2], 300))
    except Exception as exc:  # noqa: BLE001
        log("api.nasdaq.com FEHLER", type(exc).__name__, str(exc)[:150])

    section("Nasdaq-100: Alternativseite")
    try:
        import pandas as pd
        r = requests.get("https://en.wikipedia.org/wiki/List_of_Nasdaq-100_companies", headers={"User-Agent": UA}, timeout=40)
        log("List_of_Nasdaq-100_companies HTTP", r.status_code)
        for i, t in enumerate(pd.read_html(io.StringIO(r.text))):
            cols = [str(c[-1]) if isinstance(c, tuple) else str(c) for c in t.columns]
            if len(t) >= 80:
                log(f"  Tabelle {i}: {len(t)} Zeilen, Spalten {cols[:6]}")
    except Exception as exc:  # noqa: BLE001
        log("Alternativseite FEHLER", type(exc).__name__, str(exc)[:150])

    section("iShares MSCI World: Download-Link auf der Produktseite suchen")
    try:
        r = requests.get("https://www.ishares.com/us/products/239696/ishares-msci-world-etf",
                         headers={"User-Agent": UA}, timeout=40)
        log("Produktseite HTTP", r.status_code, len(r.text), "Zeichen")
        links = set(re.findall(r'[\w/\-\.]*\.ajax\?[^"\'\s<>]*fileType=csv[^"\'\s<>]*', r.text))
        for link in list(links)[:6]:
            log("  Link:", link[:300])
        if not links:
            log("  kein CSV-Link gefunden")
            for mt in list(re.finditer(r'.{80}(?:fileType|\\.ajax|holdings).{100}', r.text))[:8]:
                log("  Muster:", mt.group(0).replace("\n", " ")[:220])
    except Exception as exc:  # noqa: BLE001
        log("iShares FEHLER", type(exc).__name__, str(exc)[:150])

    section("Yahoo: Felder und Dauerlast (40 Aufrufe)")
    try:
        r = requests.get("https://query1.finance.yahoo.com/v8/finance/chart/SAP.DE?range=5d&interval=1d",
                         headers={"User-Agent": UA}, timeout=30)
        meta = r.json()["chart"]["result"][0]["meta"]
        keep = {k: meta.get(k) for k in ("currency", "symbol", "regularMarketPrice", "chartPreviousClose",
                                         "previousClose", "regularMarketTime", "exchangeName")}
        log("SAP.DE meta:", keep)
    except Exception as exc:  # noqa: BLE001
        log("Yahoo meta FEHLER", type(exc).__name__, str(exc)[:150])
    for sy in ("SAP.DE", "7203.T"):
        try:
            meta = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sy}?range=1d&interval=1d",
                                headers={"User-Agent": UA}, timeout=30).json()["chart"]["result"][0]["meta"]
            log(f"{sy} (range=1d):", {k: meta.get(k) for k in ("regularMarketPrice", "chartPreviousClose", "previousClose")})
        except Exception as exc:  # noqa: BLE001
            log(sy, "FEHLER", type(exc).__name__)
    syms = ["SAP.DE", "SIE.DE", "ALV.DE", "MC.PA", "OR.PA", "AIR.PA", "NESN.SW", "ROG.SW", "NOVN.SW", "ASML.AS",
            "ULVR.L", "SHEL.L", "AZN.L", "HSBA.L", "7203.T", "6758.T", "9984.T", "0700.HK", "9988.HK", "BHP.AX",
            "CBA.AX", "RY.TO", "SHOP.TO", "TD.TO", "NOVO-B.CO", "VOLV-B.ST", "ERIC-B.ST", "ENEL.MI", "ISP.MI", "SAN.MC",
            "BBVA.MC", "ITX.MC", "SAND.ST", "DSV.CO", "ABBN.SW", "UBSG.SW", "ZURN.SW", "DTE.DE", "BAS.DE", "BMW.DE"]
    codes, t0 = {}, time.time()
    for sy in syms:
        try:
            rr = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sy}?range=1d&interval=1d",
                              headers={"User-Agent": UA}, timeout=30)
            codes[rr.status_code] = codes.get(rr.status_code, 0) + 1
        except Exception as exc:  # noqa: BLE001
            codes[type(exc).__name__] = codes.get(type(exc).__name__, 0) + 1
        time.sleep(0.5)
    log(f"Yahoo {len(syms)} Aufrufe in {time.time() - t0:.0f} s, Statuscodes: {codes}")


if __name__ == "__main__":
    for fn in (probe_wikipedia, probe_finnhub, probe_other, probe_more):
        try:
            fn()
        except Exception as exc:  # noqa: BLE001
            log(fn.__name__, "ABGEBROCHEN:", type(exc).__name__, str(exc)[:200])
    sys.exit(0)
