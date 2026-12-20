# Drift, självläkning och underhåll

Målet: kollegorna ska aldrig behöva tekniskt kunnande, och admin ska
inte behöva vara support. Systemet sköter sig självt så långt det går.

## För kollegor — en ikon räcker

- Dubbelklicka på **Starta Fastighetssystem** (skrivbordsikonen) eller
  öppna favoriten i webbläsaren.
- Körs systemet redan öppnas bara sidan — det startas aldrig en dubblett.
- Svarar inte sidan: dubbelklicka på ikonen igen. Systemet kontrollerar
  sig självt, startar om vid fel och öppnar webbläsaren när det är igång.
- Är porten upptagen av ett annat program väljer systemet nästa lediga
  port automatiskt och berättar det på enkel svenska. Andras program
  stoppas aldrig.
- Vid underhåll visas en vänlig sida: vad som händer och när systemet
  beräknas vara tillbaka. Du behöver inte göra något.

## Självläkning (watchdog)

Starta med watchdog så övervakas servern kontinuerligt:

- Windows: `Starta-Fastighetssystem.bat --watch`
- Linux: `./Starta-Fastighetssystem.sh --watch`

Watchdogen kontrollerar hälsan (`/api/health`) med timeout. Kraschar
servern eller hänger den sig (tre missade kontroller) startas den om
automatiskt med växande väntetid (backoff). Efter för många omstarter
på kort tid stannar den och skriver felinformation till
`data/watchdog-status.json` — då kontaktas admin. Inga personuppgifter
sparas i status- eller loggfiler.

### Autostart vid inloggning

- Windows: `Starta-Fastighetssystem.bat --autostart` skapar en genväg i
  Autostart-mappen som kör watchdog vid inloggning.
- Linux: `./Starta-Fastighetssystem.sh --autostart` skapar en systemd
  user service; aktivera med
  `systemctl --user enable --now fastighetssystem`.

Sedan behöver kollegorna bara öppna favoriten.

## Underhållsläge (admin)

Under **Inställningar → Moduler → Underhåll & självläkning**:

- **Starta underhåll nu** med meddelande och beräknad återkomst.
  Kollegor (även portal) möts av underhållssidan; admin kan alltid
  logga in och arbeta vidare.
- **Kommande underhåll**: schemalägg start/slut och meddelande.
  Kollegorna ser en notis i förväg, och underhållet aktiveras
  automatiskt vid starttiden.
- **Systemhälsa**: version, port, drifttid, watchdog-status,
  omstarter och rensad felinformation. **Starta om systemet** fungerar
  när watchdog är aktiv.
- Slå på underhåll före uppdatering, så möts ingen av en död sida.

## Uppdatering utan att kollegorna märker det

Uppdatering hämtas från den publika releasen utan användarnamn eller
lösenord. Admin bekräftar, kontrollsumman (SHA-256) verifieras,
databasen säkerhetskopieras före bytet och hälsan kontrolleras efteråt.
Startar inte den nya versionen återställs den förra automatiskt
(rollback) — data, inställningar, moduler och språk bevaras alltid.

## Genomgång av systemet (valfri)

Tryck **?** och välj **Genomgång av systemet** för en steg-för-steg-genomgång per synlig modul. Den startar aldrig av sig själv, kan hoppas över eller avslutas när som helst och fortsätter där du slutade. Finns även i demon.
