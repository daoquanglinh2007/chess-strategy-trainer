# How the content was produced and verified

The source PDF is a scan with no text layer, so every lesson had to be read from page images. The pipeline is built so that **every position and every move line is checked by at least two independent methods** before it reaches the app.

## 1. Text, moves and questions → `content-src/raw/*.json`

The book was split into 14 page ranges, aligned to section boundaries. Each range was read page by page, following [`tools/EXTRACTION_GUIDE.md`](../tools/EXTRACTION_GUIDE.md), into structured JSON:

- each heading → a section with a paraphrased summary and **every** rule, checklist item and tip as key points;
- each numbered diagram → its caption, side to move, the book's main line (exact SAN), side lines, refuted moves, an explanation, a hint, and a concept-check question (multiple choice or click-a-square) for illustrative diagrams;
- each opening chapter → every move sequence printed from move 1;
- the four quiz sections and the answer key → true/false and multiple-choice questions.

All prose is written in our own words. Moves, positions, player names and opening names are copied exactly.

## 2. Board positions → `content-src/diagrams.json`

`tools/recognizer/` (Python + OpenCV) reads the 400-dpi page scans:

1. `boards.py` finds each diagram frame, corrects page skew, and cuts the board into 64 squares. It found all 302 diagrams.
2. `cluster.py` runs k-means on all 19,328 squares. The 90 clusters were labelled by eye (`classify_labels.py`).
3. `classify.py` classifies every square in three stages:
   - **empty or occupied**, from ink in the square's centre after removing the dark-square stipple;
   - **piece type**, by k-NN over the labelled squares;
   - **colour**, from how filled the piece's body is (filled = black, outline = white). This separates the colours perfectly for every piece type.
4. `classify_clean.py` is an independent second classifier. Squares where the two disagree, and all low-confidence squares, were reviewed by eye (`review.py`). The confirmed corrections are in `content-src/diagram-fixes.json`.

## 3. Cross-checks → `npm run content:build`

`scripts/build-content.ts` builds the app data and refuses anything inconsistent (`content-src/validation-report.md`):

- every position must be legal (chessops);
- the king squares must match the reading from step 1;
- every printed book line (415 of them) must replay legally from the recognised position. A failure means either the position or the line is wrong;
- where the book gives the moves leading to a diagram, those moves must reproduce the board. If the printed diagram contradicts both those moves and the following book line, the move-verified position is used, and the difference is logged;
- book misprints that make a line unplayable are corrected in `content-src/line-fixes.json`, with a note shown to the student.

Final state: 300/300 diagrams resolved, 415/415 lines legal.

## 4. Visual verification

