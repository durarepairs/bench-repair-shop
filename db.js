import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, 'data');
if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(join(DATA_DIR, 'shop.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_number TEXT UNIQUE NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  device_type TEXT NOT NULL,
  device_brand TEXT,
  device_model TEXT,
  issue_description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  priority TEXT NOT NULL DEFAULT 'normal',
  technician TEXT,
  estimated_cost REAL,
  final_cost REAL,
  passcode_note TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ticket_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id),
  event TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_customer ON tickets(customer_id);
CREATE INDEX IF NOT EXISTS idx_events_ticket ON ticket_events(ticket_id);
`);

// --- helpers -----------------------------------------------------------

function nowIso() {
  return new Date().toISOString();
}

function nextTicketNumber() {
  const row = db.prepare(
    `SELECT ticket_number FROM tickets ORDER BY id DESC LIMIT 1`
  ).get();
  let n = 1;
  if (row && row.ticket_number) {
    const match = /RT-(\d+)/.exec(row.ticket_number);
    if (match) n = parseInt(match[1], 10) + 1;
  }
  return `RT-${String(n).padStart(5, '0')}`;
}

function findOrCreateCustomer({ name, phone, email }) {
  if (phone) {
    const existing = db.prepare(
      `SELECT * FROM customers WHERE phone = ? ORDER BY id DESC LIMIT 1`
    ).get(phone);
    if (existing) return existing;
  }
  const created_at = nowIso();
  const info = db.prepare(
    `INSERT INTO customers (name, phone, email, created_at) VALUES (?, ?, ?, ?)`
  ).run(name, phone || null, email || null, created_at);
  return db.prepare(`SELECT * FROM customers WHERE id = ?`).get(info.lastInsertRowid);
}

const STATUSES = ['pending', 'in_progress', 'waiting_parts', 'completed', 'picked_up', 'cannot_repair'];
const STATUS_LABELS = {
  pending: 'Σε αναμονή',
  in_progress: 'Σε εξέλιξη',
  waiting_parts: 'Αναμονή ανταλλακτικών',
  completed: 'Ολοκληρώθηκε',
  picked_up: 'Παραδόθηκε',
  cannot_repair: 'Δεν επισκευάζεται',
};

function createTicket(payload) {
  const customer = findOrCreateCustomer(payload.customer || {});
  const ts = nowIso();
  const ticket_number = nextTicketNumber();
  const info = db.prepare(`
    INSERT INTO tickets (
      ticket_number, customer_id, device_type, device_brand, device_model,
      issue_description, status, priority, technician, estimated_cost,
      passcode_note, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ticket_number,
    customer.id,
    payload.device_type,
    payload.device_brand || null,
    payload.device_model || null,
    payload.issue_description,
    'pending',
    payload.priority === 'urgent' ? 'urgent' : 'normal',
    payload.technician || null,
    payload.estimated_cost != null ? Number(payload.estimated_cost) : null,
    payload.passcode_note || null,
    payload.notes || null,
    ts,
    ts
  );
  logEvent(info.lastInsertRowid, 'Η καρτέλα δημιουργήθηκε — παραλήφθηκε στο ταμείο');
  return getTicket(info.lastInsertRowid);
}

function logEvent(ticket_id, event) {
  db.prepare(`INSERT INTO ticket_events (ticket_id, event, created_at) VALUES (?, ?, ?)`)
    .run(ticket_id, event, nowIso());
}

function listTickets({ status, q } = {}) {
  let sql = `
    SELECT t.*, c.name AS customer_name, c.phone AS customer_phone
    FROM tickets t JOIN customers c ON c.id = t.customer_id
  `;
  const clauses = [];
  const params = [];
  if (status) {
    clauses.push('t.status = ?');
    params.push(status);
  }
  if (q) {
    clauses.push(`(
      t.ticket_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR
      t.device_brand LIKE ? OR t.device_model LIKE ? OR t.issue_description LIKE ?
    )`);
    const like = `%${q}%`;
    params.push(like, like, like, like, like, like);
  }
  if (clauses.length) sql += ' WHERE ' + clauses.join(' AND ');
  sql += ' ORDER BY t.created_at DESC';
  return db.prepare(sql).all(...params);
}

function getTicket(id) {
  const ticket = db.prepare(`
    SELECT t.*, c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email
    FROM tickets t JOIN customers c ON c.id = t.customer_id
    WHERE t.id = ?
  `).get(id);
  if (!ticket) return null;
  const events = db.prepare(
    `SELECT * FROM ticket_events WHERE ticket_id = ? ORDER BY id ASC`
  ).all(id);
  return { ...ticket, events };
}

