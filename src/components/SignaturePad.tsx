import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, PenLine } from 'lucide-react';

interface SignaturePadProps {
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
  height?: number;
}

export const SignaturePad: React.FC<SignaturePadProps> = ({
  onChange,
  disabled = false,
  height = 156,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const [hasStroke, setHasStroke] = useState(false);

  const setupCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const cssWidth = Math.max(260, Math.floor(rect.width));
    const cssHeight = height;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    // Snapshot previous pixels when resizing non-empty pad
    let snapshot: HTMLCanvasElement | null = null;
    if (canvas.width > 0 && canvas.height > 0 && hasStroke) {
      snapshot = document.createElement('canvas');
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      snapshot.getContext('2d')?.drawImage(canvas, 0, 0);
    }

    canvas.width = Math.floor(cssWidth * dpr);
    canvas.height = Math.floor(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.25;
      ctx.strokeStyle = '#0f172a';
      if (snapshot) {
        ctx.drawImage(snapshot, 0, 0, cssWidth, cssHeight);
      }
    }
  }, [height, hasStroke]);

  useEffect(() => {
    setupCanvasSize();
    const onResize = () => setupCanvasSize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [setupCanvasSize]);

  const getLocalPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const pt = getLocalPoint(e);
    drawingRef.current = true;
    lastPtRef.current = pt;

    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.01, pt.y + 0.01);
    ctx.stroke();

    if (!hasStroke) setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !lastPtRef.current) return;

    const pt = getLocalPoint(e);
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    const canvas = canvasRef.current;
    if (canvas) {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    setHasStroke(false);
    onChange(null);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label
          className="text-xs font-semibold flex items-center gap-1.5"
          style={{ color: 'var(--ds-ink)' }}
        >
          <PenLine className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
          <span>Signatur (rita med mus, finger eller penna) *</span>
        </label>
        <IconActionButton action="clear"
          type="button"
          onClick={handleClear}
          disabled={disabled || !hasStroke}
          className="ds-no-touch-min inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md cursor-pointer disabled:opacity-40 transition-colors"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            color: 'var(--ds-ink)',
            border: '1px solid var(--ds-border)',
          }}
        >
          <Eraser className="w-3 h-3" />
          <span>Rensa</span>
        </IconActionButton>
      </div>

      <div
        ref={containerRef}
        className="relative rounded-xl overflow-hidden select-none"
        style={{
          backgroundColor: '#ffffff',
          border: '1px solid var(--ds-border)',
        }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="block w-full touch-none cursor-crosshair"
          style={{ height }}
        />

        {/* Baseline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-5 right-5 bottom-6"
          style={{ borderBottom: '2px solid #cbd5e1' }}
        />

        {!hasStroke && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-slate-400"
          >
            Skriv din namnteckning här
          </div>
        )}
      </div>
    </div>
  );
};
