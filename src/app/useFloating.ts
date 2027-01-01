import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { keepInside, type Offset } from '../core/floatingWindow';
import { readSetting, removeSetting, writeSetting } from './I18nContext';

const USUAL_PLACE: Offset = { x: 0, y: 0 };

function readPlace(key: string): Offset {
  try {
    const stored = JSON.parse(readSetting(key) ?? 'null') as Partial<Offset> | null;
    return typeof stored?.x === 'number' && typeof stored.y === 'number' ? { x: stored.x, y: stored.y } : USUAL_PLACE;
  } catch {
    return USUAL_PLACE;
  }
}

/**
 * A window that lies over the book, which the reader drags by its head to where it is not in the way. Its
 * place is remembered under `key`. The room for it is the whole reader, so it can also be taken off the page.
 */
export function useFloating<T extends HTMLElement>(key: string) {
  const box = useRef<T>(null);
  const [place, setPlace] = useState(() => readPlace(key));
  const placeNow = useRef(place);
  placeNow.current = place;
  const drag = useRef<{ pointerX: number; pointerY: number; from: Offset } | null>(null);
  const [restX, setRestX] = useState(place.x);
  useEffect(() => {
    if (!drag.current) setRestX(place.x);
  }, [place.x]);

  const fit = useCallback((wanted: Offset): Offset => {
    const room = box.current?.closest('.reader');
    return box.current && room ? keepInside(wanted, placeNow.current, box.current.getBoundingClientRect(), room.getBoundingClientRect()) : wanted;
  }, []);

  const refit = useCallback(() => {
    const now = placeNow.current;
    const fitted = fit(now);
    if (fitted.x !== now.x || fitted.y !== now.y) setPlace(fitted);
  }, [fit]);

  // Another column opening or a smaller window can leave it out of reach, as can a place saved on a larger screen.
  useLayoutEffect(refit);
  useEffect(() => {
    window.addEventListener('resize', refit);
    return () => window.removeEventListener('resize', refit);
  }, [refit]);

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerX: event.clientX, pointerY: event.clientY, from: placeNow.current };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const started = drag.current;
    if (started) setPlace(fit({ x: started.from.x + event.clientX - started.pointerX, y: started.from.y + event.clientY - started.pointerY }));
  };

  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    writeSetting(key, JSON.stringify(placeNow.current));
    setRestX(placeNow.current.x);
  };

  const onDoubleClick = (event: MouseEvent<HTMLElement>) => {
    if ((event.target as Element).closest('button')) return;
    setPlace(fit(USUAL_PLACE));
    removeSetting(key);
  };

  return {
    box,
    /** How far to the right of its usual place it rests, and not at every step of a drag. */
    restX,
    style: { transform: `translate(${place.x}px, ${place.y}px)` },
    /** For the part it is dragged by. A double click puts it back. */
    head: { onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag, onDoubleClick },
  };
}
