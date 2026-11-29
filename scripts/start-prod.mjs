#!/usr/bin/env node
/**
 * Production entrypoint.
 *
 * Boots the bundled server (dist-server/server.js) with NODE_ENV=production and
 * verifies that the client build exists before the process starts listening.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.NODE_ENV = 'production';

const root = process.cwd();
const serverEntry = path.join(root, 'dist-server', 'server.js');
const clientEntry = path.join(root, 'dist', 'index.html');

const missing = [];
if (!fs.existsSync(serverEntry)) missing.push('dist-server/server.js');
if (!fs.existsSync(clientEntry)) missing.push('dist/index.html');

if (missing.length > 0) {
  console.error(`[start] Missing production artifacts: ${missing.join(', ')}`);
  console.error('[start] Run "npm run build" before starting the production server.');
  process.exit(1);
}

await import(pathToFileURL(serverEntry).href);