"""Shared helpers for the diagram recognizer."""
import os, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.environ.get('RECOG_WORK', os.path.join(HERE, '..', '..', '.cache', 'recognizer'))
os.makedirs(WORK, exist_ok=True)
import boards as B

def clean(board):
    """Drop tiny connected components (halftone stipple of dark squares)."""
    n, lab, st, _ = cv2.connectedComponentsWithStats(board, connectivity=8)
    keep = np.zeros(n, np.uint8); keep[1:] = (st[1:, 4] >= 25)
    return (keep[lab] * 255).astype(np.uint8)

def norm_cells(board, S=32):
    """Per-square background normalisation: subtract the stipple level measured on the cell's edge ring."""
    c = B.cells(board, S, margin=0.06)
    out = np.zeros_like(c)
    ring = np.ones((S, S), bool); ring[3:-3, 3:-3] = False
    for r in range(8):
        for f in range(8):
            x = c[r, f]
            bg = min(float(np.median(x[ring])), 0.6)
            y = np.clip((x - bg) / (1 - bg), 0, 1)
            y[y < 0.12] = 0
            out[r, f] = y
    return out

def to_fen(grid):
    out = []
    for row in grid:
        s, e = '', 0
        for ch in row:
            if ch == '.': e += 1
            else:
                if e: s += str(e); e = 0
                s += ch
        if e: s += str(e)
        out.append(s)
    return '/'.join(out)

def all_boards(first=25, last=388):
    for page in range(first, last + 1):
        try: found = B.detect(B.load(page))
        except KeyError: continue
        for i, (b, info) in enumerate(found):
            yield page, i, b
