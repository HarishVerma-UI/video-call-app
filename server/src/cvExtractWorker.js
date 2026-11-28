// Worker thread that runs the CPU-heavy pdf.js text extraction off the main
// event loop, so a burst of CV uploads can't stall API or call-signaling traffic.
// It reuses the exact same extractor as the in-thread path (pdfTextPdfjs), so
// output is identical — only where it runs differs.
import { parentPort } from 'node:worker_threads';
import { pdfTextPdfjs } from './cv.js';

if (parentPort) {
  parentPort.on('message', async ({ id, buf }) => {
    try {
      const text = await pdfTextPdfjs(Buffer.from(buf));
      parentPort.postMessage({ id, text });
    } catch (err) {
      parentPort.postMessage({ id, error: String(err?.message || err) });
    }
  });
}
