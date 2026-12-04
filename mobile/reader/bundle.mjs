import { build } from '../../obsidium-app/node_modules/esbuild/lib/main.js';
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const output = resolve(process.argv[2]);
await mkdir(output, { recursive: true });
await build({
  entryPoints: ['web/reader.ts'], bundle: true, minify: true, outfile: `${output}/reader.js`, platform: 'browser',
  plugins: [{ name: 'native-pdf', setup(build) {
    build.onResolve({ filter: /^\.\/pdf\.js$/ }, () => ({ path: 'pdf', namespace: 'native-pdf' }));
    build.onLoad({ filter: /.*/, namespace: 'native-pdf' }, () => ({ contents: 'export function makePDF() { throw new Error("PDF opens in Android viewer") }' }));
  } }],
});
await copyFile('web/index.html', `${output}/index.html`);
await copyFile('web/reader.css', `${output}/reader.css`);
await copyFile('../../obsidium-app/src/styles/themes/palettes.css', `${output}/palettes.css`);
