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

/** Silman's six imbalances ("Candidate Moves and Imbalances"). */
export type ImbalanceKey = 'material' | 'space' | 'pawnStructure' | 'minorPieces' | 'development' | 'initiative';
export type ImbalanceValue = 'w' | 'b' | 'equal' | 'none';
export interface ImbalanceTag {
  values: Record<ImbalanceKey, ImbalanceValue>;
  notes: Partial<Record<ImbalanceKey, string>>;
  key: ImbalanceKey;      // the imbalance this position is mainly about
  plan: string;           // the plan the imbalances suggest
}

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
  imbalance?: ImbalanceTag; // imbalance checklist shown before the task (middlegame diagrams)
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

/** A position from a real over-the-board master game where the master's move applies the lesson's idea. */
export interface MasterStep {
  type: 'master';
  id: string;
  fen: string;
  orientation: Side;
  line: Line;               // the master's move (verified as Stockfish's best)
  theme: string;            // detector id, e.g. 'minority-attack'
  prompt: string;
  hint: string;
  explanation: string;
  game: { white: string; black: string; whiteElo?: number; blackElo?: number; event: string; date: string; moveNo: number; url?: string };
  /** Measured difficulty for practice positions: depth at which Stockfish first finds the move, and a rating estimate. */
  difficulty?: { rating: number; depthToFind: number; estimated: boolean };
}

export type Step = PuzzleStep | ConceptStep | OpeningStep | LichessStep | QuestionStep | MasterStep;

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

export type Tier = 'core' | 'advanced' | 'expert';
export const TIER_RANGE: Record<Tier, [number, number]> = { core: [0, 1999], advanced: [2000, 2399], expert: [2400, 9999] };
export const tierOf = (rating: number): Tier => (rating >= 2400 ? 'expert' : rating >= 2000 ? 'advanced' : 'core');

/** One extra puzzle in a lesson's practice pool, with its rating (Lichess rating, or measured estimate). */
export interface PracticeItem { id: string; tier: Tier; rating: number; estimated?: boolean; step: LichessStep | MasterStep }
export interface PracticePool { lesson: string; title: string; items: PracticeItem[]; analysis: AnalysisCache }

export interface LessonMeta {
  id: string;
  title: string;
  bookPages: [number, number];
  counts: { puzzles: number; concepts: number; openings: number; lichess: number; questions: number; masters?: number };
  practice?: Record<Tier, number>;          // sizes of the tiered practice pool (absent = none)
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
