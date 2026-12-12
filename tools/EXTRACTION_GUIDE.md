# Extraction guide — Silman, *The Complete Book of Chess Strategy* (1998)

You are turning a page range of a **scanned** chess book (images only, no text layer) into structured
JSON that a chess-teaching web app will use. Accuracy of chess moves matters more than anything else.

## Source

- PDF: `/media/dql2007/Data/Complete Book of Chess Strategy Grandmaster Techniques from A to Z.pdf`
- Read it ONLY with the Read tool and the `pages` parameter, max 20 pages per call (e.g. `pages: "135-154"`).
- **PDF page = printed book page + 26** (book p.114 is PDF p.140). Confirm with the printed footer on
  the first page you read; if the offset differs, use what you see and say so in your final report.

## Copyright rule (mandatory)

The book is copyrighted. **Never copy its sentences.** Write every summary, key point, caption,
explanation and hint **in your own words**, shorter than the original. No quotation longer than ~8 words.
Chess moves, positions, player names, game sources and opening names are facts — copy those **exactly**.

## Output

Write ONE JSON file (UTF-8, valid JSON, 2-space indent) to the path given in your task prompt.
Top-level shape:

```json
{
  "chunk": "D",
  "pdfPages": [135, 161],
  "sections": [ /* Section objects, in book order */ ]
}
```

### Section object

Create one Section for **every heading in the table of contents that starts in your range**, including
sub-headings (e.g. "Combination Themes" AND each of its children "Clearance Sacrifice", "Decoy"…).
If a heading started before your range, skip it (another agent covers it); if your last heading
continues past your range, keep reading until that heading ends.

```json
{
  "id": "classic-bishop-sacrifice",          // kebab-case of the title
  "title": "Classic Bishop Sacrifice",        // exact heading text
  "part": "opening" | "middlegame" | "endgame" | "practical",
  "parent": "attack-against-the-enemy-king",  // id of the enclosing heading, or null for top-level
  "bookPages": [116, 118],                    // printed page numbers, first and last
  "summary": "2–4 sentences, own words: what the concept is and why it matters.",
  "keyPoints": [                              // EVERY rule, condition, checklist item, warning and
    "own-words bullet", "..."                 // practical tip in the section, paraphrased. Be complete:
  ],                                          // the app must teach the whole book.
  "openingLines": [ /* only for opening sections, see below */ ],
  "diagrams": [ /* Diagram objects, in printed number order */ ],
  "notes": "anything odd: unclear print, typo in the book, etc. (optional)"
}
```

### Diagram object

Every numbered diagram "(92)" in your range gets one object. Do NOT transcribe the board to FEN — a
separate image tool does that. You record everything else.

```json
{
  "num": 92,                       // the printed diagram number
  "pdfPage": 142,                  // PDF page the BOARD is printed on
  "indexOnPage": 0,                // 0-based order of this board among boards on that PDF page (top→bottom)
  "kings": { "w": "g1", "b": "g8" },   // squares of both kings as you see them (sanity check for the image tool)
  "sideToMove": "w" | "b",
  "sideToMoveSource": "caption" | "moves" | "inferred",
  "caption": "own-words version of the caption under the board",
  "kind": "puzzle" | "illustration",
  "bookLine": "1.Bxh7+! Kxh7 2.Ng5+ Kg8 3.Qh5 Re8 4.Qxf7+ Kh8 5.Qh5+ Kg8 6.Qh7+ Kf8 7.Qh8+ Ke7 8.Qxg7#",
  "sidelines": [ "2...Kg6 3.h5+ wins (own-words comment)", "3...Qxg5 4.Bxg5 leaves Black far behind" ],
  "wrongMoveNotes": [ { "san": "Bxh7+", "note": "own words: why the book says it fails here" } ],
  "reachedBy": "1.d4 Nf6 2.c4 e6 ...",   // ONLY if the book prints the moves from the initial position that lead to this diagram
  "source": "Karpov-Kasparov, Moscow 1985",   // if the book names the game; else null
  "explanation": "own words: the concept this position demonstrates, and why the book's move works",
  "hint": "a nudge toward the idea WITHOUT naming the move (e.g. 'Which of your pieces is worse than its counterpart?')",
  "conceptCheck": null | {
    "type": "multiple-choice",
    "prompt": "own-words question that requires applying THIS section's concept to THIS position",
    "options": ["...", "...", "...", "..."],   // 3–4 options, exactly one correct
    "answer": 2,                                // 0-based index of the correct option
    "explanation": "why that answer, in own words"
  } | {
    "type": "click-square",
    "prompt": "e.g. 'Click the square that is White's ideal knight outpost.'",
    "squares": ["d5"],               // ALL squares that count as correct
    "explanation": "..."
  },
  "uncertain": "describe any move/character you could not read with confidence (optional)"
}
```

Rules for diagrams:

- **bookLine**: the main line exactly as printed (bold moves in the text right after the diagram), in
  standard algebraic notation with letters K Q R B N (convert figurines), castling as `O-O` / `O-O-O`,
  checks `+`, mate `#`, annotation marks (`!`, `?`, `!?`, `?!`, `!!`, `??`) kept attached. Include move
  numbers; a Black-first line starts `1...Bg5!`. If the book says "the game continued" or gives the
  winning sequence, that is the bookLine. If the book gives no moves for this diagram, use `""`.
- Book move numbers are sometimes the real game's numbers (e.g. "23.Rxf7!") — keep them as printed.
- **kind = "puzzle"** when the book recommends a concrete move/sequence for the side to move (marked `!`,
  or presented as the right way to play). Otherwise **"illustration"**.
- A line marked `?` / `??` (e.g. "1.Bxh7+? fails to…") is NOT the solution — put it in `wrongMoveNotes`
  and make the diagram an illustration with a conceptCheck (e.g. "Is the bishop sacrifice sound here?").
- **conceptCheck**: REQUIRED for illustrations; for puzzles optional (null). Base it strictly on what the
  book says about the position. Do not invent chess claims the book does not make. click-square is
  great for squares/holes/outposts/weak pawns/open files (give the target square(s)).
- **sideToMove**: from the caption ("White to play" / "Black to move") if present; else from the first
  move of bookLine (`1...` = Black); else infer and set `sideToMoveSource: "inferred"`.
- **hint** must point to the concept, never the answer.

### Opening sections

For each opening system section, also fill `openingLines` — every move sequence from the initial
position that the section prints (main line and important alternatives):

```json
{
  "name": "Main line" | "Exchange Variation" | "...",
  "moves": "1.d4 d5 2.c4 e5 3.dxe5 d4",     // exact, from move 1
  "studentSide": "w" | "b",                  // the side whose ideas the section is teaching
  "idea": "own words: the strategic point of this line",
  "diagramNum": 7 | null                     // the diagram that shows the final position, if any
}
```

## Quizzes

Unless your task prompt says otherwise, **skip the quiz and answer pages** (another agent does them).

## Quality bar

- Re-read each bookLine against the image before writing it. A single wrong character breaks the app.
- If the text continues on the next page, follow it.
- Keep keyPoints complete — headings, numbered lists, "note the following factors…" lists, warnings.
- Write valid JSON (escape quotes). Validate it by reading the file back after writing (e.g. with
  `python3 -c "import json;json.load(open('PATH'))"` via Bash) and fix any error.

## Final report

Reply in at most 6 lines: sections written, diagrams written (puzzle/illustration counts), and any
uncertain items (diagram numbers). Do not paste the JSON into the reply.
