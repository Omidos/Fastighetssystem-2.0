import { PurgeOnly } from './PurgeAccess.tsx';
import { DetailDialogPanel } from './DetailDialogPanel.tsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GuideAttachmentLink, GuideItem, GuideTableRow } from '../types/index.ts';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  Pin,
  Plus,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  PreviewableDocument,
  UniversalDocumentPreviewModal,
} from './UniversalDocumentPreviewModal.tsx';
import { renderPdfPagesToImages } from '../utils/localDocumentEngine.ts';
import {
  fetchAttachmentWithFallback,
  getPrimaryAttachmentUrl,
} from '../utils/attachmentUtils.ts';
import {
  buildOutlookComposeUrl,
  buildTeamsChatUrl,
  openReusableSideWindow,
  OutlookBrandIcon,
  TeamsBrandIcon,
} from '../utils/sideWindowShare.tsx';

interface GuidesViewProps {
  guides: GuideItem[];
  canEdit: boolean;
  presentationOnly?: boolean;
  activeUserName: string;
  onSaveGuides: (nextGuides: GuideItem[]) => Promise<void>;
}

// Demoläget använder bara lokala exempel. Det läser och sparar inga verksamhetsdata.
const DEMO_STEPS = [
  { module: 'Lokaler', title: 'Ett fastighetskort, en källa', intro: 'Hitta fastigheten på namn, adress eller objektnummer. Se verksamheter, dokument och ansvar på samma ställe.', example: [['Fastighet', 'Exempelgården · 9001'], ['Verksamhet', 'Exempelverksamhet'], ['Kostnadsställe', '9000 (exempel)']], exercise: 'Sök fram en godkänd testfastighet och växla mellan Översikt och Dokument.' },
  { module: 'Ärenden', title: 'Från felanmälan till klart', intro: 'Sök efter lokal eller verksamhet. Ett entydigt kostnadsställe fylls i; vid flera väljer du. Ändra status längst upp. Avslut är ett eget bekräftat steg.', example: [['Rubrik', 'Belysning i entré'], ['Status', 'Pågår'], ['Nästa steg', 'Kontrollera åtgärd före avslut']], exercise: 'Välj Översikt → Ny → Nytt ärende i testmiljön. Sök på en fiktiv adress eller verksamhet. Kontrollera kostnadsstället och avbryt. Öva i ett fiktivt ärende: välj leverantör och öppna ett Outlook-utkast utan att skicka.' },
  { module: 'Projekt', title: 'Från idé till uppföljning', intro: 'Välj fastighet, skriv vad projektet gäller och lägg till budget om den är känd. Fler uppgifter kan fyllas i senare.', example: [['Projekt', 'Uppfräschning av entré'], ['Fas', 'Planering'], ['Budget / utfall', '50 000 kr / 0 kr']], exercise: 'Välj Översikt → Ny → Nytt projekt. Fäll ut Fler uppgifter och avbryt. Samma Översikt ligger kvar även när en testpost sparas.' },
  { module: 'Ekonomi', title: 'Beställningar utan dubbla listor', intro: 'Filtrera beställningar på lokal. Pennan redigerar en direktbeställning. Pilen leder till ursprunget för ärenden och projekt.', example: [['Beställning', 'Belysningsmaterial'], ['KST', '9000 (exempel)'], ['Belopp', '3 500 kr']], exercise: 'Leta upp KST i Ny beställning och jämför Budget med Utfall i Projekt.' },
  { module: 'Inventering & årshjul', title: 'Planera nästa kontroll', intro: 'Registrera inventering per lokal och använd Årshjul för att visa planerade kontroller och åtgärder.', example: [['Lokal', 'Exempelgården · 9001'], ['Kontroll', 'Kontroll av entrébelysning'], ['Planerat', 'Nästa kvartal']], exercise: 'Växla mellan Inventering och RCO i testmiljön utan att ladda upp en logg.' },
  { module: 'Självkurs', title: 'Tre saker att kunna på egen hand', intro: 'Repetera på fem minuter. Öva i en godkänd testmiljö och ändra inga riktiga uppgifter under demon.', example: [['1', 'Hitta en lokal med objektnummer'], ['2', 'Öppna ett dokument och gå tillbaka'], ['3', 'Hitta rätt status och se skillnad på spara och avsluta']], exercise: 'Du är klar när du kan förklara var uppgiften har sitt original och vem som får ändra den.' },
];

const DEFAULT_CATEGORIES = [
  'Allmänt & Rutiner',
  'Passersystem & RCO',
  'Larm & Säkerhet',
  'Brandskydd (SBA)',
  'Drift & Teknik',
  'Avtal & Inköp',
  'Beredskap & Jour',
  'IT & Kommunikation',
  'Mallar & Checklistor',
];

function isImageAttachment(att: GuideAttachmentLink): boolean {
  if (att.mimeType?.toLowerCase().startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif)$/i.test(att.fileName || att.url);
}