function updateTicket(id, patch) {
  const current = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(id);
  if (!current) return null;

  const fields = ['status', 'priority', 'technician', 'estimated_cost', 'final_cost', 'passcode_note', 'notes', 'device_type', 'device_brand', 'device_model', 'issue_description'];
  const sets = [];
  const params = [];
  for (const f of fields) {
    if (Object.prototype.hasOwnProperty.call(patch, f)) {
      sets.push(`${f} = ?`);
      let v = patch[f];
      if ((f === 'estimated_cost' || f === 'final_cost') && v !== null && v !== '') v = Number(v);
      params.push(v === '' ? null : v);
    }
  }
  if (!sets.length) return getTicket(id);
  sets.push('updated_at = ?');
  params.push(nowIso());
  params.push(id);
  db.prepare(`UPDATE tickets SET ${sets.join(', ')} WHERE id = ?`).run(...params);

  if (patch.status && patch.status !== current.status) {
    logEvent(id, `Αλλαγή κατάστασης: ${STATUS_LABELS[current.status] || current.status} → ${STATUS_LABELS[patch.status] || patch.status}`);
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'final_cost') && patch.final_cost !== '' && patch.final_cost != null) {
    logEvent(id, `Το τελικό κόστος ορίστηκε σε $${Number(patch.final_cost).toFixed(2)}`);
  }
  return getTicket(id);
}

function deleteTicket(id) {
  db.prepare(`DELETE FROM ticket_events WHERE ticket_id = ?`).run(id);
  db.prepare(`DELETE FROM tickets WHERE id = ?`).run(id);
}

function listCustomers({ q } = {}) {
  let sql = `
    SELECT c.*,
      (SELECT COUNT(*) FROM tickets t WHERE t.customer_id = c.id) AS ticket_count,
      (SELECT COUNT(*) FROM tickets t WHERE t.customer_id = c.id AND t.status NOT IN ('picked_up','cannot_repair')) AS open_count
    FROM customers c
  `;
  const params = [];
  if (q) {
    sql += ' WHERE c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?';
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  sql += ' ORDER BY c.name ASC';
  return db.prepare(sql).all(...params);
}

function getCustomer(id) {
  const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id);
  if (!customer) return null;
  const tickets = db.prepare(
    `SELECT * FROM tickets WHERE customer_id = ? ORDER BY created_at DESC`
  ).all(id);
  const totalSpent = db.prepare(`
    SELECT COALESCE(SUM(final_cost), 0) AS total FROM tickets
    WHERE customer_id = ? AND status = 'picked_up'
  `).get(id).total;
  return { ...customer, tickets, totalSpent };
}

function stats() {
  const byStatus = {};
  for (const s of STATUSES) {
    byStatus[s] = db.prepare(`SELECT COUNT(*) AS n FROM tickets WHERE status = ?`).get(s).n;
  }
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const droppedToday = db.prepare(
    `SELECT COUNT(*) AS n FROM tickets WHERE created_at >= ?`
  ).get(todayStart.toISOString()).n;

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const revenueThisMonth = db.prepare(`
    SELECT COALESCE(SUM(final_cost), 0) AS total FROM tickets
    WHERE status = 'picked_up' AND updated_at >= ?
  `).get(monthStart.toISOString()).total;

  const urgentOpen = db.prepare(`
    SELECT COUNT(*) AS n FROM tickets
    WHERE priority = 'urgent' AND status NOT IN ('picked_up', 'cannot_repair')
  `).get().n;

  const allTimeRevenue = db.prepare(`
    SELECT COALESCE(SUM(final_cost), 0) AS total FROM tickets WHERE status = 'picked_up'
  `).get().total;

  const openEstimateTotal = db.prepare(`
    SELECT COALESCE(SUM(estimated_cost), 0) AS total FROM tickets
    WHERE status NOT IN ('picked_up', 'cannot_repair')
  `).get().total;

  return {
    byStatus, droppedToday, revenueThisMonth, urgentOpen, allTimeRevenue, openEstimateTotal,
    totalCustomers: db.prepare(`SELECT COUNT(*) AS n FROM customers`).get().n,
  };
}

export default {
  STATUSES,
  STATUS_LABELS,
  createTicket,
  listTickets,
  getTicket,
  updateTicket,
  deleteTicket,
  listCustomers,
  getCustomer,
  stats,
};
