import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
};

const TEXT = new Set(['.html', '.js', '.css', '.json', '.svg', '.wasm', '.glb']);
const cache = new Map<string, Buffer>();

/** Serves the built client (apps/client/dist) with SPA fallback. Returns null if dist is missing. */
export function createStaticHandler(root: string) {
  const dir = path.resolve(root);
  if (!fs.existsSync(path.join(dir, 'index.html'))) return null;

  return (req: IncomingMessage, res: ServerResponse): boolean => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.join(dir, path.normalize(urlPath));
    if (!file.startsWith(dir)) return false; // path traversal guard
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.extname(urlPath) ? '' : path.join(dir, 'index.html');
    }
    if (!file || !fs.existsSync(file)) return false;

    const ext = path.extname(file);
    const immutable = file.includes(`${path.sep}assets${path.sep}`);
    const headers: Record<string, string> = {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : ext === '.glb' ? 'public, max-age=3600' : 'no-cache',
      vary: 'accept-encoding',
    };
    // Text assets are compressed once and kept in memory (the game bundle shrinks to about a quarter).
    const accept = String(req.headers['accept-encoding'] ?? '');
    const enc = TEXT.has(ext) ? (/\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : '') : '';
    if (enc) {
      const key = `${enc}|${file}|${fs.statSync(file).mtimeMs}`;
      let body = cache.get(key);
      if (!body) {
        const raw = fs.readFileSync(file);
        // The 20 MB city model would take a minute at brotli's top quality: use a quick setting for big files.
        const big = raw.length > 2_000_000;
        body = enc === 'br' ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: big ? 5 : 11 } }) : zlib.gzipSync(raw, { level: big ? 6 : 9 });
        cache.set(key, body);
      }
      res.writeHead(200, { ...headers, 'content-encoding': enc, 'content-length': String(body.length) });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(file).pipe(res);
    return true;
  };
}
