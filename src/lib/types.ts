// Data model shared by the content build scripts and the app.

export type Side = 'white' | 'black';

/** Score from the side-to-move's point of view. */
export interface Score { cp?: number; mate?: number }

/** Stockfish 19 analysis of one position: every legal move with its score and principal variation. */
export interface PositionAnalysis {
  depth: number;
  best: string;                                  // UCI
  moves: Record<string, Score & { pv: string[] }>; // uci -> score after that move (side-to-move POV) + PV starting with that move
}
export type AnalysisCache = Record<string, PositionAnalysis>; // keyed by EPD (src/lib/epd.ts)

export interface Line { uci: string[]; san: string[]; nags: string[] }

export type ConceptCheck =
  | { type: 'multiple-choice'; prompt: string; options: string[]; answer: number; explanation: string }
  | { type: 'click-square'; prompt: string; squares: string[]; explanation: string };

interface DiagramBase {
  id: string;
  diagram: number;          // book diagram number
  fen: string;
  orientation: Side;
  caption: string;
  explanation: string;
  hint: string;
  source?: string;
  sidelines: string[];
  wrongMoveNotes: { san: string; note: string }[];
  marks: string[];          // squares marked with an X in the book's diagram
  setup?: boolean;          // one-sided set-up diagram: display only (no moves, no engine)
}

export interface PuzzleStep extends DiagramBase {
  type: 'puzzle';
  prompt: string;
  line: Line;                              // student plays even indices, opponent odd
  check?: ConceptCheck;                    // optional follow-up question
}

export interface ConceptStep extends DiagramBase {
  type: 'concept';
  check: ConceptCheck;
  demo?: Line;                             // the book's line, replayed after answering
}

export interface OpeningStep {
  type: 'opening';
  id: string;
  name: string;
  idea: string;
  studentSide: Side;
  line: Line;                              // from the initial position
  diagram?: number;
}

export interface LichessPuzzle {
  id: string;            // Lichess puzzle id
  fen: string;           // position BEFORE the opponent's first move
  moves: string[];       // UCI; moves[0] is the opponent's move, then the solution
  rating: number;
  themes: string[];
}

export interface LichessStep { type: 'lichess'; id: string; puzzle: LichessPuzzle }

export interface QuestionStep { type: 'question'; id: string; quiz: Quiz }

export type Step = PuzzleStep | ConceptStep | OpeningStep | LichessStep | QuestionStep;

export interface Lesson {
  id: string;
  title: string;
  course: string;
  unit: string;
  bookPages: [number, number];
  summary: string;
  keyPoints: string[];
  parent: string | null;
  steps: Step[];
  analysis: AnalysisCache;                 // every student-to-move position in this lesson
}

export interface LessonMeta {
  id: string;
  title: string;
  bookPages: [number, number];
  counts: { puzzles: number; concepts: number; openings: number; lichess: number; questions: number };
}

export interface Course {
  id: string;
  title: string;
  blurb: string;
  intro?: { summary: string; keyPoints: string[] };
  units: { title: string; lessons: LessonMeta[] }[];
  quizCount: number;
}

export interface Quiz {
  id: string;
  num: number;
  type: 'true-false' | 'multiple-choice';
  prompt: string;
  options?: string[];
  answer: boolean | number;
  explanation: string;
  related: string[];
}
