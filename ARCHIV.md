# Archiv: Gratis-Kurs-Pipeline (gestoppt am 27.11.2026)

Der Versuch, per GitHub Actions + Finnhub (Gratisplan) stündlich Kurse für S&P 500, Nasdaq-100 und ETFs zu laden, wurde abgebrochen.
Gründe: Gratisdaten sind nur privat nutzbar (nicht für den App Store), keine Kursziele, keine internationalen Titel.

Alle Workflows wurden gelöscht, nichts läuft mehr automatisch. Die Skripte (`scripts/`), die Oberfläche (`app.js`, `style.css`) und die Tests bleiben als Vorlage erhalten, falls später ein lizenzierter Datenanbieter dazukommt.
Die laufende App ist die 10-Aktien-App (Claude-Projekt „Portfolio Tracker“).

**Update 27.11.2026:** Der Nutzer hat ausdrücklich einen einmaligen Lauf erlaubt, der die Kursverläufe der 10 Detail-Aktien holt (`scripts/fetch_charts.py`, `.github/workflows/charts.yml`, nur per Auslöser `.trigger/charts`, kein Zeitplan). Ergebnis: `data/charts.json`.
