import { IconActionButton } from './IconActionButton';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppUser, UserProfile, type UserStartView } from '../types/index.ts';
import type { StartViewOption } from './Navbar.tsx';
import { COORD_FOCUS } from '../utils/fastighetDomain.ts';
import { ROLE_BY_KEY } from '../utils/permissions.ts';
import { CameraCaptureButton } from './CameraCaptureButton.tsx';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Palette,
  Star,
  Trash2,
  User,
  X,
} from 'lucide-react';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeUser: AppUser;
  startViewOptions: StartViewOption[];
  onSaveProfile: (updates: Partial<UserProfile> & { title?: string; phone?: string }) => Promise<void>;
  onOpenAppearance: () => void;
  onStartTour: () => void;
}

function cropSquare160(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas saknas'));
          return;
        }
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('Kunde inte läsa bilden'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Kunde inte läsa filen'));
    reader.readAsDataURL(file);
  });
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  activeUser,
  startViewOptions,
  onSaveProfile,
  onOpenAppearance,
  onStartTour,
}) => {
  const parseFocus = (val?: string | string[]): string[] => {
    if (Array.isArray(val)) return val;
    if (typeof val === 'string' && val.trim()) {
      return val.split(',').map((s) => s.trim()).filter(Boolean);
    }
    return [];
  };

  const [photo, setPhoto] = useState<string>(activeUser.profile?.photo || '');
  const [title, setTitle] = useState<string>(activeUser.title || '');
  const [phone, setPhone] = useState<string>(activeUser.phone || '');
  const [focus, setFocus] = useState<string[]>(() => parseFocus(activeUser.profile?.focus));
  const [duties, setDuties] = useState<string>(activeUser.profile?.duties || '');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [preferredStartView, setPreferredStartView] = useState<UserStartView | ''>(activeUser.profile?.preferredStartView || '');
  const validStartView = startViewOptions.some(option => option.id === preferredStartView) ? preferredStartView : '';

  const activeUserRef = useRef(activeUser);
  activeUserRef.current = activeUser;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (isOpen) {
      const current = activeUserRef.current;
      setPhoto(current.profile?.photo || '');
      setTitle(current.title || '');
      setPhone(current.phone || '');
      setFocus(parseFocus(current.profile?.focus));
      setDuties(current.profile?.duties || '');
      setPreferredStartView(current.profile?.preferredStartView || '');
      setSaveError('');
    }
  }, [isOpen, activeUser.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const starsCount =
    (activeUser.profile?.tourDone ? 1 : 0) +
    (activeUser.profile?.tried ? 1 : 0) +
    (activeUser.profile?.acted ? 1 : 0);

  const toggleFocus = (item: string) => {
    setFocus((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await cropSquare160(file);
      setPhoto(dataUrl);
    } catch {
      // ignore invalid image
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    try {
      await onSaveProfile({
        title: title.trim(),
        phone: phone.trim(),
        photo,
        focus: focus.join(', '),
        duties: duties.trim(),
        ...(preferredStartView === validStartView && preferredStartView !== (activeUser.profile?.preferredStartView || '')
          ? { preferredStartView }
          : {}),
      });
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Profilen kunde inte sparas.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Min profil"
      onClick={onClose}
    >
      <div
        className="ds-modal-panel max-w-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            {photo ? (
              <img
                src={photo}
                alt={activeUser.name}
                className="w-11 h-11 rounded-xl object-cover border shrink-0"
                style={{ borderColor: 'var(--ds-border)' }}
              />
            ) : (
              <div
                className="w-11 h-11 rounded-xl font-bold flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--ds-accent)', color: 'var(--ds-accent-ink)' }}
              >
                {activeUser.initials}
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                {activeUser.name}
              </h2>
              <p className="text-xs truncate" style={{ color: 'var(--ds-muted)' }}>
                {[ROLE_BY_KEY[activeUser.role]?.label || activeUser.role, activeUser.email]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
          <IconActionButton action="close"
            type="button"
            onClick={onClose}
            className="ds-icon-btn ds-btn-secondary shrink-0 cursor-pointer"
            title="Stäng" aria-label="Stäng"
            data-tooltip="Stäng"
          >
            <X className="w-4 h-4" />
          </IconActionButton>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto flex-1">
          {/* Tour / Quickguide Status */}
          <div
            className="p-3.5 rounded-xl border flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--ds-accent) 12%, var(--ds-surface))',
              borderColor: 'color-mix(in srgb, var(--ds-accent) 32%, transparent)',
            }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Compass className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                <span className="text-xs font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                  Snabbguide &amp; stjärnor
                </span>
                <span className="inline-flex items-center gap-0.5 ml-1">
                  {[0, 1, 2].map((idx) => (
                    <Star
                      key={idx}
                      className={`w-3.5 h-3.5 ${
                        idx < starsCount ? 'text-amber-500 fill-amber-400' : 'opacity-35'
                      }`}
                    />
                  ))}
                </span>
              </div>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                Snabbguiden visar de delar av systemet du har tillgång till.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartTour();
              }}
              className="ds-btn-primary px-3 py-1.5 text-xs font-medium shrink-0 cursor-pointer"
            >
              Starta guide
            </button>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            {startViewOptions.length > 0 && (
              <fieldset className="min-w-0 rounded-lg border border-[var(--ds-border)] px-3 pb-3 pt-1.5">
                <legend className="px-1 text-xs font-semibold text-[var(--ds-ink-strong)]">Start och navigering</legend>
                <label htmlFor="profile-start-view" className="block text-xs font-semibold mb-1 text-[var(--ds-muted)]">Startsida</label>
                <select id="profile-start-view" className="ds-input text-xs" value={validStartView}
                  onChange={e => setPreferredStartView(e.target.value as UserStartView | '')}>
                  <option value="">Systemets standard</option>
                  {startViewOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
              </fieldset>
            )}

            <fieldset className="min-w-0 space-y-3 rounded-lg border border-[var(--ds-border)] px-3 pb-3 pt-1.5">
              <legend className="px-1 text-xs font-semibold text-[var(--ds-ink-strong)]">Profil och kontakt</legend>
              {/* Avatar upload */}
              <div className="flex flex-wrap items-center gap-2">
                <label
                  className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                  title="Ladda upp profilbild (beskärs till 160×160)"
                  data-tooltip="Beskärs till 160×160"
                >
                  <Camera className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                  <span>Välj bild</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                <CameraCaptureButton
                  onCapture={async (file) => {
                    try {
                      const dataUrl = await cropSquare160(file);
                      setPhoto(dataUrl);
                    } catch {
                      // ignore invalid image
                    }
                  }}
                />
                {photo && (
                  <IconActionButton action="delete"
                    type="button"
                    onClick={() => setPhoto('')}
                    className="ds-btn-secondary inline-flex items-center gap-1 text-xs cursor-pointer"
                    style={{ color: 'var(--ds-danger)' }}
                    aria-label="Ta bort profilbild"
                    data-tooltip="Ta bort bild"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Ta bort</span>
                  </IconActionButton>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="profile-title" className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Titel / Befattning
                  </label>
                  <input
                    id="profile-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="t.ex. Lokalsamordnare"
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="profile-phone" className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Telefon
                  </label>
                  <input
                    id="profile-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="t.ex. 010-100 20 00"
                    className="ds-input text-xs"
                  />
                </div>
              </div>


            </fieldset>

            <fieldset className="min-w-0 space-y-3 rounded-lg border border-[var(--ds-border)] px-3 pb-3 pt-1.5">
              <legend className="px-1 text-xs font-semibold text-[var(--ds-ink-strong)]">Arbetsområden</legend>
              {/* Focus areas */}
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--ds-muted)' }}>
                  Fokusområden i lokalsamordning
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {COORD_FOCUS.map(([key, label]) => {
                    const active = focus.includes(key) || focus.includes(label);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleFocus(key)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-colors"
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--ds-accent)',
                                color: 'var(--ds-accent-ink)',
                                borderColor: 'var(--ds-accent)',
                              }
                            : {
                                backgroundColor: 'var(--ds-surface-2)',
                                color: 'var(--ds-ink)',
                                borderColor: 'var(--ds-border)',
                              }
                        }
                      >
                        {active && <Check className="w-3 h-3" />}
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Duties */}
              <div>
                <label htmlFor="profile-duties" className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                  Mina ansvarsområden / anteckning
                </label>
                <textarea
                  id="profile-duties"
                  rows={3}
                  value={duties}
                  onChange={(e) => setDuties(e.target.value)}
                  placeholder="Beskriv vilka boenden, system eller projekt du ansvarar för..."
                  className="ds-input text-xs resize-y"
                />
              </div>

            </fieldset>
            {saveError && <p role="alert" className="text-xs text-[var(--ds-danger)]">{saveError}</p>}

            <div
              className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAppearance();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer hover:underline"
                style={{ color: 'var(--ds-accent)' }}
              >
                <Palette className="w-3.5 h-3.5 shrink-0" />
                <span>Tema &amp; utseende</span>
              </button>

              <button
                type="submit"
                disabled={saving}
                className="ds-btn-primary cursor-pointer"
              >
                {saving ? 'Sparar...' : 'Spara'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface InteractiveTourOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  allowedViews: readonly ProfileTourView[];
  onNavigateView: (target: ProfileTourView) => void;
  onCompleteTour: () => Promise<void>;
}

export const PROFILE_TOUR_VIEWS = ['dashboard', 'workorders', 'projects', 'properties', 'economy'] as const;
type ProfileTourView = (typeof PROFILE_TOUR_VIEWS)[number];

const TOUR_STEPS: Array<{
  title: string;
  body: string;
  view: ProfileTourView;
}> = [
  {
    title: 'Översikt, Nyheter & Notiser',
    body: 'På Översikten ser du rollanpassade nyckeltal, interna nyheter för din roll och dagens prioriteringar. Klockan uppe till höger samlar dina notiser.',
    view: 'dashboard',
  },
  {
    title: 'Mina ärenden & Alla ärenden',
    body: 'Under Ärenden kan du hitta och filtrera ärenden på lokal eller status.',
    view: 'workorders',
  },
  {
    title: 'Projekt & Interaktiv Gantt',
    body: 'Under Projekt hittar du projektets fas, tidslinje och uppgifter.',
    view: 'projects',
  },
  {
    title: 'Lokaler, Nyckelkvittens & Historik',
    body: 'Varje lokal har dokument, 3D-markering, digital nyckelkvittens med länk för signering samt en fullständig ändringshistorik.',
    view: 'properties',
  },
  {
    title: 'Ekonomi & Utfall Excel',
    body: 'Under Ekonomi hittar du de flikar som är tillgängliga för din roll.',
    view: 'economy',
  },
];

export const InteractiveTourOverlay: React.FC<InteractiveTourOverlayProps> = ({
  isOpen,
  onClose,
  allowedViews,
  onNavigateView,
  onCompleteTour,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const steps = TOUR_STEPS.filter(({ view }) => allowedViews.includes(view));
  const allowedKey = allowedViews.join('|');

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onNavigateViewRef = useRef(onNavigateView);
  onNavigateViewRef.current = onNavigateView;
  const firstStepView = steps[0]?.view;

  useEffect(() => {
    if (!isOpen) return;
    if (!firstStepView) { onCloseRef.current(); return; }
    setStepIndex(0);
    onNavigateViewRef.current(firstStepView);
  }, [isOpen, allowedKey, firstStepView]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined' || !steps[stepIndex]) return null;

  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;

  const goTo = (nextIdx: number) => {
    setStepIndex(nextIdx);
    onNavigateView(steps[nextIdx].view);
  };

  return (
    <div
      className="fixed bottom-5 right-5 z-50 w-[min(25rem,calc(100vw-2rem))] rounded-2xl border-2 shadow-2xl p-5 space-y-3"
      style={{
        backgroundColor: 'var(--ds-modal-bg)',
        borderColor: 'var(--ds-accent)',
        color: 'var(--ds-ink)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider"
          style={{ color: 'var(--ds-accent)' }}
        >
          <User className="w-3.5 h-3.5" />
          <span>Snabbguide · Steg {stepIndex + 1} av {steps.length}</span>
        </span>
        <IconActionButton action="close"
          type="button"
          onClick={onClose}
          title="Stäng snabbguide" aria-label="Stäng snabbguide"
          data-tooltip="Stäng"
          className="ds-icon-btn ds-btn-secondary cursor-pointer"
        >
          <X className="w-4 h-4" />
        </IconActionButton>
      </div>

      <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>{step.title}</h3>
      <p className="text-xs leading-relaxed" style={{ color: 'var(--ds-muted)' }}>{step.body}</p>

      <div
        className="flex items-center justify-between pt-2 border-t"
        style={{ borderColor: 'var(--ds-border-soft)' }}
      >
        <button
          type="button"
          disabled={stepIndex === 0}
          onClick={() => goTo(stepIndex - 1)}
          className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium disabled:opacity-40 cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Föregående</span>
        </button>

        {isLast ? (
          <button
            type="button"
            onClick={async () => {
              await onCompleteTour();
              onClose();
            }}
            className="ds-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Klar!</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => goTo(stepIndex + 1)}
            className="ds-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <span>Nästa</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};


