import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  MapPin,
  Pencil,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Property } from '../types/index.ts';
import type { ReuseItem } from '../utils/reuseDb.ts';

interface ReuseSpotlightModalProps {
  items: ReuseItem[];
  activeId: string | null;
  propById: Map<string, Property>;
  canEdit: boolean;
  onSelectId: (id: string) => void;
  onClose: () => void;
  onEdit: (item: ReuseItem) => void;
  onReserve: (item: ReuseItem) => void;
}

/**
 * Skolfoto / Apple TV-inspirerad detalj- och zoommodal för Återbruk:
 * - Mörk frostad glasbakgrund, piltangenter (< / >) och Esc
 * - Subtil 3D-tilt + ljussken vid hovring samt interaktiv bildzoom (1× / 1,75× / 2,5×)
 * - Fullständig anteckning, status, lokal och snabbåtgärder direkt under bilden
 */
export const ReuseSpotlightModal: React.FC<ReuseSpotlightModalProps> = ({
  items,
  activeId,
  propById,
  canEdit,
  onSelectId,
  onClose,
  onEdit,
  onReserve,
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });

  const index = activeId ? items.findIndex((i) => i.id === activeId) : -1;
  const item = index >= 0 ? items[index] : null;

  useEffect(() => {
    setZoom(1);
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  }, [activeId]);

  useEffect(() => {
    if (!item || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (zoom > 1) {
          setZoom(1);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowRight' && items.length > 1) {
        e.preventDefault();
        onSelectId(items[(index + 1) % items.length].id);
      } else if (e.key === 'ArrowLeft' && items.length > 1) {
        e.preventDefault();
        onSelectId(items[(index - 1 + items.length) % items.length].id);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(2))));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [item, index, items, zoom, onClose, onSelectId]);

  if (!item || typeof document === 'undefined') return null;

  const srcProp = propById.get(item.sourcePropertyId);
  const tgtProp = item.targetPropertyId ? propById.get(item.targetPropertyId) : undefined;

  const cycleZoom = () => {
    setZoom((z) => (z < 1.5 ? 1.75 : z < 2.25 ? 2.5 : 1));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom > 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 7,
      ry: (px - 0.5) * 9,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      active: true,
    });
  };

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  };

  const statusTone =
    item.status === 'Tillgänglig'
      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35'
      : item.status === 'Reserverad'
        ? 'bg-amber-500/20 text-amber-200 border-amber-400/35'
        : 'bg-sky-500/20 text-sky-200 border-sky-400/35';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      onClick={onClose}
      className="fixed inset-0 z-[110] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto ds-view-enter"
    >
      {/* Top-right close & zoom controls */}
      <div className="fixed top-4 right-4 sm:top-6 sm:right-6 z-20 flex items-center gap-2">
        {item.photoDataUrl && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(2))));
              }}
              disabled={zoom <= 1}
              title="Zooma ut"
              aria-label="Zooma ut"
              className="p-2.5 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white border border-white/20 backdrop-blur-md transition-colors cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(2))));
              }}
              disabled={zoom >= 2.5}
              title="Zooma in"
              aria-label="Zooma in"
              className="p-2.5 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white border border-white/20 backdrop-blur-md transition-colors cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoom(1);
                }}
                title="Återställ zoom (100%)"
                aria-label="Återställ zoom"
                className="p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20 backdrop-blur-md transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          title="Stäng (Esc)"
          aria-label="Stäng bildvisning"
          className="p-2.5 rounded-full bg-white/15 hover:bg-rose-600 text-white border border-white/20 backdrop-blur-md transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Previous / Next item navigation */}
      {items.length > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectId(items[(index - 1 + items.length) % items.length].id);
            }}
            title="Föregående artikel"
            aria-label="Föregående artikel"
            className="hidden sm:flex fixed left-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 items-center justify-center rounded-full bg-white/12 hover:bg-white/25 text-white border border-white/20 backdrop-blur-md transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectId(items[(index + 1) % items.length].id);
            }}
            title="Nästa artikel"
            aria-label="Nästa artikel"
            className="hidden sm:flex fixed right-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 items-center justify-center rounded-full bg-white/12 hover:bg-white/25 text-white border border-white/20 backdrop-blur-md transition-colors cursor-pointer"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </>
      )}

      {/* Centered Spotlight Card + Glass Details Panel */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex flex-col items-center w-full max-w-3xl my-auto"
      >
        <div
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onClick={item.photoDataUrl ? cycleZoom : undefined}
          style={{
            transform:
              zoom === 1 && tilt.active
                ? `perspective(1000px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) scale(1.01)`
                : 'none',
            transition: tilt.active
              ? 'transform 90ms ease-out, box-shadow 220ms ease-out'
              : 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow 320ms cubic-bezier(0.16, 1, 0.3, 1)',
            boxShadow: '0 28px 65px -16px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.18)',
          }}
          className={`relative w-full aspect-[4/3] max-h-[58vh] rounded-2xl overflow-auto bg-slate-900 select-none ${
            item.photoDataUrl ? (zoom > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in') : ''
          }`}
        >
          {item.photoDataUrl ? (
            <div className="w-full h-full flex items-center justify-center overflow-auto">
              <img
                src={item.photoDataUrl}
                alt={item.title}
                draggable={false}
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'center center',
                  transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
                className="w-full h-full object-cover block"
              />
            </div>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-2">
              <ImageIcon className="w-12 h-12 opacity-40" />
              <span className="text-xs">Ingen bild uppladdad ännu</span>
            </div>
          )}

          {/* Subtle Apple TV specular sheen */}
          {zoom === 1 && (
            <div
              aria-hidden="true"
              style={{
                opacity: tilt.active ? 1 : 0,
                background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0.05) 36%, rgba(255,255,255,0) 68%)`,
              }}
              className="pointer-events-none absolute inset-0 transition-opacity duration-200"
            />
          )}

          {/* Zoom pill indicator */}
          {item.photoDataUrl && (
            <span className="pointer-events-none absolute bottom-3 right-3 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-slate-950/70 text-white/90 border border-white/15 backdrop-blur-sm">
              {Math.round(zoom * 100)}% · klicka för zoom
            </span>
          )}
        </div>

        {/* Floating Glass Details & Full Notes Bar */}
        <div
          className="mt-4 w-full bg-slate-950/75 backdrop-blur-xl border border-white/20 rounded-2xl p-4 sm:p-5 text-white space-y-3 shadow-2xl"
          style={{ color: '#ffffff' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold leading-tight text-white" style={{ color: '#ffffff' }}>{item.title}</h2>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusTone}`}>
                  {item.status}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-white/15 text-white">
                  {item.quantity} st
                </span>
              </div>
              <div className="text-xs text-slate-200/90 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{item.category}</span>
                <span aria-hidden="true">·</span>
                <span>{item.condition}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
                  <span>{srcProp?.name || 'Okänd lokal'}</span>
                  {item.sourceLocation && <span>({item.sourceLocation})</span>}
                  {tgtProp && (
                    <span className="inline-flex items-center gap-1 text-emerald-200 ml-1">
                      <ArrowRight className="w-3 h-3" />
                      {tgtProp.name}
                    </span>
                  )}
                </span>
                {items.length > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {index + 1}/{items.length}
                    </span>
                  </>
                )}
              </div>
            </div>

            {canEdit && (
              <div className="flex items-center gap-2 shrink-0">
                {item.status === 'Tillgänglig' && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onReserve(item);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    Reservera
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(item);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/15 hover:bg-white/25 text-white border border-white/15 transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Redigera</span>
                </button>
              </div>
            )}
          </div>

          <div className="pt-2.5 border-t border-white/15">
            <p className="text-[11px] uppercase tracking-wide font-semibold text-slate-300 mb-1">
              Anteckningar
            </p>
            <p className="text-sm text-white/95 leading-relaxed whitespace-pre-line">
              {item.note?.trim() || 'Inga anteckningar registrerade för den här artikeln.'}
            </p>
            {item.reservedBy && (
              <p className="text-xs text-amber-200 mt-1.5">
                Reserverad av: <strong>{item.reservedBy}</strong>
              </p>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
