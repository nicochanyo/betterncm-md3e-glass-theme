import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_PLUGIN = path.join(ROOT, 'dist', 'md3e-glass-theme.plugin');
const TARGET_DIR = 'c:\\betterncm\\plugins';
const TARGET_PLUGIN = path.join(TARGET_DIR, 'md3e-glass-theme.plugin');

if (!fs.existsSync(DIST_PLUGIN)) {
  console.error('[install] dist/md3e-glass-theme.plugin not found. Run `node scripts/build.mjs` first.');
  process.exit(1);
}

fs.mkdirSync(TARGET_DIR, { recursive: true });
fs.copyFileSync(DIST_PLUGIN, TARGET_PLUGIN);

const srcBuf = fs.readFileSync(DIST_PLUGIN);
const dstBuf = fs.readFileSync(TARGET_PLUGIN);
if (!srcBuf.equals(dstBuf)) {
  console.error('[install] Byte verification failed after copy.');
  process.exit(1);
}

console.log(`[install] Installed successfully -> ${TARGET_PLUGIN} (${(dstBuf.length / 1024).toFixed(1)} KB)`);

const existingPlugins = fs.readdirSync(TARGET_DIR);
const mdu = existingPlugins.find((f) => f.toLowerCase().includes('material-u-theme'));
if (mdu) {
  console.log(`[install] Note: "${mdu}" is also in ${TARGET_DIR}. Disable it inside BetterNCM Plugin Manager so both themes do not fight over CSS tokens.`);
}
