"""Flag pieces whose predicted colour contradicts how filled their interior is."""
import os, json, numpy as np, cv2
from common import norm_cells, all_boards
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
diag = {(o['pdfPage'], o['index']): o for o in json.load(open(os.path.join(ROOT, 'content-src', 'diagrams.json')))}
def grid(pl):
    return [[c for ch in r for c in ('.' * int(ch) if ch.isdigit() else ch)] for r in pl.split('/')]
rows = []
for page, i, b in all_boards():
    n = norm_cells(b, 48)
    g = grid(diag[(page, i)]['placement'])
    for r in range(8):
        for f in range(8):
            pc = g[r][f]
            if pc == '.': continue
            cell = n[r, f]
            # fill: darkness inside the piece silhouette after closing (outline pieces are hollow)
            m = (cell > 0.4).astype(np.uint8)
            sil = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
            filled = cv2.morphologyEx(sil, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
            inner = cv2.erode(filled, np.ones((5, 5), np.uint8))
            fill = float(cell[inner > 0].mean()) if inner.sum() > 10 else 0.0
            rows.append((page, i, 'abcdefgh'[f] + str(8 - r), pc, fill))
fills = np.array([x[4] for x in rows]); isblack = np.array([x[3].islower() for x in rows])
print('white fill pct', np.percentile(fills[~isblack], [50, 90, 98, 99.5, 100]).round(2))
print('black fill pct', np.percentile(fills[isblack], [0, 0.5, 2, 10, 50]).round(2))
thr = (np.median(fills[~isblack]) + np.median(fills[isblack])) / 2
sus = [x for x in rows if (x[3].islower() and x[4] < thr) or (x[3].isupper() and x[4] > thr)]
print('threshold', round(thr, 2), 'suspicious', len(sus))
for x in sorted(sus, key=lambda x: abs(x[4] - thr)): print(x[0], x[1], x[2], x[3], round(x[4], 2))
json.dump([f'{x[0]}:{x[1]}:{x[2]}' for x in sus], open(os.path.join(ROOT, '.cache', 'recognizer', 'suspicious.json'), 'w'))
