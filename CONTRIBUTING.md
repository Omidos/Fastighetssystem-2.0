# Bidra till Fastighetssystem

Tack för att du vill hjälpa till att bygga vidare på systemet!

## Så kommer du igång

1. Forka repot och klona din fork.
2. Kör `npm install`.
3. Starta utvecklingsservern med
   `ADMIN_PASSWORD='valj-ett-langt-losenord' npm run dev`
   och öppna http://localhost:3000.
4. Kör `npm test` och `npm run lint` innan du skickar en pull request.

## Riktlinjer

- **Endast påhittade data.** Använd aldrig riktiga verksamhetsdata,
  personuppgifter, databaser, backuper, loggar eller hemligheter i kod,
  tester, issues eller pull requests. Exempelpersoner ska ha
  e-postadresser på `example.invalid`.
- **Små, fokuserade ändringar.** En pull request bör göra en sak och
  beskriva varför.
- **Tester.** Ny logik ska ha tester; buggfixar bör ha ett regressionstest.
- **Gränssnitt.** Kontrollera ändringar på mobil (360 × 740) och desktop.
  Dialoger får aldrig skymma innehåll vid scrollning.
- **Behörigheter och tillgänglighet** ska bevaras vid funktionsändringar.

## Issues

Beskriv problemet, hur det återskapas med påhittade data, och vad du
förväntade dig. Förslag på nya funktioner är också välkomna som issues.
