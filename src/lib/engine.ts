// Stockfish 19 (WASM, "lite" network) in a Web Worker. Started lazily on first use.
// Multi-threaded build when the page is cross-origin isolated (SharedArrayBuffer), else single-threaded.
import type { Score } from './types';

export interface EngineLine { multipv: number; depth: number; score: Score; pv: string[] }
export type EngineListener = (lines: EngineLine[], done: boolean, best?: string) => void;
export interface SearchOpts { multipv?: number; depth?: number; movetime?: number; elo?: number }

interface Job { fen: string; multipv: number; depth: number; movetime?: number; elo?: number; listener: EngineListener; lines: Map<number, EngineLine> }

/** Stockfish's UCI_Elo range (weaker settings use full strength = no limit). */
export const ELO_MIN = 1320, ELO_MAX = 3190;

class StockfishEngine {
  readonly threaded: boolean;
  readonly threads: number;
  private worker: Worker;
  private ready: Promise<void>;
  private searching = false;
  private current: Job | null = null;
  private queued: Job | null = null;

  constructor() {
    this.threaded = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';
    this.threads = this.threaded ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;
    this.worker = new Worker(new URL(engineFile() + '.js', document.baseURI));
    let resolve!: () => void;
    this.ready = new Promise((r) => (resolve = r));
    let phase: 'uci' | 'ready' | 'run' = 'uci';
    this.worker.onmessage = (e: MessageEvent) => {
      const line = String(e.data);
      if (phase === 'uci' && line === 'uciok') {
        phase = 'ready';
        if (this.threaded) this.post(`setoption name Threads value ${this.threads}`);
        this.post('setoption name Hash value 64');
        this.post('isready');
      } else if (phase === 'ready' && line === 'readyok') {
        phase = 'run'; resolve();
      } else if (phase === 'run') this.onLine(line);
    };
    this.post('uci');
  }

  private post(cmd: string) { this.worker.postMessage(cmd); }

  private onLine(line: string) {
    if (line.startsWith('info') && this.current && line.includes(' pv ')) {
      if (/ (lower|upper)bound/.test(line)) return;
      const depth = Number(line.match(/ depth (\d+)/)?.[1] ?? 0);
      const multipv = Number(line.match(/ multipv (\d+)/)?.[1] ?? 1);
      const cp = line.match(/ score cp (-?\d+)/); const mate = line.match(/ score mate (-?\d+)/);
      const pv = line.split(' pv ')[1].trim().split(/\s+/);
      const job = this.current;
      job.lines.set(multipv, { multipv, depth, pv, score: cp ? { cp: Number(cp[1]) } : { mate: Number(mate?.[1] ?? 0) } });
      if (multipv === job.multipv || job.multipv === 1) job.listener(this.sorted(job), false);
    } else if (line.startsWith('bestmove')) {
      this.searching = false;
      const job = this.current;
      this.current = null;
      if (job) job.listener(this.sorted(job), true, line.split(' ')[1]);
      if (this.queued) { const q = this.queued; this.queued = null; this.start(q); }
    }
  }

  private sorted(job: Job) { return [...job.lines.values()].sort((a, b) => a.multipv - b.multipv); }

  private start(job: Job) {
    this.current = job;
    this.searching = true;
    this.post(`setoption name MultiPV value ${job.multipv}`);
    if (job.elo) {
      this.post('setoption name UCI_LimitStrength value true');
      this.post(`setoption name UCI_Elo value ${Math.max(ELO_MIN, Math.min(ELO_MAX, job.elo))}`);
    } else this.post('setoption name UCI_LimitStrength value false');
    this.post(`position fen ${job.fen}`);
    this.post(job.movetime ? `go movetime ${job.movetime}` : `go depth ${job.depth}`);
  }

  /** Analyse a position; returns a function that cancels it. Newer requests replace older ones. */
  analyse(fen: string, listener: EngineListener, opts: SearchOpts = {}): () => void {
    const job: Job = { fen, multipv: opts.multipv ?? 1, depth: opts.depth ?? 22, movetime: opts.movetime, elo: opts.elo, listener, lines: new Map() };
    this.ready.then(() => {
      if (this.searching) {
        this.queued = job;
        if (this.current) { this.current = null; this.post('stop'); }
      } else this.start(job);
    });
    return () => {
      if (this.queued === job) this.queued = null;
      if (this.current === job) { this.current = null; this.post('stop'); }
    };
  }

  /** One complete search; resolves with the best move and final lines (rejects if superseded). */
  search(fen: string, opts: SearchOpts): { result: Promise<{ best: string; lines: EngineLine[] }>; cancel: () => void } {
    let cancel = () => {};
    const result = new Promise<{ best: string; lines: EngineLine[] }>((resolve, reject) => {
      let settled = false;
      const stop = this.analyse(fen, (lines, done, best) => {
        if (done && !settled) { settled = true; best && best !== '(none)' ? resolve({ best, lines }) : reject(new Error('no move')); }
      }, opts);
      cancel = () => { if (!settled) { settled = true; stop(); reject(new Error('cancelled')); } };
      // a newer request can supersede this one inside the engine; never leave the caller hanging
      setTimeout(() => cancel(), (opts.movetime ?? 15000) + 20000);
    });
    result.catch(() => undefined);
    return { result, cancel };
  }
}

const engineFile = () =>
  (typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined')
    ? 'engine/stockfish-19-lite' : 'engine/stockfish-19-lite-single';

let prefetched = false;
/** Warm the HTTP cache with the engine files (low priority) so the analysis board opens instantly. */
export function prefetchEngine() {
  if (prefetched || instance) return;
  prefetched = true;
  for (const ext of ['.js', '.wasm']) {
    const l = document.createElement('link');
    l.rel = 'prefetch'; l.href = new URL(engineFile() + ext, document.baseURI).href;
    document.head.appendChild(l);
  }
}

let instance: StockfishEngine | null = null;
export function engine(): StockfishEngine {
  return (instance ??= new StockfishEngine());
}
export const engineStarted = () => instance !== null;
