import os, json, numpy as np
from common import WORK, norm_cells, all_boards
from classify_labels import CL
feats = []
for page, i, b in all_boards():
    feats.append(norm_cells(b).reshape(64, -1))
F = np.concatenate(feats).astype(np.float32); np.save(os.path.join(WORK, 'normfeat.npy'), F)
lab0 = np.load(os.path.join(WORK, 'cells_lab.npy'))
ink = F.mean(1)
# central body region ink (rows 40-85%, cols 30-70%) of 32x32
G = F.reshape(-1, 32, 32); body = G[:, 13:27, 10:22].mean((1, 2))
for p in 'KQRBNP':
    w = [k for k, v in CL.items() if v == p]; b = [k for k, v in CL.items() if v == p.lower()]
    iw = np.isin(lab0, w); ib = np.isin(lab0, b)
    print(p, 'white ink', np.percentile(ink[iw], [1, 50, 99]).round(3), 'black ink', np.percentile(ink[ib], [1, 50, 99]).round(3),
          '| body w', np.percentile(body[iw], [1, 50, 99]).round(2), 'b', np.percentile(body[ib], [1, 50, 99]).round(2))
