# Chess Strategy Trainer

Interactive lessons built on Jeremy Silman's *The Complete Book of Chess Strategy: Grandmaster Techniques from A to Z* (Siles Press, 1998), structured like chess.com lessons: read the idea, then prove you understood it on the board.

- **176 lessons in 4 courses** (Opening, Middlegame, Endgame, Practical Matters), covering every heading of the book, reordered from the book's A–Z into a learning path. Every lesson cites its book pages.
- **300 book diagrams**, each turned into either a **puzzle** (find the book's move; the opponent replies with the book's line) or a **concept check** (a question or "click the square" task that forces you to apply the chapter's idea). Afterwards you can step through the book's line.
- **259 opening lines** from the opening chapters as move drills: you play your side's moves from the book.
- **312 practice puzzles** from the Lichess database (CC0), matched to the lesson's theme (fork, back-rank mate, rook endgame, Greek gift…) and rated about 1500–2200.
- **70 quiz questions** (the book's end-of-part quizzes, with answers), both as a quiz per course and placed inside the lessons they test.
- **Stockfish 19** at two levels:
  - *Pre-computed*: native Stockfish 19 scored **every legal move** in every position where you have to move, so a wrong move is explained instantly (your move's evaluation, the book move's evaluation, and the refutation line) with zero engine wait.
  - *Live*: Stockfish 19 (WASM, lite network) runs in your browser for the analysis board and as a fallback. It uses the multi-threaded build when the page is cross-origin isolated.
- **Imbalance checklist** (Silman's core method): before each middlegame diagram you mark who holds the six imbalances the book names (material, space, pawn structure, minor pieces, development, initiative). You are graded against a reading grounded in the book, with a one-line reason for each and the resulting plan.
- **Play it out vs Stockfish**: after a puzzle, concept, opening line or practice puzzle, continue the position against Stockfish 19 (1500–2500 or full strength) with a concrete goal: convert, hold, defend or keep the balance. Positions with 7 pieces or fewer use the Lichess tablebase for perfect defence, and any move that throws away the result is flagged immediately, with take-back.
- **72 master-game positions**: strategic exercises mined from real over-the-board games between 2400+ players (Lichess broadcast database, CC0): minority attacks, IQP breaks and blockades, knight outposts, open files, doubled rooks, rooks on the 7th, pawn-chain breaks and hanging-pawn breaks. Each is kept only if Stockfish 19 independently picks the master's move as clearly best.
- **Rated practice with difficulty tiers**: lessons get a practice pool split into Core (below 2000), Advanced (2000–2399) and Expert (2400+). Tactical and endgame lessons draw 1,510 extra Lichess puzzles up to 2850; 9 strategic lessons draw 225 rated positions mined from master games (84 Core, 117 Advanced, 24 Expert). Higher tiers unlock as you improve, or all at once in settings.
- **Adaptive difficulty**: a Glicko-2 rating per theme (the system Lichess uses) updates after every attempt. Adaptive mode serves the next puzzle slightly above your level, and the home page lists your weakest themes.
- **Hard strategic positions with measured difficulty**: master-game positions where the master's quiet move (no capture or check) is Stockfish 19's clear choice. Difficulty is measured by *depth-to-find*: the search depth from which Stockfish first finds the move and keeps it. Many continue for 2–3 master moves, each verified, and each gets an estimated rating.
- **Spaced repetition (FSRS)**: opening lines and book or master puzzles join your review deck when you complete them; anything you miss joins too. Each card is rescheduled from how cleanly you solve it (clean = Good, hint = Hard, mistake = Again).
- Progress saved in the browser (export/import on the settings page), light/dark themes, works on phones.

Grading is **book move only** (the master's move for master-game positions): alternatives are explained with the engine but not accepted. In the Lichess practice puzzles, any checkmate on the final move counts.

## Quick start

Requires Node 20+.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. `npm install` also copies the Stockfish 19 WASM engines from the `stockfish` package into `public/engine/` (git-ignored).

Production build (static files in `dist/`):

```bash
npm run build
```

```bash
npm run preview
```

## Deploy (private repo friendly)

The app is a static site. Hosting must send two headers so the multi-threaded engine can use `SharedArrayBuffer`. Without them it falls back to the single-threaded build, which still works.

- **Cloudflare Pages** (free, works with private GitHub repos): connect the repo, build command `npm run build`, output directory `dist`. `public/_headers` sets the headers and long-term caching.
- **Vercel**: import the repo; `vercel.json` sets the headers. Framework preset "Vite", output `dist`.
- **Netlify**: build `npm run build`, publish `dist`; `public/_headers` is honoured.
- GitHub Pages cannot set these headers, and needs a paid plan for private repos.

## Why it is fast

| Choice | Effect |
| --- | --- |
| Preact + Vite, no UI framework | about 36 KB of JS gzipped for the whole app |
| Hash routing, static JSON per lesson | no server; each lesson is one small cached fetch, and the next lesson is prefetched when idle |
| Pre-computed Stockfish 19 analysis of every legal move | wrong-move feedback appears immediately, with no engine start-up and no network call |
| Stockfish 19 *lite* WASM (≈1.7 MB), loaded lazily | the engine downloads only when you open the analysis board or hit an un-analysed position |
| chessground board (Lichess) | the fastest DOM chessboard; piece and board images are inline SVG, so there are no extra requests |
| Immutable caching headers for engine and assets | repeat visits load from cache |

## Project layout

```
src/                      the app (Preact + TypeScript)
  components/             Board (chessground), MoveTrainer (puzzle engine), Steps, Explorer
  pages/                  Home, Course, Lesson, Quiz, Review, About
  lib/                    data loading, progress (localStorage), Stockfish worker wrapper, chess helpers
public/data/              GENERATED lesson data (committed so the site deploys without the pipeline)
public/_headers           COOP/COEP + caching for Cloudflare Pages / Netlify
content-src/              source of truth for the lesson content
  raw/*.json              paraphrased sections, diagrams, quizzes extracted from the book
  diagrams.json           board positions recognised from the scanned diagrams
  diagram-fixes.json      hand-verified square corrections
  line-fixes.json         corrections for book misprints
  curriculum.json         learning-path order + Lichess themes per lesson
  lichess.json            selected Lichess puzzles
  imbalances.json         Silman-imbalance tags for 185 middlegame diagrams (checklist answers)
  masters.json            verified positions from master games (inside lessons)
  practice-lichess.json   tiered Lichess practice puzzles per lesson
  practice-masters.json   rated hard positions from master games (depth-to-find)
  analysis.json           Stockfish 19 analysis cache
  validation-report.md    result of the last content build
scripts/                  content pipeline (build-content, select-lichess, select-practice, mine-masters, mine-hard, precompute, get-stockfish, test-content)
tools/recognizer/         Python/OpenCV scanned-diagram recogniser and review-sheet generator
docs/CONTENT_PIPELINE.md  how the content was produced and verified
```

## Rebuilding the content

You only need this if you change `content-src/`. See [docs/CONTENT_PIPELINE.md](docs/CONTENT_PIPELINE.md) for the full process.

```bash
npm run content:build
```

To refresh the engine analysis (downloads native Stockfish 19, then analyses only new positions):

```bash
npm run stockfish:native && npm run content:analyze && npm run content:build
```

To mine master-game positions (download any months of `lichess_db_broadcast_YYYY-MM.pgn.zst` from https://database.lichess.org/#broadcasts into `.cache/broadcast/` first; then analyse the new positions):

```bash
npm run content:masters && npm run content:build && npm run content:analyze && npm run content:build
```

To rebuild the rated practice pools (Lichess tiers, then hard master positions; then analyse them):

```bash
npm run content:practice && npm run content:hard && npm run content:build && npm run content:analyze && npm run content:build
```

To re-pick the Lichess puzzles (download `lichess_db_puzzle.csv.zst` into `.cache/` first):

```bash
npm run content:lichess && npm run content:build
```

## Copyright and licences

- **Book content.** The book is © 1998 Jeremy Silman. All explanations, captions, hints and quiz texts in this repository are paraphrased, not copied. Diagram positions and the book's move sequences are included so the lessons can be practised. Keep this repository **private** and use it alongside your own copy of the book. The PDF and its scans are never part of the repository.
- **Code**: GPL-3.0-or-later, because it bundles Stockfish (GPL-3.0) and uses chessground and chessops (GPL-3.0). See [LICENSE](LICENSE).
- **Lichess puzzles and broadcast games**: CC0 (public domain), from https://database.lichess.org/.
- **Tablebase**: endgame positions with 7 pieces or fewer are sent (position only) to the public Lichess tablebase API during play-out.
