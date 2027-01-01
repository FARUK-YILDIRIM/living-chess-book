import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

const KEY_STEP = 16;

interface ColumnEdgeProps {
  label: string;
  /** Where it is, from the left of the reader, and where it may go. */
  at: number;
  room: number;
  onMove: (x: number) => void;
  /** The move is over, and can be remembered. */
  onEnd: () => void;
  onReset: () => void;
}

/** The line between two columns, which the reader drags to share the room out. A double click puts it back. */
export function ColumnEdge({ label, at, room, onMove, onEnd, onReset }: ColumnEdgeProps) {
  const drag = useRef<number | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = event.clientX - at;
  };

  const end = () => {
    if (drag.current === null) return;
    drag.current = null;
    onEnd();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = event.key === 'ArrowLeft' ? -KEY_STEP : event.key === 'ArrowRight' ? KEY_STEP : 0;
    if (!by && event.key !== 'Enter') return;
    // The arrows move the edge while it is chosen, and not the pieces.
    event.preventDefault();
    event.stopPropagation();
    if (by) {
      onMove(at + by);
      onEnd();
    } else onReset();
  };

  return (
    <div
      className="column-edge"
      style={{ left: at }}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      title={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round((at / Math.max(room, 1)) * 100)}
      onPointerDown={onPointerDown}
      // Dragging selects no words, and leaves the arrow keys to the pieces. The edge has them once it is reached by Tab.
      onMouseDown={(event) => event.preventDefault()}
      onPointerMove={(event) => {
        if (drag.current !== null) onMove(event.clientX - drag.current);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}
