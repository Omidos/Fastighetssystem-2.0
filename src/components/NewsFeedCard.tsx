import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppUser, NewsItem, RoleKey } from '../types/index.ts';
import { DeepNavTarget } from './Navbar.tsx';
import { formatDate } from '../utils/formatters.ts';
import { Megaphone, Pin, Plus, Pencil, Trash2, X, ChevronDown, ChevronUp, ArrowRight } from 'lucide-react';

interface NewsFeedCardProps {
  news: NewsItem[];
  currentUser: AppUser | null;
  onCreateNews: (data: Partial<NewsItem>) => Promise<void>;
  onUpdateNews: (id: string, updates: Partial<NewsItem>) => Promise<void>;
  onDeleteNews: (id: string) => Promise<void>;
  onNavigate?: (view: DeepNavTarget) => void;
  className?: string;
}

const SECTION_LINK_OPTIONS: Array<{ target: DeepNavTarget; label: string }> = [
  { target: 'boundaries', label: 'Öppna Gränsdragning' },
  { target: 'drawings', label: 'Öppna Ritningar' },
  { target: 'guides', label: 'Öppna Lathundar' },
  { target: 'properties', label: 'Öppna Lokaler' },
  { target: 'projects', label: 'Öppna Projekt' },
  { target: 'workorders', label: 'Öppna Ärenden' },
  { target: 'passageInventory', label: 'Öppna Larm & Passage' },
  { target: 'economy', label: 'Öppna Ekonomi' },
  { target: 'map', label: 'Öppna Karta' },
  { target: 'settings', label: 'Öppna Inställningar' },
];

const ROLE_OPTIONS: Array<{ key: RoleKey; label: string }> = [
  { key: 'coordinator', label: 'Lokalsamordnare' },
  { key: 'field', label: 'Fälttekniker' },
  { key: 'janitor', label: 'Vaktmästare' },
  { key: 'pm', label: 'Projektledare' },
  { key: 'finance', label: 'Ekonom' },
  { key: 'dispatcher', label: 'Dispatcher' },
  { key: 'manager', label: 'Chef' },
];

