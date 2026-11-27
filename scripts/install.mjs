import { readFile, mkdir, copyFile, realpath } from 'node:fs/promises';
import path from 'node:path';
const vaultArg = process.argv[2];
if (!vaultArg || !path.isAbsolute(vaultArg)) throw new Error('Usage: npm run install:local -- "ABSOLUTE_VAULT_PATH"');
const vault = await realpath(vaultArg);
const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const target = path.join(vault, '.obsidian', 'plugins', manifest.id);
await realpath(path.join(vault, '.obsidian')); // Refuse paths that are not existing vaults.
await mkdir(target, { recursive: true });
for (const file of ['main.js', 'manifest.json', 'styles.css']) await copyFile(file, path.join(target, file));
console.log(`Installed ${manifest.name} ${manifest.version} into ${target}`);
console.log('Reload the plugin list and enable it in Obsidian. Existing plugins and settings were not changed.');
