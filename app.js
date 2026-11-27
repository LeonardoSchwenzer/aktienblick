(function () {
  "use strict";

  /* ---------- Hilfsfunktionen ---------- */
  var AS_OF = new Date();
  var app = document.getElementById("app");
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var nf1 = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf0 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
  var nf2 = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function pct(v) { var x = v * 100; return (x > 0.0499 ? "+" : (x < -0.0499 ? "−" : "")) + nf1.format(Math.abs(x)) + " %"; }
  function money(v, cur) {
    var frac = Math.abs(v - Math.round(v)) < 0.005 ? 0 : 2;
    return new Intl.NumberFormat("de-DE", { style: "currency", currency: cur || "USD", minimumFractionDigits: frac, maximumFractionDigits: 2 }).format(v);
  }
  function fd(iso, withYear) { var p = iso.split("-"); return p[2] + "." + p[1] + "." + (withYear ? p[0] : ""); }
  function isoDate(unix) { return new Date(unix * 1000).toISOString().slice(0, 10); }
  function stamp(d) {
    if (!(d instanceof Date)) { d = new Date(d); }
    if (isNaN(d)) { return ""; }
    return new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d).replace(",", "");
  }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
  function store(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function recall(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }

  var TONE = { pos: { g: "▲", w: "positiv" }, neu: { g: "◆", w: "neutral" }, neg: { g: "▼", w: "negativ" }, na: { g: "–", w: "offen" } };
  var QL = {
    sp: { l: "stark positiv", t: "pos", g: "▲▲", r: 2 },
    p:  { l: "positiv", t: "pos", g: "▲", r: 1 },
    m:  { l: "gemischt", t: "neu", g: "◆", r: 0 },
    n:  { l: "negativ", t: "neg", g: "▼", r: -1 },
    na: { l: "keine Quartalszahlen", t: "na", g: "–", r: -9 }
  };
  var RES = {
    beat: ["pos", "▲", "Übertroffen"], miss: ["neg", "▼", "Verfehlt"], inl: ["neu", "◆", "Im Rahmen"],
    good: ["pos", "▲", "Positiv"], bad: ["neg", "▼", "Negativ"], watch: ["neu", "◆", "Beobachten"], info: ["na", "–", "Info"]
  };
  function chip(t, text, g) { return '<span class="chip t-' + t + '"><span aria-hidden="true">' + g + "</span>" + esc(text) + "</span>"; }

  /* ---------- Daten ---------- */
  var D = { entries: [], by: {}, quotes: {}, qUpdated: "", fund: {}, fUpdated: "", pt: false, hasUni: false };

  function upside(s) { return s.t.avg / s.price - 1; }
  function potTone(u) { return u >= 0.15 ? "pos" : (u >= 0.03 ? "neu" : "neg"); }
  function daysOld(s) { return (AS_OF - new Date(s.pdate + "T12:00:00")) / 86400000; }
  function isOld(s) { return !!s.est || daysOld(s) > 5; }

  /* Ampeln für die Detail-Aktien (Handrecherche) */
  function signals(s) {
    var u = upside(s), ql = QL[s.q.v];
    return [
      { lab: "Quartalszahlen", tone: ql.t, word: ql.l, g: ql.g, big: s.q.head, sub: s.q.dateText || (s.q.period + " · " + fd(s.q.date, true)) },
      { lab: "Kurspotenzial", tone: potTone(u), big: pct(u), sub: "Ø-Ziel " + money(s.t.avg, s.cur) + " vs. Kurs " + (s.est ? "≈ " : "") + money(s.price, s.cur) },
      { lab: "Analysten", tone: s.cs.tone, big: s.cs.label, sub: s.cs.note },
      { lab: "Wachstum", tone: s.growth.tone, big: s.growth.big, sub: s.growth.sub },
      { lab: "Bewertung", tone: s.val.tone, big: s.val.big, sub: s.val.sub }
    ];
  }

  /* Ampeln für alle anderen Aktien (automatisch aus den Gratis-Daten) */
  function naSig(lab, why) { return { lab: lab, tone: "na", word: "offen", g: "–", big: "offen", sub: why }; }
  function autoSignals(e) {
    var f = D.fund[e.tk] || null, q = e.q, m = (f && f.m) || {}, out = [], t;

    var ea = f && f.e && f.e[0];
    if (ea && ea[3] != null) {
      var sp = ea[3];
      t = sp >= 5 ? "pos" : (sp <= -5 ? "neg" : "neu");
      out.push({ lab: "Quartalszahlen", tone: t, word: t === "pos" ? "übertroffen" : (t === "neg" ? "verfehlt" : "im Rahmen"), g: TONE[t].g,
        big: "EPS " + pct(sp / 100), sub: "Quartal " + ea[0] + " · nur Ergebnis je Aktie" });
    } else { out.push(naSig("Quartalszahlen", "keine Quartalsdaten gefunden")); }

    if (f && f.pt && f.pt[0] && q) {
      var u = f.pt[0] / q.p - 1;
      out.push({ lab: "Kurspotenzial", tone: potTone(u), big: pct(u), sub: "Ø-Ziel " + money(f.pt[0], "USD") + (f.pt[3] ? " (" + f.pt[3] + " Analysten)" : "") });
      e.pot = u;
    } else { out.push(naSig("Kurspotenzial", "Gratis-Daten enthalten keine Kursziele")); }

    var r = f && f.r, tot = r ? r[0] + r[1] + r[2] + r[3] + r[4] : 0;
    if (tot > 0) {
      var buy = (r[0] + r[1]) / tot, sell = (r[3] + r[4]) / tot;
      t = buy >= 0.5 ? "pos" : ((sell >= 0.3 || buy < 0.25) ? "neg" : "neu");
      out.push({ lab: "Analysten", tone: t, word: t === "pos" ? "Mehrheit Kaufen" : (t === "neg" ? "eher Verkaufen" : "Halten"), g: TONE[t].g,
        big: Math.round(buy * 100) + " % Kaufen", sub: tot + " Urteile, Stand " + r[5] });
      e.ana = (2 * r[0] + r[1] - r[3] - 2 * r[4]) / tot;
    } else { out.push(naSig("Analysten", "keine Analystenurteile gefunden")); }

    var g = m.revenueGrowthQuarterlyYoy != null ? m.revenueGrowthQuarterlyYoy : m.revenueGrowthTTMYoy;
    if (g != null) {
      t = g >= 10 ? "pos" : (g >= 3 ? "neu" : "neg");
      out.push({ lab: "Wachstum", tone: t, big: pct(g / 100), sub: m.revenueGrowthQuarterlyYoy != null ? "Umsatz Quartal ggü. Vorjahr" : "Umsatz 12 Monate ggü. Vorjahr" });
    } else { out.push(naSig("Wachstum", "keine Umsatzdaten gefunden")); }

    var keys = ["forwardPE", "peTTM", "peBasicExclExtraTTM", "peNormalizedAnnual"], pk = null, i;
    for (i = 0; i < keys.length; i++) { if (m[keys[i]] != null) { pk = keys[i]; break; } }
    if (pk && m[pk] > 0) {
      t = m[pk] < 20 ? "pos" : (m[pk] <= 30 ? "neu" : "neg");
      out.push({ lab: "Bewertung", tone: t, big: "KGV " + nf1.format(m[pk]), sub: pk === "forwardPE" ? "Forward (Schätzung)" : "auf Gewinn der letzten 12 Monate" });
    } else { out.push(naSig("Bewertung", pk ? "Verlust, kein sinnvolles KGV" : "keine KGV-Daten gefunden")); }
    return out;
  }

  function getJSON(url, required) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) { throw new Error(url + ": HTTP " + r.status); }
      return r.json();
    }).catch(function (err) { if (required) { throw err; } return null; });
  }

  function applyLive(e) {
    var q = D.quotes[e.tk];
    e.q = q ? { p: q[0], dp: q[1], t: q[2] } : null;
    if (e.cur && e.q) {
      e.cur.price = e.q.p; e.cur.pdate = isoDate(e.q.t); e.cur.psrc = "Finnhub, stündlich"; e.cur.est = false; e.cur.live = true;
      e.cur.pnote = "Kurs kommt stündlich von Finnhub und kann verzögert sein. Das Potenzial rechnet mit diesem Kurs; die Kursziele sind von Hand recherchiert (Stand " + fd(D.curUpdated, true) + ").";
    }
  }

  function build(cur, uni, qs, fu) {
    D.curUpdated = cur.updated;
    D.quotes = (qs && qs.q) || {}; D.qUpdated = qs ? qs.updated : "";
    D.fund = (fu && fu.f) || {}; D.fUpdated = fu ? fu.updated : ""; D.pt = !!(fu && fu.pt);
    D.hasUni = !!(uni && uni.items && uni.items.length);
    var curBy = {}, seen = {}, list = [];
    cur.stocks.forEach(function (s) { curBy[s.tk] = s; });
    ((uni && uni.items) || []).forEach(function (it) {
      var c = curBy[it.s] || null;
      list.push({ id: c ? c.id : slug(it.s), tk: it.s, name: c ? c.name : it.n, type: it.t, idx: it.i || [], sec: it.sec || "", cur: c });
      seen[it.s] = 1;
    });
    cur.stocks.forEach(function (s) {
      if (!seen[s.tk]) { list.push({ id: s.id, tk: s.tk, name: s.name, type: "stock", idx: [], sec: s.sector || "", cur: s }); }
    });
    list.forEach(function (e) {
      applyLive(e);
      if (e.cur) {
        e.sig = signals(e.cur); e.pot = upside(e.cur);
        e.ana = e.cur.cs.tone === "pos" ? 1 : (e.cur.cs.tone === "neg" ? -1 : 0);
      } else if (e.type === "etf") { e.sig = null; } else { e.sig = autoSignals(e); }
    });
    D.entries = list; D.by = {};
    list.forEach(function (e) { D.by[e.id] = e; });
  }

  /* ---------- Liste ---------- */
  var FILTERS = [["all", "Alle"], ["detail", "Detail-Analysen"], ["sp500", "S&P 500"], ["ndx", "Nasdaq-100"], ["etf", "ETFs"]];
  var SORTS = [["std", "Standard"], ["az", "A–Z"], ["chg", "Tagesänderung"], ["ana", "Analysten"], ["pot", "Potenzial"]];
  var PAGE = 80;
  var state = { q: "", filter: "all", sort: "std", shown: PAGE };
  (function () {
    var f = recall("aktienblick-filter2"), s = recall("aktienblick-sort2"), i;
    for (i = 0; i < FILTERS.length; i++) { if (FILTERS[i][0] === f) { state.filter = f; } }
    for (i = 0; i < SORTS.length; i++) { if (SORTS[i][0] === s) { state.sort = s; } }
  })();

  function nullLast(av, bv) {
    if (av == null && bv == null) { return 0; }
    if (av == null) { return 1; }
    if (bv == null) { return -1; }
    return bv - av;
  }
  var SORT = {
    std: function (a, b) { return (b.cur ? 1 : 0) - (a.cur ? 1 : 0) || (a.cur && b.cur ? b.pot - a.pot : a.tk.localeCompare(b.tk)); },
    az: function (a, b) { return a.name.localeCompare(b.name, "de"); },
    chg: function (a, b) { return nullLast(a.q ? a.q.dp : null, b.q ? b.q.dp : null); },
    ana: function (a, b) { return nullLast(a.ana, b.ana); },
    pot: function (a, b) { return nullLast(a.pot, b.pot); }
  };

  function matches(e) {
    if (state.filter === "detail" && !e.cur) { return false; }
    if (state.filter === "etf" && e.type !== "etf") { return false; }
    if ((state.filter === "sp500" || state.filter === "ndx") && e.idx.indexOf(state.filter) < 0) { return false; }
    if (state.q) {
      var q = state.q.toLowerCase();
      return e.tk.toLowerCase().indexOf(q) === 0 || e.name.toLowerCase().indexOf(q) >= 0 || e.tk.toLowerCase().indexOf(q) >= 0;
    }
    return true;
  }
  function relevance(e) {
    var q = state.q.toLowerCase(), t = e.tk.toLowerCase(), n = e.name.toLowerCase();
    return t === q ? 0 : (t.indexOf(q) === 0 ? 1 : (n.indexOf(q) === 0 ? 2 : 3));
  }

  function tagsOf(e) {
    var t = [];
    if (e.cur) { t.push("Detail-Analyse"); }
    if (e.type === "etf") { t.push("ETF"); }
    if (e.idx.indexOf("sp500") >= 0) { t.push("S&P 500"); }
    if (e.idx.indexOf("ndx") >= 0) { t.push("Nasdaq-100"); }
    return t.join(" · ");
  }

  function rowHTML(e) {
    var q = e.q, tone = q ? (q.dp > 0.05 ? "pos" : (q.dp < -0.05 ? "neg" : "neu")) : "na", price;
    if (q) { price = money(q.p, e.cur ? e.cur.cur : "USD"); }
    else if (e.cur) { price = (e.cur.est ? "≈ " : "") + money(e.cur.price, e.cur.cur); }
    else { price = "–"; }
    var chg = q ? pct(q.dp / 100) : (e.cur ? "kein Live-Kurs" : "");
    var sq = e.sig ? e.sig.map(function (x) { return '<i class="t-' + x.tone + '" title="' + esc(x.lab + ": " + TONE[x.tone].w) + '"></i>'; }).join("") : "";
    return '<a class="row" href="#' + esc(e.id) + '"><span class="r-tk">' + esc(e.tk) + '</span><span class="r-nm">' + esc(e.name) + "<small>" + esc(tagsOf(e)) + "</small></span>" +
      '<span class="r-px">' + esc(price) + '<small class="t-' + tone + '">' + esc(chg) + "</small></span>" + '<span class="sg" aria-hidden="true">' + sq + "</span></a>";
  }

  /* Potenzial-Diagramm der Detail-Aktien (wie im Prototyp) */
  var AX_MIN = -30, AX_MAX = 40;
  function ax(v) { return ((Math.max(AX_MIN, Math.min(AX_MAX, v)) - AX_MIN) / (AX_MAX - AX_MIN)) * 100; }
  function overviewHTML() {
    var cur = D.entries.filter(function (e) { return e.cur; }).sort(function (a, b) { return b.pot - a.pot; });
    if (!cur.length) { return ""; }
    var rows = cur.map(function (e) {
      var u = e.pot, t = potTone(u), z = ax(0), p = ax(u * 100), left = Math.min(z, p), width = Math.max(Math.abs(p - z), 0.8);
      return '<a class="pot-row t-' + t + '" href="#' + esc(e.id) + '" aria-label="' + esc(e.name + ": Kurspotenzial " + pct(u)) + '">' +
        '<span class="tk">' + esc(e.tk) + '</span><span class="pot-track"><span class="pot-zero" style="left:' + z.toFixed(2) + '%"></span>' +
        '<span class="pot-bar" style="left:' + left.toFixed(2) + "%;width:" + width.toFixed(2) + '%"></span></span>' +
        '<span class="pot-val">' + esc(pct(u)) + (isOld(e.cur) ? '<span class="flag" role="img" aria-label="Kurs älter als 5 Tage oder geschätzt"></span>' : "") + "</span></a>";
    }).join("");
    var ticks = [-30, 0, 15, 40].map(function (v) {
      return '<span style="left:' + ax(v).toFixed(2) + '%">' + (v > 0 ? "+" : (v < 0 ? "−" : "")) + Math.abs(v) + (v === 0 ? "" : " %") + "</span>";
    }).join("");
    return '<section class="panel" aria-labelledby="h-pot"><div class="ptitle"><h2 id="h-pot">Kurspotenzial der Detail-Analysen</h2></div>' +
      '<p class="sub">Abstand zwischen dem von Hand recherchierten Ø-Kursziel und dem aktuellen Kurs. Nur für diese Titel gibt es Kursziele.</p>' +
      '<div style="margin-top:8px">' + rows + '</div><div class="pot-axis"><span></span><div class="ax">' + ticks + "</div><span></span></div>" +
      '<p class="legend"><span class="flag" style="margin:0 6px 1px 0"></span>Kurs älter als 5 Tage oder geschätzt. Die Achse endet bei −30 % und +40 %.</p></section>';
  }

  function metaLine() {
    var n = D.entries.length, parts = [n + " Titel"];
    if (D.qUpdated) { parts.push("Kurse " + stamp(D.qUpdated)); }
    if (D.fUpdated) { parts.push("Kennzahlen " + stamp(D.fUpdated).slice(0, 6)); }
    return parts.join(" · ");
  }

  function renderList() {
    var filt = FILTERS.map(function (f) { return '<button type="button" data-filter="' + f[0] + '" aria-pressed="' + (state.filter === f[0]) + '">' + f[1] + "</button>"; }).join("");
    var sort = SORTS.map(function (s) { return '<button type="button" data-sort="' + s[0] + '" aria-pressed="' + (state.sort === s[0]) + '">' + s[1] + "</button>"; }).join("");
    app.innerHTML =
      '<div class="mast"><h1>Aktienblick</h1><div class="meta">' + esc(metaLine()) + "</div></div>" +
      '<p class="pill">Kurse stündlich aus Gratis-Daten, können verzögert sein · keine Anlageberatung</p>' +
      overviewHTML() +
      '<div class="controls"><input class="search" id="q" type="search" placeholder="Suche nach Name oder Kürzel, z. B. Apple oder AAPL" autocomplete="off" value="' + esc(state.q) + '" aria-label="Suche">' +
      '<div class="chips" role="group" aria-label="Filter">' + filt + '</div><div class="chips" role="group" aria-label="Sortierung">' + sort + "</div></div>" +
      '<div id="results"></div>' +
      '<details class="panel rules" style="margin-top:16px"><summary>So lese ich die Ampel</summary><dl>' +
      "<div><dt>Detail-Analysen (von Hand recherchiert)</dt><dd>Quartalszahlen: stark positiv = Gewinn und Umsatz klar über Erwartung und Ausblick angehoben, positiv = Erwartungen übertroffen, gemischt, negativ = Umsatz oder Ausblick deutlich darunter. Kurspotenzial: ab +15 % positiv, +3 bis +15 % neutral, darunter negativ. Analysten: Mehrheit Kaufen positiv, Halten neutral, Verkaufen negativ.</dd></div>" +
      "<div><dt>Alle anderen Aktien (automatisch)</dt><dd>Quartalszahlen: nur das Ergebnis je Aktie gegen die Erwartung, ab +5 % positiv, ab −5 % negativ. Analysten: ab 50 % Kaufurteile positiv; unter 25 % Kauf oder ab 30 % Verkaufen negativ, sonst neutral. Kurspotenzial gibt es hier nicht, weil die Gratis-Daten keine Kursziele enthalten.</dd></div>" +
      "<div><dt>Wachstum und Bewertung (für alle)</dt><dd>Wachstum = Umsatz gegenüber dem Vorjahr: ab +10 % positiv, +3 bis +10 % neutral, darunter negativ. Bewertung = KGV: unter 20 positiv, 20 bis 30 neutral, über 30 negativ. Das ist eine grobe Faustregel und ersetzt keinen Branchenvergleich.</dd></div>" +
      "</dl></details>" +
      '<p class="foot">Daten aus öffentlichen Quellen (Kurse und Kennzahlen: Finnhub, Gratisplan; Detail-Analysen: Webrecherche vom ' + esc(fd(D.curUpdated, true)) + '). Keine Echtzeitkurse, Fehler möglich. Kursziele sind Meinungen von Analysten und liegen oft daneben. Die Ampeln sind grobe Orientierung und sagen nichts über künftige Kurse. Keine Anlageberatung.</p>';

    var input = document.getElementById("q");
    input.addEventListener("input", function () { state.q = input.value.trim(); state.shown = PAGE; renderResults(); });
    var i, fb = app.querySelectorAll("[data-filter]"), sb = app.querySelectorAll("[data-sort]");
    for (i = 0; i < fb.length; i++) {
      fb[i].addEventListener("click", function (ev) {
        state.filter = ev.currentTarget.getAttribute("data-filter"); state.shown = PAGE; store("aktienblick-filter2", state.filter);
        syncPressed("data-filter", state.filter); renderResults();
      });
    }
    for (i = 0; i < sb.length; i++) {
      sb[i].addEventListener("click", function (ev) {
        state.sort = ev.currentTarget.getAttribute("data-sort"); state.shown = PAGE; store("aktienblick-sort2", state.sort);
        syncPressed("data-sort", state.sort); renderResults();
      });
    }
    renderResults();
  }
  function syncPressed(attr, val) {
    var b = app.querySelectorAll("[" + attr + "]"), i;
    for (i = 0; i < b.length; i++) { b[i].setAttribute("aria-pressed", String(b[i].getAttribute(attr) === val)); }
  }

  function renderResults() {
    var box = document.getElementById("results");
    if (!box) { return; }
    var list = D.entries.filter(matches), cmp = SORT[state.sort];
    list.sort(function (a, b) {
      if (state.q) { var d = relevance(a) - relevance(b); if (d) { return d; } }
      return cmp(a, b) || a.tk.localeCompare(b.tk);
    });
    var shown = list.slice(0, state.shown);
    var html = '<p class="count">' + nf0.format(list.length) + (list.length === 1 ? " Treffer" : " Treffer") + "</p>";
    if (!list.length) {
      html += '<p class="note info" style="margin-top:8px">Nichts gefunden. Probier einen anderen Namen oder ein anderes Kürzel.</p>';
    } else {
      html += '<div class="rows">' + shown.map(rowHTML).join("") + (list.length > shown.length ? '<button type="button" class="more" id="more">Mehr anzeigen (' + nf0.format(list.length - shown.length) + " weitere)</button>" : "") + "</div>";
    }
    box.innerHTML = html;
    var more = document.getElementById("more");
    if (more) { more.addEventListener("click", function () { state.shown += PAGE; renderResults(); }); }
  }

  /* ---------- Detail: Detail-Aktien (Handrecherche) ---------- */
  function rangeChart(s) {
    var lo = Math.min(s.t.low, s.price) * 0.9, hi = Math.max(s.t.high, s.price) * 1.05;
    function p(v) { return (((v - lo) / (hi - lo)) * 100).toFixed(2); }
    var label = s.name + ": Kurs " + money(s.price, s.cur) + ", Ø-Ziel " + money(s.t.avg, s.cur) + ", Spanne " + money(s.t.low, s.cur) + " bis " + money(s.t.high, s.cur);
    return '<div class="rc" role="img" aria-label="' + esc(label) + '">' +
      '<span class="rc-range" style="left:' + p(s.t.low) + "%;width:" + (p(s.t.high) - p(s.t.low)).toFixed(2) + '%"></span>' +
      '<span class="rc-avg" style="left:' + p(s.t.avg) + '%"></span><span class="rc-price" style="left:' + p(s.price) + '%"></span></div>' +
      '<div class="rc-vals"><div><span class="k">Tief</span><span class="v">' + esc(money(s.t.low, s.cur)) + "</span></div>" +
      '<div><span class="k">◆ Ø-Ziel</span><span class="v">' + esc(money(s.t.avg, s.cur)) + "</span></div>" +
      '<div><span class="k">Hoch</span><span class="v">' + esc(money(s.t.high, s.cur)) + "</span></div>" +
      '<div><span class="k">● Kurs' + (s.est ? " (geschätzt)" : "") + '</span><span class="v">' + esc(money(s.price, s.cur)) + "</span></div></div>";
  }

  function tilesHTML(sg) {
    return sg.map(function (x) {
      return '<div class="tile t-' + x.tone + '"><span class="lab">' + esc(x.lab) + '</span><span class="big">' + esc(x.big) + "</span>" +
        chip(x.tone, x.word || TONE[x.tone].w, x.g || TONE[x.tone].g) + '<span class="tsub">' + esc(x.sub) + "</span></div>";
    }).join("");
  }

  function dayChange(e) {
    if (!e.q) { return ""; }
    var t = e.q.dp > 0.05 ? "pos" : (e.q.dp < -0.05 ? "neg" : "neu");
    return '<span class="d-chg t-' + t + '">' + esc(pct(e.q.dp / 100)) + " heute</span>";
  }

  function renderCurated(e) {
    var s = e.cur, u = upside(s), q = QL[s.q.v], sg = e.sig;
    var notice = "";
    if (s.est) {
      notice = '<div class="note"><b>Kurs ist geschätzt.</b> ' + esc(s.pnote) + "</div>";
    } else if (isOld(s)) {
      notice = '<div class="note"><b>Kurs nicht live.</b> Letzter gefundener Kurs vom ' + esc(fd(s.pdate, true)) + " (" + esc(s.psrc) + "). Das Potenzial rechnet mit diesem Kurs und kann inzwischen abweichen." + (s.pnote ? " " + esc(s.pnote) : "") + "</div>";
    } else if (s.pnote) {
      notice = '<div class="note info">' + esc(s.pnote) + "</div>";
    }
    if (s.note) { notice += '<div class="note info"><b>Hinweis.</b> ' + esc(s.note) + "</div>"; }

    var qrows = s.q.rows.map(function (r) {
      var rs = r.r ? RES[r.r] : null;
      return '<div class="qrow"><div class="q-k">' + esc(r.k) + '</div><div class="q-v"><b>' + esc(r.a) + "</b>" + (r.e ? " · erwartet: " + esc(r.e) : "") + "</div>" + (rs ? chip(rs[0], rs[2], rs[1]) : "") + "</div>";
    }).join("");
    var qtitle = s.q.title || "Letzte Quartalszahlen", qwhen = s.q.dateText || fd(s.q.date, true);
    var an = s.an.map(function (a) {
      return '<div class="an-row"><span>' + esc(a.f) + '</span><span class="r">' + esc(a.r) + '</span><span class="pt">' + esc(money(a.pt, a.cur || s.cur)) + "</span></div>";
    }).join("");
    var kpi = s.kpi.map(function (k) { return '<div class="kv-row"><span class="k">' + esc(k[0]) + '</span><span class="v">' + esc(k[1]) + "</span></div>"; }).join("");
    var li = function (arr) { return arr.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join(""); };
    var src = s.src.map(function (x) { return '<li><a href="' + esc(x[1]) + '" target="_blank" rel="noopener noreferrer">' + esc(x[0]) + "</a></li>"; }).join("");

    app.innerHTML =
      '<a class="back" href="#">← Alle Titel</a>' +
      '<header class="d-head"><div class="tkline">' + esc(s.tk) + " · " + esc(s.ex) + "</div><h1>" + esc(s.name) + '</h1><p class="sector">' + esc(s.sector) + "</p>" +
      '<div class="d-price"><span class="big">' + (s.est ? "≈ " : "") + esc(money(s.price, s.cur)) + "</span>" + dayChange(e) +
      '<span class="when">' + (s.est ? "geschätzt" : "Stand " + esc(fd(s.pdate, true)) + " · " + esc(s.psrc)) + "</span></div></header>" +
      notice +
      '<section class="panel" aria-labelledby="h-sig"><div class="ptitle"><h2 id="h-sig">Einschätzung auf einen Blick</h2></div><div class="tiles">' + tilesHTML(sg) + "</div></section>" +
      '<section class="panel" aria-labelledby="h-q"><div class="ptitle"><h2 id="h-q">' + esc(qtitle) + "</h2>" + chip(q.t, q.l, q.g) + '</div><p class="sub">' + esc(s.q.period) + " · " + esc(qwhen) + "</p>" +
      '<div style="margin-top:6px">' + qrows + '</div><ul class="bul">' + li(s.q.bullets) + "</ul></section>" +
      '<section class="panel" aria-labelledby="h-t"><div class="ptitle"><h2 id="h-t">Kursziele der Analysten</h2>' + chip(potTone(u), "Potenzial " + pct(u), TONE[potTone(u)].g) + "</div>" +
      rangeChart(s) + '<p class="basis">' + esc(s.t.basis) + '</p><div class="an">' + an + "</div></section>" +
      '<section class="panel" aria-labelledby="h-k"><div class="ptitle"><h2 id="h-k">Kennzahlen</h2></div>' + kpi + "</section>" +
      '<div class="two"><section class="panel pc pro"><h3>Was dafür spricht</h3><ul class="bul">' + li(s.pros) + '</ul></section><section class="panel pc con"><h3>Risiken</h3><ul class="bul">' + li(s.risks) + "</ul></section></div>" +
      '<section class="panel" aria-labelledby="h-s"><div class="ptitle"><h2 id="h-s">Quellen</h2></div><ul class="src">' + src + "</ul></section>" +
      '<p class="foot">Handrecherche vom ' + esc(fd(D.curUpdated, true)) + ", Kurs stündlich aus Gratis-Daten. Keine Echtzeitkurse, Fehler möglich. Keine Anlageberatung.</p>";
  }

  /* ---------- Detail: alle anderen Titel (automatisch) ---------- */
  function kvRow(k, v) { return '<div class="kv-row"><span class="k">' + esc(k) + '</span><span class="v">' + esc(v) + "</span></div>"; }

  function recoBlock(r) {
    var tot = r[0] + r[1] + r[2] + r[3] + r[4];
    if (!tot) { return ""; }
    var segs = [["Starker Kauf", r[0], "sb"], ["Kaufen", r[1], "b"], ["Halten", r[2], "h"], ["Verkaufen", r[3], "s"], ["Starker Verkauf", r[4], "ss"]];
    var bar = segs.map(function (x) { return x[1] ? '<i class="seg-' + x[2] + '" style="width:' + (x[1] / tot * 100).toFixed(1) + '%"></i>' : ""; }).join("");
    var leg = segs.map(function (x) { return "<li><b>" + x[1] + "</b>" + esc(x[0]) + "</li>"; }).join("");
    var label = segs.map(function (x) { return x[0] + " " + x[1]; }).join(", ");
    return '<div class="stack" role="img" aria-label="' + esc(label) + '">' + bar + '</div><ul class="stackleg">' + leg + "</ul>";
  }

  function rangeBlock(m, q) {
    var lo = m["52WeekLow"], hi = m["52WeekHigh"];
    if (lo == null || hi == null || hi <= lo || !q) { return ""; }
    var pos = Math.max(0, Math.min(100, (q.p - lo) / (hi - lo) * 100));
    var label = "Kurs " + money(q.p) + ", 52-Wochen-Spanne " + money(lo) + " bis " + money(hi);
    return '<div class="rc" role="img" aria-label="' + esc(label) + '"><span class="rc-range" style="left:0;width:100%"></span><span class="rc-price" style="left:' + pos.toFixed(1) + '%"></span></div>' +
      '<div class="rc-vals three"><div><span class="k">52-Wochen-Tief</span><span class="v">' + esc(money(lo)) + '</span></div><div><span class="k">● Kurs</span><span class="v">' + esc(money(q.p)) +
      '</span></div><div><span class="k">52-Wochen-Hoch</span><span class="v">' + esc(money(hi)) + "</span></div></div>";
  }

  function renderGeneric(e) {
    var f = D.fund[e.tk] || {}, m = f.m || {}, q = e.q, isEtf = e.type === "etf", panels = "";
    var rb = rangeBlock(m, q);
    if (rb) { panels += '<section class="panel"><div class="ptitle"><h2>Kurs im 52-Wochen-Bereich</h2></div>' + rb + "</section>"; }
    if (!isEtf) {
      panels += '<section class="panel" aria-labelledby="h-sig"><div class="ptitle"><h2 id="h-sig">Einschätzung auf einen Blick</h2></div><div class="tiles">' + tilesHTML(e.sig) + "</div></section>";
      if (f.e && f.e.length) {
        var er = f.e.map(function (r) {
          var t = r[3] == null ? null : (r[3] >= 5 ? "beat" : (r[3] <= -5 ? "miss" : "inl"));
          var a = r[1] != null ? nf2.format(r[1]) : "–";
          var ex = r[2] != null ? nf2.format(r[2]) : "–";
          return '<div class="qrow"><div class="q-k">Quartal ' + esc(r[0]) + '</div><div class="q-v"><b>' + esc(a) + " $</b> · erwartet: " + esc(ex) + " $" + (r[3] != null ? " (" + esc(pct(r[3] / 100)) + ")" : "") + "</div>" + (t ? chip(RES[t][0], RES[t][2], RES[t][1]) : "") + "</div>";
        }).join("");
        panels += '<section class="panel" aria-labelledby="h-e"><div class="ptitle"><h2 id="h-e">Ergebnis je Aktie, letzte Quartale</h2></div><p class="sub">Tatsächlich gegenüber der Erwartung der Analysten.</p><div style="margin-top:6px">' + er + "</div></section>";
      }
      if (f.r) {
        var rbk = recoBlock(f.r);
        if (rbk) { panels += '<section class="panel" aria-labelledby="h-r"><div class="ptitle"><h2 id="h-r">Urteile der Analysten</h2></div><p class="sub">Stand ' + esc(f.r[5]) + "</p>" + rbk + "</section>"; }
      }
      var kv = "";
      if (m.marketCapitalization != null) { kv += kvRow("Marktkapitalisierung", nf1.format(m.marketCapitalization / 1000) + " Mrd. $"); }
      if (m.forwardPE != null) { kv += kvRow("KGV (Forward)", nf1.format(m.forwardPE)); }
      if (m.peTTM != null) { kv += kvRow("KGV (12 Monate)", nf1.format(m.peTTM)); }
      if (m.revenueGrowthQuarterlyYoy != null) { kv += kvRow("Umsatz, Quartal ggü. Vorjahr", pct(m.revenueGrowthQuarterlyYoy / 100)); }
      if (m.revenueGrowthTTMYoy != null) { kv += kvRow("Umsatz, 12 Monate ggü. Vorjahr", pct(m.revenueGrowthTTMYoy / 100)); }
      if (m.epsGrowthTTMYoy != null) { kv += kvRow("Ergebnis je Aktie, 12 Monate ggü. Vorjahr", pct(m.epsGrowthTTMYoy / 100)); }
      if (m.dividendYieldIndicatedAnnual != null) { kv += kvRow("Dividendenrendite", nf1.format(m.dividendYieldIndicatedAnnual) + " %"); }
      if (m.beta != null) { kv += kvRow("Beta (Schwankung zum Markt)", nf1.format(m.beta)); }
      if (kv) { panels += '<section class="panel" aria-labelledby="h-k"><div class="ptitle"><h2 id="h-k">Kennzahlen</h2></div>' + kv + "</section>"; }
    }
    var note = isEtf
      ? '<div class="note info"><b>ETF.</b> Für ETFs liefern die Gratis-Daten nur den Kurs, keine Analysten oder Quartalszahlen.</div>'
      : '<div class="note info"><b>Automatisch erzeugt.</b> Diese Seite wird aus Gratis-Daten (Finnhub) berechnet, ohne Handrecherche. Kursziele fehlen.' + (D.fUpdated ? " Kennzahlen vom " + esc(stamp(D.fUpdated).slice(0, 6)) + "." : " Kennzahlen werden täglich nachgeladen.") + "</div>";
    var price = q ? esc(money(q.p, "USD")) : "–";
    var when = q ? "Stand " + esc(stamp(new Date(q.t * 1000))) + " · Finnhub" : "kein Kurs gefunden";
    app.innerHTML =
      '<a class="back" href="#">← Alle Titel</a>' +
      '<header class="d-head"><div class="tkline">' + esc(e.tk) + (tagsOf(e) ? " · " + esc(tagsOf(e)) : "") + "</div><h1>" + esc(e.name) + "</h1>" + (e.sec ? '<p class="sector">' + esc(e.sec) + "</p>" : "") +
      '<div class="d-price"><span class="big">' + price + "</span>" + dayChange(e) + '<span class="when">' + when + "</span></div></header>" +
      note + panels +
      '<p class="foot">Kurse und Kennzahlen von Finnhub (Gratisplan), keine Echtzeitkurse, Fehler möglich. Die Ampeln sind grobe Orientierung. Keine Anlageberatung.</p>';
  }

  /* ---------- Routing über den Hash (#tsla) ---------- */
  function route() {
    var id = window.location.hash.slice(1), e = D.by[id];
    if (e) { if (e.cur) { renderCurated(e); } else { renderGeneric(e); } } else { renderList(); }
    try { window.scrollTo(0, 0); } catch (err) {}
  }
  function fail(msg) {
    app.innerHTML = '<div class="mast"><h1>Aktienblick</h1></div><p class="note"><b>Daten konnten nicht geladen werden.</b> ' + esc(msg) + " Bitte Seite neu laden.</p>";
  }

  Promise.all([getJSON("data/curated.json", true), getJSON("data/universe.json"), getJSON("data/quotes.json"), getJSON("data/fundamentals.json")]).then(function (r) {
    var cur = r[0];
    if (!cur || !cur.stocks || !cur.stocks.length || !cur.updated) { throw new Error("Datei unvollständig."); }
    build(cur, r[1], r[2], r[3]);
    window.addEventListener("hashchange", route);
    route();
  }).catch(function (err) { fail(String((err && err.message) || err)); });

  /* Testzugang (nur wenn eine Testumgebung ihn anfordert) */
  if (window.__AB_TEST__) { window.__AB__ = { D: D, build: build, autoSignals: autoSignals, renderList: renderList, renderResults: renderResults, renderCurated: renderCurated, renderGeneric: renderGeneric, state: state, route: route }; }
})();
