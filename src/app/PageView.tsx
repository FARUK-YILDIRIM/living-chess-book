import { TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { coverBoxes } from '../core/guess';
import { boxesFromRects } from '../core/selection';
import type { Mark } from '../core/notebook';
import type { BookOverlay, Box } from '../core/types';
import { isStructure } from '../vision/placement';
import { diagramName } from './diagramName';
import { useI18n } from './I18nContext';
import { PageBoard, type LiveBoard } from './PageBoard';
import { keepSelectionWherePointed } from './textSelection';
import { useKeptView } from './useKeptView';

/** A mark in the margin, which pointing at it opens. */
export interface Noted {
  text: string;
  mark: Mark | null;
}

/** How wide a page is drawn at its own size, where there is room to spare. */
const PAGE_MOST = 820;
const REDRAW_DELAY_MS = 120;
const SELECTION_MENU_WIDTH = 140;
const SELECTION_MENU_GAP = 46;

interface PageViewProps {
  pdf: PDFDocumentProxy;
  overlay: BookOverlay;
  page: number;
  currentMoveId: string | null;
  currentDiagramId: string | null;
  showSideLines: boolean;
  /** What the reader wrote on moves and diagrams, by their ids. */
  noted: ReadonlyMap<string, Noted>;
  /** Moves still to come, covered while the reader tries to find them. */
  hiddenMoveIds: ReadonlySet<string>;
  /** Places the reader marked on this page. */
  highlights: readonly Box[];
  /** Covers the whole page, while its words would give an answer away. */
  isCovered: boolean;
  /** Keeps what follows this place out of sight, while the reader works it out. */
  coverFrom: Box | null;
  /** The diagrams the reader has solved, marked on the page. */
  solvedDiagramIds: ReadonlySet<string>;
  /** Offers to solve this diagram, if it is on the page. */
  solvableDiagramId: string | null;
  onSolve: () => void;
  /** The board to show in the place of a diagram on this page, if one is alive. */
  liveBoard: LiveBoard | null;
  /** The place being checked, if it is on this page. */
  markedBox: Box | null;
  /** Words a search has found on this page. */
  foundBoxes: readonly Box[];
  /** Goes up each time the reader asks for the place on the board, which may be where they already are. */
  asked: number;
  /** How much larger than the width of its column to draw the page, or the whole page in view. */
  zoom: number | 'fit';
  /** Room to leave free on the right, for what lies there over the page. */
  besides: number;
  onSelectionNote: (text: string, boxes: Box[]) => void;
  onSelectionExplain: (text: string, boxes: Box[]) => void;
  onMove: (moveId: string) => void;
  onDiagram: (diagramId: string) => void;
}

interface Size {
  width: number;
  height: number;
  scale: number;
}

/** The book's own page, with clickable regions over its moves and diagrams. */
export function PageView(props: PageViewProps) {
  const { pdf, overlay, page, currentMoveId, currentDiagramId, showSideLines, noted, hiddenMoveIds, highlights, isCovered, coverFrom, solvedDiagramIds, solvableDiagramId, onSolve, liveBoard, markedBox, foundBoxes, asked, zoom, besides, onSelectionNote, onSelectionExplain, onMove, onDiagram } = props;
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{ text: string; boxes: Box[]; left: number; top: number } | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  /** The diagram whose printed drawing is shown again, in the place of its live board. */
  const [printShownId, setPrintShownId] = useState<string | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  /** The height the page can have and still be seen whole, in the scrolling box around it. */
  const [roomHeight, setRoomHeight] = useState(0);

  useEffect(() => {
    const frame = frameRef.current;
    const room = frame?.parentElement;
    if (!frame || !room) return;
    const observer = new ResizeObserver(() => {
      setFrameWidth(Math.floor(frame.getBoundingClientRect().width));
      const padding = parseFloat(getComputedStyle(room).paddingTop) + parseFloat(getComputedStyle(room).paddingBottom);
      setRoomHeight(Math.floor(room.clientHeight - padding));
    });
    observer.observe(frame);
    observer.observe(room);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return textRef.current ? keepSelectionWherePointed(textRef.current) : undefined;
  }, []);

  const column = Math.min(frameWidth, PAGE_MOST);
  const keepView = useKeptView(frameRef, pageRef, { pdf, page, zoom, size, currentMoveId, currentDiagramId, asked, foundBoxes, markedBox });
  /** What the canvas shows, so that it is not drawn again for nothing. */
  const drawn = useRef<{ pdf: PDFDocumentProxy; page: number; scale: number; pixelRatio: number } | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !column) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    let textLayer: TextLayer | null = null;

    void pdf.getPage(page + 1).then(async (pdfPage) => {
      if (cancelled) return;
      const base = pdfPage.getViewport({ scale: 1 });
      const scale = zoom === 'fit' ? Math.min(column / base.width, roomHeight > 0 ? roomHeight / base.height : Number.POSITIVE_INFINITY) : (column * zoom) / base.width;
      const pixelRatio = window.devicePixelRatio || 1;
      const before = drawn.current;
      const isSamePage = before?.pdf === pdf && before.page === page;
      keepView();
      canvas.style.width = `${Math.round(base.width * scale)}px`;
      canvas.style.height = `${Math.round(base.height * scale)}px`;
      setSize((now) => (now?.scale === scale && now.width === base.width * scale && now.height === base.height * scale ? now : { width: base.width * scale, height: base.height * scale, scale }));
      if (isSamePage) {
        // While the edge of a column is dragged, the picture there is follows it, and a sharp one comes once it rests.
        textRef.current?.style.setProperty('--total-scale-factor', String(scale));
        if (before.scale === scale && before.pixelRatio === pixelRatio) return;
        await new Promise((done) => setTimeout(done, REDRAW_DELAY_MS));
        if (cancelled) return;
      }
      const viewport = pdfPage.getViewport({ scale: scale * pixelRatio });
      // From here on the canvas is empty, and holds nothing worth keeping until it has been drawn to the end.
      drawn.current = null;
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      // Until it is drawn an opaque canvas is black, which looks like a broken page.
      const context = canvas.getContext('2d', { alpha: false });
      if (context) {
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      task = pdfPage.render({ canvas, viewport });
      const picture = task.promise;
      let text: Promise<unknown> = Promise.resolve();

      // Invisible words over the picture of the page, so that they can be selected.
      const words = textRef.current;
      if (words) {
        words.replaceChildren();
        words.style.setProperty('--total-scale-factor', String(scale));
        textLayer = new TextLayer({
          textContentSource: pdfPage.streamTextContent({ includeMarkedContent: true, disableNormalization: true }),
          container: words,
          viewport: pdfPage.getViewport({ scale }),
        });
        text = textLayer.render().then(
          () => {
            if (cancelled) return;
            const end = document.createElement('div');
            end.className = 'endOfContent';
            words.append(end);
          },
          () => {
            // A newer page replaced this one, or the page has no words to select.
          },
        );
      }
      // Only what is there whole, with its words, need not be drawn again.
      await Promise.all([picture, text]);
      if (!cancelled) drawn.current = { pdf, page, scale, pixelRatio };
    }).catch(() => {
      // The book was closed while this page was being fetched, or a newer drawing took the place of this one.
    });

    return () => {
      cancelled = true;
      task?.cancel();
      textLayer?.cancel();
      setSelection(null);
    };
  }, [pdf, page, column, zoom, zoom === 'fit' ? roomHeight : 0]);

  const place = (box: Box) =>
    size
      ? {
          left: box.x0 * size.scale,
          top: box.y0 * size.scale,
          width: (box.x1 - box.x0) * size.scale,
          height: (box.y1 - box.y0) * size.scale,
        }
      : undefined;

  // The words under a cover stay out of reach too: they could be copied, or sent to the coach.
  const isTextHidden = isCovered || Boolean(coverFrom);

  /** Offers what can be done with a selection, once the reader has let go. */
  const readSelection = useCallback((pointer?: { x: number; y: number }) => {
    const chosen = window.getSelection();
    const frame = pageRef.current;
    const text = chosen?.toString().trim();
    if (isTextHidden || !chosen || !frame || !size || !text || chosen.rangeCount === 0 || !textRef.current?.contains(chosen.anchorNode)) {
      setSelection(null);
      return;
    }
    const pageRect = frame.getBoundingClientRect();
    const range = chosen.getRangeAt(0);
    const boxes = boxesFromRects(Array.from(range.getClientRects()), pageRect, size.scale);
    const last = boxes[boxes.length - 1];
    if (!last) {
      setSelection(null);
      return;
    }
    // Where the reader let go, as the first box of a selection can be far from it. Keys have no pointer.
    const left = pointer ? pointer.x - pageRect.left - SELECTION_MENU_WIDTH / 2 : last.x0 * size.scale;
    const top = pointer ? pointer.y - pageRect.top - SELECTION_MENU_GAP : last.y0 * size.scale - SELECTION_MENU_GAP;
    setSelection({ text, boxes, left: Math.min(Math.max(0, left), Math.max(0, pageRect.width - SELECTION_MENU_WIDTH)), top: Math.max(0, top) });
  }, [size, isTextHidden]);

  const closeSelection = () => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };

  const { t } = useI18n();
  // Under a cover nothing may be reached by keyboard or read out either.
  const masks = size && coverFrom && !isCovered ? coverBoxes(size.width / size.scale, size.height / size.scale, coverFrom) : [];
  const isMasked = (box: Box) => masks.some((mask) => box.x0 < mask.x1 && box.x1 > mask.x0 && box.y0 < mask.y1 && box.y1 > mask.y0);
  const moves = isCovered ? [] : overlay.moves.filter((m) => m.page === page && (showSideLines || m.isMainLine) && !isMasked(m.box));
  const diagrams = isCovered ? [] : overlay.diagrams.filter((d) => d.page === page && !isMasked(d.box));
  const notedClass = (id: string) => (noted.has(id) ? ` noted${noted.get(id)!.mark ? ` ${noted.get(id)!.mark}` : ''}` : '');
  /** The note itself comes first, as pointing at the mark is how a reader looks at it in passing. */
  const titleOf = (id: string, title: string) => (noted.get(id)?.text ? `${noted.get(id)!.text}\n\n${title}` : title);
  const live = liveBoard ? diagrams.find((d) => d.id === liveBoard.diagramId) : undefined;
  const livePlace = live && place(live.box);
  const isPrintShown = Boolean(live) && printShownId === live?.id;

  return (
    <div className="page-frame" ref={frameRef}>
      <div
        className="page"
        ref={pageRef}
        style={size ? ({ width: size.width, height: size.height, '--page-width': `${size.width}px`, '--besides': `${besides}px` } as CSSProperties) : undefined}
        onPointerUp={(event) => {
          const pointer = { x: event.clientX, y: event.clientY };
          setTimeout(() => readSelection(pointer));
        }}
        onKeyUp={(event) => {
          if (event.shiftKey) readSelection();
        }}
      >
        <canvas ref={canvasRef} />
        <div className={`textLayer${isTextHidden ? ' no-select' : ''}`} ref={textRef} aria-hidden={isTextHidden || undefined} />
        {highlights.map((box, index) => (
          <span key={index} className="note-mark" style={place(box)} />
        ))}
        {diagrams.filter((d) => d !== live || isPrintShown).map((d) => (
          <button
            key={d.id}
            type="button"
            className={`hit diagram${d.id === currentDiagramId ? ' current' : ''}${d.issues.length && !isStructure(d.placement) ? ' doubtful' : ''}${solvedDiagramIds.has(d.id) ? ' solved' : ''}${d === live ? ' compared' : ''}${notedClass(d.id)}`}
            style={place(d.box)}
            onClick={() => {
              setPrintShownId(null);
              onDiagram(d.id);
            }}
            title={titleOf(d.id, t('Show this diagram on the board'))}
            aria-label={d.label ? `${t('Show this diagram on the board')}: ${diagramName(d.label, t)}` : t('Show this diagram on the board')}
          />
        ))}
        {moves.map((m) =>
          hiddenMoveIds.has(m.id) ? (
            <span key={m.id} className="hit covered" style={place(m.box)} />
          ) : (
          <button
            key={m.id}
            type="button"
            className={`hit move${m.isMainLine ? '' : ' side'}${m.id === currentMoveId ? ' current' : ''}${m.confidence === 'low' ? ' doubtful' : ''}${notedClass(m.id)}`}
            style={place(m.box)}
            onClick={() => onMove(m.id)}
            title={titleOf(m.id, m.confidence === 'low' ? t('The app is unsure of this move. Show it on the board') : t('Show this move on the board'))}
            aria-label={noted.has(m.id) ? `${t('Play {san}', { san: m.san })}. ${t('You have a note on this move.')}` : t('Play {san}', { san: m.san })}
          />
          ),
        )}
        {markedBox && <span className="review-mark" style={place(markedBox)} />}
        {!isTextHidden && foundBoxes.map((box, index) => <span key={index} className="search-mark" style={place(box)} />)}
        {masks.map((box, index) => (
          <span key={index} className="page-mask" style={place(box)} />
        ))}
        {diagrams
          .filter((d) => d.id === solvableDiagramId && d !== live)
          .map((d) => (
            <button key={d.id} type="button" className="solve-button" style={{ left: place(d.box)?.left, top: (place(d.box)?.top ?? 0) + (place(d.box)?.height ?? 0) + 4 }} onClick={onSolve}>
              {t('Solve')}
            </button>
          ))}
        {liveBoard && live && livePlace && size && (
          <PageBoard
            board={liveBoard}
            place={livePlace}
            page={size}
            isPrintShown={isPrintShown}
            onPrintShown={(isShown) => setPrintShownId(isShown ? live.id : null)}
            onSolve={live.id === solvableDiagramId ? onSolve : null}
          />
        )}
        {selection && !isTextHidden && (
          <div
            className="selection-menu"
            style={{ left: selection.left, top: selection.top }}
            // Pressing a button here must not clear the selection it acts on.
            onPointerDown={(event) => event.preventDefault()}
            onPointerUp={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                onSelectionExplain(selection.text, selection.boxes);
                closeSelection();
              }}
            >
              {t('Explain')}
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectionNote(selection.text, selection.boxes);
                closeSelection();
              }}
            >
              {t('Take note')}
            </button>
          </div>
        )}
        {isCovered && (
          <div className="page-cover">
            <span>{t('The page stays covered until you have answered.')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
