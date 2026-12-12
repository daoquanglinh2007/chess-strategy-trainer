// Silman's method: list the imbalances before looking for a move. Graded against tags grounded in the book.
import { useState } from 'preact/hooks';
import { Board } from './Board';
import type { ImbalanceKey, ImbalanceTag, ImbalanceValue } from '../lib/types';

export const IMBALANCES: { key: ImbalanceKey; label: string; help: string }[] = [
  { key: 'material', label: 'Material', help: 'Who is ahead in material (point count)?' },
  { key: 'space', label: 'Space', help: 'Whose pawns claim more territory, giving more room to manoeuvre?' },
  { key: 'pawnStructure', label: 'Pawn structure', help: 'Who has the healthier structure (the other side has weak pawns or holes, or this side has a strong passed pawn)?' },
  { key: 'minorPieces', label: 'Minor pieces', help: 'Whose bishops and knights are superior (good vs bad bishop, knight on a support point, two bishops in an open position)?' },
  { key: 'development', label: 'Development', help: 'Who has clearly more pieces in play?' },
  { key: 'initiative', label: 'Initiative', help: 'Who is dictating play with threats the opponent must answer?' },
];

type Pick = 'w' | 'equal' | 'b';
const norm = (v: ImbalanceValue): Pick => (v === 'none' ? 'equal' : v);
const label = (v: ImbalanceValue) => (v === 'w' ? 'White' : v === 'b' ? 'Black' : v === 'none' ? 'Equal (no minor pieces)' : 'Equal');

export function ImbalanceChecklist({ fen, orientation, tag, onDone, onSkip }: {
  fen: string; orientation: 'white' | 'black'; tag: ImbalanceTag;
  onDone: (right: number, total: number) => void; onSkip: () => void;
}) {
  const [picks, setPicks] = useState<Partial<Record<ImbalanceKey, Pick>>>({});
  const [checked, setChecked] = useState(false);
  const complete = IMBALANCES.every((i) => picks[i.key]);
  const right = IMBALANCES.filter((i) => picks[i.key] === norm(tag.values[i.key])).length;

  return (
    <div class="trainer">
      <div class="board-col">
        <Board fen={fen} orientation={orientation} movable={null} />
      </div>
      <div class="panel imbalance">
        <div class="prompt"><span class="diag">Step 1 · Imbalances</span>
          <div class="task">Before looking for a move, list the imbalances. Who holds each one?</div>
          <p class="idea">Silman's method: the imbalances tell you the plan, and the plan tells you the candidate moves.</p>
        </div>
        <table class="imb-table">
          <thead><tr><th /><th>White</th><th>Equal</th><th>Black</th></tr></thead>
          <tbody>
            {IMBALANCES.map((i) => {
              const truth = norm(tag.values[i.key]);
              return (
                <tr key={i.key} class={checked ? (picks[i.key] === truth ? 'ok' : 'bad') : ''}>
                  <th title={i.help}>{i.label}{i.key === tag.key && checked ? <span class="keymark" title="The lesson's main imbalance">★</span> : null}</th>
                  {(['w', 'equal', 'b'] as Pick[]).map((v) => (
                    <td key={v}>
                      <button class={`pick ${picks[i.key] === v ? 'on' : ''} ${checked && v === truth ? 'truth' : ''}`} disabled={checked}
                        aria-label={`${i.label}: ${v === 'w' ? 'White' : v === 'b' ? 'Black' : 'Equal'}`}
                        onClick={() => setPicks({ ...picks, [i.key]: v })}>{v === 'w' ? '○' : v === 'b' ? '●' : '='}</button>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!checked && (
          <div class="actions">
            <button class="btn primary" disabled={!complete} onClick={() => setChecked(true)}>Check my list</button>
            <button class="linkish" onClick={onSkip}>Skip to the move</button>
          </div>
        )}
        {checked && (
          <div class="after">
            <div class={`feedback ${right >= 5 ? 'right' : right >= 3 ? '' : 'wrong'}`}><b>{right} / 6</b> match the book's reading of this position.</div>
            <ul class="imb-notes">
              {IMBALANCES.filter((i) => tag.values[i.key] !== 'equal' && tag.values[i.key] !== 'none' || picks[i.key] !== norm(tag.values[i.key])).map((i) => (
                <li key={i.key}><b>{i.label}: {label(tag.values[i.key])}.</b> {tag.notes[i.key] ?? ''}</li>
              ))}
            </ul>
            {tag.plan && <p class="explain"><b>Plan:</b> {tag.plan}</p>}
            <div class="actions"><button class="btn primary" onClick={() => onDone(right, 6)} autoFocus>Now find the move →</button></div>
          </div>
        )}
      </div>
    </div>
  );
}
