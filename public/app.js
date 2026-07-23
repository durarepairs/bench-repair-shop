const $main = document.getElementById('main');
const $modalBackdrop = document.getElementById('modal-backdrop');
const $modalRoot = document.getElementById('modal-root');
const $toast = document.getElementById('toast');

const STATUS_LABELS = {
  pending: 'Σε αναμονή',
  in_progress: 'Σε εξέλιξη',
  waiting_parts: 'Αναμονή ανταλλακτικών',
  completed: 'Ολοκληρώθηκε',
  picked_up: 'Παραδόθηκε',
  cannot_repair: 'Δεν επισκευάζεται',
};
const STATUS_ORDER = ['pending', 'in_progress', 'waiting_parts', 'completed', 'picked_up', 'cannot_repair'];

// ---------- helpers ----------

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Η αίτηση απέτυχε (${res.status})`);
  }
  return res.json();
}

function money(n) {
  if (n == null || n === '') return '—';
  return `$${Number(n).toFixed(2)}`;
}

function timeAgo(iso) {
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'μόλις τώρα';
  if (mins < 60) return `πριν ${mins}λ`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `πριν ${hrs}ω`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `πριν ${days}η`;
  return d.toLocaleDateString('el-GR');
}

function fmtDateTime(iso) {
  return new Date(iso).toLocaleString('el-GR', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function esc(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function showToast(msg) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { $toast.hidden = true; }, 2600);
}

function closeModal() {
  $modalBackdrop.hidden = true;
  $modalRoot.innerHTML = '';
}

function openModal(html) {
  $modalRoot.innerHTML = html;
  $modalBackdrop.hidden = false;
}

$modalBackdrop.addEventListener('click', (e) => {
  if (e.target === $modalBackdrop) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

// ---------- router ----------

async function router() {
  const hash = location.hash.replace(/^#/, '') || '/dashboard';
  const parts = hash.split('/').filter(Boolean);

  document.querySelectorAll('.nav-link').forEach((el) => {
    el.classList.toggle('active', parts[0] === el.dataset.route);
  });

  try {
    if (parts[0] === 'dashboard' || parts.length === 0) return renderDashboard();
    if (parts[0] === 'tickets' && parts[1]) return renderTicketDetail(parts[1]);
    if (parts[0] === 'tickets') return renderTicketsList();
    if (parts[0] === 'customers' && parts[1]) return renderCustomerDetail(parts[1]);
    if (parts[0] === 'customers') return renderCustomersList();
    return renderDashboard();
  } catch (err) {
    $main.innerHTML = `<div class="empty"><div class="empty-title">Something went wrong</div>${esc(err.message)}</div>`;
  }
}

window.addEventListener('hashchange', router);
window.addEventListener('DOMContentLoaded', () => {
  router();
  document.getElementById('new-ticket-btn').addEventListener('click', openNewTicketModal);
});

// ---------- Dashboard ----------

async function renderDashboard() {
  $main.innerHTML = `<p class="page-sub">Φόρτωση…</p>`;
  const [stats, recentTickets] = await Promise.all([
    api('/api/stats'),
    api('/api/tickets'),
  ]);
  const recent = recentTickets.slice(0, 6);

  $main.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Επισκόπηση</p>
        <h1 class="page-title">Πίνακας Ελέγχου</h1>
        <p class="page-sub">Τι υπάρχει αυτή τη στιγμή στον πάγκο εργασίας.</p>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat-card"><div class="stat-value">${stats.byStatus.pending}</div><div class="stat-label">Σε αναμονή παραλαβής</div></div>
      <div class="stat-card"><div class="stat-value">${stats.byStatus.in_progress}</div><div class="stat-label">Σε εξέλιξη</div></div>
      <div class="stat-card"><div class="stat-value">${stats.byStatus.waiting_parts}</div><div class="stat-label">Αναμονή ανταλλακτικών</div></div>
      <div class="stat-card"><div class="stat-value">${stats.byStatus.completed}</div><div class="stat-label">Έτοιμο για παραλαβή</div></div>
      <div class="stat-card accent"><div class="stat-value">${stats.urgentOpen}</div><div class="stat-label">Επείγοντα &amp; ανοιχτά</div></div>
      <div class="stat-card"><div class="stat-value">${money(stats.revenueThisMonth)}</div><div class="stat-label">Έσοδα αυτού του μήνα</div></div>
      <div class="stat-card"><div class="stat-value">${money(stats.allTimeRevenue)}</div><div class="stat-label">Συνολικά έσοδα</div></div>
      <div class="stat-card"><div class="stat-value">${money(stats.openEstimateTotal)}</div><div class="stat-label">Εκτιμώμενη αξία σε εξέλιξη</div></div>
    </div>

    <div class="section-head">
      <h2 class="section-title">Πρόσφατες καρτέλες</h2>
      <a href="#/tickets" class="back-link">Προβολή όλων →</a>
    </div>
    <div id="recent-list"></div>
  `;

  const $list = document.getElementById('recent-list');
  if (!recent.length) {
    $list.innerHTML = `<div class="empty"><div class="empty-title">Δεν υπάρχουν ακόμη καρτέλες</div>Δημιουργήστε την πρώτη σας καρτέλα επισκευής για να ξεκινήσετε.</div>`;
    return;
  }
  $list.innerHTML = recent.map(ticketCardHtml).join('');
  attachTicketCardHandlers($list);
}

