# Designprincip — visuellt först, text i andra hand

Fastighetssystem designas för människans intuition, inte för att förklara
allt med text.

- **Visa hellre än förklara.** Intuitiva symboler och ikoner framför
  textknappar; etablerade symboler, konsekvent använda.
- **Färg, form, rörelse, ljud och vibration** för funktion och
  återkoppling — status syns (grön/gul/röd + ikon), inte bara läses.
- **Innehållet i centrum.** Undvik onödiga rubriker, instruktioner och
  upprepningar. Visa information när den behövs, dölj den annars
  (viktigaste först, mer vid behov, ?-hjälp när man vill).
- **Universellt visuellt språk** oavsett modersmål: samma ikon betyder
  samma sak på svenska och engelska.
- **Tillgänglighet alltid:** skärmläsarstöd (`aria-label`), diskreta
  hjälptexter (hover/tooltip) och respekt för `prefers-reduced-motion`.
- **Text bara när den tillför** förståelse, precision eller säkerhet
  (t.ex. säkerhetsregler, kostnader, datum).

Före ny text, fråga: Kan det uttryckas med en symbol? Visas genom
rörelse? Förstås genom återkoppling? Behöver det synas hela tiden?
Kan något tas bort utan att försämra förståelsen?


## Översiktens widgets

Översikten består endast av widgets i registret (`OVERVIEW_CARDS`).
Varje widget är en `ds-workspace-panel` med samma design och funktion:
visa/dölj, flytta mellan kolumner och storlek S/M/L via Anpassa.
Inget får klistras fast i en annan widget eller läggas globalt ovanför
översikten. Fastighetshjälpen och DB-import (RAM, endast demo) bor i
Verktyg — aldrig på översikten. Ny funktion på översikten = ny widget
i registret, annars hör den hemma på sin egen sida.
