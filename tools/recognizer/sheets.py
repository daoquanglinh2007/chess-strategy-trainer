"""Review sheets: scanned diagram next to a letter rendering of the final FEN (from content-src/diagram-index.json)."""
import os, sys, json, numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import boards as B
from common import WORK
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
idx = json.load(open(os.path.join(ROOT, 'content-src', 'diagram-index.json')))
OUT = os.path.join(WORK, 'sheets'); os.makedirs(OUT, exist_ok=True)
S = 360; C = S // 8
def render(fen):
    img = np.full((S, S, 3), 255, np.uint8)
    rows = fen.split(' ')[0].split('/')
    for r in range(8):
        f = 0
        for ch in rows[r]:
            if ch.isdigit():
                for _ in range(int(ch)):
                    if (r + f) % 2: img[r*C:(r+1)*C, f*C:(f+1)*C] = (205, 205, 205)
                    f += 1
                continue
            x0, y0 = f * C, r * C
            if (r + f) % 2: img[y0:y0+C, x0:x0+C] = (205, 205, 205)
            white = ch.isupper()
            cv2.circle(img, (x0 + C//2, y0 + C//2), C//2 - 4, (255, 255, 255) if white else (0, 0, 0), -1)
            cv2.circle(img, (x0 + C//2, y0 + C//2), C//2 - 4, (0, 0, 0), 2)
            cv2.putText(img, ch.upper(), (x0 + C//2 - 9, y0 + C//2 + 9), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0) if white else (255, 255, 255), 2)
            f += 1
    for k in range(9):
        cv2.line(img, (k*C, 0), (k*C, S), (150, 150, 150), 1); cv2.line(img, (0, k*C), (S, k*C), (150, 150, 150), 1)
    for k in range(8):
        cv2.putText(img, 'abcdefgh'[k], (k*C + 18, S - 3), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 0, 255), 1)
        cv2.putText(img, str(8 - k), (2, k*C + 14), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 0, 255), 1)
    return img
cache = {}; rows = []; names = []
for d in idx:
    p, i = d['pdfPage'], d['index']
    if p not in cache: cache[p] = B.detect(B.load(p))
    scan = cv2.cvtColor(cv2.resize(255 - cache[p][i][0], (S, S), interpolation=cv2.INTER_AREA), cv2.COLOR_GRAY2BGR)
    head = np.full((30, 2 * S + 20, 3), 255, np.uint8)
    cv2.putText(head, f"#{d['num']}  (pdf p.{p})   left: scan   right: our position, {'White' if d['fen'].split()[1]=='w' else 'Black'} to move", (5, 21), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 0), 1)
    row = np.vstack([head, np.hstack([scan, np.full((S, 20, 3), 255, np.uint8), render(d['fen'])])])
    rows.append(row); names.append(d['num'])
k = 0; files = []
for s in range(0, len(rows), 3):
    chunk = rows[s:s+3]
    fn = os.path.join(OUT, f'sheet_{k:03d}_{names[s]}-{names[min(s+2, len(rows)-1)]}.png')
    cv2.imwrite(fn, np.vstack(chunk + [np.full((10, 2*S+20, 3), 255, np.uint8)]))
    files.append(fn); k += 1
print(len(rows), 'diagrams on', len(files), 'sheets in', OUT)
