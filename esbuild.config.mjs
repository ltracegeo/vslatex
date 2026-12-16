import * as esbuild from 'esbuild';
import * as fs from 'fs';
import * as path from 'path';

const isWatch = process.argv.includes('--watch');

function copyPdfJsAssets() {
  const destDir = path.resolve('media/pdfjs');
  fs.mkdirSync(destDir, { recursive: true });

  const candidates = [
    { src: 'node_modules/pdfjs-dist/build/pdf.min.mjs', dst: 'pdf.min.mjs' },
    { src: 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs', dst: 'pdf.worker.min.mjs' },
    { src: 'node_modules/pdfjs-dist/legacy/build/pdf.min.mjs', dst: 'pdf.min.mjs' },
    { src: 'node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', dst: 'pdf.worker.min.mjs' },
  ];

  const copied = new Set();
  for (const c of candidates) {
    if (copied.has(c.dst)) continue;
    const fullSrc = path.resolve(c.src);
    if (fs.existsSync(fullSrc)) {
      fs.copyFileSync(fullSrc, path.join(destDir, c.dst));
      copied.add(c.dst);
    }
  }

  // Copy cmaps & standard_fonts if present (for full CJK / non-embedded font PDF support)
  for (const folder of ['cmaps', 'standard_fonts']) {
    const srcFolder = path.resolve('node_modules/pdfjs-dist', folder);
    const dstFolder = path.join(destDir, folder);
    if (fs.existsSync(srcFolder)) {
      fs.cpSync(srcFolder, dstFolder, { recursive: true });
    }
  }

  console.log(`[vslatex] Copied PDF.js assets: ${[...copied].join(', ')}`);
}

const buildOptions = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: true,
  minify: !isWatch,
  logLevel: 'info',
};

async function main() {
  copyPdfJsAssets();
  if (isWatch) {
    const ctx = await esbuild.context(buildOptions);
    await ctx.watch();
    console.log('[vslatex] Watching for changes...');
  } else {
    await esbuild.build(buildOptions);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
