"""Detect chess diagram boards on scanned pages (deskewed) and cut them into 64 cells."""
import os, re, sys
import numpy as np
import cv2

PAGES = os.environ.get('RECOG_PAGES', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '.cache', 'recognizer', 'pages'))
_files = {}
for f in os.listdir(PAGES):
    m = re.match(r'p-(\d+)-(\d+)\.png', f)
    if m: _files[int(m.group(1))] = os.path.join(PAGES, f)

def load(pdf_page):
    g = cv2.imread(_files[pdf_page], cv2.IMREAD_GRAYSCALE)
    return (g < 128).astype(np.uint8) * 255   # dark = 255

def detect(bw):
    """Return list of (warped_inner_board uint8 dark=255, info) sorted top->bottom."""
    h = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (200, 1)))
    v = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, 200)))
    lines = cv2.dilate(cv2.bitwise_or(h, v), np.ones((5, 5), np.uint8))
    cnts, _ = cv2.findContours(lines, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    for c in cnts:
        (cx, cy), (w, hh), ang = cv2.minAreaRect(c)
        if w < 700 or hh < 700 or abs(w - hh) > 0.08 * max(w, hh):
            continue
        box = cv2.boxPoints(((cx, cy), (w, hh), ang))
        # order corners tl, tr, br, bl
        s = box.sum(1); d = np.diff(box, axis=1).ravel()
        tl, br = box[s.argmin()], box[s.argmax()]
        tr, bl = box[d.argmin()], box[d.argmax()]
        S = int(round((w + hh) / 2))
        M = cv2.getPerspectiveTransform(np.float32([tl, tr, br, bl]), np.float32([[0, 0], [S, 0], [S, S], [0, S]]))
        warped = cv2.warpPerspective(bw, M, (S, S), flags=cv2.INTER_NEAREST)
        inner = refine(warped)
        out.append((inner, {'cy': cy, 'cx': cx, 'size': S, 'angle': ang}))
    out.sort(key=lambda t: t[1]['cy'])
    return out

def trims(w):
    f = (w > 0).astype(np.float32)
    def inward(prof):
        i = 0
        # skip any white margin first, then the thick dark frame
        while i < 30 and prof[i] < 0.6: i += 1
        while i < len(prof) and prof[i] > 0.6: i += 1
        return i
    rows = f.mean(1); cols = f.mean(0)
    return [inward(rows), inward(rows[::-1]), inward(cols), inward(cols[::-1])]

def refine(w):
    t, b, l, r = trims(w)
    # a broken or smudged frame edge makes one trim too large or too small: snap outliers to the median
    med = float(np.median([t, b, l, r]))
    t, b, l, r = [int(round(med)) if abs(v - med) > 5 else v for v in (t, b, l, r)]
    return w[t:w.shape[0] - b, l:w.shape[1] - r]

def cells(inner, size=32, margin=0.07):
    H, W = inner.shape
    cw, ch = W / 8, H / 8
    out = np.zeros((8, 8, size, size), dtype=np.float32)
    for r in range(8):
        for c in range(8):
            x0 = int(round(c * cw + cw * margin)); x1 = int(round((c + 1) * cw - cw * margin))
            y0 = int(round(r * ch + ch * margin)); y1 = int(round((r + 1) * ch - ch * margin))
            out[r, c] = cv2.resize(inner[y0:y1, x0:x1].astype(np.float32) / 255.0, (size, size), interpolation=cv2.INTER_AREA)
    return out

if __name__ == '__main__':
    for p in map(int, sys.argv[1:]):
        bs = detect(load(p))
        print(p, [(b.shape, round(i['angle'], 2), int(i['cy'])) for b, i in bs])
