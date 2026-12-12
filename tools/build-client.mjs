import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { PNG } from 'pngjs';
import text from '../client/resources/en.json' with { type: 'json' };
import pkg from '../package.json' with { type: 'json' };

const out = 'dist/client/public';
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/index.html`, readFileSync('client/index.html', 'utf8').replace('{{appName}}', text.appName));
copyFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', `${out}/inter.woff2`);
copyFileSync('logo-source.png', `${out}/logo-source.png`);

// The supplied artwork is a photographed sign. Keep the original for the
// backdrop, lift the coloured emblem/wordmark off its wall for the white card,
// and use the emblem alone at Windows icon sizes. No platform image tools needed.
const source = PNG.sync.read(readFileSync('logo-source.png'));
function cutout(x, y, width, height, endY, scale = 1) {
  const image = new PNG({ width, height });
  for (let row = 0; row < height; row++) {
    const sourceY = y + Math.floor(row * scale);
    if (sourceY >= endY) break;
    for (let col = 0; col < width; col++) {
      const from = (sourceY * source.width + x + Math.floor(col * scale)) * 4;
      const to = (row * width + col) * 4;
      const [r, g, b] = source.data.subarray(from, from + 3);
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const alpha = Math.max(0, Math.min(1, Math.max((chroma - 10) / 24, (165 - g) / 46)));
      source.data.copy(image.data, to, from, from + 3);
      image.data[to + 3] = Math.round(255 * alpha);
    }
  }
  return PNG.sync.write(image);
}
writeFileSync(`${out}/infoflex.png`, cutout(316, 157, 786, 342, 499));
const emblem = cutout(559, 115, 256, 256, 366, 302 / 256);
writeFileSync(`${out}/infoflex-app.png`, emblem);
copyFileSync('client/pwa/mobile.html', `${out}/mobile.html`);
copyFileSync('client/pwa/mobile.js', `${out}/mobile.js`);
copyFileSync('client/pwa/mobile.css', `${out}/mobile.css`);
copyFileSync('client/pwa/manifest.webmanifest', `${out}/manifest.webmanifest`);
copyFileSync('client/pwa/sw.js', `${out}/sw.js`);
copyFileSync('client/electron/startup.html', 'dist/client/electron/startup.html');
// Windows ICO with a 256px PNG entry (zero width/height in the directory).
const ico = Buffer.from([0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0]);
ico.writeUInt32LE(emblem.length, 14);
writeFileSync(`${out}/infoflex.ico`, Buffer.concat([ico, emblem]));

await build({
  entryPoints: ['client/src/main.tsx'], bundle: true, outfile: `${out}/app.js`,
  minify: true, external: ['/inter.woff2', '/logo-source.png'], target: 'es2022', jsx: 'automatic',
  define: { __VERSION__: JSON.stringify(pkg.version), 'process.env.NODE_ENV': '"production"' },
});
