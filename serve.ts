// Derby Days — tiny static server for local play-testing only (not part of the
// hand-in). Serves game/ at http://localhost:8080 so the game can be opened
// in desktop Chrome exactly as the judges will open it.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), 'game');
const types: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
};
const server = createServer((req, res) => {
  const raw = (req.url ?? '/').split('?')[0];
  const path = raw === '/' ? '/index.html' : raw;
  const file = join(root, path);
  if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
server.listen(8080, () => console.log('Derby Days at http://localhost:8080 (Ctrl-C to stop)'));
