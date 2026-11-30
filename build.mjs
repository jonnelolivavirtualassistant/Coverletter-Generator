// Bundles src/ into extension/build/ and copies the PDF worker into extension/vendor/.
import { build } from 'esbuild';
import { copyFile, mkdir, rm } from 'node:fs/promises';

const watch = process.argv.includes('--watch');

await rm('extension/build', { recursive: true, force: true });
await mkdir('extension/vendor', { recursive: true });
await copyFile('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'extension/vendor/pdf.worker.min.mjs');

const options = {
  entryPoints: ['src/sidepanel.js'],
  bundle: true,
  format: 'esm',
  splitting: true,
  outdir: 'extension/build',
  platform: 'browser',
  target: ['chrome123'],
  minify: !watch,
  legalComments: 'linked',
  logLevel: 'info',
};

if (watch) {
  const { context } = await import('esbuild');
  const ctx = await context(options);
  await ctx.watch();
} else {
  await build(options);
}