`tools/recognizer/sheets.py` renders every final position next to its scan. All 300 were compared square by square. The result was one real misread (a rook read as a pawn in #217, now fixed), plus the two deliberate move-verified positions (#41, #53), where the printed diagram contradicts the book's own moves.

## 5. Lichess practice → `content-src/lichess.json`

`scripts/select-lichess.ts` streams the 6.2-million-puzzle Lichess database. For each lesson it keeps puzzles that:

- have the lesson's theme (from `curriculum.json`) or match a move-pattern filter (e.g. a bishop sacrifice on h7 with check for the Greek gift);
- are rated 1500–2200 with rating deviation ≤ 90, popularity ≥ 85 and ≥ 1000 plays.

It picks 8 per lesson, spread from easiest to hardest.

## 6. Engine analysis → `content-src/analysis.json`

`scripts/precompute.ts` runs a pool of native Stockfish 19 processes over every position where the student is to move: book puzzles, concept positions, opening drills and Lichess puzzles, about 1,900 unique positions. For each it scores **every legal move** (MultiPV = number of legal moves) and records its principal variation:

- depth 14 for book positions, depth 12 for Lichess positions;
- at most 8 s per position.

The cache is keyed by position, so re-runs only analyse new positions.

## 7. Imbalance tags → `content-src/imbalances.json`

For each of the 185 middlegame diagrams, the six imbalances the book names were tagged as White, Black, or equal. Each tag
was grounded in the position and in what the book says about it, following
[`tools/IMBALANCE_GUIDE.md`](../tools/IMBALANCE_GUIDE.md). Borderline cases were tagged "equal", because students are graded
against them.

- Material is always recomputed from the board by the build.
- Tags marked low-confidence (6 of 185) are not used, so those diagrams skip the checklist.

## 8. Master-game positions → `content-src/masters.json`

`scripts/mine-masters.ts` streams the Lichess broadcast database (real over-the-board events, CC0).

- **Games used**: both players rated 2400+ and holding a FIDE id, which excludes engine events. Rapid, blitz and 960 events
  are skipped.
- **Detectors**: nine theme detectors run on every master move from move 12 to move 60. They cover the minority attack,
  IQP break, IQP blockade, knight outpost, open file, doubled rooks, rook to the 7th in endgames, pawn-chain base attack,
  and hanging-pawn break.
- **Verification**: native Stockfish 19 (depth 18, MultiPV 2) must choose the master's move, at least 0.40 pawns ahead of
  the second-best move, in a position that is not yet decided (between −0.6 and +3.0).
- **Selection**: at most 8 positions per theme, one per game. The positions then go through the normal precompute, so
  every wrong move is explained.

## 9. Tiered practice pools → `content-src/practice-lichess.json`

`scripts/select-practice.ts` builds a pool for each lesson that lists Lichess themes. It reservoir-samples the whole
database separately for each tier:

| Tier | Rating | Puzzles per lesson | Minimum plays |
| --- | --- | --- | --- |
| Core | 1500–1999 | 12 | 1,000 |
| Advanced | 2000–2399 | 14 | 500 |
| Expert | 2400–2850 | 14 | 300 |

All tiers also require rating deviation ≤ 100 and popularity ≥ 80. Within a tier, picks are spread evenly by rating,
and puzzles already used inside a lesson are excluded. Mating-pattern themes have few high-rated puzzles, so some
Expert tiers are small or empty.

## 10. Hard strategic positions → `content-src/practice-masters.json`

`scripts/mine-hard.ts` reuses the master-game detectors (`scripts/lib/master-detect.ts`), but keeps only quiet moves
(no capture, no check). Positions already used in lessons are excluded.

**Measuring difficulty.** For each candidate, native Stockfish 19 runs to depth 20 (MultiPV 2) and records its best move
at every depth.
- *Depth-to-find* is the shallowest depth from which the best move equals the master's move and stays so through depth 20.
- The position is kept if the master's move is the final best, at least 0.40 ahead of the second-best move, and the
  position is not yet decided.

**Multi-move lines.** After the game's reply, if the master's next move is again Stockfish's clear choice (depth 18,
gap ≥ 0.40), the line is extended, up to 3 master moves.

**Estimated rating.** Each position's rating is computed as

    1450 + 55 × depth-to-find + 100 (quiet) + 160 × extra master moves
    − 150 if the best move is over 3 pawns ahead (−60 if over 1.5)

clamped to 1500–2800 and shown as "est." in the app.

**Selection.** Easy positions are plentiful, so each theme takes at most 10 Core positions and up to 20 Advanced/Expert
ones, at most one per game per theme.
- A cheap depth-10 pre-check skips moves already found by depth 4 once a theme's Core quota is full.
- Candidates are processed round-robin across themes.
- The shipped set merges two passes over 12 months of games: 225 positions (84 Core, 117 Advanced, 24 Expert). Deep
  quiet moves are rare even at master level, so Expert stays small, and the minority attack (8) and hanging pawns (12)
  are limited by how often those structures occur.

**Rating updates in the app.** Each attempt updates a Glicko-2 rating for that lesson's theme (`src/lib/glicko.ts`).
- The puzzle acts as the opponent: its rating, with RD 80 for Lichess puzzles or 150 for estimated ones.
- Score: a first-try solve counts 1, a solve after a text hint 0.5, a mistake or a revealed move 0.
- Adaptive mode serves the closest unseen puzzle to rating + 50, which means roughly a 43% expected solve rate.
