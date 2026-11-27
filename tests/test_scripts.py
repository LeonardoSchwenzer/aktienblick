"""Offline-Tests für die Pipeline-Skripte (kein Netz nötig).  Aufruf: python tests/test_scripts.py"""
import io
import json
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "scripts"))

import pandas as pd  # noqa: E402

import common  # noqa: E402

TMP = tempfile.mkdtemp()
common.DATA = TMP
shutil.copy(os.path.join(os.path.dirname(HERE), "data", "curated.json"), os.path.join(TMP, "curated.json"))

import build_universe as bu  # noqa: E402
import update_fundamentals as uf  # noqa: E402
import update_quotes as uq  # noqa: E402


def sample_tables():
    sp = pd.DataFrame({"Symbol": [f"S{i}" for i in range(500)] + ["TSLA", "BRK.B"],
                       "Security": [f"Firma {i}" for i in range(502)],
                       "GICS Sector": ["Tech"] * 502})
    nd = pd.DataFrame({"Ticker": [f"N{i}" for i in range(100)] + ["NVDA"],
                       "Company": [f"Nasdaq {i}" for i in range(101)], "GICS Sector": ["Tech"] * 101})
    junk = pd.DataFrame({"a": [1, 2]})
    return [junk, sp], [junk, nd]


def test_universe():
    sp_t, nd_t = sample_tables()
    sp = bu.parse_index(sp_t, "Symbol", 400, 600)
    nd = bu.parse_index(nd_t, "Ticker", 90, 130)
    assert len(sp) == 502 and len(nd) == 101
    etfs = bu.etf_list()
    assert 95 <= len(etfs) <= 110, len(etfs)
    assert len({s for s, _ in etfs}) == len(etfs), "doppelte ETF-Symbole"
    cur = json.load(open(os.path.join(TMP, "curated.json")))["stocks"]
    items = bu.merge(sp, nd, etfs, cur)
    by = {e["s"]: e for e in items}
    assert "FTG" not in by and "NVO" in by and "ANT" in by
    assert by["TSLA"]["i"] == ["sp500"] and by["NVDA"]["i"] == ["ndx"]
    assert by["SPY"]["t"] == "etf"
    common.save("universe.json", {"updated": "x", "items": items})
    print("universe ok:", len(items), "Titel, ETFs:", len(etfs))


class FakeClient:
    calls = 0

    def __init__(self, pt_status=403):
        self.pt_status = pt_status

    def get(self, path, **p):
        self.calls += 1
        sym = p.get("symbol", "")
        if path == "quote":
            if sym == "N5":
                return 200, {"c": 0, "dp": None, "t": 0}
            return 200, {"c": 100.123456, "dp": 1.234567, "t": 1790000000}
        if path == "stock/metric":
            return 200, {"metric": {"52WeekHigh": 150, "peTTM": 25.5, "foo": 1, "revenueGrowthQuarterlyYoy": 12.3}}
        if path == "stock/recommendation":
            return 200, [{"period": "2026-10-01", "strongBuy": 1, "buy": 2, "hold": 3, "sell": 0, "strongSell": 0},
                         {"period": "2026-11-01", "strongBuy": 5, "buy": 6, "hold": 7, "sell": 1, "strongSell": 0}]
        if path == "stock/earnings":
            return 200, [{"period": "2026-09-30", "actual": 1.5, "estimate": 1.4, "surprisePercent": 7.14}]
        if path == "stock/price-target":
            return (self.pt_status, None) if self.pt_status != 200 else (200, {"targetMean": 120, "targetLow": 90,
                                                                              "targetHigh": 150, "numberOfAnalysts": 20,
                                                                              "lastUpdated": "2026-11-20"})
        return 404, None


def test_quotes():
    uq.main(client=FakeClient(), base={"q": {"S1": [90, 0, 1], "OLD": [1, 0, 1]}})
    q = common.load("quotes.json")
    assert q["ok"] > 500 and q["fail"] == 1, (q["ok"], q["fail"])
    assert q["q"]["S1"][0] == 100.1235 and "OLD" not in q["q"] and "N5" not in q["q"]
    print("quotes ok:", q["ok"], "neu,", q["fail"], "ohne Daten")


def test_fundamentals():
    uf.main(client=FakeClient(pt_status=403))
    f = common.load("fundamentals.json")
    assert f["pt"] is False and f["f"]["S1"]["r"][:5] == [5, 6, 7, 1, 0], f["f"]["S1"]
    assert f["f"]["S1"]["e"][0][3] == 7.14 and "foo" not in f["f"]["S1"]["m"] and "pt" not in f["f"]["S1"]
    uf.main(client=FakeClient(pt_status=200))
    f = common.load("fundamentals.json")
    assert f["pt"] is True and f["f"]["TSLA"]["pt"][0] == 120
    print("fundamentals ok:", len(f["f"]), "Aktien")


if __name__ == "__main__":
    test_universe()
    test_quotes()
    test_fundamentals()
    shutil.rmtree(TMP, ignore_errors=True)
    print("ALLE TESTS OK")
