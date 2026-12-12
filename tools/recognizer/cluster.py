"""Step 1: k-means over all squares (stipple-cleaned) to bootstrap labels. Writes montages to label by eye."""
import json, numpy as np, cv2, os
from common import WORK, clean, all_boards
import boards as B
feats, meta, disp = [], [], []
for page, i, b in all_boards():
    cb = clean(b)
    c32 = B.cells(cb, 32); c48 = B.cells(cb, 48)
    for r in range(8):
        for c in range(8):
            feats.append(c32[r, c].ravel()); meta.append((page, i, r, c)); disp.append((c48[r, c] * 255).astype(np.uint8))
F = np.array(feats, np.float32)
K = 90
cv2.setRNGSeed(7)
_, lab, _ = cv2.kmeans(F, K, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 50, 0.1), 3, cv2.KMEANS_PP_CENTERS)
lab = lab.ravel()
np.save(os.path.join(WORK, 'cells_lab.npy'), lab); json.dump(meta, open(os.path.join(WORK, 'cells_meta.json'), 'w'))
rng = np.random.default_rng(0); D = np.array(disp); rows = []
for k in range(K):
    idx = np.where(lab == k)[0]
    pick = rng.choice(idx, size=min(14, len(idx)), replace=False)
    tiles = [255 - D[j] for j in pick] + [np.full((48, 48), 255, np.uint8)] * (14 - len(pick))
    row = np.hstack([np.pad(t, 1, constant_values=128) for t in tiles])
    label = np.full((50, 90), 255, np.uint8)
    cv2.putText(label, f'{k}:{len(idx)}', (2, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.6, 0, 1)
    rows.append(np.hstack([label, row]))
for part in range(3):
    cv2.imwrite(os.path.join(WORK, f'clusters_{part}.png'), np.vstack(rows[part * 30:(part + 1) * 30]))
print('cells', len(F))
