import { IconActionButton } from './IconActionButton';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookOpen, Building2, ExternalLink, Film, Layers3, Maximize, Minimize, Play, Settings2, ShieldCheck, Volume2, VolumeX, X } from 'lucide-react';
import type { ModuleConfig } from '../types/index.ts';
import { ExempelStadLogo } from './FaultReportForm.tsx';
import { caseShot } from './PresentationImages.ts';

type Config = NonNullable<ModuleConfig['presentation']>;
type Topic = { id: string; tag: string; title: string; intro: string; points: string[]; visual: string; example: [string, string][] };
const topics: Topic[] = [
  { id: 'start', tag: 'Fastighetssystem · Lokalsamordning', title: 'Rätt lokal. Rätt åtgärd.', intro: 'En gemensam arbetsyta från första frågan till uppföljning. Börja med det teamet behöver i dag och bygg vidare när det ger nytta.', points: ['Fastighet, verksamhet och kostnadsställe i samma flöde.', 'Samma grund för chef, tekniker, säkerhetssamordnare och kollegor.'], visual: 'Arbetet börjar på lokalkortet', example: [['Lokal', 'Exempelgården · 9001'], ['Verksamhet', 'Exempelomsorg'], ['Nästa åtgärd', 'Följ upp entrébelysningen']] },
  { id: 'lokaler', tag: '01 · Fastighet och verksamhet', title: 'Börja på rätt plats.', intro: 'Sök på adress, fastighet, verksamhet eller objektnummer. Från lokalkortet går du vidare till kontakt, dokument eller ärende.', points: ['Välj verksamhet utan att mata in samma uppgift flera gånger.', 'Öppna avtal, ritningar och gränsdragning från samma lokal.', 'Gå tillbaka till den information du behöver i stället för att börja om.'], visual: 'Lokalkort · exempel', example: [['Objektnummer', '9001'], ['Fastighet', 'Exempelgården'], ['Verksamhet', 'Exempelomsorg'], ['Dokument', 'Ritning och hyresavtal']] },
  { id: 'arenden', tag: '02 · Ärende och beställning', title: 'Från fråga till åtgärd.', intro: 'Registrera en felanmälan, koppla den till rätt lokal och följ vad som händer tills den är klar.', points: ['Ärendet, kontaktuppgifterna och statusen hålls ihop.', 'Förbered leverantörsmejlet i Outlook. Skicka där och logga sedan i Fastighetssystem.', 'Följ beställningen från rätt ärende eller projekt.'], visual: 'Ärende · exempel', example: [['ÄR-DEMO-01', 'Belysning i entré'], ['Tilldelad', 'Exempeltekniker'], ['Status', 'Pågår'], ['Nästa steg', 'Kontrollera åtgärden']] },
  { id: 'projekt', tag: '03 · Projekt och ekonomisk uppföljning', title: 'Se läget utan att leta.', intro: 'Håll ihop fas, milstolpar, budget och utfall. Årshjulet gör återkommande aktiviteter synliga.', points: ['Börja med fastighet och ett tydligt projektnamn.', 'Budget och utfall visas som separata värden.', 'Skriv korta anteckningar i projektloggen, även i fältläget.'], visual: 'Projektöversikt · exempel', example: [['Projekt', 'Uppfräschning av entré'], ['Fas', 'Planering'], ['Budget', '50 000 kr'], ['Utfall', '0 kr']] },
  { id: 'falt', tag: '04 · Appen på mobil', title: 'Samma system, även i mobilen.', intro: 'Appens vanliga vyer anpassar sig till den mindre skärmen.', points: ['Öppna menyn för att byta modul.', 'Sök fram en lokal eller öppna ett ärende i den ordinarie vyn.', 'Samma behörigheter gäller som på datorn.'], visual: 'Mobil · exempel', example: [['Modul', 'Ärenden'], ['Rubrik', 'Belysning i entré'], ['Adress', 'Exempelvägen 99'], ['Status', 'Pågår']] },
  { id: 'sakerhet', tag: '05 · Säkerhet och inventering', title: 'Se vad som finns, och vem som ansvarar.', intro: 'Samla inventering, passage och relevanta dokument per objekt. Visa inte känsliga detaljer i en demo.', points: ['Filtrera uppgifter efter roll och arbetsbehov.', 'Hitta inventeringsstatus och ansvar innan du planerar ett besök.', 'RCO-logganalys är en separat arbetsyta för behöriga.'], visual: 'Inventering · exempel', example: [['Objekt', 'Exempelgården'], ['Kategori', 'Passagesystem'], ['Status', 'Kontroll planerad'], ['Ansvar', 'Exempelteam']] },
  { id: 'drift', tag: '06 · Drift och dataskydd', title: 'Lokal drift är ett aktivt val.', intro: 'Fastighetssystem kan köras lokalt utan separat FASTIGHETSSYSTEM-tjänst eller ny publik domän. Drift, support, licenser och åtkomst behöver bedömas i den valda miljön.', points: ['Rollstyrning och underlag för informationsklassning finns. Det ersätter inte en GDPR- eller driftbedömning.', 'Lokal server är ett alternativ. OneDrive är molnsynk om det väljs, inte bevis på att data bara finns på kommunens egna servrar.', 'Verifiera nätverk, kartor och andra integrationer innan skarp drift.'], visual: 'Tre beslut före drift', example: [['Åtkomst', 'Rätt person, rätt roll'], ['Informationsklassning', 'Beslut i verksamheten'], ['Lagring', 'Godkänd miljö först']] },
  { id: 'export', tag: '07 · Export, backup och migrering', title: 'Informationen går att ta med.', intro: 'Data kan exporteras som CSV, Excel och JSON. PDF finns för vissa rapporter. JSON är vägen för datakopia och återställning.', points: ['Automatisk daglig kopia vid användning, plus manuell backup.', 'Avtal och ritningar som ligger separat måste kopieras och återställningstestas separat.', 'Vill ni garantera backup varje kväll behövs övervakad schemaläggning i driftmiljön.'], visual: 'Din väg ut', example: [['CSV / Excel', 'Fortsatt analys'], ['PDF', 'Rapporter att dela'], ['JSON', 'Strukturerad säkerhetskopia'], ['Original', 'Separat filöverlämning']] },
  { id: 'vidare', tag: '08 · Nästa steg', title: 'Bygg vidare på det som fungerar.', intro: 'Pilotera med Lokaler. Lägg till beställningar, projekt eller årshjul när arbetssättet sitter. Modulerna och presentationen kan anpassas utan att börja om.', points: ['Lathundar, driftöverlämning och utvecklarguide ska följa appen.', 'En intern utvecklare kan ta över med kod, dokumentation och ett verifierat testflöde.', 'Kom överens om dataansvar, backup och godkänd miljö innan ni breddar.'], visual: 'Välj nästa steg', example: [['1', 'Börja med en liten pilot'], ['2', 'Verifiera i rätt miljö'], ['3', 'Lägg till det som ger nytta']] },
];
const audience = [
  { id: 'chef', name: 'Chefer', desc: 'Nytta, uppföljning och beslut', order: ['start','lokaler','projekt','drift','export','vidare'] },
  { id: 'teknik', name: 'Tekniker', desc: 'Ärenden, mobil och inventering', order: ['start','arenden','falt','sakerhet','vidare'] },
  { id: 'trygghet', name: 'Säkerhetssamordnare', desc: 'Passage, ansvar och dataskydd', order: ['start','lokaler','sakerhet','drift','export','vidare'] },
  { id: 'kollegor', name: 'Kollegor', desc: 'Hitta rätt och kom igång', order: ['start','lokaler','arenden','falt','vidare'] },
  { id: 'alla', name: 'Hela systemet', desc: 'Alla moduler, drift och överlämning', order: topics.map(t => t.id) },
];
const trailerOrder = ['start','lokaler','falt','projekt','vidare'];
const approvedPhoto = (value?: string) => Boolean(value && value.length < 850000 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value));
const styles = ".p-studio{--p-navy:#122d3d;--p-ink:#182d39;--p-green:#08664f;--p-mint:#8be3c2;--p-soft:#edf5f2;display:grid;gap:26px;padding-bottom:24px}.p-hero{position:relative;isolation:isolate;overflow:hidden;padding:clamp(24px,5vw,68px);min-height:clamp(430px,51vw,550px);border-radius:24px;color:#fff;background:radial-gradient(at 78% 25%,#266165,transparent 58%),linear-gradient(133deg,#112a3a,#14404d);box-shadow:0 20px 50px #102e401a}.p-sky,.p-photo{position:absolute;inset:auto 0 0;width:100%;height:100%;object-fit:cover;pointer-events:none;z-index:-1}.p-sky{opacity:.42}.p-photo{opacity:.29;object-position:center}.p-hero-content{max-width:660px}.p-brand{display:inline-flex;background:#fff;color:#15232c;border-radius:12px;padding:7px 12px;margin-bottom:clamp(18px,2.4vw,36px)}.p-brand svg{height:42px;width:auto}.p-brand span{font-size:11px!important}.p-label{font-size:12px;letter-spacing:.13em;font-weight:800;text-transform:uppercase;margin:0 0 7px}.p-hero .p-label,.p-slide .p-label{color:var(--p-mint)}.p-hero h1{font-size:clamp(43px,8vw,95px);font-weight:780;line-height:.98;letter-spacing:-.06em;margin:0 0 20px;color:#fff}.p-lead{font-size:clamp(16px,2.3vw,24px);line-height:1.45;max-width:53ch;color:inherit;margin:0 0 23px}.p-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.p-main,.p-ghost{font-weight:730;font-size:14px;min-height:44px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:10px 15px;cursor:pointer}.p-main{background:#a7e7ce;color:#0c312b;border:1px solid #a7e7ce}.p-main:hover{background:#c2f0de}.p-ghost{color:#fff;background:#ffffff0b;border:1px solid #ffffff48}.p-ghost:hover{background:#ffffff23}.p-main:focus-visible,.p-ghost:focus-visible,.p-choice:focus-visible{outline:2px solid #88dcbb;outline-offset:3px}.p-ghost:disabled{opacity:.48;cursor:default}.p-credit{display:block;color:#e5efeb;margin-top:12px}.p-section{padding:clamp(16px,2.5vw,26px);background:var(--ds-surface-solid);border:1px solid var(--ds-border);border-radius:18px;color:var(--ds-ink)}.p-section h2{font-size:clamp(22px,3vw,32px);font-weight:760;letter-spacing:-.03em;margin:0 0 12px}.p-section .p-label{color:var(--ds-accent)}.p-section-top{display:flex;align-items:start;gap:14px;justify-content:space-between;flex-wrap:wrap}.p-audiences,.p-resource{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,165px),1fr));gap:10px}.p-choice{display:grid;gap:4px;text-align:left;min-height:80px;background:var(--ds-surface-2);color:var(--ds-ink);padding:13px;border-radius:12px;border:1px solid var(--ds-border);cursor:pointer}.p-choice:hover,.p-choice[aria-pressed=true]{border-color:var(--ds-accent);background:var(--ds-accent-soft)}.p-choice span,.p-small,.p-sources p{font-size:13px;color:var(--ds-muted)}.p-small{margin-top:10px}.p-pref{margin-top:15px;padding:16px;display:grid;gap:13px}.p-pref h3,.p-resource h3{font-size:17px;font-weight:750}.p-order{display:grid;gap:5px;margin:0;padding:0;list-style:inside decimal}.p-order li{border:1px solid var(--ds-border-soft);border-radius:8px;padding:7px 10px}.p-order li div{display:inline-flex;gap:4px;margin-left:10px}.p-field{display:grid;gap:6px;max-width:40rem;font-weight:650;font-size:14px}.p-resource article{padding:16px;border:1px solid var(--ds-border);border-radius:14px;display:grid;gap:9px;align-content:start}.p-resource article>svg{color:var(--ds-accent)}.p-resource p,.p-resource details{font-size:14px}.p-resource summary{cursor:pointer;min-height:40px;padding-top:8px;font-weight:700}.p-resource li{margin:5px 0}.p-resource ul{padding-left:17px;list-style:disc}.p-resource ol{padding-left:18px;list-style:decimal}.p-sources a{display:inline-flex;gap:7px;align-items:center;margin-top:10px;text-decoration:underline;color:var(--ds-accent);min-height:36px}.p-screen{z-index:220;position:fixed;inset:0;overflow:auto;overscroll-behavior:contain;color:#fff;background:#122d3d;display:flex;min-width:0;flex-direction:column}.p-screen:fullscreen{height:100%;width:100%;background:#122d3d}.p-screen-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:9px clamp(14px,4vw,42px);background:#102637;color:#e0edea;font-weight:650;font-size:13px}.p-screen-tip{font-weight:400}.p-screen-note{margin:0;padding:10px 20px;color:#fff;background:#21465d;font-size:14px}.p-progress{height:4px;flex:none;background:#ffffff15}.p-progress div{height:100%;background:#9be0c3;transition:width .34s ease}.p-scene{position:relative;isolation:isolate;flex:1;display:grid;align-items:center;padding:clamp(18px,5vw,76px);background:radial-gradient(at 85% 20%,#2a6069,transparent 65%),#122d3d}.p-scene>.p-sky{opacity:.15}.p-slide{display:grid;grid-template-columns:minmax(0,1.08fr) minmax(0,.92fr);align-items:center;gap:clamp(20px,5vw,90px);width:min(1450px,100%);margin:auto;animation:pho-enter .38s cubic-bezier(.2,.8,.2,1) both}.p-slide h2{font-size:clamp(33px,6.4vw,86px);font-weight:780;letter-spacing:-.055em;line-height:1.02;margin:0 0 14px;color:#fff}.p-slide ul{padding:0;margin:0;display:grid;gap:8px;list-style:none}.p-slide li{font-size:clamp(14px,1.55vw,20px);padding:8px 0 8px 16px;border-left:3px solid #7dcaad;color:#e5f3f0;animation:pho-enter .32s ease both}.p-example{margin:0;border-radius:18px;overflow:hidden;color:#163542;background:#fff;box-shadow:0 28px 80px #00172160;min-width:0}.p-window{background:#edf4f2;display:flex;align-items:center;gap:6px;padding:13px}.p-window span{width:7px;height:7px;border-radius:99px;background:#8db5a8}.p-window span:first-child{background:#e2af85}.p-window strong{margin-left:7px;font-size:12px}.p-window small{margin-left:auto;font-size:10px;font-weight:700;color:#315b50}.p-example figcaption{font-size:clamp(16px,2.3vw,27px);font-weight:760;padding:14px 16px 7px}.p-example>div:last-child{padding:4px 12px 12px}.p-row{padding:9px;display:grid;grid-template-columns:minmax(0,.75fr) minmax(0,1fr);gap:10px;font-size:clamp(11px,1.35vw,17px);border-bottom:1px solid #deebe5}.p-row span{color:#4b6067}.p-row b{overflow-wrap:anywhere}.p-row:last-child{border-bottom:0}@keyframes pho-enter{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}@media(max-width:680px){.p-slide{grid-template-columns:1fr}.p-screen-tip{display:none}.p-screen-bar{justify-content:space-between}.p-hero h1{font-size:clamp(42px,11vw,60px)}}@media(prefers-reduced-motion:reduce){.p-slide,.p-slide li,.p-progress div{animation:none;transition:none}}.p-shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,262px),1fr));gap:15px;margin-top:12px}.p-shots figure,.p-shot-slide{margin:0;background:#f4f8f6;padding:10px;border-radius:14px;color:#23483f;border:1px solid #dfece7}.p-shots img{display:block;width:100%;height:min(370px,65vw);object-fit:contain;object-position:center;background:#edf3f0;border-radius:8px}.p-shot-slide img{display:block;width:100%;max-height:53vh;object-fit:contain;border-radius:9px}.p-shots figcaption,.p-shot-slide figcaption{padding:7px;font-size:13px;font-weight:650}";

