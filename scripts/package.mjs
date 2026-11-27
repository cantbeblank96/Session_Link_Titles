import { readFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const dir = path.join('dist', `${manifest.id}-${manifest.version}`);
await mkdir(dir, { recursive: true });
for (const file of ['main.js', 'manifest.json', 'styles.css', 'LICENSE', 'README.md', 'README.zh-CN.md']) await copyFile(file, path.join(dir, file));
console.log(`Release files prepared in ${dir}`);
