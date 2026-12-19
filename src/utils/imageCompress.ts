export interface CompressedImageResult {
  dataUrl: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  originalSizeBytes: number;
  width: number;
  height: number;
}

const DEFAULT_MAX_DIM = 1600;
const DEFAULT_TARGET_BYTES = 400 * 1024; // 400 KB

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.floor((b64.length * 3) / 4);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Kunde inte läsa filen'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Kunde inte avkoda bilden'));
    img.src = src;
  });
}

/**
 * Compresses an uploaded/captured image client-side onto an HTML5 <canvas>,
 * scaling proportionally to max 1600px and stripping EXIF/GPS metadata for GDPR.
 * Targets < 400 KB JPEG output.
 */
export async function compressImageForUpload(
  file: File,
  opts?: { maxDim?: number; targetBytes?: number },
): Promise<CompressedImageResult> {
  const maxDim = opts?.maxDim ?? DEFAULT_MAX_DIM;
  const targetBytes = opts?.targetBytes ?? DEFAULT_TARGET_BYTES;
  const rawDataUrl = await readAsDataUrl(file);

  if (typeof document === 'undefined' || !file.type.startsWith('image/')) {
    return {
      dataUrl: rawDataUrl,
      fileName: file.name || 'bild.jpg',
      mimeType: file.type || 'application/octet-stream',
      fileSizeBytes: file.size || estimateDataUrlBytes(rawDataUrl),
      originalSizeBytes: file.size || estimateDataUrlBytes(rawDataUrl),
      width: 0,
      height: 0,
    };
  }

  try {
    const img = await loadImage(rawDataUrl);
    const srcW = img.naturalWidth || img.width || 1;
    const srcH = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    let outW = Math.max(1, Math.round(srcW * scale));
    let outH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        dataUrl: rawDataUrl,
        fileName: file.name || 'bild.jpg',
        mimeType: file.type || 'image/jpeg',
        fileSizeBytes: file.size || estimateDataUrlBytes(rawDataUrl),
        originalSizeBytes: file.size || estimateDataUrlBytes(rawDataUrl),
        width: srcW,
        height: srcH,
      };
    }

    const render = (w: number, h: number, quality: number): string => {
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      // Drawing onto canvas and encoding as JPEG strips all EXIF & GPS tags automatically
      return canvas.toDataURL('image/jpeg', quality);
    };

    const qualities = [0.78, 0.68, 0.58, 0.48, 0.38];
    let bestDataUrl = render(outW, outH, qualities[0]);
    let bestBytes = estimateDataUrlBytes(bestDataUrl);

    for (let i = 1; i < qualities.length && bestBytes > targetBytes; i++) {
      bestDataUrl = render(outW, outH, qualities[i]);
      bestBytes = estimateDataUrlBytes(bestDataUrl);
    }

    // If still above targetBytes, step down dimensions gently
    if (bestBytes > targetBytes && Math.max(outW, outH) > 1000) {
      const ratio = 1000 / Math.max(outW, outH);
      outW = Math.max(1, Math.round(outW * ratio));
      outH = Math.max(1, Math.round(outH * ratio));
      bestDataUrl = render(outW, outH, 0.68);
      bestBytes = estimateDataUrlBytes(bestDataUrl);
      if (bestBytes > targetBytes) {
        bestDataUrl = render(outW, outH, 0.52);
        bestBytes = estimateDataUrlBytes(bestDataUrl);
      }
    }

    const baseName = (file.name || 'foto').replace(/\.[^.]+$/, '');
    return {
      dataUrl: bestDataUrl,
      fileName: `${baseName}.jpg`,
      mimeType: 'image/jpeg',
      fileSizeBytes: bestBytes,
      originalSizeBytes: file.size || estimateDataUrlBytes(rawDataUrl),
      width: outW,
      height: outH,
    };
  } catch {
    return {
      dataUrl: rawDataUrl,
      fileName: file.name || 'bild.jpg',
      mimeType: file.type || 'image/jpeg',
      fileSizeBytes: file.size || estimateDataUrlBytes(rawDataUrl),
      originalSizeBytes: file.size || estimateDataUrlBytes(rawDataUrl),
      width: 0,
      height: 0,
    };
  }
}
