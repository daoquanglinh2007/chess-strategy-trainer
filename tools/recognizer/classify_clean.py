"""Independent second opinion: k-NN on stipple-cleaned (component-filtered) features, type+colour by k-NN.
Writes .cache/recognizer/diagrams-clean.json for comparison with content-src/diagrams.json."""
import os, json, numpy as np, cv2
from common import WORK, clean, to_fen, all_boards
from classify_labels import CL
import boards as B
PIECES = '.xPNBRQKpnbrqk'
meta = json.load(open(os.path.join(WORK, 'cells_meta.json'))); lab0 = np.load(os.path.join(WORK, 'cells_lab.npy'))
seen, feats = [], []
for page, i, b in all_boards():
    feats.append(B.cells(clean(b), 32).reshape(64, -1)); seen.append((page, i))
F = np.concatenate(feats).astype(np.float32)
y0 = np.array([CL.get(int(k)) for k in lab0], dtype=object)
dark = np.array([(m[2] + m[3]) % 2 for m in meta])
rng = np.random.default_rng(2); tr = []
for lab in set(v for v in y0 if v is not None):
    for sc in (0, 1):
        idx = np.where((y0 == lab) & (dark == sc))[0]
        if not len(idx): continue
        mu = np.median(F[idx], 0); dd = ((F[idx] - mu) ** 2).sum(1)
        keep = idx[dd <= np.percentile(dd, 92)] if len(idx) > 20 else idx
        if len(keep) > 250: keep = rng.choice(keep, 250, replace=False)
        tr.extend(keep.tolist())
tr = np.array(tr)
knn = cv2.ml.KNearest_create()
knn.train(F[tr], cv2.ml.ROW_SAMPLE, np.array([PIECES.index(v) for v in y0[tr]], np.float32))
_, res, _, _ = knn.findNearest(F, 5)
pred = np.array([PIECES[int(r)] for r in res.ravel()])
out = []
for bi, (page, i) in enumerate(seen):
    g = pred[bi * 64:(bi + 1) * 64].reshape(8, 8)
    out.append({'pdfPage': page, 'index': i, 'placement': to_fen([['.' if v == 'x' else v for v in row] for row in g.tolist()])})
json.dump(out, open(os.path.join(WORK, 'diagrams-clean.json'), 'w'))
print('done', len(out))
