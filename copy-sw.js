import { copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const src = resolve(__dirname, 'sw.js');
const dest = resolve(__dirname, 'dist', 'sw.js');

try {
  await copyFile(src, dest);
  console.log(`Copied sw.js to dist/sw.js`);
} catch (error) {
  console.error('Failed to copy sw.js:', error);
  process.exit(1);
}
