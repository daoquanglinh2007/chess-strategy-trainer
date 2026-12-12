"""Step 2: classify every square of every diagram with k-NN on background-normalised features.

Training labels come from the k-means clusters of cluster.py, labelled by eye (CL below; clusters
17, 29, 61, 62 mix black/white queens or kings and 80 is stipple noise, so they are left to k-NN).
Output: content-src/diagrams.json  [{pdfPage, index, placement, marks, lowConf}]
"""
import os, json, numpy as np, cv2
from common import WORK, norm_cells, to_fen, all_boards
import boards as B

def all_boards_index(first=25, last=388):
    for page in range(first, last + 1):
        try: n = len(B.detect(B.load(page)))
        except KeyError: continue
        for i in range(n): yield page, i, None

from classify_labels import CL
PIECES = '.xPNBRQKpnbrqk'

meta = json.load(open(os.path.join(WORK, 'cells_meta.json'))); lab0 = np.load(os.path.join(WORK, 'cells_lab.npy'))
seen = [(page, i) for page, i, _ in all_boards_index()]
F = np.load(os.path.join(WORK, 'normfeat.npy')) if os.path.exists(os.path.join(WORK, 'normfeat.npy')) else None
if F is None or len(F) != 64 * len(seen):
    F = np.concatenate([norm_cells(b).reshape(64, -1) for _, _, b in all_boards()]).astype(np.float32)
    np.save(os.path.join(WORK, 'normfeat.npy'), F)
assert len(F) == len(meta)
dark = np.array([(m[2] + m[3]) % 2 for m in meta])
y0 = np.array([CL.get(int(k)) for k in lab0], dtype=object)
rng = np.random.default_rng(1)
tr = []
for lab in set(v for v in y0 if v is not None and v != '.'):
    for sc in (0, 1):
        idx = np.where((y0 == lab) & (dark == sc))[0]
        if not len(idx): continue
        mu = np.median(F[idx], 0); dd = ((F[idx] - mu) ** 2).sum(1)
        keep = idx[dd <= np.percentile(dd, 92)] if len(idx) > 20 else idx
        cap = 300 if lab == '.' else 1500
        if len(keep) > cap: keep = rng.choice(keep, cap, replace=False)
        tr.extend(keep.tolist())
tr = np.array(tr)
# Empty squares normalise to ~0, so they would crowd out faint white pieces in k-NN.
# Decide "empty" by ink alone; run k-NN only over piece and mark classes.
# ink measured in the cell centre, so frame lines bleeding into edge squares do not count
ink = F.reshape(-1, 32, 32)[:, 4:30, 5:27].mean((1, 2))
EMPTY_INK = 0.12
knn = cv2.ml.KNearest_create()
knn.train(F[tr], cv2.ml.ROW_SAMPLE, np.array([PIECES.index(v) for v in y0[tr]], np.float32))
_, _, neigh, dist = knn.findNearest(F, 7)
neigh = neigh.astype(int)
# Stage 1: piece TYPE by k-NN (colour-merged votes). Stage 2: COLOUR from ink in the piece body,
# which separates filled (black) from outlined (white) glyphs for every piece type.
BODY_THR = {'K': 0.59, 'Q': 0.72, 'R': 0.65, 'B': 0.69, 'N': 0.57, 'P': 0.55}
body = F.reshape(-1, 32, 32)[:, 13:27, 10:22].mean((1, 2))
pred, conf = [], []
for j in range(len(F)):
    if ink[j] < EMPTY_INK:
        pred.append('.'); conf.append(1.0); continue
    w = {}
    for t, d in zip(neigh[j], dist[j]):
        lab = PIECES[t]; typ = lab.upper() if lab not in '.x' else lab
        w[typ] = w.get(typ, 0) + 1 / (1e-3 + d)
    typ = max(w, key=w.get); conf.append(w[typ] / sum(w.values()))
    if typ in BODY_THR: pred.append(typ if body[j] < BODY_THR[typ] else typ.lower())
    else: pred.append(typ)
pred = np.array(pred); conf = np.array(conf)
out = []
for bi, (page, i) in enumerate(seen):
    sl = slice(bi * 64, bi * 64 + 64)
    g = pred[sl].reshape(8, 8)
    marks = [f'{"abcdefgh"[k % 8]}{8 - k // 8}' for k in range(64) if g.ravel()[k] == 'x']
    grid = [['.' if v == 'x' else v for v in row] for row in g.tolist()]
    out.append({'pdfPage': page, 'index': i, 'placement': to_fen(grid), 'marks': marks,
                'lowConf': [f'{"abcdefgh"[k % 8]}{8 - k // 8}' for k in np.where(conf[sl] < 0.75)[0]]})
dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'content-src', 'diagrams.json')
json.dump(out, open(dst, 'w'), indent=0)
print('boards', len(out), 'training cells', len(tr), 'low-confidence squares', int((conf < 0.75).sum()))
for o in out:
    if o['placement'].count('K') != 1 or o['placement'].count('k') != 1: print('king count?', o['pdfPage'], o['index'], o['placement'])
for o in out:
    if o['lowConf']: print('low conf', o['pdfPage'], o['index'], o['lowConf'])
