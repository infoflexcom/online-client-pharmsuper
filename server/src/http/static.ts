import { readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';

// Deliberately enumerate the public renderer files. Never serve the repository,
// server build, store database, or a path constructed from a caller's input.
const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/mobile': ['mobile.html', 'text/html; charset=utf-8'],
  '/mobile.js': ['mobile.js', 'text/javascript; charset=utf-8'],
  '/mobile.css': ['mobile.css', 'text/css; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/infoflex-app.png': ['infoflex-app.png', 'image/png'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/app.css': ['app.css', 'text/css; charset=utf-8'],
  '/inter.woff2': ['inter.woff2', 'font/woff2'],
  '/logo-source.png': ['logo-source.png', 'image/png'],
  '/infoflex.png': ['infoflex.png', 'image/png'],
  '/infoflex.ico': ['infoflex.ico', 'image/x-icon'],
} as const;

const cache = new Map<string, Buffer>();

export function serveAsset(path: string, response: ServerResponse): boolean {
  if (!Object.hasOwn(assets, path)) return false;
  const [file, type] = assets[path as keyof typeof assets];
  const content = cache.get(file) ?? readFileSync(new URL(`../../../client/public/${file}`, import.meta.url));
  cache.set(file, content);
  response.writeHead(200, {
    'Content-Type': type,
    'Content-Length': content.length,
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
  });
  response.end(content);
  return true;
}
