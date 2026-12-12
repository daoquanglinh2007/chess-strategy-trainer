# Imbalance tagging guide

Silman's method (*The Complete Book of Chess Strategy*, "Candidate Moves and Imbalances"): before choosing a move, list the
**imbalances** (every difference between the two sides), then build a plan around your favourable ones. The book names six:

| key | imbalance | who "has" it |
| --- | --- | --- |
| `material` | Material | the side ahead in material (computed for you; copy it) |
| `space` | Space | the side whose pawns control more territory / has more room to manoeuvre |
| `pawnStructure` | Pawn structure | the side with the **better** structure (opponent has weak pawns: isolated, backward, doubled, hanging, or holes/weak squares; or this side has a strong passed pawn / healthy majority) |
| `minorPieces` | Superior minor pieces | the side whose bishops/knights are better (good vs bad bishop, knight on a support point vs. passive bishop, two bishops in an open position); `"none"` if no minor pieces |
| `development` | Lead in development | the side with clearly more pieces in play (mainly relevant in openings and early middlegames) |
| `initiative` | Initiative | the side that is dictating play / making threats the other must answer |

## Your task

For each diagram in your input file, decide each imbalance as `"w"`, `"b"` or `"equal"` (`minorPieces` may also be `"none"`).
Be **conservative**: mark a side only when the advantage is clear and is the kind of thing the book would point out.
A student will be graded against your answer, so borderline cases must be `"equal"`.

Ground every judgement in (1) the position (FEN given; the scanned diagram and our rendering are in the review sheets, see
below) and (2) what the book says about this diagram (the `caption`, `explanation` and `bookLine` given, plus the book page
itself if needed). Your tags must be consistent with the book's move and plan.

Then write:
- `notes`: for every imbalance that is not `"equal"`/`"none"`, one short own-words sentence saying what it is concretely
  (e.g. "Black's d6-pawn is backward and d5 is a hole for White's knight.");
- `plan`: one or two own-words sentences: the plan the imbalances suggest, matching the book's move/line;
- `key`: the single most important imbalance key in this position (the one the lesson is about).

Never copy the book's sentences; paraphrase. Chess terms and moves are fine.

## Sources you may use

- The book PDF: `/media/dql2007/Data/Complete Book of Chess Strategy Grandmaster Techniques from A to Z.pdf` (Read tool with
  `pages`, max 20 per call; PDF page number is given as `pdfPage`).
- Review sheets showing each scan next to our position: `.cache/recognizer/sheets/` in the project folder (file names contain
  the diagram numbers, e.g. `sheet_030_99-101.png`).

## Output

Write a JSON array to the output path given in your prompt, one object per input diagram, in input order:

```json
{
  "num": 201,
  "imbalances": { "material": "equal", "space": "w", "pawnStructure": "w", "minorPieces": "w", "development": "equal", "initiative": "equal" },
  "notes": { "space": "...", "pawnStructure": "...", "minorPieces": "..." },
  "key": "minorPieces",
  "plan": "...",
  "confidence": "high" | "medium" | "low"
}
```

Validate the file with `python3 -I -c "import json;json.load(open('PATH'))"`. Final reply: at most 4 lines (count, how many
low-confidence, anything odd).
