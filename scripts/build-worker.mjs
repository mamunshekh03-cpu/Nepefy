import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve(process.cwd(), 'dist-worker');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// Stub Node-only packages that are never used on Cloudflare Workers.
const workerShimsPlugin = {
  name: 'nepefy-worker-shims',
  setup(b) {
    const shims = {
      'dotenv/config': 'export default {};',
      dotenv: 'export default { config: () => ({}), parse: () => ({}) };',
      'better-sqlite3': 'export default class BetterSqliteStub { constructor() { throw new Error("SQLite is disabled on Cloudflare Workers"); } }',
      nodemailer: 'export default { createTransport: () => { throw new Error("Use worker-mailer or Resend on Workers"); } };',
      vite: 'export const createServer = () => { throw new Error("Vite is disabled in Worker production"); };',
      ws: `
        export class WebSocket { static OPEN = 1; }
        export class WebSocketServer { constructor() {} on() {} }
        export default WebSocket;
      `,
      'web-push': `
        export default {
          setVapidDetails: () => {},
          generateVAPIDKeys: () => ({ publicKey: '', privateKey: '' }),
          sendNotification: async () => {},
        };
      `,
    };

    for (const [modName, code] of Object.entries(shims)) {
      const escaped = modName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      b.onResolve({ filter: new RegExp(`^${escaped}$`) }, () => ({
        path: modName,
        namespace: 'worker-shim',
      }));
      b.onLoad({ filter: new RegExp(`^${escaped}$`), namespace: 'worker-shim' }, () => ({
        contents: code,
        loader: 'js',
      }));
    }
  },
};

const result = await build({
  entryPoints: ['worker/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  outfile: path.join(outDir, 'index.js'),
  external: ['cloudflare:workers', 'cloudflare:node', 'cloudflare:sockets', 'node:*'],
  banner: {
    js: `import { createRequire as __nepefyCreateRequire } from 'node:module'; const require = __nepefyCreateRequire(import.meta.url);`,
  },
  plugins: [workerShimsPlugin],
  conditions: ['workerd', 'worker', 'import', 'module', 'default'],
  metafile: true,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
});

const outBytes = fs.statSync(path.join(outDir, 'index.js')).size;
console.log(`Built dist-worker/index.js (${(outBytes / 1024).toFixed(1)} kB)`);