function Skyline({ house = false }: { house?: boolean }) {
  return <svg className="p-sky" aria-hidden="true" viewBox="0 0 960 420" preserveAspectRatio="xMidYMax slice" fill="none">
    <defs><linearGradient id={house ? 'show-house-fill' : 'show-sky-fill'} x1="220" y1="70" x2="720" y2="380" gradientUnits="userSpaceOnUse"><stop stopColor="#70d7bd"/><stop offset="1" stopColor="#416884"/></linearGradient></defs>
    <circle cx="715" cy="112" r="78" fill="#f2d594" opacity=".8"/>
    <path d="M0 308Q175 268 295 302T500 304T720 282T960 301V420H0Z" fill="#8ac0bc" opacity=".22"/>
    <g fill={'url(#' + (house ? 'show-house-fill' : 'show-sky-fill') + ')'} opacity=".82">
    {house ? <><path d="M232 338V198l91-61 95 61v140zM421 338V179l113-72 104 72v159zM643 338V229l82-61 89 61v109z"/><path d="M119 338v-68h80v68zM809 338v-57h90v57z"/></> : <><path d="M385 333V231l72-27v129zM461 333v-80l52-19 68 19v80zM580 333v-62l56-21 75 21v62zM714 333v-85l90-41 82 42v84zM220 333v-50h147v50z"/><path d="M695 332h-40l-9-67 4-50-12-47 4-45-10-44 4-38 27-9 12 37-3 50 10 43-2 48 13 43-2 48z"/></>}
    </g>
    <g stroke="#e1faec" opacity=".45" strokeWidth="3"><path d="M112 350h743M40 378h372m74 0h430M208 398h608"/>{house ? <path d="M263 230h120m-120 36h120M453 214h147m-147 39h147M669 259h119m-119 35h119"/> : <path d="M661 55l18-6m-20 23 23-5m-22 26 25-6m-21 31 25-5m-24 31 27-7m-24 29 28-6m-24 34 31-6m-22 34 31-5M55 315l246-36m-131 8v-39m-42 45 42-45 54 32"/>}</g>
  </svg>;
}
function Example({ topic }: { topic: Topic }) {
  return <figure className="p-example"><div className="p-window"><span/><span/><span/><strong>Fastighetssystem</strong><small>Fiktiv vy</small></div><figcaption>{topic.visual}</figcaption><div>{topic.example.map(([label, value]) => <div className="p-row" key={label}><span>{label}</span><b>{value}</b></div>)}</div></figure>;
}
function tone(ctx: AudioContext, step: number) {
  const now = ctx.currentTime;
  [0, 4, 7].forEach((offset, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), start = now + i * .11;
    o.type = 'sine'; o.frequency.value = 196 * Math.pow(2, (offset + [0, 5, 2, 7, 0][step % 5]) / 12);
    g.gain.setValueAtTime(0.0001, start); g.gain.exponentialRampToValueAtTime(.035, start + .08); g.gain.exponentialRampToValueAtTime(.0001, start + 1.0);
    o.connect(g); g.connect(ctx.destination); o.start(start); o.stop(start + 1.02);
  });
}
export function PresentationStudio({ config, canAdmin, canGuide, onGuides, onSave }: {
  config?: Config; canAdmin: boolean; canGuide: boolean; onGuides: () => void; onSave: (next: Config) => Promise<void>;
}) {
  const [picked, setPicked] = useState('chef');
  const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState<Config>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<{ ids: string[]; step: number; reveal: number; trailer: boolean } | null>(null);
  const [full, setFull] = useState(false);
  const [fullNote, setFullNote] = useState('');
  const [sound, setSound] = useState(false);
  const screen = useRef<HTMLDivElement>(null), startRef = useRef<HTMLButtonElement>(null), audio = useRef<AudioContext | null>(null);
  const selection = audience.find(a => a.id === picked) || audience[0];
  const filtered = (ids?: string[]) => Array.isArray(ids) ? Array.from(new Set(ids.filter(id => topics.some(t => t.id === id)))) : [];
  const order = (from?: Config) => { const ids = filtered(from?.audiences?.[selection.id]); return ids.length ? ids : selection.order; };
  const liveOrder = order(config), editOrder = order(draft);
  const current = view ? (topics.find(t => t.id === view.ids[view.step]) || topics[0]) : topics[0];
  const close = () => { if (screen.current && document.fullscreenElement === screen.current) void document.exitFullscreen().catch(() => {}); setView(null); setFull(false); setFullNote(''); startRef.current?.focus(); };
  const change = (advance: boolean) => setView(prev => {
    if (!prev) return null;
    const count = (topics.find(t => t.id === prev.ids[prev.step]) || topics[0]).points.length;
    if (advance && !prev.trailer && prev.reveal < count) return { ...prev, reveal: prev.reveal + 1 };
    const i = Math.max(0, Math.min(prev.ids.length - 1, prev.step + (advance ? 1 : -1)));
    return { ...prev, step: i, reveal: !advance || prev.trailer ? 10 : 1 };
  });
  const toggleFull = async () => {
    try {
      if (document.fullscreenElement === screen.current) await document.exitFullscreen();
      else if (screen.current?.requestFullscreen) await screen.current.requestFullscreen();
      else setFullNote('Den här webbläsaren tillåter inte helskärm. Visningsläget fyller appfönstret.');
    } catch { setFullNote('Helskärm kunde inte aktiveras här. Öppna appen utanför förhandsvisningen eller använd visningsläget.'); }
  };
  const start = (trailer: boolean) => { setFullNote(''); setView({ ids: trailer ? trailerOrder : liveOrder, step: 0, reveal: trailer ? 10 : 1, trailer }); };
  const toggleSound = async () => {
    if (sound) { setSound(false); void audio.current?.suspend().catch(() => {}); return; }
    try { if (!audio.current) audio.current = new AudioContext(); await audio.current.resume(); setSound(true); }
    catch { setFullNote('Ljud kunde inte aktiveras i den här webbläsaren.'); }
  };
  useEffect(() => { const sync = () => setFull(Boolean(screen.current && document.fullscreenElement === screen.current)); document.addEventListener('fullscreenchange', sync); return () => document.removeEventListener('fullscreenchange', sync); }, []);
  const modalOpen = Boolean(view);
  useEffect(() => {
    if (!modalOpen) { setSound(false); void audio.current?.suspend().catch(() => {}); return; }
    screen.current?.focus();
    const old = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = old; };
  }, [modalOpen]);
  useEffect(() => () => { void audio.current?.close().catch(() => {}); }, []);
  useEffect(() => { if (view?.trailer && sound && audio.current?.state === 'running') tone(audio.current, view.step); }, [view?.step, view?.trailer, sound]);
  useEffect(() => {
    if (!view?.trailer) return;
    const timer = window.setTimeout(() => { if (view.step < view.ids.length - 1) change(true); else setView(v => v ? { ...v, trailer: false } : null); }, 5100);
    return () => window.clearTimeout(timer);
  }, [view?.step, view?.trailer]);
  const setOrder = (ids: string[]) => setDraft(prev => ({ ...prev, audiences: { ...prev.audiences, [selection.id]: ids } }));
  const shift = (id: string, offset: number) => {
    const i = editOrder.indexOf(id), j = i + offset; if (i < 0 || j < 0 || j >= editOrder.length) return;
    const next = [...editOrder]; [next[i], next[j]] = [next[j], next[i]]; setOrder(next);
  };
  const openSettings = () => { if (!canAdmin) return; setDraft(config || {}); setNotice(''); setSettings(!settings); };
  const save = async () => {
    if (!canAdmin || saving) return;
    setSaving(true); setNotice('');
    try { await onSave(draft); setSettings(false); setNotice('Visningsupplägget är sparat.'); }
    catch { setNotice('Det gick inte att spara visningsupplägget.'); }
    finally { setSaving(false); }
  };
  const pickImage = (image?: File) => {
    if (!image) return;
    if (!['image/jpeg','image/png','image/webp'].includes(image.type) || image.size > 600000) { setNotice('Välj en godkänd JPG, PNG eller WebP på högst 600 kB.'); return; }
    const reader = new FileReader(); reader.onload = () => { const data = String(reader.result || ''); if (approvedPhoto(data)) setDraft(d => ({ ...d, cover: 'photo', coverImage: data })); };
    reader.onerror = () => setNotice('Bilden kunde inte läsas.'); reader.readAsDataURL(image);
  };
  const bg = config?.cover === 'photo' && approvedPhoto(config.coverImage) ? config.coverImage : '';
  return <div className="p-studio">
    <style>{styles}</style>
    <section className="p-hero">
      {bg ? <img className="p-photo" src={bg} alt="" /> : <Skyline house={config?.cover === 'house'} />}
      <div className="p-hero-content"><div className="p-brand"><ExempelStadLogo /></div><p className="p-label">Fastighetssystem · Lokalsamordning</p>
      <h1>Rätt lokal.<br/>Rätt åtgärd.</h1><p className="p-lead">Från första felanmälan till uppföljning. Visa nyttan med en arbetsyta som går att bygga vidare på.</p>
      <div className="p-actions"><button ref={startRef} className="p-main" type="button" onClick={() => start(false)}><Play size={18} aria-hidden="true"/> Starta presentation</button><button type="button" className="p-ghost" onClick={() => start(true)}><Film size={18} aria-hidden="true"/> Spela trailer</button></div>
      {bg && config?.coverCredit && <small className="p-credit">Bild: {config.coverCredit}</small>}</div>
    </section>
    <section aria-labelledby="p-audience" className="p-section"><div className="p-section-top"><div><p className="p-label">Välj publik</p><h2 id="p-audience">Samma system, olika frågor</h2></div>{canAdmin && <button type="button" className="ds-btn-secondary" aria-expanded={settings} onClick={openSettings}><Settings2 size={17} aria-hidden="true"/> Anpassa visning</button>}</div>
      <div className="p-audiences">{audience.map(a => <button type="button" aria-pressed={a.id === picked} className="p-choice" key={a.id} onClick={() => setPicked(a.id)}><b>{a.name}</b><span>{a.desc}</span></button>)}</div>
      <p className="p-small" aria-live="polite">{liveOrder.length} bilder · {selection.name} · Inga riktiga registeruppgifter visas</p>
      {notice && <p role="status">{notice}</p>}
      {settings && canAdmin && <div className="p-pref ds-card"><h3>Visningsordning · {selection.name}</h3><p className="p-small">Välj vilka bilder som ska visas och flytta dem med pilarna. Minst en måste vara vald.</p>
        <ol className="p-order">{editOrder.map((id, i) => <li key={id}><span>{topics.find(t => t.id === id)?.title}</span><div><IconActionButton action="move" type="button" className="ds-icon-btn ds-btn-secondary" aria-label={'Flytta upp: ' + topics.find(t => t.id === id)?.title} disabled={i === 0} onClick={() => shift(id,-1)}><ArrowUp size={16} aria-hidden="true"/></IconActionButton><IconActionButton action="move" type="button" className="ds-icon-btn ds-btn-secondary" aria-label={'Flytta ned: ' + topics.find(t => t.id === id)?.title} disabled={i === editOrder.length - 1} onClick={() => shift(id,1)}><ArrowDown size={16} aria-hidden="true"/></IconActionButton><IconActionButton action="close" type="button" className="ds-icon-btn ds-btn-secondary" aria-label={'Dölj: ' + topics.find(t => t.id === id)?.title} disabled={editOrder.length < 2} onClick={() => setOrder(editOrder.filter(x => x !== id))}><X size={16} aria-hidden="true"/></IconActionButton></div></li>)}</ol>
        <div className="p-actions">{topics.filter(t => !editOrder.includes(t.id)).map(t => <button type="button" className="ds-btn-secondary" key={t.id} onClick={() => setOrder([...editOrder,t.id])}>+ {t.title}</button>)}</div>
        <label className="p-field">Omslag<select className="ds-input" value={draft.cover || 'skyline'} onChange={e => setDraft(d => ({ ...d, cover: e.target.value as Config['cover'] }))}><option value="skyline">Exempelstaden, illustration</option><option value="house">Boende, illustration</option>{approvedPhoto(draft.coverImage) && <option value="photo">Godkänd fotobild</option>}</select></label>
        <label className="p-field">Lägg till en godkänd lokal bild (max 600 kB)<input type="file" className="ds-input" accept="image/jpeg,image/png,image/webp" onChange={e => pickImage(e.target.files?.[0])}/></label>
        {approvedPhoto(draft.coverImage) && <><label className="p-field">Fotokredit<input className="ds-input" maxLength={140} value={draft.coverCredit || ''} onChange={e => setDraft(d => ({ ...d, coverCredit: e.target.value }))}/></label><IconActionButton action="delete" className="ds-btn-secondary" type="button" onClick={() => setDraft(d => ({ ...d, cover: 'skyline', coverImage: '', coverCredit: '' }))}>Ta bort uppladdad bild</IconActionButton></>}
        <div className="p-actions"><button type="button" className="ds-btn-primary" disabled={saving} onClick={() => void save()}>{saving ? 'Sparar…' : 'Spara visning'}</button><button type="button" className="ds-btn-secondary" onClick={() => setSettings(false)}>Avbryt</button></div></div>}
    </section>
    <section className="p-section" aria-labelledby="p-help"><p className="p-label">Kom igång</p><h2 id="p-help">Hjälp, moduler och dokumentation</h2>
      <div className="p-resource"><article><BookOpen/><h3>Lathundar</h3><p>Sök en lokal, skapa ett ärende och följ status. Testa först med exempeldata.</p>{canGuide && <IconActionButton action="open" type="button" className="ds-btn-secondary" onClick={onGuides}>Öppna kunskapsbanken</IconActionButton>}<details><summary>Snabbstart för kollegor</summary><ol><li>Sök på adress eller fastighet.</li><li>Kontrollera verksamhet och kostnadsställe.</li><li>Öppna ärendet eller dokumentet från lokalkortet.</li></ol></details></article>
      <article><Layers3/><h3>Moduler</h3><p>Lokaler, ärenden, projekt, ekonomi, årshjul, inventering och passage.</p><details><summary>Vad passar min roll?</summary><p>Chefer följer fas, budget och utfall. Tekniker börjar i ärendekön. Säkerhetssamordnare följer inventering, objekt och ansvar.</p></details></article>
      <article><ShieldCheck/><h3>Drift och överlämning</h3><p>Utvecklarguide, driftflöde, informationsklassning och backup hör ihop.</p><details><summary>Teknisk dokumentation i projektet</summary><ul><li>README: arkitektur, körning och dataformat.</li><li>Arbetsflöde och OneDrive: mappstruktur, synk och återställning.</li><li>Arkitektur- och utvecklarguide: moduler, API och ordning för ändringar.</li><li>Säkerhet, klassificering och GDPR: underlag för lokal bedömning.</li></ul></details></article></div>
    </section>
    <section className="p-section" aria-labelledby="p-gallery"><p className="p-label">Så ser det ut</p><h2 id="p-gallery">Illustration av appen</h2><p className="p-small">Förenklad illustration med fiktiva fält.</p>
      <div className="p-shots"><figure><img alt="Nytt ärende med tomma fält för lokal, rubrik och beskrivning" src={caseShot} loading="lazy"/><figcaption>Nytt ärende på dator</figcaption></figure></div>
    </section>
    <section className="p-section" aria-labelledby="p-docs"><p className="p-label">Systemhjälp</p><h2 id="p-docs">Från första användning till förvaltning</h2><div className="p-resource">
      <article><h3>Arbeta i systemet</h3><details><summary>Felanmälan, projekt och mobil</summary><ol><li>Registrera från Översikt → Ny utan att lämna sidan. Sök lokal och välj rätt verksamhet och kostnadsställe.</li><li>I Projekt anger du fas och följer Budget och Utfall separat.</li><li>Öppna ärendet för adress och kontakt. Klarmarkera först när jobbet är gjort.</li></ol></details></article>
      <article><h3>Driftsätt säkert</h3><details><summary>Kontrollista för admin</summary><ol><li>Välj godkänd miljö och fastställ roller, informationsklassning och ansvar.</li><li>Verifiera första admin, en skrivroll och en läsroll i den faktiska driftmiljön.</li><li>Ta manuell JSON-kopia och kopiera separat lagrade original. Prova att återställa på en testkopia.</li><li>Vill ni ha backup på ett visst klockslag, konfigurera och övervaka det på servern.</li></ol></details></article>
      <article><h3>Ta över utvecklingen</h3><details><summary>Teknisk karta</summary><ol><li>React/TypeScript visar modulerna. Gemensamma designtokens finns i CSS. Ändra inte globala färger för en lokal funktion.</li><li>API-lagret håller isär Express och fristående läge. Data och kod hålls separata; externa dokument behöver vårdas som egna filer.</li><li>Testa inloggning, läs- och skrivrätt, export, backup och återställning med fiktiva uppgifter. Uppdatera demo, instruktioner och hjälpsida i samma ändring.</li></ol></details></article></div></section>
    <section className="p-section p-sources"><h2>Exempelstaden utanför visningen</h2><p>Se miljöerna hos Exempelkommunen. Bilderna på källsidorna laddas inte in i Fastighetssystem.</p><div className="p-actions"><a href="https://exempel.se/Uppleva-och-gora/Arkitektur-och-kulturarv/Exempels-historia/Handelser-och-fenomen/Bo01.html" target="_blank" rel="noreferrer">Bo01 <ExternalLink size={14} aria-hidden="true"/></a><a href="https://exempel.se/Vard--och-omsorgsboenden-i-Exempel/Alla-vard--och-omsorgsboenden/Victoria.html" target="_blank" rel="noreferrer">Victoria <ExternalLink size={14} aria-hidden="true"/></a></div></section>
    {view && <div ref={screen} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Fastighetssystem visningsläge" className="p-screen" onKeyDown={e => {
      if (e.key === 'Escape' && !document.fullscreenElement) close();
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); change(e.key === 'ArrowRight'); }
      else if (e.key === 'Tab') { const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])')); const first = buttons[0], last = buttons[buttons.length - 1]; if (first && last && (e.shiftKey ? document.activeElement === first || document.activeElement === e.currentTarget : document.activeElement === last)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); } }
    }}>
      <header className="p-screen-bar"><span>{view.trailer ? 'Trailer' : selection.name} · {view.step + 1} / {view.ids.length}</span><div className="p-actions"><button className="p-ghost" type="button" onClick={() => void toggleFull()}>{full ? <Minimize size={17}/> : <Maximize size={17}/>} {full ? 'Lämna helskärm' : 'Helskärm'}</button>{view.trailer && <><IconActionButton className="p-ghost" type="button" onClick={() => void toggleSound()}>{sound ? <VolumeX size={17}/> : <Volume2 size={17}/>} {sound ? 'Stäng av ljud' : 'Slå på ljud'}</IconActionButton><button className="p-ghost" type="button" onClick={() => { setView({ ...view, trailer: false }); setSound(false); void audio.current?.suspend().catch(() => {}); }}>Pausa trailer</button></>}<IconActionButton action="close" className="p-ghost" type="button" title="Stäng presentation" aria-label="Stäng presentation" onClick={close}><X size={20}/></IconActionButton></div></header>
      <div className="p-progress" aria-hidden="true"><div style={{ width: ((view.step + 1) / view.ids.length * 100) + '%' }}/></div>
      {fullNote && <p className="p-screen-note" role="status">{fullNote}</p>}
      <div className="p-scene"><Skyline house={current.id === 'lokaler'}/><div className="p-slide" key={current.id}>
        <div><p className="p-label">{current.tag}</p><h2>{current.title}</h2><p className="p-lead">{current.intro}</p><ul>{current.points.slice(0,view.reveal).map(point => <li key={point}>{point}</li>)}</ul></div>{current.id === 'arenden' ? <figure className="p-shot-slide"><img src={caseShot} loading="lazy" decoding="async" alt="Skärmbild av tomt formulär för nytt ärende" /><figcaption>Skärmbild från testmiljön</figcaption></figure> : <Example topic={current}/>}
      </div></div>
      <footer className="p-screen-bar"><button className="p-ghost" type="button" disabled={view.step === 0} onClick={() => change(false)}><ArrowLeft size={17}/> Föregående</button><span className="p-screen-tip">Piltangenter · Esc stänger visningen</span><button className="p-main" type="button" onClick={() => view.step === view.ids.length - 1 && view.reveal >= current.points.length ? close() : change(true)}>{view.step === view.ids.length - 1 && view.reveal >= current.points.length ? 'Avsluta' : !view.trailer && view.reveal < current.points.length ? 'Nästa punkt' : 'Nästa bild'} <ArrowRight size={17}/></button></footer>
    </div>}
  </div>;
}
