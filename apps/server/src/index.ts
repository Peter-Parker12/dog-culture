import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { PROTOCOL_VERSION } from '@dog/shared';
import { RegionRoom } from './RegionRoom';
import { createStaticHandler } from './static';

const port = Number(process.env.PORT ?? 2567);
const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = process.env.CLIENT_DIST ?? path.resolve(here, '../../client/dist');
const serveStatic = createStaticHandler(clientDist);

const httpServer = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, protocol: PROTOCOL_VERSION }));
    return;
  }
  if (serveStatic?.(req, res)) return;
  res.writeHead(404);
  res.end();
});

const gameServer = new Server({ transport: new WebSocketTransport({ server: httpServer }) });
gameServer.define('region', RegionRoom);

gameServer.listen(port, '0.0.0.0').then(() => {
  console.log(`dog-culture listening on :${port}`);
  console.log(serveStatic ? `serving client from ${clientDist}` : `no client build at ${clientDist} (API/WS only)`);
});

const shutdown = () => {
  console.log('shutting down');
  gameServer.gracefullyShutdown().finally(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
