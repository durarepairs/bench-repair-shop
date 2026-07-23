import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---- friendly version check (must run before we try to load node:sqlite) ----
const [major, minor] = process.versions.node.split('.').map(Number);
const tooOld = major < 22 || (major === 22 && minor < 5);
if (tooOld) {
  console.error(`
✗ This app needs Node.js 22.5.0 or newer (you have ${process.versions.node}).

  It uses Node's built-in SQLite database, which only exists in 22.5+.

  Fix: install the latest Node.js from https://nodejs.org (choose the
  "LTS" or "Current" version), then run this again.
`);
  process.exit(1);
}

let db;
try {
  db = (await import('./db.js')).default;
} catch (err) {
  console.error(`
✗ Couldn't load the database (node:sqlite).

  You're running Node ${process.versions.node}. If this is 22.5–22.11,
  try running with the flag:

      node --experimental-sqlite server.js

  or:

      npm start

  Original error: ${err.message}
`);
  process.exit(1);
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, 'public');
const PORT = process.env.PORT || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(body));
}

function notFound(res) {
  send(res, 404, { error: 'Δεν βρέθηκε' });
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

async function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  const full = join(PUBLIC_DIR, filePath);
  if (!full.startsWith(PUBLIC_DIR) || !existsSync(full)) {
    // SPA fallback for client-side routes
    const index = join(PUBLIC_DIR, 'index.html');
    const content = await readFile(index);
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(content);
    return;
  }
  const content = await readFile(full);
  res.writeHead(200, { 'Content-Type': MIME[extname(full)] || 'application/octet-stream' });
  res.end(content);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;
  const method = req.method;

  try {
    // ---- API routes ----
    if (pathname === '/api/stats' && method === 'GET') {
      return send(res, 200, db.stats());
    }

    if (pathname === '/api/tickets' && method === 'GET') {
      const status = url.searchParams.get('status') || undefined;
      const q = url.searchParams.get('q') || undefined;
      return send(res, 200, db.listTickets({ status, q }));
    }

    if (pathname === '/api/tickets' && method === 'POST') {
      const body = await readBody(req);
      if (!body.customer?.name || !body.device_type || !body.issue_description) {
        return send(res, 400, { error: 'Απαιτούνται όνομα πελάτη, τύπος συσκευής και περιγραφή προβλήματος' });
      }
      const ticket = db.createTicket(body);
      return send(res, 201, ticket);
    }

    const ticketMatch = pathname.match(/^\/api\/tickets\/(\d+)$/);
    if (ticketMatch && method === 'GET') {
      const ticket = db.getTicket(Number(ticketMatch[1]));
      if (!ticket) return notFound(res);
      return send(res, 200, ticket);
    }
    if (ticketMatch && method === 'PATCH') {
      const body = await readBody(req);
      const ticket = db.updateTicket(Number(ticketMatch[1]), body);
      if (!ticket) return notFound(res);
      return send(res, 200, ticket);
    }
    if (ticketMatch && method === 'DELETE') {
      db.deleteTicket(Number(ticketMatch[1]));
      return send(res, 200, { ok: true });
    }

    if (pathname === '/api/customers' && method === 'GET') {
      const q = url.searchParams.get('q') || undefined;
      return send(res, 200, db.listCustomers({ q }));
    }

    const customerMatch = pathname.match(/^\/api\/customers\/(\d+)$/);
    if (customerMatch && method === 'GET') {
      const customer = db.getCustomer(Number(customerMatch[1]));
      if (!customer) return notFound(res);
      return send(res, 200, customer);
    }

    if (pathname.startsWith('/api/')) return notFound(res);

    // ---- static frontend ----
    if (method === 'GET') {
      return await serveStatic(req, res, pathname);
    }

    notFound(res);
  } catch (err) {
    console.error(err);
    send(res, 500, { error: 'Εσωτερικό σφάλμα διακομιστή', detail: String(err.message || err) });
  }
});

server.listen(PORT, () => {
  console.log(`Repair shop manager running at http://localhost:${PORT}`);
});
