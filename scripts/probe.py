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
                if len(t) >= 80:
                    cols = [str(c[-1]) if isinstance(c, tuple) else str(c) for c in t.columns]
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


if __name__ == "__main__":
    for fn in (probe_wikipedia, probe_finnhub, probe_other):
        try:
            fn()
        except Exception as exc:  # noqa: BLE001
            log(fn.__name__, "ABGEBROCHEN:", type(exc).__name__, str(exc)[:200])
    sys.exit(0)
