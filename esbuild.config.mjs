import * as esbuild from 'esbuild';
const options = {
  entryPoints: ['src/main.ts'], bundle: true, outfile: 'main.js',
  format: 'cjs', platform: 'browser', target: 'es2022', external: ['obsidian'],
  sourcemap: process.argv.includes('--watch') ? 'inline' : false,
  banner: { js: '/* Session Link Titles | MIT | Copyright (c) 2026 xukaiming */' },
};
if (process.argv.includes('--watch')) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else await esbuild.build(options);