export const NewsFeedCard: React.FC<NewsFeedCardProps> = ({
  news,
  currentUser,
  onCreateNews,
  onUpdateNews,
  onDeleteNews,
  onNavigate,
  className = '',
}) => {
  const canManage =
    !currentUser || ['admin', 'manager', 'coordinator'].includes(currentUser.role);
  const [showAll, setShowAll] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<NewsItem | null>(null);

  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [pinned, setPinned] = useState(false);
  const [until, setUntil] = useState('');
  const [audience, setAudience] = useState<RoleKey[]>([]);
  const [linkTarget, setLinkTarget] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setText('');
    setPinned(false);
    setUntil('');
    setAudience([]);
    setLinkTarget('');
    setModalOpen(true);
  };

  const openEdit = (item: NewsItem) => {
    setEditing(item);
    setTitle(item.title);
    setText(item.text);
    setPinned(item.pinned);
    setUntil(item.until || '');
    setAudience(Array.isArray(item.audience) ? item.audience : []);
    setLinkTarget(item.linkTarget || '');
    setModalOpen(true);
  };

  const toggleAudience = (role: RoleKey) => {
    setAudience((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const selectedLink = SECTION_LINK_OPTIONS.find((o) => o.target === linkTarget);
      const payload: Partial<NewsItem> = {
        title: title.trim(),
        text: text.trim(),
        pinned,
        until: until || undefined,
        audience,
        linkTarget: linkTarget || undefined,
        linkLabel: selectedLink?.label || (linkTarget ? editing?.linkLabel : undefined),
      };
      if (editing) {
        await onUpdateNews(editing.id, payload);
      } else {
        await onCreateNews(payload);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const visiblePool = news.filter((item) => {
    if (!Array.isArray(item.audience) || item.audience.length === 0) return true;
    if (!currentUser) return true;
    if (currentUser.role === 'admin') return true;
    if (item.author && item.author === currentUser.name) return true;
    return item.audience.includes(currentUser.role);
  });

  const visibleNews = showAll ? visiblePool : visiblePool.slice(0, 2);

  return (
    <section className={`ds-workspace-panel ${className}`} aria-label="Nyheter">
      <div className="ds-workspace-header">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-7 h-7 rounded-[9px] inline-flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--ds-accent-soft)', color: 'var(--ds-accent)' }}
          >
            <Megaphone className="w-4 h-4" />
          </span>
          <h2 className="text-sm font-bold tracking-tight truncate">Nyheter</h2>
          <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {visiblePool.length}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {visiblePool.length > 2 && (
            <button
              type="button"
              onClick={() => setShowAll(!showAll)}
              className="inline-flex items-center gap-1 text-xs font-bold cursor-pointer whitespace-nowrap"
              style={{ color: 'var(--ds-accent)' }}
            >
              {showAll ? (
                <>
                  <span>Visa mindre</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  <span>Visa mer ({visiblePool.length - 2})</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          )}
          {canManage && (
            <IconActionButton action="add"
              type="button"
              onClick={openCreate}
              aria-label="Ny nyhet"
              title="Ny nyhet"
              className="ds-btn-secondary ds-icon-btn shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </IconActionButton>
          )}
        </div>
      </div>

      {visibleNews.length === 0 ? (
        <div className="ds-overview-card-body">
          <div className="ds-overview-empty">Inga aktuella nyheter.</div>
        </div>
      ) : (
        <div className="ds-workspace-list ds-overview-card-body">
          {visibleNews.map((item) => {
            const audienceList = Array.isArray(item.audience) ? item.audience : [];
            const metaParts = [
              item.date ? formatDate(item.date) : '',
              item.author || '',
              audienceList.length > 0
                ? audienceList
                    .map((r) => ROLE_OPTIONS.find((o) => o.key === r)?.label || r)
                    .join(', ')
                : '',
            ].filter(Boolean);
            return (
              <div
                key={item.id}
                className="ds-workspace-row justify-between"
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.pinned && (
                      <span
                        title="Fäst nyhet"
                        aria-label="Fäst nyhet"
                        className="inline-flex items-center shrink-0"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </span>
                    )}
                    <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink)' }}>
                      {item.title}
                    </h3>
                  </div>
                  {item.text && (
                    <p
                      className={`text-xs leading-relaxed whitespace-pre-line ${showAll ? '' : 'line-clamp-2'}`}
                      style={{ color: 'var(--ds-muted)' }}
                    >
                      {item.text}
                    </p>
                  )}
                  {item.linkTarget && onNavigate && (
                    <div className="pt-0.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(item.linkTarget as DeepNavTarget)}
                        className="inline-flex items-center gap-1 text-xs font-semibold hover:underline cursor-pointer"
                        style={{ color: 'var(--ds-accent)' }}
                      >
                        <span>
                          {item.linkLabel ||
                            SECTION_LINK_OPTIONS.find((o) => o.target === item.linkTarget)?.label ||
                            'Gå till sektionen'}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>
                  )}
                  {metaParts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                      {metaParts.map((part, idx) => (
                        <React.Fragment key={idx}>
                          {idx > 0 && <span aria-hidden="true">·</span>}
                          <span>{part}</span>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>

              {canManage && (
                <div className="flex items-center gap-1 shrink-0">
                  <IconActionButton action="edit"
                    type="button"
                    onClick={() => openEdit(item)}
                    title="Redigera"
                    className="ds-no-touch-min p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </IconActionButton>
                  <PurgeOnly><IconActionButton action="delete"
                    type="button"
                    onClick={() => onDeleteNews(item.id)}
                    title="Ta bort"
                    className="ds-no-touch-min p-1.5 rounded-md hover:bg-rose-500/10 cursor-pointer"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </IconActionButton></PurgeOnly>
                </div>
              )}
              </div>
            );
          })}
        </div>
      )}

      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setModalOpen(false);
            }}
          >
            <div
              className="ds-modal-panel max-w-lg"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-4 border-b flex items-center justify-between shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <h3 className="text-sm font-bold">
                  {editing ? 'Redigera nyhet' : 'Publicera nyhet'}
                </h3>
                <IconActionButton action="close"
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="ds-icon-btn"
                  aria-label="Stäng"
                  data-tooltip="Stäng"
                  data-tooltip-align="right"
                >
                  <X className="w-4 h-4" />
                </IconActionButton>
              </div>

              <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">Rubrik *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="T.ex. Ny rutin för taggkvittenser"
                    className="ds-input text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">Innehåll</label>
                  <textarea
                    rows={4}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Kort och tydlig information till medarbetarna..."
                    className="ds-input text-xs resize-y"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold">
                      Visas t.o.m. (valfritt)
                    </label>
                    <input
                      type="date"
                      value={until}
                      onChange={(e) => setUntil(e.target.value)}
                      className="ds-input text-xs tabular-nums"
                    />
                  </div>
                  <div className="flex items-end pb-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pinned}
                        onChange={(e) => setPinned(e.target.checked)}
                        className="rounded"
                      />
                      <span>Fäst överst i flödet</span>
                    </label>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">
                    Länk till sektion (valfritt)
                  </label>
                  <select
                    value={linkTarget}
                    onChange={(e) => setLinkTarget(e.target.value)}
                    className="ds-input text-xs cursor-pointer"
                  >
                    <option value="">Ingen sektionslänk</option>
                    {SECTION_LINK_OPTIONS.map((opt) => (
                      <option key={opt.target} value={opt.target}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold">
                    Målgrupp (lämna tom för alla roller)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ROLE_OPTIONS.map((opt) => {
                      const selected = audience.includes(opt.key);
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => toggleAudience(opt.key)}
                          className="px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors"
                          style={
                            selected
                              ? {
                                  backgroundColor: 'var(--ds-accent)',
                                  color: 'var(--ds-accent-ink)',
                                  borderColor: 'var(--ds-accent)',
                                }
                              : {
                                  backgroundColor: 'var(--ds-surface-solid)',
                                  color: 'var(--ds-muted)',
                                  borderColor: 'var(--ds-border)',
                                }
                          }
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="flex justify-end pt-3 border-t"
                  style={{ borderColor: 'var(--ds-border-soft)' }}
                >
                  <button
                    type="submit"
                    disabled={saving}
                    className="ds-btn-primary text-xs cursor-pointer disabled:opacity-60"
                  >
                    {saving ? 'Sparar...' : editing ? 'Spara' : 'Publicera'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
};
