import { useLayoutEffect, useRef, type WheelEvent } from 'react';

/** A longer silence than this, and the next turn of the wheel is a new one. A trackpad sends on for a while by itself. */
const PAUSE_MS = 160;
/** Less than one notch of a mouse wheel, and more than a finger resting on a trackpad. */
const PUSH = 40;
const LINE_HEIGHT = 16;

/**
 * Turns the page when the reader scrolls on at its end, as they would down a long document. The push that
 * brought them to the end does not count, so that nobody is thrown off a page they are still reading.
 */
export function usePageTurning(page: number, pageCount: number, isOn: boolean, setPage: (page: number) => void) {
  const room = useRef<HTMLElement>(null);
  const push = useRef({ at: 0, amount: 0, canTurn: false });
  const isBack = useRef(false);

  // A page starts at its top, and one gone back to at its end. What the reader came for then comes into view: see `useKeptView`.
  useLayoutEffect(() => {
    if (room.current) room.current.scrollTop = isBack.current ? room.current.scrollHeight : 0;
    isBack.current = false;
  }, [page]);

  const onWheel = (event: WheelEvent<HTMLElement>) => {
    // With Ctrl it makes the whole window larger, and sideways it moves an enlarged page.
    if (!isOn || event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
    const isForward = event.deltaY > 0;
    const isAtEnd = isForward ? scrollTop + clientHeight >= scrollHeight - 2 : scrollTop <= 1;
    const now = push.current;
    if (event.timeStamp - now.at > PAUSE_MS) {
      now.amount = 0;
      now.canTurn = isAtEnd;
    }
    now.at = event.timeStamp;
    if (!isAtEnd) now.canTurn = false;
    if (!now.canTurn) return;
    now.amount += event.deltaMode === 1 ? event.deltaY * LINE_HEIGHT : event.deltaY;
    if (Math.abs(now.amount) < PUSH) return;
    now.canTurn = false;
    const next = page + (isForward ? 1 : -1);
    if (next < 0 || next >= pageCount) return;
    isBack.current = !isForward;
    setPage(next);
  };

  return { room, onWheel };
}