function isPdfAttachment(att: GuideAttachmentLink): boolean {
  if (att.mimeType?.toLowerCase().includes('pdf')) return true;
  return /\.pdf$/i.test(att.fileName || att.url);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function wrapBase64Lines(b64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

function encodeMimeHeaderUtf8(value: string): string {
  return `=?UTF-8?B?${utf8ToBase64(value)}?=`;
}

function guessMimeType(att: GuideAttachmentLink): string {
  if (att.mimeType) return att.mimeType;
  const name = (att.fileName || att.url || '').toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

function buildGuideShareText(guide: GuideItem): string {
  const parts: string[] = [`${guide.title} (${guide.category})`];
  if (guide.summary?.trim()) parts.push(guide.summary.trim());
  if (guide.rows && guide.rows.length > 0) {
    parts.push(
      guide.rows
        .map((r) => `- ${r.label}: ${r.value}${r.detail ? ` (${r.detail})` : ''}`)
        .join('\n')
    );
  }
  if (guide.content?.trim()) parts.push(guide.content.trim());
  if (guide.attachments && guide.attachments.length > 0) {
    const names = guide.attachments.map((att) => `- ${att.fileName || att.title}`);
    parts.push(`Bifogade filer:\n${names.join('\n')}`);
  }
  return parts.join('\n\n');
}

function buildGuideSidebarBody(guide: GuideItem): string {
  const parts: string[] = [
    `Lathund: ${guide.title}`,
    `Kategori: ${guide.category || 'Allmänt'}`,
  ];

  if (guide.summary?.trim()) {
    parts.push(`Sammanfattning:\n${guide.summary.trim()}`);
  }

  if (guide.rows && guide.rows.length > 0) {
    parts.push(
      guide.rows
        .map((r) => `- ${r.label}: ${r.value}${r.detail ? ` (${r.detail})` : ''}`)
        .join('\n')
    );
  }

  if (guide.content?.trim()) {
    parts.push(guide.content.trim());
  }

  const atts = guide.attachments || [];
  if (atts.length > 0) {
    const imageAtts = atts.filter(isImageAttachment);
    const otherAtts = atts.filter((att) => !isImageAttachment(att));
    const attLines: string[] = [];

    if (otherAtts.length > 0) {
      attLines.push(
        `Bilagor / PDF (${otherAtts.length}):`,
        ...otherAtts.map((att) => `- ${att.title || att.fileName}${att.fileName && att.title && att.fileName !== att.title ? ` (${att.fileName})` : ''}`)
      );
    }
    if (imageAtts.length > 0) {
      attLines.push(
        `Bildguide (${imageAtts.length} ${imageAtts.length === 1 ? 'bild' : 'bilder'}):`,
        ...imageAtts.map((att) => `- ${att.title || att.fileName}`)
      );
    }
    parts.push(attLines.join('\n'));
  }

  const updatedDate = guide.updatedAt ? guide.updatedAt.slice(0, 10) : '';
  if (updatedDate) {
    parts.push(`Uppdaterad: ${updatedDate}`);
  }

  return parts.join('\n\n');
}

async function fetchGuideAttachmentFiles(guide: GuideItem): Promise<File[]> {
  const atts = guide.attachments || [];
  const results = await Promise.all(
    atts.map(async (att) => {
      try {
        const fetched = await fetchAttachmentWithFallback(att.url);
        if (!fetched) return null;
        const buf = await fetched.response.arrayBuffer();
        const mime = guessMimeType(att);
        const fileName = att.fileName || att.title || 'bilaga';
        return new File([buf], fileName, { type: mime });
      } catch {
        return null;
      }
    })
  );
  return results.filter((f): f is File => Boolean(f));
}

async function buildGuideEmlBlob(guide: GuideItem, files: File[]): Promise<Blob> {
  const boundary = `----=_FASTIGHET_Lathund_${Date.now().toString(36)}`;
  const subject = encodeMimeHeaderUtf8(`Lathund: ${guide.title}`);
  const bodyB64 = wrapBase64Lines(utf8ToBase64(buildGuideShareText(guide).replace(/\r?\n/g, '\r\n')));

  const lines: string[] = [
    'X-Unsent: 1',
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    bodyB64,
  ];

  for (const file of files) {
    const buf = await file.arrayBuffer();
    const encodedName = encodeMimeHeaderUtf8(file.name);
    const b64 = wrapBase64Lines(bytesToBase64(new Uint8Array(buf)));
    lines.push(
      `--${boundary}`,
      `Content-Type: ${file.type || 'application/octet-stream'}; name="${encodedName}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${encodedName}"`,
      '',
      b64
    );
  }

  lines.push(`--${boundary}--`, '');
  return new Blob([lines.join('\r\n')], { type: 'message/rfc822;charset=utf-8' });
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80) || 'lathund';
}

const pdfThumbCache = new Map<string, string>();
const pdfThumbPending = new Map<string, Promise<string | null>>();
let activePdfRenders = 0;
const pdfRenderQueue: Array<() => void> = [];

function runQueuedPdfThumb(url: string): Promise<string | null> {
  const cached = pdfThumbCache.get(url);
  if (cached) return Promise.resolve(cached);
  const existing = pdfThumbPending.get(url);
  if (existing) return existing;

  const task = new Promise<string | null>((resolve) => {
    const start = async () => {
      activePdfRenders += 1;
      try {
        const res = await fetch(url);
        if (!res.ok) {
          resolve(null);
          return;
        }
        const buf = await res.arrayBuffer();
        const rendered = await renderPdfPagesToImages(buf, 1, 0.45);
        const first = rendered.pages[0] || null;
        if (first) pdfThumbCache.set(url, first);
        resolve(first);
      } catch {
        resolve(null);
      } finally {
        activePdfRenders -= 1;
        pdfThumbPending.delete(url);
        const next = pdfRenderQueue.shift();
        if (next) next();
      }
    };
    if (activePdfRenders < 2) {
      void start();
    } else {
      pdfRenderQueue.push(() => {
        void start();
      });
    }
  });

  pdfThumbPending.set(url, task);
  return task;
}

const GuideThumbnail: React.FC<{ guide: GuideItem; compact?: boolean }> = ({
  guide,
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const firstImg = (guide.attachments || []).find(isImageAttachment);
  const firstPdf = !firstImg ? (guide.attachments || []).find(isPdfAttachment) : undefined;
  const pdfUrl = firstPdf?.url || '';

  const [pdfThumb, setPdfThumb] = useState<string | null>(() =>
    pdfUrl ? pdfThumbCache.get(pdfUrl) || null : null
  );

  useEffect(() => {
    if (!pdfUrl || pdfThumbCache.has(pdfUrl)) {
      setPdfThumb(pdfUrl ? pdfThumbCache.get(pdfUrl) || null : null);
      return;
    }
    let cancelled = false;
    const el = containerRef.current;
    const trigger = () => {
      void runQueuedPdfThumb(pdfUrl).then((dataUrl) => {
        if (!cancelled && dataUrl) setPdfThumb(dataUrl);
      });
    };

    if (!el || typeof IntersectionObserver === 'undefined') {
      trigger();
      return () => {
        cancelled = true;
      };
    }

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          obs.disconnect();
          trigger();
        }
      },
      { rootMargin: '140px' }
    );
    obs.observe(el);
    return () => {
      cancelled = true;
      obs.disconnect();
    };
  }, [pdfUrl]);

  const previewSrc = firstImg?.url || pdfThumb;
  const frameClass = compact
    ? 'w-16 h-11 rounded-md border overflow-hidden shrink-0 flex items-center justify-center relative'
    : 'w-full h-36 rounded-lg border overflow-hidden flex items-center justify-center relative';

  return (
    <div
      ref={containerRef}
      className={frameClass}
      style={{
        borderColor: 'var(--ds-border-soft)',
        backgroundColor: 'var(--ds-surface-2)',
      }}
    >
      {previewSrc ? (
        <>
          <img
            src={previewSrc}
            alt={guide.title}
            loading="lazy"
            className={`w-full h-full ${
              firstImg ? 'object-cover object-top' : 'object-cover object-top bg-white'
            }`}
          />
          {!compact && (
            <span
              className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide backdrop-blur-xs"
              style={{
                backgroundColor: 'rgba(15, 23, 42, 0.72)',
                color: '#fff',
              }}
            >
              {firstImg ? 'Bild' : 'PDF'}
            </span>
          )}
        </>
      ) : (
        <div
          className={`w-full h-full flex flex-col justify-center ${compact ? 'p-1.5 items-center' : 'p-3 gap-1.5'}`}
          style={!compact ? { backgroundColor: 'var(--ds-surface)' } : undefined}
        >
          {compact ? (
            firstPdf ? (
              <FileText className="w-4 h-4 opacity-60" style={{ color: 'var(--ds-accent)' }} />
            ) : (
              <BookOpen className="w-4 h-4 opacity-50" style={{ color: 'var(--ds-muted)' }} />
            )
          ) : guide.rows && guide.rows.length > 0 ? (
            <div className="space-y-1 text-[10px] leading-tight overflow-hidden">
              {guide.rows.slice(0, 3).map((r, i) => (
                <div key={i} className="flex items-baseline justify-between gap-2 border-b pb-1 last:border-b-0" style={{ borderColor: 'var(--ds-border-soft)' }}>
                  <span className="font-mono font-semibold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                    {r.label}
                  </span>
                  <span className="font-semibold truncate" style={{ color: 'var(--ds-accent)' }}>
                    {r.value}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-1 text-[11px]" style={{ color: 'var(--ds-muted)' }}>
              <FileText className="w-5 h-5 opacity-45" />
              <span className="truncate max-w-full px-2">{firstPdf ? 'Läser förhandsvisning…' : 'Lathund'}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const GUIDES_VIEW_MODE_KEY = 'fastighet_guides_view_mode';

export const GuidesView: React.FC<GuidesViewProps> = ({
  guides,
  canEdit,
  presentationOnly = false,
  activeUserName,
  onSaveGuides,
}) => {
  const [search, setSearch] = useState('');
  const [demoStep, setDemoStep] = useState<number | null>(null);
  const demoTriggerRef = useRef<HTMLButtonElement>(null);
  const demoCloseRef = useRef<HTMLButtonElement>(null);
  const step = demoStep === null ? null : DEMO_STEPS[demoStep];
  const closeDemo = () => { setDemoStep(null); demoTriggerRef.current?.focus(); };
  useEffect(() => {
    if (demoStep === 0) demoCloseRef.current?.focus();
  }, [demoStep]);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'cards' | 'list'>(() => {
    try {
      return localStorage.getItem(GUIDES_VIEW_MODE_KEY) === 'list' ? 'list' : 'cards';
    } catch {
      return 'cards';
    }
  });
  const [viewingGuide, setViewingGuide] = useState<GuideItem | null>(null);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [previewDoc, setPreviewDoc] = useState<PreviewableDocument | null>(null);
  const [previewImageIdx, setPreviewImageIdx] = useState<number | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveImageIdx(0);
    setPreviewImageIdx(null);
    setShareFeedback(null);
  }, [viewingGuide?.id]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const showShareFeedback = (msg: string, durationMs = 3800) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setShareFeedback(msg);
    feedbackTimerRef.current = window.setTimeout(() => {
      setShareFeedback(null);
      feedbackTimerRef.current = null;
    }, durationMs);
  };

  const handleShareToSideWindow = (guide: GuideItem, target: 'outlook' | 'teams') => {
    const hasAttachments = Boolean(guide.attachments && guide.attachments.length > 0);
    const targetLabel = target === 'outlook' ? 'Outlook' : 'Teams';

    // Om lathunden har bilagor och användaren delar via Teams: dela ENDAST bilagan/bilagorna (ingen lathundstext)
    if (target === 'teams' && hasAttachments) {
      const win = openReusableSideWindow(buildTeamsChatUrl());
      void (async () => {
        const files = await fetchGuideAttachmentFiles(guide);
        if (files.length === 0) {
          showShareFeedback(
            win
              ? 'Teams öppnat — kunde inte hämta bilagan automatiskt, ladda ner den från listan ovan'
              : 'Kunde inte hämta bilagan — ladda ner den från listan ovan',
            4800
          );
          return;
        }

        let imageCopied = false;
        if (
          files.length === 1 &&
          files[0].type === 'image/png' &&
          typeof navigator !== 'undefined' &&
          typeof navigator.clipboard?.write === 'function' &&
          typeof ClipboardItem !== 'undefined'
        ) {
          try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': files[0] })]);
            imageCopied = true;
          } catch {
            // ignore clipboard image errors and rely on file download
          }
        }

        for (const file of files) {
          triggerBlobDownload(file, file.name);
        }

        const fileText =
          files.length === 1
            ? `bilagan "${files[0].name}"`
            : `${files.length} bilagor`;

        if (!win) {
          showShareFeedback(
            `${files.length === 1 ? 'Bilagan' : 'Bilagorna'} (${fileText}) laddades ner — tillåt popup-fönster för att öppna Teams`,
            5200
          );
          return;
        }

        showShareFeedback(
          imageCopied
            ? `Teams öppnat — ${fileText} kopierad & nedladdad (klistra in eller bifoga i Teams)`
            : `Teams öppnat — endast ${fileText} laddades ner för bifogning i Teams`,
          5200
        );
      })();
      return;
    }

    const body = buildGuideSidebarBody(guide);
    const url =
      target === 'outlook'
        ? buildOutlookComposeUrl({ subject: `Lathund: ${guide.title}`, body })
        : buildTeamsChatUrl(body);

    const win = openReusableSideWindow(url);

    const reportStatus = (copied: boolean) => {
      if (!win) {
        showShareFeedback(
          copied
            ? `Text kopierad — tillåt popup-fönster för att öppna ${targetLabel}`
            : `Tillåt popup-fönster i webbläsaren för att öppna ${targetLabel}`,
          4800
        );
        return;
      }
      if (hasAttachments) {
        showShareFeedback(
          copied
            ? `Text kopierad och öppnad i ${targetLabel} — bifoga PDF/bilder manuellt i fönstret`
            : `Öppnad i ${targetLabel} — bifoga PDF/bilder manuellt i fönstret`,
          4800
        );
      } else {
        showShareFeedback(
          copied
            ? `Text kopierad och öppnad i ${targetLabel}`
            : `Öppnad i ${targetLabel}`,
          3800
        );
      }
    };

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(body)
        .then(() => reportStatus(true))
        .catch(() => reportStatus(false));
    } else {
      reportStatus(false);
    }
  };

  const handleShare = async (guide: GuideItem) => {
    if (sharing) return;
    setSharing(true);
    try {
      const files = await fetchGuideAttachmentFiles(guide);

      // Om lathunden har bilagor: skicka ENDAST bilagan/bilagorna (utan övrig lathundstext)
      if (files.length > 0) {
        if (
          typeof navigator !== 'undefined' &&
          typeof navigator.share === 'function' &&
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files })
        ) {
          try {
            await navigator.share({ files });
            return;
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return;
          }
        }
        for (const file of files) {
          triggerBlobDownload(file, file.name);
        }
        showShareFeedback(
          files.length === 1
            ? `Bilagan "${files[0].name}" laddades ner — redo att skickas`
            : `${files.length} bilagor laddades ner — redo att skickas`
        );
        return;
      }

      const text = buildGuideShareText(guide);
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: `Lathund: ${guide.title}`, text });
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
        }
      }

      const emlBlob = await buildGuideEmlBlob(guide, []);
      triggerBlobDownload(emlBlob, `Lathund - ${sanitizeFileName(guide.title)}.eml`);
      showShareFeedback('Mejlutkast (.eml) skapat');
    } finally {
      setSharing(false);
    }
  };

  const handleSetViewMode = (mode: 'cards' | 'list') => {
    setViewMode(mode);
    try {
      localStorage.setItem(GUIDES_VIEW_MODE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  // Create / Edit modal state
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(DEFAULT_CATEGORIES[0]);
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [pinned, setPinned] = useState(false);
  const [rowsText, setRowsText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!viewingGuide && !editModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || previewDoc) return;
      if (editModalOpen) setEditModalOpen(false);
      else if (viewingGuide) setViewingGuide(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewingGuide, editModalOpen, previewDoc]);

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const g of guides) {
      if (g.category?.trim()) set.add(g.category.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'sv'));
  }, [guides]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...guides]
      .filter((g) => {
        if (categoryFilter !== 'all' && g.category !== categoryFilter) return false;
        if (!q) return true;
        const rowStr = (g.rows || []).map((r) => `${r.label} ${r.value} ${r.detail || ''}`).join(' ');
        const attStr = (g.attachments || []).map((a) => `${a.title} ${a.fileName}`).join(' ');
        const hay = `${g.title} ${g.category} ${g.summary} ${g.content || ''} ${rowStr} ${attStr}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return a.title.localeCompare(b.title, 'sv');
      });
  }, [guides, categoryFilter, search]);

  const openCreate = () => {
    setEditingId(null);
    setTitle('');
    setCategory(DEFAULT_CATEGORIES[0]);
    setSummary('');
    setContent('');
    setPinned(false);
    setRowsText('');
    setEditModalOpen(true);
  };

  const openEdit = (g: GuideItem) => {
    setEditingId(g.id);
    setTitle(g.title);
    setCategory(g.category || DEFAULT_CATEGORIES[0]);
    setSummary(g.summary || '');
    setContent(g.content || '');
    setPinned(Boolean(g.pinned));
    setRowsText(
      (g.rows || [])
        .map((r) => [r.label, r.value, r.detail || ''].filter((x, i) => i < 2 || x).join(' | '))
        .join('\n')
    );
    setViewingGuide(null);
    setEditModalOpen(true);
  };

  const parseRows = (raw: string): GuideTableRow[] => {
    return raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split('|').map((p) => p.trim());
        return {
          label: parts[0] || '',
          value: parts[1] || '',
          ...(parts[2] ? { detail: parts.slice(2).join(' | ') } : {}),
        };
      })
      .filter((r) => r.label || r.value);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const existing = editingId ? guides.find((g) => g.id === editingId) : undefined;
      const item: GuideItem = {
        id: editingId || `guide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim(),
        category: category.trim() || DEFAULT_CATEGORIES[0],
        summary: summary.trim(),
        content: content.trim() || undefined,
        pinned,
        rows: parseRows(rowsText),
        attachments: existing?.attachments,
        updatedAt: now,
        updatedBy: activeUserName,
      };
      const next = editingId
        ? guides.map((g) => (g.id === editingId ? item : g))
        : [item, ...guides];
      await onSaveGuides(next);
      setEditModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const next = guides.filter((g) => g.id !== id);
    await onSaveGuides(next);
    if (viewingGuide?.id === id) setViewingGuide(null);
    if (editingId === id) setEditModalOpen(false);
  };

  const openAttachmentPreview = (att: GuideAttachmentLink, imageIdx: number | null = null) => {
    setPreviewImageIdx(imageIdx);
    setPreviewDoc({
      title: att.title,
      fileName: att.fileName,
      mimeType: att.mimeType,
      url: att.url,
    });
  };

  return (
    <div className="space-y-4">
      {presentationOnly ? (
        <section className="ds-card p-5 sm:p-6 max-w-2xl">
          <h1 className="text-xl font-semibold">Presentation</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--ds-muted)' }}>Visa systemet steg för steg med fiktiva uppgifter. Inga verksamhetsdata används.</p>
          <button ref={demoTriggerRef} type="button" className="ds-btn-primary mt-4 inline-flex items-center gap-2" onClick={() => setDemoStep(0)}>
            <BookOpen className="w-4 h-4" aria-hidden="true" /> Starta presentation
          </button>
        </section>
      ) : <>
      {/* Kompakt sidhuvud */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
            Kunskapsbank &amp; Snabbreferens
          </p>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight" style={{ color: 'var(--ds-ink-strong)' }}>
            Lathundar
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="ds-btn-primary inline-flex items-center gap-1.5 text-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Ny lathund</span>
          </button>
        )}
        </div>
      </div>

      {/* Kompakt verktygsrad — bryter mjukt på smal mobil */}
      <div className="ds-card p-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2">
        <div className="relative flex-1 min-w-[160px]">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--ds-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Sök lathund, rutin, kod eller dokument..."
            className="ds-input pl-9 w-full text-xs"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="ds-input text-xs cursor-pointer shrink-0 w-36 sm:w-52"
          aria-label="Filtrera på kategori"
        >
          <option value="all">Alla kategorier ({guides.length})</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <div
          className="inline-flex items-center rounded-lg border p-0.5 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)', backgroundColor: 'var(--ds-surface-2)' }}
          role="group"
          aria-label="Visningsläge"
        >
          <button
            type="button"
            onClick={() => handleSetViewMode('cards')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              viewMode === 'cards' ? 'shadow-xs' : 'opacity-70 hover:opacity-100'
            }`}
            style={
              viewMode === 'cards'
                ? { backgroundColor: 'var(--ds-surface-solid)', color: 'var(--ds-ink-strong)' }
                : { color: 'var(--ds-muted)' }
            }
            aria-pressed={viewMode === 'cards'}
            title="Kortvy"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Kort</span>
          </button>
          <button
            type="button"
            onClick={() => handleSetViewMode('list')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              viewMode === 'list' ? 'shadow-xs' : 'opacity-70 hover:opacity-100'
            }`}
            style={
              viewMode === 'list'
                ? { backgroundColor: 'var(--ds-surface-solid)', color: 'var(--ds-ink-strong)' }
                : { color: 'var(--ds-muted)' }
            }
            aria-pressed={viewMode === 'list'}
            title="Listvy"
          >
            <List className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Lista</span>
          </button>
        </div>
      </div>

      {/* Lathundslista (Kort eller Lista) */}
      {filtered.length === 0 ? (
        <div className="ds-card px-5 py-10 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
          <BookOpen className="w-6 h-6 mx-auto mb-2 opacity-50" />
          Inga lathundar hittades.
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((g) => (
            <div
              key={g.id}
              onClick={() => setViewingGuide(g)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setViewingGuide(g);
                }
              }}
              className="ds-card p-3.5 flex flex-col justify-between gap-2.5 cursor-pointer transition-colors hover:border-[var(--ds-accent-border)]"
            >
              <div className="space-y-2">
                <GuideThumbnail guide={g} />
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border truncate"
                    style={{
                      backgroundColor: 'var(--ds-surface-2)',
                      borderColor: 'var(--ds-border-soft)',
                      color: 'var(--ds-muted)',
                    }}
                  >
                    {g.category}
                  </span>
                  {g.pinned && (
                    <span
                      className="inline-flex items-center gap-1 text-[11px] font-semibold shrink-0"
                      style={{ color: 'var(--ds-accent)' }}
                    >
                      <Pin className="w-3 h-3" />
                      <span>Fäst</span>
                    </span>
                  )}
                </div>
                <h2 className="text-sm font-bold leading-snug" style={{ color: 'var(--ds-ink-strong)' }}>
                  {g.title}
                </h2>
                {g.summary && (
                  <p className="text-xs line-clamp-2" style={{ color: 'var(--ds-muted)' }}>
                    {g.summary}
                  </p>
                )}
              </div>

              <div
                className="pt-2 border-t flex items-center justify-between text-[11px]"
                style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}
              >
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  {g.rows && g.rows.length > 0 && <span>{g.rows.length} rader</span>}
                  {g.attachments && g.attachments.length > 0 && (
                    <span>{g.attachments.length} dokument</span>
                  )}
                </div>
                <span className="font-semibold" style={{ color: 'var(--ds-accent)' }}>
                  Öppna →
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="ds-card divide-y overflow-hidden" style={{ borderColor: 'var(--ds-border-soft)' }}>
          {filtered.map((g) => (
            <div
              key={g.id}
              onClick={() => setViewingGuide(g)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setViewingGuide(g);
                }
              }}
              className="px-3.5 py-2.5 flex items-center gap-3 cursor-pointer transition-colors hover:bg-[var(--ds-surface-2)]"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <GuideThumbnail guide={g} compact />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-xs sm:text-sm font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                    {g.title}
                  </h2>
                  {g.pinned && (
                    <Pin className="w-3 h-3 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                  )}
                </div>
                {g.summary && (
                  <p className="text-xs truncate mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                    {g.summary}
                  </p>
                )}
              </div>
              <span
                className="hidden md:inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border shrink-0"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  borderColor: 'var(--ds-border-soft)',
                  color: 'var(--ds-muted)',
                }}
              >
                {g.category}
              </span>
              <div
                className="hidden sm:flex items-center gap-2 text-[11px] font-mono tabular-nums shrink-0"
                style={{ color: 'var(--ds-muted)' }}
              >
                {g.attachments && g.attachments.length > 0 && (
                  <span>{g.attachments.length} dok</span>
                )}
              </div>
              <span className="text-xs font-semibold shrink-0" style={{ color: 'var(--ds-accent)' }}>
                Öppna →
              </span>
            </div>
          ))}
        </div>
      )}

      </>}
      {presentationOnly && step && demoStep !== null && typeof document !== 'undefined' && createPortal(
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="fastighet-demo-title"
          onMouseDown={(e) => { if (e.target === e.currentTarget) closeDemo(); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.stopPropagation(); closeDemo(); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); setDemoStep(Math.max(0, demoStep - 1)); }
            if (e.key === 'ArrowRight') { e.preventDefault(); setDemoStep(Math.min(DEMO_STEPS.length - 1, demoStep + 1)); }
          }}>
          <DetailDialogPanel className="max-w-4xl" reserveHelpSpace>
            <header className="ds-detail-dialog-header flex justify-between gap-4 px-5 pt-4 pb-5">
              <div><p className="text-xs font-semibold" style={{ color: 'var(--ds-accent)' }}>Demoläge · Exempeldata</p>
              <h2 id="fastighet-demo-title" className="text-lg font-bold">Visa Fastighetssystem</h2></div>
              <button ref={demoCloseRef} type="button" onClick={closeDemo} title="Stäng demo" aria-label="Stäng demo" className="ds-btn-secondary ds-icon-btn"><X className="w-4 h-4" /></button>
            </header>
            <div className="ds-detail-dialog-body p-5 sm:p-8 space-y-5" aria-live="polite">
              <div><p className="text-xs font-semibold" style={{ color: 'var(--ds-accent)' }}>{step.module}</p>
              <h3 className="text-2xl sm:text-3xl font-bold mt-1">{step.title}</h3>
              <p className="text-sm mt-2 max-w-prose" style={{ color: 'var(--ds-muted)' }}>{step.intro}</p></div>
              <dl className="ds-card p-5 grid gap-3 md:grid-cols-3">
                {step.example.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs" style={{ color: 'var(--ds-muted)' }}>{label}</dt><dd className="text-sm font-semibold mt-1">{value}</dd></div>)}
              </dl>
              <p className="text-sm"><strong>Prova själv:</strong> {step.exercise}</p>
            </div>
            <footer className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3" style={{ borderTop: '1px solid var(--ds-border)' }}>
              <button type="button" className="ds-btn-secondary" disabled={demoStep === 0} onClick={() => setDemoStep(demoStep - 1)}>Föregående</button>
              <span className="text-sm" aria-label="Demons steg">{demoStep + 1} / {DEMO_STEPS.length}</span>
              <button type="button" className="ds-btn-primary" onClick={() => demoStep === DEMO_STEPS.length - 1 ? closeDemo() : setDemoStep(demoStep + 1)}>{demoStep === DEMO_STEPS.length - 1 ? 'Avsluta demo' : 'Nästa'}</button>
            </footer>
          </DetailDialogPanel>
        </div>, document.body
      )}

      {/* Läs-modal */}
      {viewingGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="guide-view-title"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setViewingGuide(null);
            }}
          >
            <div
              className="ds-modal-panel max-w-2xl"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                    {viewingGuide.category}
                  </div>
                  <h2 id="guide-view-title" className="text-base font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                    {viewingGuide.title}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEdit(viewingGuide)}
                      className="ds-icon-btn ds-btn-secondary cursor-pointer"
                      aria-label="Redigera lathund"
                      data-tooltip="Redigera"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewingGuide(null)}
                    className="ds-icon-btn ds-btn-secondary cursor-pointer"
                    aria-label="Stäng"
                    data-tooltip="Stäng"
                    data-tooltip-align="right"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto flex-1">
                {viewingGuide.summary && (
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--ds-ink)' }}>
                    {viewingGuide.summary}
                  </p>
                )}

                {viewingGuide.rows && viewingGuide.rows.length > 0 && (
                  <div className="ds-card overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <tbody className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
                        {viewingGuide.rows.map((r, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 font-mono font-semibold whitespace-nowrap align-top" style={{ color: 'var(--ds-ink-strong)' }}>
                              {r.label}
                            </td>
                            <td className="py-2 px-3 font-semibold align-top" style={{ color: 'var(--ds-accent)' }}>
                              {r.value}
                            </td>
                            {r.detail && (
                              <td className="py-2 px-3 align-top" style={{ color: 'var(--ds-muted)' }}>
                                {r.detail}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {viewingGuide.content && (
                  <div
                    className="p-3.5 rounded-lg border text-xs leading-relaxed whitespace-pre-line"
                    style={{
                      backgroundColor: 'var(--ds-surface-2)',
                      borderColor: 'var(--ds-border-soft)',
                      color: 'var(--ds-ink)',
                    }}
                  >
                    {viewingGuide.content}
                  </div>
                )}

                {viewingGuide.attachments && viewingGuide.attachments.length > 0 && (() => {
                  const imageAtts = viewingGuide.attachments.filter(isImageAttachment);
                  const safeImgIdx = imageAtts.length > 0 ? Math.min(activeImageIdx, imageAtts.length - 1) : 0;
                  const currentImg = imageAtts[safeImgIdx];
                  return (
                    <div className="space-y-3">
                      {imageAtts.length > 0 && currentImg && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-xs font-semibold" style={{ color: 'var(--ds-muted)' }}>
                            <span>Bildguide ({imageAtts.length})</span>
                            {imageAtts.length > 1 && (
                              <span className="font-mono tabular-nums">
                                {safeImgIdx + 1} / {imageAtts.length}
                              </span>
                            )}
                          </div>
                          <div
                            className="relative rounded-lg border overflow-hidden"
                            style={{ borderColor: 'var(--ds-border-soft)', backgroundColor: 'var(--ds-surface-solid)' }}
                          >
                            {imageAtts.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveImageIdx((i) => (i - 1 + imageAtts.length) % imageAtts.length)
                                }
                                aria-label="Föregående bild"
                                className="absolute left-2 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-slate-900/65 hover:bg-slate-900/85 text-white flex items-center justify-center shadow cursor-pointer transition-colors"
                              >
                                <ChevronLeft className="w-5 h-5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openAttachmentPreview(currentImg, safeImgIdx)}
                              className="w-full block text-left cursor-pointer group"
                              title="Klicka för att förstora"
                            >
                              <div
                                key={currentImg.url}
                                className="aspect-[4/3] flex items-center justify-center overflow-hidden"
                                style={{ backgroundColor: 'var(--ds-surface-3)' }}
                              >
                                <img
                                  src={getPrimaryAttachmentUrl(currentImg.url)}
                                  alt={currentImg.title}
                                  onError={(e) => {
                                    const img = e.currentTarget;
                                    if (!img.dataset.fallbackTried && currentImg.url.startsWith('/')) {
                                      img.dataset.fallbackTried = '1';
                                      const altUrl = img.src.includes(currentImg.url)
                                        ? `./${currentImg.url.replace(/^\/+/, '')}`
                                        : currentImg.url;
                                      if (altUrl !== img.getAttribute('src')) {
                                        img.src = altUrl;
                                        return;
                                      }
                                    }
                                    img.style.display = 'none';
                                    const fallback = img.nextElementSibling as HTMLElement | null;
                                    if (fallback) fallback.style.display = 'flex';
                                  }}
                                  className="w-full h-full object-contain group-hover:scale-[1.01] transition-transform"
                                />
                                <div
                                  className="hidden flex-col items-center justify-center gap-1.5 p-4 text-center text-xs"
                                  style={{ color: 'var(--ds-muted)' }}
                                >
                                  <ImageIcon className="w-6 h-6 opacity-60" />
                                  <span>Bilden kunde inte laddas i fristående läge ({currentImg.fileName || currentImg.title}).</span>
                                </div>
                              </div>
                            </button>
                            {imageAtts.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveImageIdx((i) => (i + 1) % imageAtts.length)
                                }
                                aria-label="Nästa bild"
                                className="absolute right-2 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-slate-900/65 hover:bg-slate-900/85 text-white flex items-center justify-center shadow cursor-pointer transition-colors"
                              >
                                <ChevronRight className="w-5 h-5" />
                              </button>
                            )}
                            <div
                              className="px-3 py-1.5 text-[11px] font-medium flex items-center justify-between gap-2 border-t"
                              style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-ink)' }}
                            >
                              <span className="truncate">{currentImg.title}</span>
                              <button
                                type="button"
                                onClick={() => openAttachmentPreview(currentImg, safeImgIdx)}
                                className="text-[11px] font-semibold shrink-0 cursor-pointer"
                                style={{ color: 'var(--ds-accent)' }}
                              >
                                Förstora
                              </button>
                            </div>
                          </div>
                          {imageAtts.length > 1 && (
                            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                              {imageAtts.map((att, idx) => (
                                <button
                                  key={`thumb-${idx}`}
                                  type="button"
                                  onClick={() => setActiveImageIdx(idx)}
                                  className={`w-16 h-12 rounded-md border overflow-hidden shrink-0 cursor-pointer transition-all ${
                                    idx === safeImgIdx ? 'ring-2 ring-[var(--ds-accent)]' : 'opacity-65 hover:opacity-100'
                                  }`}
                                  style={{
                                    borderColor:
                                      idx === safeImgIdx ? 'var(--ds-accent)' : 'var(--ds-border-soft)',
                                  }}
                                  aria-label={`Visa bild ${idx + 1}: ${att.title}`}
                                >
                                  <img
                                    src={getPrimaryAttachmentUrl(att.url)}
                                    alt={att.title}
                                    onError={(e) => {
                                      e.currentTarget.style.opacity = '0.25';
                                    }}
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="text-xs font-semibold" style={{ color: 'var(--ds-muted)' }}>
                          Kopplade dokument ({viewingGuide.attachments.length})
                        </div>
                        <div className="space-y-1.5">
                          {viewingGuide.attachments.map((att, i) => {
                            const isImg = isImageAttachment(att);
                            return (
                              <div
                                key={i}
                                className="px-3 py-2 rounded-lg border flex items-center justify-between gap-2"
                                style={{ borderColor: 'var(--ds-border-soft)', backgroundColor: 'var(--ds-surface-solid)' }}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {isImg ? (
                                    <ImageIcon className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                                  ) : (
                                    <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                                  )}
                                  <span className="text-xs font-medium truncate" style={{ color: 'var(--ds-ink)' }}>
                                    {att.title}
                                  </span>
                                </div>
                                <div className="ds-btn-group shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const imgIndex = isImg ? imageAtts.indexOf(att) : -1;
                                      openAttachmentPreview(att, imgIndex >= 0 ? imgIndex : null);
                                    }}
                                    className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 text-xs cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>Visa</span>
                                  </button>
                                  <a
                                    href={getPrimaryAttachmentUrl(att.url)}
                                    download={att.fileName}
                                    className="ds-icon-btn ds-btn-secondary cursor-pointer"
                                    aria-label={`Ladda ner ${att.title}`}
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </a>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div
                className="px-5 py-3 border-t flex flex-wrap items-center justify-between gap-2 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <span
                  role={shareFeedback ? 'status' : undefined}
                  aria-live="polite"
                  className="text-[11px] font-mono tabular-nums min-w-0 flex-1"
                  style={{ color: shareFeedback ? 'var(--ds-accent)' : 'var(--ds-muted)' }}
                >
                  {shareFeedback || `Uppdaterad ${viewingGuide.updatedAt.slice(0, 10)}`}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={sharing}
                    onClick={() => void handleShare(viewingGuide)}
                    className="ds-icon-btn ds-btn-secondary cursor-pointer disabled:opacity-60"
                    aria-label="Dela lathund"
                    title="Dela lathund"
                    data-tooltip="Dela"
                  >
                    {sharing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Share2 className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShareToSideWindow(viewingGuide, 'outlook')}
                    className="ds-icon-btn ds-btn-secondary cursor-pointer"
                    aria-label="Dela lathund via Outlook i sidofönster"
                    title="Dela via Outlook (öppnas i återanvändbart sidofönster)"
                    data-tooltip="Outlook"
                  >
                    <OutlookBrandIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShareToSideWindow(viewingGuide, 'teams')}
                    className="ds-icon-btn ds-btn-secondary cursor-pointer"
                    aria-label="Dela lathund via Teams i sidofönster"
                    title="Dela via Teams (öppnas i återanvändbart sidofönster)"
                    data-tooltip="Teams"
                  >
                    <TeamsBrandIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewingGuide(null)}
                    className="ds-btn-secondary text-xs cursor-pointer"
                  >
                    Stäng
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Skapa / Redigera-modal */}
      {editModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="guide-edit-title"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setEditModalOpen(false);
            }}
          >
            <form
              onSubmit={handleSave}
              className="ds-modal-panel ds-form-dialog max-w-xl"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <h2 id="guide-edit-title" className="text-base font-bold truncate">
                  {editingId ? 'Redigera lathund' : 'Ny lathund'}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                  aria-label="Stäng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto flex-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                      Titel *
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="T.ex. Journummer & felanmälan"
                      className="ds-input w-full text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                      Kategori
                    </label>
                    <input
                      type="text"
                      list="guide-categories-list"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="ds-input w-full text-xs"
                    />
                    <datalist id="guide-categories-list">
                      {categories.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Kort beskrivning
                  </label>
                  <input
                    type="text"
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="Vad innehåller denna lathund?"
                    className="ds-input w-full text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Tabellrader (valfritt, en per rad: Etikett | Värde | Detalj)
                  </label>
                  <textarea
                    rows={4}
                    value={rowsText}
                    onChange={(e) => setRowsText(e.target.value)}
                    placeholder="T.ex. Jour | 0200-29 44 02 | Akuta ärenden efter kontorstid"
                    className="ds-input w-full text-xs font-mono resize-y"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Instruktion / brödtext
                  </label>
                  <textarea
                    rows={4}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Steg-för-steg eller regler..."
                    className="ds-input w-full text-xs resize-y"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pinned}
                    onChange={(e) => setPinned(e.target.checked)}
                    className="rounded"
                  />
                  <span>Fäst överst bland lathundar</span>
                </label>
              </div>

              <div
                className="px-5 py-3 border-t flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <div className="ds-danger-row flex items-center gap-2">
                  {editingId && (
                    <PurgeOnly><button
                      type="button"
                      onClick={() => handleDelete(editingId)}
                      className="ds-btn-danger inline-flex items-center gap-1 text-xs cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Ta bort</span>
                    </button></PurgeOnly>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="ds-btn-primary cursor-pointer"
                  >
                    {saving ? 'Sparar...' : 'Spara'}
                  </button>
                </div>
              </div>
            </form>
          </div>,
          document.body
        )}

      {(() => {
        const guideImages = (viewingGuide?.attachments || []).filter(isImageAttachment);
        const canStep = previewImageIdx !== null && guideImages.length > 1;
        const stepImage = (delta: number) => {
          if (previewImageIdx === null || guideImages.length <= 1) return;
          const nextIdx = (previewImageIdx + delta + guideImages.length) % guideImages.length;
          const nextAtt = guideImages[nextIdx];
          setActiveImageIdx(nextIdx);
          setPreviewImageIdx(nextIdx);
          setPreviewDoc({
            title: nextAtt.title,
            fileName: nextAtt.fileName,
            mimeType: nextAtt.mimeType,
            url: nextAtt.url,
          });
        };
        return (
          <UniversalDocumentPreviewModal
            document={previewDoc}
            onClose={() => {
              setPreviewDoc(null);
              setPreviewImageIdx(null);
            }}
            onPrev={canStep ? () => stepImage(-1) : undefined}
            onNext={canStep ? () => stepImage(1) : undefined}
            positionLabel={canStep && previewImageIdx !== null ? `${previewImageIdx + 1} / ${guideImages.length}` : undefined}
          />
        );
      })()}
    </div>
  );
};


