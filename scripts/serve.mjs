import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../web', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};
const port = Number(process.env.ROADLINE_PORT || 4180);
const host = '127.0.0.1';

const server = createServer(async (request, reply) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    reply.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    const { pathname } = new URL(request.url, 'http://' + host);
    const path = resolve(root, '.' + decodeURIComponent(pathname === '/' ? '/simulator.html' : pathname));
    const type = types[extname(path)];
    if (!path.startsWith(root + sep) || !type || !/^[a-zA-Z0-9/._-]+$/.test(pathname)) {
      reply.writeHead(404).end();
      return;
    }
    const body = await readFile(path);
    reply.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'self'; object-src 'none'; base-uri 'none'",
    }).end(request.method === 'GET' ? body : undefined);
  } catch {
    reply.writeHead(404).end();
  }
});

server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? 'Port ' + port + ' is already in use. Set ROADLINE_PORT to choose a different port.' : error.message);
  process.exitCode = 1;
});
server.listen(port, host, () => console.log('Roadline Simulator · http://' + host + ':' + server.address().port));
