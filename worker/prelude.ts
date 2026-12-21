// Evaluated before server modules. ESM import hoisting would otherwise run
// db.ts before the flag in worker/index.ts, and the Worker would try to mkdir a SQLite file.
(globalThis as any).__NEPEFY_WORKER__ = true;
