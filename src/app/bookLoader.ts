import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
// why: W-284B38
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import pdfRendererUrl from 'pdfjs-dist/legacy/build/pdf.renderer.min.mjs?url';
import type { AnalysisMessage, AnalysisRequest } from '../analysis/analysis.worker';
import type { analyzeBook, RawBook } from '../analysis/analyzeBook';
import { shareOfPaper } from '../core/library';
import type { Word } from '../core/types';
import type { RepairJob } from '../core/repair';
import { renderRegion, type CreateCropCanvas } from '../pdf/cropRegion';
import type { Chapter } from '../core/guess';
import type { PageMessage } from '../pdf/page.worker';
import { drawPage, readPageWords, type CreateCanvas, type DrawnPage, type ReadPage } from '../pdf/pageReader';
import type { Progress } from './preparation';
import type { Calibration } from '../vision/classifySquares';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
// Draws the pages that are read, where the browser can do that in a worker.
GlobalWorkerOptions.rendererSrc = pdfRendererUrl;

export async function hashBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const ASSETS = `${import.meta.env.BASE_URL}pdfjs/`;

/** pdf.js takes ownership of the bytes it is given, so it gets its own copy. */
export function openPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  return getDocument({
    data: bytes.slice(),
    verbosity: 0,
    // The names of fonts tell main lines, which are set in bold, from the rest.
    fontExtraProperties: true,
    // Decoders and fonts for scanned books. See scripts/copy-pdf-assets.mjs.
    wasmUrl: `${ASSETS}wasm/`,
    cMapUrl: `${ASSETS}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    iccUrl: `${ASSETS}iccs/`,
  }).promise;
}

const createCanvas: CreateCanvas = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas as never;
};

/** How many pages are read side by side, if the computer has a core for each and one to spare for the window. */
const MAX_READERS = 4;

/** Reads drawn pages in a worker, one at a time. */
function startReader() {
  const worker = new Worker(new URL('../pdf/page.worker.ts', import.meta.url), { type: 'module' });
  return {
    read: (drawn: DrawnPage) =>
      new Promise<ReadPage>((resolve, reject) => {
        worker.onmessage = ({ data }: MessageEvent<PageMessage>) => (data.type === 'done' ? resolve(data.result) : reject(new Error(data.message)));
        worker.onerror = (event) => reject(new Error(event.message || 'The analysis stopped unexpectedly.'));
        worker.postMessage(drawn, [drawn.image.data.buffer]);
      }),
    stop: () => worker.terminate(),
  };
}

/** Reads every page, several at a time. They are drawn here and read in workers, so that the window stays free. */
export async function readBook(
  pdf: PDFDocumentProxy,
  bookHash: string,
  onProgress: (progress: Progress) => void,
  signal?: AbortSignal,
): Promise<RawBook> {
  const cores = navigator.hardwareConcurrency || 2;
  const readers = Array.from({ length: Math.max(1, Math.min(MAX_READERS, cores - 1, pdf.numPages)) }, startReader);
  const pages: ReadPage[] = [];
  let next = 0;
  let done = 0;
  try {
    await Promise.all(
      readers.map(async (reader) => {
        while (next < pdf.numPages) {
          signal?.throwIfAborted();
          const index = next++;
          pages[index] = await reader.read(await drawPage(pdf, index, createCanvas));
          onProgress({ stage: 'reading', share: ++done / pdf.numPages });
        }
      }),
    );
  } finally {
    for (const reader of readers) reader.stop();
  }
  return { bookHash, pageWords: pages.map(({ words }) => words), boards: pages.flatMap(({ boards }) => boards) };
}

const COVER_WIDTH = 320;
/** The first page of a scan is often blank, or a title without a picture, and the cover comes after it. */
const COVER_PAGES = 3;
/** A first page with less bare paper than this has a picture. A later one must be nearly all picture, or it is a list of contents. */
const MAX_PAPER_FIRST = 0.7;
const MAX_PAPER_LATER = 0.4;

/** A picture for the library. Books without a cover of their own say so, and get one that is drawn there. */
export async function renderCover(pdf: PDFDocumentProxy): Promise<{ cover: string | null; isCoverPlain: boolean }> {
  let first: string | null = null;
  try {
    for (let number = 1; number <= Math.min(COVER_PAGES, pdf.numPages); number++) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: COVER_WIDTH / page.getViewport({ scale: 1 }).width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d');
      if (!context) break;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: context, viewport, intent: 'print' }).promise;
      page.cleanup();
      const picture = canvas.toDataURL('image/jpeg', 0.75);
      if (shareOfPaper(context.getImageData(0, 0, canvas.width, canvas.height).data) < (number === 1 ? MAX_PAPER_FIRST : MAX_PAPER_LATER)) return { cover: picture, isCoverPlain: false };
      first ??= picture;
    }
  } catch (error) {
    // A book that was closed meanwhile says nothing about its cover. One whose first pages cannot be drawn can still be opened.
    if (pdf.loadingTask.destroyed) throw error;
  }
  return { cover: first, isCoverPlain: true };
}

/** Reads only the text of every page, for a book whose analysis came from storage. */
export async function readWords(pdf: PDFDocumentProxy, signal?: AbortSignal): Promise<Word[][]> {
  const pages: Word[][] = [];
  for (let i = 0; i < pdf.numPages; i++) {
    signal?.throwIfAborted();
    pages.push(await readPageWords(pdf, i));
  }
  return pages;
}

/** The top of the PDF's own table of contents, if it has one. */
export async function readChapters(pdf: PDFDocumentProxy): Promise<Chapter[]> {
  const outline = (await pdf.getOutline().catch(() => null)) ?? [];
  // A book with one title entry keeps its chapters a level down.
  const items = outline.length === 1 ? (outline[0]!.items ?? []) : outline;
  const chapters = await Promise.all(
    items.map(async (item): Promise<Chapter | null> => {
      try {
        const destination = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
        const ref = destination?.[0];
        if (!ref) return null;
        const page = typeof ref === 'number' ? ref : await pdf.getPageIndex(ref as never);
        return { title: item.title, page };
      } catch {
        return null;
      }
    }),
  );
  return chapters.filter((chapter): chapter is Chapter => chapter !== null);
}

/** The words of one page, for a reader who chose to send them to the coach. */
export async function readPageText(pdf: PDFDocumentProxy, page: number): Promise<string> {
  return (await readPageWords(pdf, page)).map((word) => word.text).join(' ');
}

const createCropCanvas: CreateCropCanvas = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas as never;
};

/** Draws the parts of the pages that a model is asked to read. */
export function renderJob(pdf: PDFDocumentProxy, job: RepairJob): Promise<string[]> {
  return Promise.all(job.regions.map((region) => renderRegion(pdf, region, createCropCanvas)));
}

/** Runs the analysis off the main thread, since a whole book takes a few minutes. */
export function runAnalysis(
  raw: RawBook,
  calibration: Calibration | undefined,
  onProgress: (progress: Progress) => void,
  signal?: AbortSignal,
): Promise<ReturnType<typeof analyzeBook>> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(new URL('../analysis/analysis.worker.ts', import.meta.url), { type: 'module' });
    const onAbort = () => {
      worker.terminate();
      reject(signal!.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const finish = () => {
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<AnalysisMessage>) => {
      const message = event.data;
      if (message.type === 'progress') {
        onProgress({ stage: message.stage, share: message.done / message.total });
      } else if (message.type === 'done') {
        finish();
        resolve(message.result);
      } else {
        finish();
        reject(new Error(message.message));
      }
    };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message || 'The analysis stopped unexpectedly.'));
    };

    const request: AnalysisRequest = calibration ? { raw, calibration } : { raw };
    worker.postMessage(request);
  });
}
