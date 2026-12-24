# Projekthantering — standarder, regler och tillämpning

Fastighetssystem lånar struktur från etablerad praxis men är medvetet enkelt:
ett litet målningsprojekt ska gå att skapa, genomföra och avsluta utan
onödiga steg, och ett stort projekt ska kunna växa med fler funktioner.

## Fyra sorters regler — blanda inte ihop dem

| Typ | Bindande? | Exempel |
|---|---|---|
| Lag / förordning / föreskrift | Ja | PBL, arbetsmiljölagen + AFS, LOU, LSO, elsäkerhetslagen, Boverkets BFS |
| Allmänt råd | Nej formellt, men visar myndighetens bedömning | SRVFS 2004:3 (SBA) |
| Standard (ISO) | Frivillig tills kommunen/avtalet kräver den | ISO 21502, 41001, 55001 |
| Avtalsvillkor | Bara om avtalet åberopar dem | AB 04, ABT 06, ABK 09 |

## Granskade standarder

- **ISO 21502:2020** — vägledning för projektledning (inte certifierbar).
  Lånat: livscykel med beslutspunkter, ansvarig, risk, ändringar, uppföljning.
  Källa: https://www.sis.se/produkter/foretagsorganisation/foretagsorganisation-och-foretagsledning-ledningssystem/forskning-och-utveckling/iso-215022020/
- **ISO 41001:2018 + Amd 1:2024** — facility management (certifierbar för
  organisationer, inte för programvara). Lånat: verksamhetens behov först,
  tydlig ansvarsfördelning, leverantörsstyrning.
  Källa: https://co.sis.se/en/produkter/sociology-services-company-organization/services/maintenance-services-facilities-management/iso-410012018/
- **ISO 55001:2024** — tillgångsförvaltning (certifierbar). Lånat: livscykel
  från anskaffning till avveckling, underhållsplanering.
  Källa: https://committee.iso.org/sites/tc251/home/projects/published/iso-55001.html

Systemet påstår aldrig ISO-certifiering — det är organisationen som kan
certifieras, inte programmet.

## Svenska regler som styr projekten

- **Kommunallagen (2017:725) + LOU (2016:1145):** beslut enligt delegation,
  upphandlingsform efter värde/ramavtal. Systemet registrerar beslut och
  diarienummer, det fattar inga beslut. Tröskelvärden:
  https://integration.upphandlingsmyndigheten.se/regler-och-lagstiftning/troskelvarden-och-direktupphandlingsgranser/
- **PBL (2010:900):** byggherren ansvarar; lov/anmälan, kontrollplan,
  kontrollansvarig, startbesked före start, slutbesked före ibruktagande.
  Boverkets nya byggregler (BFS 2024-serien) ersätter BBR, övergång till
  30 juni 2026: BFS 2024:7 brand, 2024:8 hygien/hälsa/miljö, 2024:9 säkerhet,
  2024:12 tillgänglighet. https://www.boverket.se/sv/PBL-kunskapsbanken/regler-om-byggande/nya-byggregler
- **Tillgänglighet:** enkelt avhjälpta hinder (PBL 8 kap., HIN BFS 2013:9) —
  trösklar, tunga dörrar, kontrast, skyltning, belysning.
- **OVK/hiss:** vårdlokaler OVK vart 3:e år; hissar återkommande besiktning.
- **Arbetsmiljö:** AFS 2023:1 (SAM) och AFS 2023:3 byggarbetsmiljösamordning —
  byggherren utser **Bas-P** och **Bas-U** med styrkt kompetens.
  https://www.av.se/produktion-industri-och-logistik/bygg/vem-ar-ansvarig-for-vad-i-ett-byggprojekt
  Asbest/PCB kräver kartläggning före arbete (AFS 2023:13 m.fl.).
- **Brandskydd:** LSO (2003:778) 2 kap. 2 § + SRVFS 2004:3 om SBA —
  ansvarsfördelning ägare/verksamhet, kontroller, dokumentation. Kritisk i
  särskilt boende/LSS med brandcellsvis utrymning.
- **El:** elsäkerhetslagen (2016:732) + ELSÄK-FS 2022:3 — dokumenterade,
  riskbaserade kontrollrutiner; registrerat elinstallationsföretag.
- **Vård/omsorg:** socialtjänstlagen/LSS + IVO — väsentliga lokalförändringar
  och tillfälliga avbrott anmäls; stäm av med verksamhetschef före start.
  Inga boende-/brukaruppgifter i systemet (GDPR, dataminimering).

## Avtalsvillkor (gäller bara om avtalet åberopar dem)

- **AB 04** utförandeentreprenad — beställaren projekterar.
- **ABT 06** totalentreprenad — entreprenören projekterar och utför.
- **ABK 09** konsultuppdrag.
- Systemet registrerar avtalsform, ÄTA/ändringar, besiktning och garantitid —
  det tolkar inga avtal och räknar inga viten.

## Så tillämpas det i systemet

- **Tio fasta projekttyper** med dynamiskt innehåll (central konfiguration i
  `src/utils/projectTypes.ts`). Flytt av verksamhet: dold för Underhåll,
  Passage och larm, Tekniska installationer; valbar för Renovering,
  Ombyggnad, Nybyggnation, Lokalanpassning, Avveckling, Övrigt; aktiverad
  för Verksamhetsflytt. Samma princip för behovsanalys, anbud, garanti och
  ändringslogg. Allt kan aktiveras manuellt; dold raderar aldrig data.
- **En projektansvarig + flera medverkande** från befintliga användarkonton.
  Medlemskap ger inga administrativa behörigheter.
- **Mina projekt** = ansvarig eller medverkande. **Alla projekt** oförändrat.
- Inga nya obligatoriska fält eller godkännandesteg. Checklistor är
  villkorsstyrda råd, inte lagkrav — varje punkt ska svara på: krävs det
  enligt lag/avtal, vem ansvarar, vilket bevis visar att det är gjort?
- Befintliga projekt och äldre typer bevaras; tvetydiga äldre typer gissas
  aldrig om — användaren väljer själv ny typ.
