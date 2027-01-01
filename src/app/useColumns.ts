import { useCallback, useEffect, useRef, useState } from 'react';
import { columnsFrom, columnWidths, edgeAt, moveEdge, type Columns, type Edge, type Shown } from '../core/columns';
import { readSetting, removeSetting, writeSetting } from './I18nContext';

const COLUMNS = 'chess-coach.columns';

function readColumns(): Columns {
  try {
    return columnsFrom(JSON.parse(readSetting(COLUMNS) ?? 'null'));
  } catch {
    return columnsFrom(null);
  }
}

const measureRoom = () => ({ width: window.innerWidth, height: window.innerHeight });

/** How the room is shared between the page, the board and the notebook, as the reader left it. */
export function useColumns(shown: Shown) {
  const [room, setRoom] = useState(measureRoom);
  const [wanted, setWanted] = useState(readColumns);
  const latest = useRef(wanted);
  latest.current = wanted;

  useEffect(() => {
    const measure = () => setRoom(measureRoom());
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const reset = useCallback(() => {
    setWanted(columnsFrom(null));
    removeSetting(COLUMNS);
  }, []);

  return {
    room: room.width,
    widths: columnWidths(room, wanted, shown),
    edgeAt: (edge: Edge) => edgeAt(edge, room, wanted, shown),
    // Kept at hand at once, as what is remembered right after a move must be where it ended.
    move: (edge: Edge, x: number) => {
      latest.current = moveEdge(edge, x, room, latest.current, shown);
      setWanted(latest.current);
    },
    keep: () => writeSetting(COLUMNS, JSON.stringify(latest.current)),
    reset,
  };
}
