// Runs the brick layout engine in the background so the screen keeps moving.
import { makePlan } from './brickify.js';

self.onmessage = e => {
  try {
    self.postMessage({ ok: true, plan: makePlan(e.data.blocks, e.data.base) });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.stack || err) });
  }
};