// ---------- Tickets list ----------

let ticketsFilterState = { status: '', q: '' };

async function renderTicketsList() {
  $main.innerHTML = `<p class="page-sub">Φόρτωση…</p>`;
  const tickets = await api('/api/tickets' + queryString(ticketsFilterState));

  $main.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Καρτέλες εργασιών</p>
        <h1 class="page-title">Καρτέλες</h1>
        <p class="page-sub">${tickets.length} καρτέλα${tickets.length === 1 ? '' : 'ες'}</p>
      </div>
    </div>
    <div class="toolbar">
      <input class="search-input" id="ticket-search" placeholder="Αναζήτηση με όνομα, τηλέφωνο, συσκευή, αριθμό καρτέλας…" value="${esc(ticketsFilterState.q)}" />
      <div class="status-pills" id="status-pills">
        <span class="status-pill ${!ticketsFilterState.status ? 'active' : ''}" data-status="">Όλα</span>
        ${STATUS_ORDER.map((s) => `<span class="status-pill ${ticketsFilterState.status === s ? 'active' : ''}" data-status="${s}"><span class="led led-${s}"></span>${STATUS_LABELS[s]}</span>`).join('')}
      </div>
    </div>
    <div id="totals-bar"></div>
    <div id="tickets-list"></div>
  `;

  const $totals = document.getElementById('totals-bar');
  $totals.innerHTML = ticketsTotalsHtml(tickets);

  const $list = document.getElementById('tickets-list');
  if (!tickets.length) {
    $list.innerHTML = `<div class="empty"><div class="empty-title">Δεν βρέθηκαν καρτέλες</div>Δοκιμάστε διαφορετική αναζήτηση ή φίλτρο.</div>`;
  } else {
    $list.innerHTML = tickets.map(ticketCardHtml).join('');
    attachTicketCardHandlers($list);
  }

  document.getElementById('ticket-search').addEventListener('input', debounce((e) => {
    ticketsFilterState.q = e.target.value;
    renderTicketsList();
  }, 300));

  document.getElementById('status-pills').addEventListener('click', (e) => {
    const pill = e.target.closest('.status-pill');
    if (!pill) return;
    ticketsFilterState.status = pill.dataset.status;
    renderTicketsList();
  });
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function queryString(obj) {
  const params = new URLSearchParams();
  Object.entries(obj).forEach(([k, v]) => { if (v) params.set(k, v); });
  const s = params.toString();
  return s ? `?${s}` : '';
}

function ticketsTotalsHtml(tickets) {
  const collected = tickets
    .filter((t) => t.status === 'picked_up')
    .reduce((sum, t) => sum + (Number(t.final_cost) || 0), 0);
  const outstanding = tickets
    .filter((t) => t.status !== 'picked_up' && t.status !== 'cannot_repair')
    .reduce((sum, t) => sum + (Number(t.final_cost ?? t.estimated_cost) || 0), 0);
  return `
    <div class="stat-grid" style="grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); margin-bottom: 18px;">
      <div class="stat-card"><div class="stat-value">${tickets.length}</div><div class="stat-label">Καρτέλες σε προβολή</div></div>
      <div class="stat-card"><div class="stat-value">${money(collected)}</div><div class="stat-label">Εισπράχθηκαν (παραδόθηκαν)</div></div>
      <div class="stat-card"><div class="stat-value">${money(outstanding)}</div><div class="stat-label">Εκκρεμούν (ανοιχτές εργασίες)</div></div>
    </div>
  `;
}

function ticketCardHtml(t) {
  return `
    <div class="tag-card" data-id="${t.id}">
      <div class="tag-main">
        <div class="tag-top">
          <span class="tag-number">${esc(t.ticket_number)}</span>
          ${t.priority === 'urgent' ? '<span class="tag-urgent">ΕΠΕΙΓΟΝ</span>' : ''}
        </div>
        <div class="tag-device">${esc(t.device_brand || '')} ${esc(t.device_model || t.device_type)}</div>
        <div class="tag-issue">${esc(t.issue_description)}</div>
        <div class="tag-customer">${esc(t.customer_name)} · ${esc(t.customer_phone || 'χωρίς καταχωρημένο τηλέφωνο')}</div>
      </div>
      <div class="tag-right">
        <span class="tag-status status-text-${t.status}"><span class="led led-${t.status}"></span>${STATUS_LABELS[t.status]}</span>
        <span class="tag-cost">${money(t.final_cost != null ? t.final_cost : t.estimated_cost)}</span>
        <span class="tag-customer">${timeAgo(t.created_at)}</span>
      </div>
    </div>
  `;
}

function attachTicketCardHandlers(container) {
  container.querySelectorAll('.tag-card').forEach((el) => {
    el.addEventListener('click', () => { location.hash = `#/tickets/${el.dataset.id}`; });
  });
}

