// The PDF-extraction worker pool: keeps pdf.js off the main event loop, and
// always degrades to in-thread extraction rather than failing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createPdfExtractor } from '../src/cvWorkerPool.js';
import { pdfTextPdfjs } from '../src/cv.js';

const PDF = readFileSync(fileURLToPath(new URL('./fixtures/java-cv-latex.pdf', import.meta.url)));

test('worker pool extracts the same text as the in-thread path', async () => {
  const pool = createPdfExtractor({ size: 2 });
  assert.equal(pool.size, 2);
  try {
    const viaWorker = await pool.extract(PDF);
    const inThread = await pdfTextPdfjs(PDF);
    assert.ok(viaWorker.includes('Amit Sharma') && viaWorker.includes('Spring Boot'));
    assert.equal(viaWorker, inThread);
  } finally {
    await pool.shutdown();
  }
});

test('worker pool handles many concurrent extractions', async () => {
  const pool = createPdfExtractor({ size: 2 });
  try {
    const out = await Promise.all(Array.from({ length: 8 }, () => pool.extract(PDF)));
    assert.ok(out.every((t) => t.includes('Amit Sharma')));
  } finally {
    await pool.shutdown();
  }
});

test('size 0 disables workers and extracts in-thread', async () => {
  const pool = createPdfExtractor({ size: 0 });
  assert.equal(pool.size, 0);
  const text = await pool.extract(PDF);
  assert.ok(text.includes('Amit Sharma'));
  await pool.shutdown();
});
