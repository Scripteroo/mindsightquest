import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

export interface StaticServer {
  /** Origin + trailing slash, e.g. http://127.0.0.1:51234/ */
  readonly url: string;
  /** Simulates a deploy: from now on `path` (e.g. "sw.js") gets `transform(original)`. */
  readonly redeploy: (path: string, transform: (original: string) => string) => void;
  readonly close: () => Promise<void>;
}

/**
 * A private copy of the production build on its own origin (so its service worker is separate
 * from the shared preview server's). Tests use it to "deploy" a new sw.js without affecting
 * other tests running in parallel.
 */
export async function serveBuild(root = 'dist'): Promise<StaticServer> {
  const overrides = new Map<string, (original: string) => string>();
  const server = createServer((req, res) => {
    void (async () => {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      const rel = normalize(pathname === '/' ? '/index.html' : pathname).replace(/^[/\\]+/, '');
      if (rel.startsWith('..')) {
        res.writeHead(403).end();
        return;
      }
      try {
        let body: Buffer | string = await readFile(join(root, rel));
        const transform = overrides.get(rel);
        if (transform !== undefined) body = transform(body.toString('utf8'));
        res.writeHead(200, {
          'Content-Type': TYPES[extname(rel)] ?? 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch {
        res.writeHead(404).end();
      }
    })();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}/`,
    redeploy: (path, transform) => {
      overrides.set(path, transform);
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}
