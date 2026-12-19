# Lokal kunskapsbank

## Dokument och index
Välj Verktyg → databasverktyg → Importera mapp och klicka på **Bläddra…**. Windows använder FolderBrowserDialog, Linux Zenity eller KDialog. Om Windows-dialogen inte syns, välj **Välj mapp i Fastighetssystem** direkt. Det avbryter systemdialogen och öppnar den synliga lokala mappbläddraren. Vid fel öppnas den automatiskt. Undermappar ingår. Originalen förändras inte. Analysen kan avbrytas. PDF, svensk OCR, DOCX, kalkylblad och textfiler tolkas lokalt. Äldre binära Word-filer, vissa bildformat och CAD kan länkas men kan inte garanteras texttolkning. Granska föreslagna kopplingar och välj **Länka och indexera valda**. Verifierade tidigare kopplingar i samma mapp används som underlag för nya förslag.

Härlett SQLite FTS5-index lagras i användarens lokala appdatamapp, separerat per FASTIGHETSSYSTEM-arbetsrot och användare. Det ingår inte i FASTIGHETSSYSTEM-backup eller OneDrive-event. Godkända fastighetskopplingar med text och filens SHA-256 indexeras. Filen måste fortfarande vara aktuell och kopplingen tillåten när den visas. Upp till två miljoner tecken behandlas per dokument. En ny verifierad analys ersätter den gamla indexversionen. Registerträffar hämtas direkt från befintlig databas med modulbehörigheter, utan att duplicera registren.

## Bakgrund och förslag
När Fastighetssystem är öppet kontrolleras indexerade fastighetsdokument i bakgrunden. Ändrade filer indexeras på nytt, gamla träffar tas bort från resultat. Pausknappen finns under Lokal AI → Förslag. Bevakade mappar kontrolleras med intervall; nya, ännu olänkade dokument visas för granskning under Importera mapp. Flyttade original behöver länkas på nytt. Förbättringsförslag finns samlade under Lokal AI → Förslag, med siffermarkering vid Lokal AI, med möjlighet att acceptera, avvisa eller avfärda. Inga verksamhetsposter ändras automatiskt.

## Lokal AI
Direkt lokal RAG fungerar utan modell. Svar innehåller registerposter och dokumentutdrag med källversioner. Den valfria ONNX-modellen kan välja källutdrag efter aktivt val. Endast ordagranna källcitat godtas, annars visas direkt RAG. Vid test körde SmolLM2 med WASM helt utan externa webbanrop men genererade felaktig svenska; därför är modellen inte standard. Kontrollera alltid källunderlaget. Modellen får hämtas separat efter godkännande; inferens körs utan fjärrmodell. Ingen verksamhetsinformation skickas till extern AI.

## Kända avgränsningar och verifiering
Fullständig innehållsanalys av alla CAD/äldre dokumentformat, automatisk återkoppling vid flytt, avancerad semantisk klassificering och rådgivning i alla redigeringsdialoger är inte färdigverifierade. Dokumentinnehåll i indexet omfattar fastighetskopplade dokument; övriga registerposter kommer från befintlig modulstyrd sökning. Bakgrundsindexering körs medan appen är öppen. Ny mappbevakning granskas, inte automatiskt godkänns. Lokal OCR och RAG har provats med fiktiva underlag och blockerade externa webbanrop. Windows systemdialog och fullständigt bortkopplad fysisk internetanslutning återstår att verifiera i verklig miljö.

## Frågor och svar
Första fliken visar bara frågor och korta svar. Antalfrågor som ”Hur många lokaler har vi?” räknas direkt från det aktuella, behöriga lokalregistret (unika, ej arkiverade poster som standard), utan AI-modell eller dokumentindex. Källor och modellinställningar finns i separata flikar. Vid osäkerhet lämnas inget påhittat svar.

### Importgranskning
Fil- & dokumentimport visar nya, länkade och ignorerade filer separat. Ignorera fil eller undermapp, välj fastighet och projekt och tillämpa ett granskat mappmönster. Filerna ligger kvar på ursprunglig plats. Lokal modell kan ge kompletterande förslag från förhandsgranskningen utan extern tjänst.
