// Offline-Test der Oberfläche mit einem Mini-DOM.  Aufruf: node tests/test_frontend.js
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const root = path.join(__dirname, "..");
const code = fs.readFileSync(path.join(root, "app.js"), "utf8");
const curated = JSON.parse(fs.readFileSync(path.join(root, "data", "curated.json"), "utf8"));

const files = {
  "data/curated.json": curated,
  "data/universe.json": { updated: "2026-11-27T04:00:00Z", items: [
    { s: "AAPL", n: "Apple Inc.", t: "stock", i: ["sp500", "ndx"], sec: "Information Technology" },
    { s: "TSLA", n: "Tesla, Inc.", t: "stock", i: ["sp500", "ndx"], sec: "Consumer Discretionary" },
    { s: "NVO", n: "Novo Nordisk", t: "stock", i: [], sec: "" },
    { s: "BRK.B", n: "Berkshire Hathaway", t: "stock", i: ["sp500"], sec: "Financials" },
    { s: "XYZ", n: "Ohne Daten AG", t: "stock", i: ["sp500"], sec: "" },
    { s: "SPY", n: "SPDR S&P 500 ETF Trust", t: "etf", i: ["etf"], sec: "" } ] },
  "data/quotes.json": { updated: "2026-11-27T17:17:00Z", ok: 5, fail: 1, q: {
    AAPL: [358.29, 0.7621, 1795801674], TSLA: [380.5, -1.2, 1795801674], NVO: [41.2, 0.56, 1795801673],
    "BRK.B": [500.1, 0.0, 1795801673], SPY: [725.54, 1.2334, 1795801674] } },
  "data/fundamentals.json": { updated: "2026-11-27T04:10:00Z", pt: false, f: {
    AAPL: { m: { "52WeekHigh": 360.83, "52WeekLow": 243.42, forwardPE: 35.75, peTTM: 39.09, revenueGrowthQuarterlyYoy: 11.72,
      revenueGrowthTTMYoy: 15.06, epsGrowthTTMYoy: 20.31, marketCapitalization: 5167353, dividendYieldIndicatedAnnual: 0.505, beta: 1.05 },
      r: [11, 19, 15, 3, 1, "2026-11-01"], e: [["2026-09-30", 2.1, 2.0263, 3.64], ["2026-06-30", 1.9, 1.8, 5.5]] },
    "BRK.B": { m: { peTTM: -5 }, r: [0, 0, 0, 0, 0, "2026-11-01"] } } }
};

function stub() { return { value: "", innerHTML: "", addEventListener() {}, setAttribute() {}, getAttribute() { return null; }, querySelectorAll() { return []; }, focus() {} }; }
async function run(hash) {
  const ids = {}, appEl = stub();
  const document = { getElementById(id) { if (id === "app") return appEl; return ids[id] || (ids[id] = stub()); } };
  const window = { location: { hash: hash || "" }, localStorage: { getItem() { return null; }, setItem() {} }, scrollTo() {}, addEventListener() {}, __AB_TEST__: true };
  const fetch = async (url) => { const f = files[url]; return { ok: !!f, status: f ? 200 : 404, json: async () => f }; };
  vm.runInNewContext(code, { window, document, fetch, Intl, Promise, console });
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  return { app: appEl, ids, AB: window.__AB__, window };
}
function clean(html, label) {
  assert(!/undefined|NaN|\[object/.test(html), label + ": enthält undefined/NaN: " + (html.match(/.{40}(undefined|NaN|\[object).{40}/) || [""])[0]);
}

(async () => {
  let r = await run("");
  clean(r.app.innerHTML, "Liste"); clean(r.ids.results.innerHTML, "Ergebnisse");
  assert(r.app.innerHTML.includes("Kurspotenzial der Detail-Analysen"));
  assert(r.ids.results.innerHTML.includes("AAPL") && r.ids.results.innerHTML.includes("SPY") && r.ids.results.innerHTML.includes("FTG"), "Zeilen fehlen");
  assert(r.ids.results.innerHTML.includes("6 Treffer") || /\d+ Treffer/.test(r.ids.results.innerHTML));
  console.log("Liste ok:", (r.ids.results.innerHTML.match(/class="row"/g) || []).length, "Zeilen");

  // Suche, Filter, Sortierung
  r.AB.state.q = "app"; r.AB.renderResults();
  assert(r.ids.results.innerHTML.includes("AAPL") && !r.ids.results.innerHTML.includes("SPY"), "Suche");
  r.AB.state.q = ""; r.AB.state.filter = "etf"; r.AB.renderResults();
  assert(r.ids.results.innerHTML.includes("SPY") && !r.ids.results.innerHTML.includes("AAPL"), "Filter ETF");
  r.AB.state.filter = "all";
  for (const s of ["std", "az", "chg", "ana", "pot"]) { r.AB.state.sort = s; r.AB.renderResults(); clean(r.ids.results.innerHTML, "Sort " + s); }
  console.log("Suche/Filter/Sortierung ok");

  // Detail: automatisch
  r = await run("#aapl");
  clean(r.app.innerHTML, "AAPL");
  for (const t of ["Apple Inc.", "Mehrheit Kaufen", "Ergebnis je Aktie, letzte Quartale", "52-Wochen", "Marktkapitalisierung", "Automatisch erzeugt", "+0,8 % heute"]) assert(r.app.innerHTML.includes(t), "AAPL fehlt: " + t);
  console.log("Detail AAPL ok");
  r = await run("#brk-b"); clean(r.app.innerHTML, "BRK.B"); assert(r.app.innerHTML.includes("Verlust, kein sinnvolles KGV"));
  r = await run("#xyz"); clean(r.app.innerHTML, "XYZ"); assert(r.app.innerHTML.includes("kein Kurs gefunden") && r.app.innerHTML.includes("keine Quartalsdaten"));
  r = await run("#spy"); clean(r.app.innerHTML, "SPY"); assert(r.app.innerHTML.includes("ETF.") && !r.app.innerHTML.includes("Einschätzung auf einen Blick"));
  console.log("Detail Sonderfälle ok");

  // Detail: Handrecherche mit Live-Kurs
  r = await run("#tsla"); clean(r.app.innerHTML, "TSLA");
  assert(r.app.innerHTML.includes("Kursziele der Analysten") && r.app.innerHTML.includes("380,50") && r.app.innerHTML.includes("Finnhub"), "TSLA live");
  r = await run("#ftg"); clean(r.app.innerHTML, "FTG"); assert(r.app.innerHTML.includes("Fit Group"));
  r = await run("#nvda"); clean(r.app.innerHTML, "NVDA (ohne Live-Kurs, nicht im Universum-Test)");
  console.log("Detail Handrecherche ok");

  // ohne Universum/Kurse: nur die 10 Detail-Aktien
  files["data/universe.json"] = null; files["data/quotes.json"] = null; files["data/fundamentals.json"] = null;
  r = await run(""); clean(r.app.innerHTML, "Nur Detail"); assert((r.ids.results.innerHTML.match(/class="row"/g) || []).length === 10);
  console.log("Fallback ohne Pipeline-Daten ok");
  console.log("ALLE FRONTEND-TESTS OK");
})().catch((e) => { console.error("FEHLER:", e.message); process.exit(1); });
