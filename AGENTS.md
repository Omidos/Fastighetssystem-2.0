# Fastighetssystem: regler för kodändringar

Designsystem, teman, typografi, komponenter och layout får vidareutvecklas
för att förbättra läsbarhet, enkelhet och användbarhet. Ändra inte
utseendet oavsiktligt vid rena funktionsrättningar. Bevara funktioner,
behörigheter och tillgänglighet.

## Dialoger som inte skymmer innehållet

Dialoghuvud, flikar och knapprader får aldrig lägga sig över text,
etiketter eller fält när användaren rullar. Använd `DetailDialogPanel`
för detaljdialoger. Efter UI-ändringar: prova 360 × 740, 412 × 760,
liggande mobil och desktop, och kör `npm test`.

## Data och säkerhet

Endast generisk kod och påhittade testdata får finnas i repot.
Produktionsdata, personuppgifter, databaser, journaler, backuper,
bilagor, loggar och lokala konfigurationer hör aldrig hemma i Git.
Se [docs/SAKERHET_KLASSIFICERING_GDPR.md](docs/SAKERHET_KLASSIFICERING_GDPR.md)
och [docs/KVALITETSKONTROLL.md](docs/KVALITETSKONTROLL.md).

- Designprincip: visuellt först, text i andra hand — visa hellre än förklara, ikoner framför textknappar, färg/form/rörelse som återkoppling, visa vid behov och dölj annars, aria-labels och diskreta hjälptexter alltid. Se docs/DESIGN.md.
