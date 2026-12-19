import React, { useRef, useState } from 'react';
import { Camera, Loader2 } from 'lucide-react';
import { compressCameraImage } from '../utils/localDocumentEngine.ts';

interface CameraCaptureButtonProps {
  onCapture: (file: File) => void | Promise<void>;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
  tooltipAlign?: 'left' | 'right';
  className?: string;
}

/**
 * Kompakt lokal kameraknapp (bakre kamera på mobil via capture="environment")
 * med automatisk lokal bildkomprimering i webbläsaren.
 */
export const CameraCaptureButton: React.FC<CameraCaptureButtonProps> = ({
  onCapture,
  disabled = false,
  label,
  compact = true,
  tooltipAlign,
  className = '',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [capturing, setCapturing] = useState(false);

  const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCapturing(true);
    try {
      const compressed = await compressCameraImage(file);
      await onCapture(compressed);
    } finally {
      setCapturing(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void handleChange(e)}
      />
      <button
        type="button"
        disabled={disabled || capturing}
        onClick={(e) => {
          e.stopPropagation();
          inputRef.current?.click();
        }}
        data-tooltip={label ? undefined : 'Ta bild'}
        data-tooltip-align={tooltipAlign}
        aria-label={label || 'Ta bild med kamera'}
        className={
          compact && !label
            ? `ds-icon-btn ds-btn-secondary cursor-pointer disabled:opacity-50 ${className}`
            : `ds-btn-secondary inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer disabled:opacity-50 ${className}`
        }
      >
        {capturing ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : (
          <Camera className="w-4 h-4 shrink-0" />
        )}
        {label && <span>{capturing ? 'Komprimerar...' : label}</span>}
      </button>
    </>
  );
};
