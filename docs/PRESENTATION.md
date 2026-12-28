# Publik presentation – Fastighetssystem 2.0

- [Presentationssida](https://omidos.github.io/Fastighetssystem-2.0/presentation/)
- [Direkt till live-demon](https://omidos.github.io/Fastighetssystem-2.0/)

Källan är `docs/presentation/`; `npm run build:demo:pages` kopierar den till
`dist-demo-pages/presentation/`. Rotadressen ska alltid öppna befintlig
interaktiv demo, inte marknadssidan. Vid en ändring av enbart presentationen
läggs bara mappen `presentation/` till i befintlig gh-pages-publicering.

## Vid varje release

1. Hämta senaste main och gh-pages. Använd uteslutande den publika
   demon med fiktiva data, aldrig produktionsdata.
2. Ta nya faktiska skärmbilder av översikt (dator/mobil), lokaler, ärenden,
   projekt, lokalbehovsplan, ekonomi, återbruk och underhållsplan. Uppdatera
   versionsetikett, README (svenska/engelska), presentation och relevanta
   dokumentationslänkar. Visa inte mockup eller planerade funktioner som färdiga.
3. Kontrollera både presentationssidan och direktdemot på desktop, surfplatta
   och mobil: alla bilder, knappar, moduler, länkar, tangentbordsnavigering
   och frånvaro av horisontell overflow. Kör automatiserade tester.
4. Publicera den verifierade demon och presentationen, kontrollera
   de publika adresserna och att rätt versionsetikett och skärmbilder visas.

Nuvarande bilder: faktisk publik demo v2026.12.27-2105
(`70339578c827e02a846cf363a5c6fc3165348500`), renderad från samma
publicerade statiska filer. Inga ändringar har gjorts i appens funktioner,
tema eller releasepaket för presentationssidan.

Verifiering 28 december 2026: 484/484 automatiserade tester (81 testfiler)
godkända; nytt demo-bygge kopierar presentationen. Lokal Chromium-verifiering
vid nio skärmstorlekar (1440×900, 1280×800, 1024×768, 820×1180, 768×1024,
412×760, 393×852, 360×640 och 740×360) kontrollerade alla åtta moduler, bilder,
tangentbord, demolänkar och horisontell overflow. Direktdemot laddades i varje
vy. Befintliga 76 gh-pages-filer är oförändrade i den lokala publiceringskopian.
