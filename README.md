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
- A **review queue** of positions you missed, progress saved in the browser (export/import on the settings page), light/dark themes, works on phones.

Grading is **book move only**: alternatives are explained with the engine but not accepted. In the Lichess practice puzzles, any checkmate on the final move counts.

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
  analysis.json           Stockfish 19 analysis cache
  validation-report.md    result of the last content build
scripts/                  content pipeline (build-content, select-lichess, precompute, get-stockfish)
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

To re-pick the Lichess puzzles (download `lichess_db_puzzle.csv.zst` into `.cache/` first):

```bash
npm run content:lichess && npm run content:build
```

## Copyright and licences

- **Book content.** The book is © 1998 Jeremy Silman. All explanations, captions, hints and quiz texts in this repository are paraphrased, not copied. Diagram positions and the book's move sequences are included so the lessons can be practised. Keep this repository **private** and use it alongside your own copy of the book. The PDF and its scans are never part of the repository.
- **Code**: GPL-3.0-or-later, because it bundles Stockfish (GPL-3.0) and uses chessground and chessops (GPL-3.0). See [LICENSE](LICENSE).
- **Lichess puzzles**: CC0 (public domain), from https://database.lichess.org/.