// ---------- Ticket detail ----------

async function renderTicketDetail(id) {
  $main.innerHTML = `<p class="page-sub">Φόρτωση…</p>`;
  const t = await api(`/api/tickets/${id}`);

  $main.innerHTML = `
    <a href="#/tickets" class="back-link">← Όλες οι καρτέλες</a>
    <div class="page-head">
      <div>
        <p class="eyebrow">${esc(t.ticket_number)}</p>
        <h1 class="page-title">${esc(t.device_brand || '')} ${esc(t.device_model || t.device_type)}</h1>
        <p class="page-sub">Παραλήφθηκε ${fmtDateTime(t.created_at)} · <a href="#/customers/${t.customer_id}">${esc(t.customer_name)}</a></p>
      </div>
      ${t.priority === 'urgent' ? '<span class="tag-urgent">ΕΠΕΙΓΟΝ</span>' : ''}
    </div>

    <div class="detail-grid">
      <div>
        <div class="panel-card">
          <h3>Αναφερόμενο πρόβλημα</h3>
          <p style="margin:0;font-size:14px;line-height:1.5;">${esc(t.issue_description)}</p>
        </div>

        <div class="panel-card">
          <h3>Συσκευή &amp; πελάτης</h3>
          <dl class="kv">
            <dt>Τύπος συσκευής</dt><dd>${esc(t.device_type)}</dd>
            <dt>Μάρκα / μοντέλο</dt><dd>${esc(t.device_brand || '—')} ${esc(t.device_model || '')}</dd>
            <dt>Πελάτης</dt><dd><a href="#/customers/${t.customer_id}">${esc(t.customer_name)}</a></dd>
            <dt>Τηλέφωνο</dt><dd>${esc(t.customer_phone || '—')}</dd>
            <dt>Σημείωση κωδικού</dt><dd>${esc(t.passcode_note || '—')}</dd>
            <dt>Τεχνικός</dt><dd>${esc(t.technician || 'Μη ανατεθειμένο')}</dd>
          </dl>
        </div>

        <div class="panel-card">
          <h3>Ιστορικό</h3>
          <ul class="timeline">
            ${t.events.map((e) => `<li>${esc(e.event)}<time>${fmtDateTime(e.created_at)}</time></li>`).join('')}
          </ul>
        </div>
      </div>

      <div>
        <div class="panel-card">
          <h3>Κατάσταση</h3>
          <div class="field">
            <select id="status-select">
              ${STATUS_ORDER.map((s) => `<option value="${s}" ${t.status === s ? 'selected' : ''}>${STATUS_LABELS[s]}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="panel-card">
          <h3>Κόστη</h3>
          <div class="field" style="margin-bottom:12px;">
            <label>Εκτιμώμενο κόστος</label>
            <input type="number" step="0.01" id="estimated-cost" value="${t.estimated_cost ?? ''}" />
          </div>
          <div class="field">
            <label>Τελικό κόστος</label>
            <input type="number" step="0.01" id="final-cost" value="${t.final_cost ?? ''}" />
          </div>
        </div>

        <div class="panel-card">
          <h3>Τεχνικός &amp; σημειώσεις</h3>
          <div class="field" style="margin-bottom:12px;">
            <label>Τεχνικός</label>
            <input type="text" id="technician" value="${esc(t.technician || '')}" placeholder="Ανάθεση τεχνικού" />
          </div>
          <div class="field">
            <label>Εσωτερικές σημειώσεις</label>
            <textarea id="notes" placeholder="Παραγγελία ανταλλακτικών, λεπτομέρειες διάγνωσης…">${esc(t.notes || '')}</textarea>
          </div>
        </div>

        <div class="form-actions" style="margin-top:0; flex-direction: column; gap: 10px;">
          <button class="btn-primary" id="save-btn" style="width:100%;">Αποθήκευση αλλαγών</button>
          <button class="btn-secondary" id="print-label-btn" style="width:100%;">🖨 Εκτύπωση ετικέτας</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('print-label-btn').addEventListener('click', () => printTicketLabel(t));

  document.getElementById('save-btn').addEventListener('click', async () => {
    const patch = {
      status: document.getElementById('status-select').value,
      estimated_cost: document.getElementById('estimated-cost').value,
      final_cost: document.getElementById('final-cost').value,
      technician: document.getElementById('technician').value,
      notes: document.getElementById('notes').value,
    };
    try {
      await api(`/api/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      showToast('Η καρτέλα ενημερώθηκε');
      renderTicketDetail(id);
    } catch (err) {
      showToast(err.message);
    }
  });
}

// ---------- Customers ----------

let customerSearchState = { q: '' };

async function renderCustomersList() {
  $main.innerHTML = `<p class="page-sub">Φόρτωση…</p>`;
  const customers = await api('/api/customers' + queryString(customerSearchState));

  $main.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Κατάλογος πελατών</p>
        <h1 class="page-title">Πελάτες</h1>
        <p class="page-sub">${customers.length} πελάτ${customers.length === 1 ? 'ης' : 'ες'}</p>
      </div>
    </div>
    <div class="toolbar">
      <input class="search-input" id="customer-search" placeholder="Αναζήτηση με όνομα, τηλέφωνο ή email…" value="${esc(customerSearchState.q)}" />
    </div>
    <div id="customers-table"></div>
  `;

  const $tableWrap = document.getElementById('customers-table');
  if (!customers.length) {
    $tableWrap.innerHTML = `<div class="empty"><div class="empty-title">Δεν υπάρχουν ακόμη πελάτες</div>Οι πελάτες προστίθενται αυτόματα όταν δημιουργείτε μια καρτέλα.</div>`;
  } else {
    $tableWrap.innerHTML = `
      <table class="table">
        <thead><tr><th>Όνομα</th><th>Τηλέφωνο</th><th>Email</th><th>Ανοιχτές καρτέλες</th><th>Σύνολο καρτελών</th></tr></thead>
        <tbody>
          ${customers.map((c) => `
            <tr class="clickable" data-id="${c.id}">
              <td>${esc(c.name)}</td>
              <td>${esc(c.phone || '—')}</td>
              <td>${esc(c.email || '—')}</td>
              <td>${c.open_count}</td>
              <td>${c.ticket_count}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    $tableWrap.querySelectorAll('tr[data-id]').forEach((row) => {
      row.addEventListener('click', () => { location.hash = `#/customers/${row.dataset.id}`; });
    });
  }

  document.getElementById('customer-search').addEventListener('input', debounce((e) => {
    customerSearchState.q = e.target.value;
    renderCustomersList();
  }, 300));
}

async function renderCustomerDetail(id) {
  $main.innerHTML = `<p class="page-sub">Φόρτωση…</p>`;
  const c = await api(`/api/customers/${id}`);

  $main.innerHTML = `
    <a href="#/customers" class="back-link">← Όλοι οι πελάτες</a>
    <div class="page-head">
      <div>
        <p class="eyebrow">Πελάτης</p>
        <h1 class="page-title">${esc(c.name)}</h1>
        <p class="page-sub">${esc(c.phone || 'Χωρίς τηλέφωνο')} ${c.email ? '· ' + esc(c.email) : ''}</p>
      </div>
    </div>
    <div class="stat-grid" style="grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));">
      <div class="stat-card"><div class="stat-value">${c.tickets.length}</div><div class="stat-label">Σύνολο καρτελών</div></div>
      <div class="stat-card"><div class="stat-value">${money(c.totalSpent)}</div><div class="stat-label">Συνολική δαπάνη</div></div>
    </div>
    <div class="section-head"><h2 class="section-title">Ιστορικό επισκευών</h2></div>
    <div id="customer-tickets"></div>
  `;

  const $list = document.getElementById('customer-tickets');
  if (!c.tickets.length) {
    $list.innerHTML = `<div class="empty">Δεν υπάρχουν ακόμη καρτέλες για αυτόν τον πελάτη.</div>`;
  } else {
    $list.innerHTML = c.tickets.map((t) => ticketCardHtml({ ...t, customer_name: c.name, customer_phone: c.phone })).join('');
    attachTicketCardHandlers($list);
  }
}

// ---------- New ticket modal ----------

function openNewTicketModal() {
  openModal(`
    <div class="modal-head">
      <h2 class="modal-title">Νέα καρτέλα επισκευής</h2>
      <button class="modal-close" id="modal-close">&times;</button>
    </div>
    <form id="new-ticket-form">
      <div class="form-grid">
        <div class="field full">
          <label>Όνομα πελάτη *</label>
          <input type="text" name="name" required />
        </div>
        <div class="field">
          <label>Τηλέφωνο</label>
          <input type="tel" name="phone" placeholder="Χρησιμοποιείται για αναγνώριση πελατών" />
        </div>
        <div class="field">
          <label>Email</label>
          <input type="email" name="email" />
        </div>
        <div class="field">
          <label>Τύπος συσκευής *</label>
          <select name="device_type" required>
            <option value="Phone">Κινητό</option>
            <option value="Tablet">Tablet</option>
            <option value="Laptop">Laptop</option>
            <option value="Desktop">Desktop υπολογιστής</option>
            <option value="Console">Κονσόλα παιχνιδιών</option>
            <option value="Wearable">Wearable συσκευή</option>
            <option value="Other">Άλλο</option>
          </select>
        </div>
        <div class="field">
          <label>Μάρκα</label>
          <input type="text" name="device_brand" placeholder="Apple, Samsung…" />
        </div>
        <div class="field full">
          <label>Μοντέλο</label>
          <input type="text" name="device_model" placeholder="iPhone 14 Pro, Galaxy S23…" />
        </div>
        <div class="field full">
          <label>Περιγραφή προβλήματος *</label>
          <textarea name="issue_description" required placeholder="Σπασμένη οθόνη, δεν φορτίζει, βλάβη από νερό…"></textarea>
        </div>
        <div class="field">
          <label>Εκτιμώμενο κόστος</label>
          <input type="number" step="0.01" name="estimated_cost" />
        </div>
        <div class="field">
          <label>Προτεραιότητα</label>
          <select name="priority">
            <option value="normal">Κανονική</option>
            <option value="urgent">Επείγουσα</option>
          </select>
        </div>
        <div class="field">
          <label>Τεχνικός</label>
          <input type="text" name="technician" placeholder="Ανάθεση τώρα ή αργότερα" />
        </div>
        <div class="field">
          <label>Σημείωση κωδικού / PIN</label>
          <input type="text" name="passcode_note" placeholder="Προαιρετικό" />
        </div>
      </div>
      <div class="form-actions">
        <button type="button" class="btn-secondary" id="cancel-btn">Άκυρο</button>
        <button type="submit" class="btn-primary">Δημιουργία καρτέλας</button>
      </div>
    </form>
  `);

  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('cancel-btn').addEventListener('click', closeModal);
  document.getElementById('new-ticket-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      customer: { name: fd.get('name'), phone: fd.get('phone'), email: fd.get('email') },
      device_type: fd.get('device_type'),
      device_brand: fd.get('device_brand'),
      device_model: fd.get('device_model'),
      issue_description: fd.get('issue_description'),
      estimated_cost: fd.get('estimated_cost'),
      priority: fd.get('priority'),
      technician: fd.get('technician'),
      passcode_note: fd.get('passcode_note'),
    };
    try {
      const ticket = await api('/api/tickets', { method: 'POST', body: JSON.stringify(payload) });
      closeModal();
      showToast(`Η καρτέλα ${ticket.ticket_number} δημιουργήθηκε`);
      location.hash = `#/tickets/${ticket.id}`;
    } catch (err) {
      showToast(err.message);
    }
  });
}

// ---------- Print label ----------

function printTicketLabel(t) {
  const device = `${esc(t.device_brand || '')} ${esc(t.device_model || t.device_type)}`.trim();
  const dropOff = new Date(t.created_at).toLocaleDateString('el-GR', { month: 'short', day: 'numeric' });
  const win = window.open('', '_blank', 'width=420,height=520');
  if (!win) { showToast('Επιτρέψτε τα αναδυόμενα παράθυρα για εκτύπωση'); return; }

  // Sized for a Dymo 32mm x 57mm label, portrait orientation.
  win.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
    <meta charset="UTF-8" />
    <title>${esc(t.ticket_number)} label</title>
    <style>
      @page { size: 32mm 57mm; margin: 0; }
      * { box-sizing: border-box; }
      body {
        font-family: 'IBM Plex Sans', system-ui, sans-serif;
        color: #000;
        margin: 0;
      }
      .mono { font-family: 'IBM Plex Mono', ui-monospace, monospace; }
      .label {
        width: 32mm;
        height: 57mm;
        padding: 2mm 2mm;
        overflow: hidden;
        page-break-after: always;
        display: flex;
        flex-direction: column;
        justify-content: flex-start;
      }
      .label:last-child { page-break-after: auto; }
      .kicker {
        font-size: 5.5pt;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #444;
        font-weight: 600;
        margin-bottom: 1.5mm;
        line-height: 1.3;
      }
      .ticket-no { font-size: 12pt; font-weight: 700; line-height: 1.1; margin-bottom: 2mm; word-break: break-word; }
      .line { font-size: 7.5pt; line-height: 1.35; margin-bottom: 1.2mm; word-wrap: break-word; }
      .line b { font-weight: 700; }
      .urgent { color: #B00; font-weight: 700; }
      .no-print { text-align: center; padding: 10px; background: #f2f2f2; }
      .no-print button {
        font-family: inherit; font-size: 13px; font-weight: 600;
        padding: 8px 16px; border-radius: 6px; border: 1px solid #1B1E22;
        background: #1B1E22; color: #fff; cursor: pointer;
      }
      @media print { .no-print { display: none; } }
      @media screen {
        body { background: #ddd; padding: 16px 0; }
        .label { background: #fff; margin: 0 auto 10px; box-shadow: 0 1px 4px rgba(0,0,0,0.3); }
      }
    </style>
    </head>
    <body>
      <div class="no-print"><button onclick="window.print()">Εκτύπωση και των δύο ετικετών</button></div>

      <div class="label">
        <div class="kicker">Ετικέτα συσκευής${t.priority === 'urgent' ? '<br><span class="urgent">ΕΠΕΙΓΟΝ</span>' : ''}</div>
        <div class="ticket-no mono">${esc(t.ticket_number)}</div>
        <div class="line"><b>${device || 'Άγνωστη συσκευή'}</b></div>
        <div class="line">${esc(t.customer_name)}</div>
        ${t.customer_phone ? `<div class="line">${esc(t.customer_phone)}</div>` : ''}
        <div class="line">Παραλαβή: ${dropOff}</div>
      </div>

      <div class="label">
        <div class="kicker">Απόκομμα — δώστε το στον πελάτη</div>
        <div class="ticket-no mono">${esc(t.ticket_number)}</div>
        <div class="line"><b>${esc(t.customer_name)}</b></div>
        ${t.customer_phone ? `<div class="line">${esc(t.customer_phone)}</div>` : ''}
        <div class="line">${device || 'Άγνωστη συσκευή'}</div>
        <div class="line">Παραλήφθηκε ${dropOff}. Φέρτε αυτόν τον αριθμό καρτέλας κατά την παραλαβή.</div>
      </div>
    </body>
    </html>
  `);
  win.document.close();
}
