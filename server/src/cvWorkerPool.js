// A small pool of worker threads that extract PDF text off the main event loop.
// pdf.js is CPU-bound; running it inline blocks every other request for the
// duration of a parse, so under a burst of uploads the whole server stalls.
// This keeps parsing on separate threads, and ALWAYS degrades to in-thread
// extraction if a worker can't be created, errors, or times out — a parse never
// fails just because the pool is unhappy.
import { Worker } from 'node:worker_threads';
import { cpus } from 'node:os';
import { pdfTextPdfjs } from './cv.js';

const WORKER_URL = new URL('./cvExtractWorker.js', import.meta.url);

/**
 * @param {{ size?: number, timeoutMs?: number, log?: Function }} [opts]
 *   size: number of worker threads (0 disables the pool → always in-thread).
 * @returns {{ extract: (buf: Buffer) => Promise<string>, shutdown: () => Promise<void>, size: number }}
 */
export function createPdfExtractor({ size, timeoutMs = 15_000, log = () => {} } = {}) {
  const poolSize = Number.isFinite(size) ? Math.max(0, Math.floor(size)) : Math.max(1, Math.min(2, (cpus().length || 2) - 1));
  if (poolSize <= 0) {
    return { extract: (buf) => pdfTextPdfjs(buf), shutdown: async () => {}, size: 0 };
  }

  /** @type {{ w: Worker, jobs: Map<number, { resolve: Function, reject: Function, timer: any }> }[]} */
  const workers = [];
  let nextId = 1;
  let closed = false;

  function drop(state, err) {
    const i = workers.indexOf(state);
    if (i >= 0) workers.splice(i, 1);
    for (const [, job] of state.jobs) { clearTimeout(job.timer); job.reject(err || new Error('worker gone')); }
    state.jobs.clear();
  }

  function spawn() {
    let w;
    try { w = new Worker(WORKER_URL); } catch (err) { log('cv worker spawn failed', err); return null; }
    const state = { w, jobs: new Map() };
    w.on('message', (msg) => {
      const job = state.jobs.get(msg.id);
      if (!job) return;
      state.jobs.delete(msg.id);
      clearTimeout(job.timer);
      if (msg.error) job.reject(new Error(msg.error));
      else job.resolve(msg.text || '');
    });
    w.on('error', (err) => { log('cv worker error', err); drop(state, err); });
    w.on('exit', (code) => drop(state, new Error(`cv worker exit ${code}`)));
    workers.push(state);
    return state;
  }

  // Fewest in-flight wins; grow up to poolSize before reusing a busy worker.
  function pick() {
    let best = null;
    for (const s of workers) if (!best || s.jobs.size < best.jobs.size) best = s;
    if ((!best || best.jobs.size > 0) && workers.length < poolSize) {
      const s = spawn();
      if (s) return s;
    }
    return best ?? spawn();
  }

  function extract(buf) {
    if (closed) return pdfTextPdfjs(buf);
    const state = pick();
    if (!state?.w) return pdfTextPdfjs(buf); // couldn't get a worker → in-thread
    const id = nextId++;
    return new Promise((resolve) => {
      const fallback = () => { pdfTextPdfjs(buf).then(resolve, () => resolve('')); };
      const timer = setTimeout(() => {
        state.jobs.delete(id);
        log('cv worker timeout; extracting in-thread');
        try { state.w.terminate(); } catch { /* ignore */ }
        drop(state, new Error('timeout'));
        fallback();
      }, timeoutMs);
      state.jobs.set(id, { resolve, reject: () => { clearTimeout(timer); fallback(); }, timer });
      try {
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        state.w.postMessage({ id, buf: ab }, [ab]);
      } catch (err) {
        state.jobs.delete(id);
        clearTimeout(timer);
        log('cv worker post failed', err);
        fallback();
      }
    });
  }

  async function shutdown() {
    closed = true;
    await Promise.all(workers.map((s) => s.w.terminate().catch(() => {})));
    workers.length = 0;
  }

  return { extract, shutdown, size: poolSize };
}
