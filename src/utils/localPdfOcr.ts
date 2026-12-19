import { createWorker, OEM, PSM } from 'tesseract.js';
import type { Worker } from 'tesseract.js';
import workerAsset from 'tesseract.js/dist/worker.min.js?url';
// The classic OCR build embeds its WASM and works on older machines.
import coreAsset from 'tesseract.js-core/tesseract-core.wasm.js?url';
import swedishAsset from '@tesseract.js-data/swe/4.0.0/swe.traineddata.gz?url';
import { runsFromOcr, suggestPdfMasks } from './pdfMaskGeometry.ts';

export function makeLocalPdfOcr(signal: AbortSignal) {
  let workerPromise: Promise<Worker> | undefined;
  let closed = false;
  function localUrl(asset: string) {
    const url = new URL(asset, window.location.href);
    if (url.origin !== window.location.origin || !/^https?:$/.test(url.protocol)) {
      throw new Error('Lokala OCR-filer saknas.');
    }
    return url.href;
  }
  async function createLocalWorker() {
    if (signal.aborted || closed) throw new Error('OCR avbröts.');
    const model = new URL(localUrl(swedishAsset));
    if (!model.pathname.endsWith('/swe.traineddata.gz')) throw new Error('Den lokala svenska OCR-modellen saknas.');
    let fail: (error: Error) => void = () => undefined;
    const failure = new Promise<never>((_resolve, reject) => { fail = reject; });
    const initializing = createWorker('swe', OEM.TESSERACT_ONLY, { legacyCore: true, legacyLang: true, 
      corePath: localUrl(coreAsset),
      workerPath: localUrl(workerAsset),
      langPath: new URL('.', model).href,
      workerBlobURL: false,
      cacheMethod: 'none',
      errorHandler: () => fail(new Error('Den lokala OCR-motorn kunde inte läsa dokumentet.')),
    });
    const timeout = window.setTimeout(() => fail(new Error('OCR kunde inte starta i tid.')), 30_000);
    let worker: Worker;
    try {
      worker = await Promise.race([initializing, failure]);
    } catch (error) {
      void initializing.then((current) => current.terminate()).catch(() => undefined);
      throw error;
    } finally { window.clearTimeout(timeout); }
    try {
      if (closed || signal.aborted) throw new Error('OCR avbröts.');
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
      return worker;
    } catch (error) {
      await worker.terminate();
      throw error;
    }
  }
  return {
    async scan(canvas: HTMLCanvasElement, includeBoundaryRuns = false) {
      if (closed || signal.aborted) throw new Error('OCR avbröts.');
      const worker = await (workerPromise ??= createLocalWorker());
      if (closed || signal.aborted) throw new Error('OCR avbröts.');
      const { data } = await worker.recognize(canvas, {}, { text: false, blocks: true });
      if (!data.blocks) throw new Error('OCR returnerade inga kontrollerbara positioner.');
      const lines = runsFromOcr(data.blocks, canvas.width, canvas.height);
      return { ...suggestPdfMasks(lines), confidence: data.confidence, ...(includeBoundaryRuns ? {lines} : {}) };
    },
    close() {
      if (closed) return;
      closed = true;
      void workerPromise?.then((worker) => worker.terminate()).catch(() => undefined);
    },
  };
}
