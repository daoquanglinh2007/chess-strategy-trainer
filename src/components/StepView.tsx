// Renders any lesson step, plus the modes around it: imbalance checklist (before middlegame diagrams),
// free analysis board, and play-it-out against Stockfish. Shared by lessons and review sessions.
import { useEffect, useState } from 'preact/hooks';
import type { Lesson, Step } from '../lib/types';
import { progress, useProgress } from '../lib/progress';
import { ConceptView, LichessView, MasterView, OpeningView, PuzzleView, QuestionView } from './Steps';
import { Explorer } from './Explorer';
import { PlayOut } from './PlayOut';
import { ImbalanceChecklist } from './ImbalanceChecklist';
import { position } from '../lib/chess';

/** Only offer "play it out" when there is a game left to play. */
function playable(fen: string) {
  try { const p = position(fen); return !p.isEnd() && !p.isInsufficientMaterial(); } catch { return false; }
}

export const KIND: Record<Step['type'], string> = {
  puzzle: 'Puzzle', concept: 'Concept', opening: 'Opening line', lichess: 'Practice', question: 'Question', master: 'Master game',
};

type Mode = { kind: 'task' } | { kind: 'explore'; fen: string; orientation: 'white' | 'black' } | { kind: 'play'; fen: string; side?: 'white' | 'black' };

export function StepView({ lesson, step, header, onSolved, checklist = true }: {
  lesson: Lesson; step: Step; header?: preact.ComponentChildren;
  onSolved: (firstTry: boolean, hinted: boolean) => void;
  checklist?: boolean;                 // show the imbalance checklist first (off in review sessions)
}) {
  const p = useProgress();
  const [mode, setMode] = useState<Mode>({ kind: 'task' });
  const key = `${lesson.id}/${step.id}`;
  const imb = (step.type === 'puzzle' || step.type === 'concept') && !step.setup ? step.imbalance : undefined;
  const wantChecklist = !!imb && checklist && p.settings.imbalanceChecklist;
  const [checklistDone, setChecklistDone] = useState(false);
  useEffect(() => { setMode({ kind: 'task' }); setChecklistDone(false); }, [key]);

  const done = !!p.steps[lesson.id]?.[step.id]?.done;
  const inDeck = !!p.srs[key];
  const props = {
    analysis: lesson.analysis, done,
    onSolved: (firstTry: boolean, hinted = false) => onSolved(firstTry, hinted),
    onExplore: (fen: string, orientation: 'white' | 'black') => setMode({ kind: 'explore', fen, orientation }),
    onPlay: ('fen' in step && !playable(step.fen)) ? undefined : (fen: string, side?: 'white' | 'black') => { if (playable(fen)) setMode({ kind: 'play', fen, side }); },
  };

  return (
    <section class="stepview">
      <div class="stephead">
        <span class={`tag ${step.type}`}>{KIND[step.type]}</span> {header}
        <span class="spacer" />
        {step.type !== 'question' && (
          <button class={`btn ghost small review-toggle ${inDeck ? 'on' : ''}`} title={inDeck ? 'In your spaced-repetition deck' : 'Add to your spaced-repetition deck'}
            onClick={() => (inDeck ? progress.removeFromReview(key) : progress.addToReview(lesson.id, step.id, step.type))}>
            {inDeck ? '★ In review' : '☆ Add to review'}
          </button>
        )}
      </div>
      {mode.kind === 'explore' && <Explorer fen={mode.fen} orientation={mode.orientation} onClose={() => setMode({ kind: 'task' })} />}
      {mode.kind === 'play' && <PlayOut fen={mode.fen} side={mode.side} analysis={lesson.analysis} onClose={() => setMode({ kind: 'task' })} />}
      {mode.kind === 'task' && wantChecklist && !checklistDone && imb && (step.type === 'puzzle' || step.type === 'concept') && (
        <ImbalanceChecklist fen={step.fen} orientation={step.orientation} tag={imb}
          onSkip={() => setChecklistDone(true)}
          onDone={(right, total) => { progress.recordImbalance(lesson.id, step.id, right, total); setChecklistDone(true); }} />
      )}
      {mode.kind === 'task' && (!wantChecklist || checklistDone) && (
        <>
          {step.type === 'puzzle' && <PuzzleView step={step} {...props} />}
          {step.type === 'concept' && <ConceptView step={step} {...props} />}
          {step.type === 'opening' && <OpeningView step={step} {...props} />}
          {step.type === 'question' && <QuestionView step={step} {...props} />}
          {step.type === 'lichess' && <LichessView step={step} {...props} />}
          {step.type === 'master' && <MasterView step={step} {...props} />}
        </>
      )}
    </section>
  );
}
