import { useEffect, useRef } from 'preact/hooks';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';

export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  turnColor?: 'white' | 'black';
  movable?: 'white' | 'black' | 'both' | null;   // null = no moving
  dests?: Map<Key, Key[]>;
  lastMove?: Key[];
  check?: 'white' | 'black' | false;
  shapes?: DrawShape[];
  highlight?: Record<string, string>;            // square -> css class
  onMove?: (orig: Key, dest: Key) => void;
  onSquare?: (key: Key) => void;                 // click-a-square questions
}

export function Board(p: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const handlers = useRef(p);
  handlers.current = p;

  const config = (): Config => ({
    fen: p.fen.split(' ')[0],
    orientation: p.orientation,
    turnColor: p.turnColor,
    lastMove: p.lastMove,
    check: p.check || false,
    coordinates: true,
    animation: { enabled: true, duration: 180 },
    highlight: { lastMove: true, check: true, custom: new Map(Object.entries(p.highlight ?? {})) as Map<Key, string> },
    movable: {
      free: false,
      color: p.movable ?? undefined,
      dests: p.movable ? p.dests : new Map(),
      showDests: true,
      events: { after: (o, d) => handlers.current.onMove?.(o, d) },
    },
    premovable: { enabled: false },
    draggable: { enabled: !!p.movable, showGhost: true },
    selectable: { enabled: true },
    events: { select: (k) => handlers.current.onSquare?.(k) },
    drawable: { enabled: true, visible: true, autoShapes: p.shapes ?? [] },
  });

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, config());
    const ro = new ResizeObserver(() => api.current?.redrawAll());
    ro.observe(el.current);
    // chessground caches the board's screen position; content above the board can move it without a
    // resize, so refresh the cache right before every pointer interaction (capture phase runs first).
    const fresh = () => api.current?.state.dom.bounds.clear();
    const node = el.current;
    node.addEventListener('mousedown', fresh, true);
    node.addEventListener('touchstart', fresh, { capture: true, passive: true });
    return () => {
      ro.disconnect();
      node.removeEventListener('mousedown', fresh, true);
      node.removeEventListener('touchstart', fresh, true);
      api.current?.destroy(); api.current = null;
    };
  }, []);

  useEffect(() => {
    api.current?.set(config());
  });

  return (
    <div class="board-outer">
      <div class="board-wrap brown cburnett" ref={el} />
    </div>
  );
}
