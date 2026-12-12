import { useState } from 'preact/hooks';
import { progress } from '../lib/progress';
import { href } from '../lib/router';

export function About() {
  const [msg, setMsg] = useState('');
  const iso = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  function download() {
    const blob = new Blob([progress.export()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'chess-strategy-progress.json'; a.click();
    URL.revokeObjectURL(a.href);
  }
  function upload(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    f.text().then((t) => { try { progress.import(t); setMsg('Progress imported.'); } catch { setMsg('That file is not a progress export.'); } });
  }
  return (
    <div class="page about">
      <nav class="crumbs"><a href={href.home()}>Courses</a> › <span>About & settings</span></nav>
      <h1>About</h1>
      <p>This trainer follows the structure of Jeremy Silman's <i>The Complete Book of Chess Strategy: Grandmaster Techniques from A to Z</i> (Siles Press, 1998). All explanations are written in our own words; diagram positions and the book's move lines are used so you can practise them. Get the book for the full text.</p>
      <h2>How grading works</h2>
      <ul>
        <li><b>Book puzzles</b>: you must find the move the book recommends. Opponent replies follow the book.</li>
        <li><b>Wrong moves</b> are explained instantly with Stockfish 19 analysis computed ahead of time (every legal move in every position), so there is no waiting.</li>
        <li><b>Concept checks</b> ask you to apply the chapter's idea to the diagram (a question or a square to click).</li>
        <li><b>Practice puzzles</b> come from the Lichess puzzle database (CC0), filtered by theme and rated about 1500–2200.</li>
        <li>Positions you miss or need a hint for go to <a href={href.review()}>Review</a>.</li>
      </ul>
      <h2>Engine</h2>
      <p>The analysis board runs Stockfish 19 (lite network, WebAssembly) in your browser. {iso ? 'This page is cross-origin isolated, so the multi-threaded build is used.' : 'This page is not cross-origin isolated, so the single-threaded build is used (deploy with the included _headers / vercel.json to enable threads).'}</p>
      <h2>Your progress</h2>
      <p>Progress is stored in this browser only. Move it to another device with export/import.</p>
      <div class="actions">
        <button class="btn ghost" onClick={download}>Export progress</button>
        <label class="btn ghost">Import progress<input type="file" accept="application/json" onChange={upload} hidden /></label>
        <button class="btn danger" onClick={() => { if (confirm('Erase all progress in this browser? This cannot be undone.')) { progress.reset(); setMsg('Progress erased.'); } }}>Reset progress</button>
      </div>
      {msg && <p class="hint">{msg}</p>}
      <h2>Credits</h2>
      <p>Stockfish 19 (GPL-3.0) via stockfish.js · chessground and chessops by Lichess (GPL-3.0) · puzzles from the Lichess database (CC0).</p>
    </div>
  );
}
