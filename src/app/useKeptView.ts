import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Box } from '../core/types';

/** What is marked on a page: the place the board shows, words that were found, and what is being checked. */
const MARKS = {
  place: ['.hit.current', '.page-board'],
  found: ['.search-mark'],
  checked: ['.review-mark'],
} as const;
type Mark = keyof typeof MARKS;

const MIDDLE = 0.5;

interface Shown {
  pdf: PDFDocumentProxy;
  page: number;
  zoom: number | 'fit';
  /** Null until the page has been drawn for the first time. */
  size: { width: number; height: number } | null;
  currentMoveId: string | null;
  currentDiagramId: string | null;
  /** Goes up each time the reader asks for the place on the board, which may be where they already are. */
  asked: number;
  foundBoxes: readonly Box[];
  markedBox: Box | null;
}

/** Where the reader's eye was before the page had another size. */
interface Before {
  /** How far down the page, as a share of its height, and how far down the room. */
  y: number;
  at: number;
  /** What they are at was in view. */
  isMarkSeen: boolean;
  isSamePage: boolean;
}

/** Whether the middle of something is in view, in a room that is, or was, so wide. */
function isInView(room: HTMLElement, item: Element | null | undefined, width = room.clientWidth): boolean {
  if (!item) return false;
  const outer = room.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  const x = (box.left + box.right) / 2 - outer.left;
  const y = (box.top + box.bottom) / 2 - outer.top;
  return x >= 0 && x <= width && y >= 0 && y <= room.clientHeight;
}

/**
 * Keeps what the reader looks at where it is on the screen, when the page or the room around it changes size,
 * and brings into view what they go to. `sheet` is the page, in a `frame` as wide as the room that scrolls.
 * What it gives back has to be called just before the page changes size.
 */
export function useKeptView(frame: RefObject<HTMLElement | null>, sheet: RefObject<HTMLElement | null>, shown: Shown): () => void {
  const { pdf, page, zoom, size, currentMoveId, currentDiagramId, asked, foundBoxes, markedBox } = shown;
  /** What the reader went to last. */
  const last = useRef<Mark>('place');
  /** They came to this page for it, and not by turning pages. */
  const isWanted = useRef(false);
  /** What is in the middle of the room from left to right, as a share of the page's width. Only scrolling changes it. */
  const across = useRef(MIDDLE);
  /** How the page was placed last, which tells the reader's scrolling from what a new size does. */
  const placed = useRef({ left: 0, width: 0, zoom });
  const sized = useRef<{ pdf: PDFDocumentProxy; page: number } | null>(null);
  const before = useRef<Before | null>(null);

  const markOf = () => [...MARKS[last.current], ...MARKS.checked, ...MARKS.found, ...MARKS.place].map((name) => sheet.current?.querySelector(name)).find(Boolean);
  const bring = () => markOf()?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

  const isTooWide = (width: number) => width > (frame.current?.clientWidth ?? 0);
  /** A page too wide for its room shows its middle until the reader scrolls it, as its margins are what can be spared. */
  const placeAcross = (room: HTMLElement, paper: HTMLElement) => {
    const outer = room.getBoundingClientRect();
    const inner = paper.getBoundingClientRect();
    if (isTooWide(inner.width)) room.scrollLeft += inner.left + inner.width * across.current - (outer.left + room.clientWidth / 2);
  };

  // Once, as all it uses is kept in refs. A room that changes is seen to before it is painted.
  useEffect(() => {
    const room = frame.current?.parentElement;
    if (!room) return;
    const observer = new ResizeObserver(() => {
      const paper = sheet.current;
      const { width } = placed.current;
      if (!paper || room.clientWidth === width) return;
      const isMarkSeen = isInView(room, markOf(), width);
      placeAcross(room, paper);
      if (isMarkSeen) bring();
      placed.current = { ...placed.current, left: room.scrollLeft, width: room.clientWidth };
    });
    const onScroll = () => {
      const paper = sheet.current;
      // The browser scrolls too, where a new size leaves less to scroll.
      if (!paper || room.clientWidth !== placed.current.width || Math.abs(room.scrollLeft - placed.current.left) < 1) return;
      placed.current.left = room.scrollLeft;
      const inner = paper.getBoundingClientRect();
      across.current = (room.getBoundingClientRect().left + room.clientWidth / 2 - inner.left) / inner.width;
    };
    observer.observe(room);
    room.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      room.removeEventListener('scroll', onScroll);
    };
  }, []);

  const remember = () => {
    const room = frame.current?.parentElement;
    const paper = sheet.current;
    if (!room || !paper) return;
    const outer = room.getBoundingClientRect();
    const inner = paper.getBoundingClientRect();
    const mark = markOf();
    const box = mark?.getBoundingClientRect();
    const middle = box ? (box.top + box.bottom) / 2 - outer.top : -1;
    // What the reader is at keeps its height on the screen, and where that is out of view, the top of what they see.
    const at = middle >= 0 && middle <= room.clientHeight ? middle : 0;
    before.current = { y: (outer.top + at - inner.top) / inner.height, at, isMarkSeen: isInView(room, mark), isSamePage: sized.current?.pdf === pdf && sized.current.page === page };
    sized.current = { pdf, page };
  };

  useLayoutEffect(() => {
    const room = frame.current?.parentElement;
    const paper = sheet.current;
    const was = before.current;
    before.current = null;
    if (!size || !room || !paper || !was) return;
    // Made small enough to be seen from side to side, it starts from its middle when it grows again.
    if (!isTooWide(size.width) && zoom !== placed.current.zoom) across.current = MIDDLE;
    placeAcross(room, paper);
    if (was.isSamePage) {
      const inner = paper.getBoundingClientRect();
      room.scrollTop += inner.top + inner.height * was.y - (room.getBoundingClientRect().top + was.at);
    }
    // Another page is read from its top, or its end, unless the reader went to something on it: see `usePageTurning`.
    if (was.isSamePage ? was.isMarkSeen : isWanted.current) bring();
    placed.current = { left: room.scrollLeft, width: room.clientWidth, zoom };
  }, [size]);

  useLayoutEffect(() => {
    isWanted.current = false;
  }, [pdf, page]);

  const goTo = (mark: Mark) => {
    if (!MARKS[mark].some((name) => sheet.current?.querySelector(name))) return;
    last.current = mark;
    isWanted.current = true;
    if (size) bring();
  };
  // It can be further down a long or enlarged page. The most pressing comes last, for when more than one is new.
  useEffect(() => goTo('place'), [currentMoveId, currentDiagramId, asked]);
  useEffect(() => goTo('found'), [foundBoxes]);
  useEffect(() => goTo('checked'), [markedBox]);

  return remember;
}
