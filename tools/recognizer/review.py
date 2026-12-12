"""Render a review sheet of chosen squares: python3 review.py out.png page:index:square ... (or --lowconf)."""
import sys, os, json, numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import boards as B
from common import WORK
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
diag = {(o['pdfPage'], o['index']): o for o in json.load(open(os.path.join(ROOT, 'content-src', 'diagrams.json')))}
out = sys.argv[1]; items = []
if sys.argv[2:] == ['--lowconf']:
    for (p, i), o in diag.items():
        for sq in o['lowConf']: items.append((p, i, sq))
else:
    for a in sys.argv[2:]:
        p, i, sq = a.split(':'); items.append((int(p), int(i), sq))
def piece_at(placement, sq):
    rows = placement.split('/'); r = 8 - int(sq[1]); f = ord(sq[0]) - 97; c = 0
    for ch in rows[r]:
        if ch.isdigit(): c += int(ch)
        else:
            if c == f: return ch
            c += 1
    return '.'
cache = {}; tiles = []
for p, i, sq in items:
    if p not in cache: cache[p] = B.detect(B.load(p))
    b = cache[p][i][0]; H, W = b.shape; cw, ch = W / 8, H / 8
    f = ord(sq[0]) - 97; r = 8 - int(sq[1])
    x0 = max(0, int((f - 0.25) * cw)); x1 = min(W, int((f + 1.25) * cw)); y0 = max(0, int((r - 0.25) * ch)); y1 = min(H, int((r + 1.25) * ch))
    t = cv2.resize(255 - b[y0:y1, x0:x1], (150, 150), interpolation=cv2.INTER_AREA)
    t = cv2.copyMakeBorder(t, 28, 2, 2, 2, cv2.BORDER_CONSTANT, value=255)
    cv2.putText(t, f'{p}:{i} {sq} ={piece_at(diag[(p, i)]["placement"], sq)}', (3, 20), cv2.FONT_HERSHEY_SIMPLEX, 0.55, 0, 1)
    tiles.append(t)
cols = 6
while len(tiles) % cols: tiles.append(np.full_like(tiles[0], 255))
rows = [np.hstack(tiles[k:k + cols]) for k in range(0, len(tiles), cols)]
cv2.imwrite(out, np.vstack(rows)); print(len(items), 'squares ->', out)
