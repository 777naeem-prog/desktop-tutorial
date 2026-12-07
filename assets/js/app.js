'use strict';
/* NN Trading POS — screens, routing and actions */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const view = $('#view');

let draft = null;        // document being edited
let pendingDraft = null; // prepared draft waiting for the editor (convert, refund, sell…)
let dirty = false;
let currentHash = '';
let listQuery = '';
let stockFilter = 'stock';
let redraw = null; // the current screen's charts, drawn again when the window changes size
const DETAIL_HINTS = ['Serial no', 'Model', 'Brand', 'Size', 'Colour', 'Condition', 'Warranty', 'Year', 'Code', 'VIN', 'Registration', 'Mileage'];

const getPath = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setPath(o, p, v) {
  const ks = p.split('.');
  let x = o;
  for (let i = 0; i < ks.length - 1; i++) x = x[ks[i]];
  x[ks[ks.length - 1]] = v;
}

const ICON = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  box: '<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>',
  car: '<path d="M4 16v-3l2-5.5h12l2 5.5v3"/><path d="M3 16h18v2.5H3z"/><circle cx="7.5" cy="13.5" r=".9"/><circle cx="16.5" cy="13.5" r=".9"/>',
  users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 20c.4-3.6 2.7-5.5 6-5.5s5.6 1.900 6 5.5"/><path d="M16 5.600a3 3 0 0 1 0 5.800M18.500 14.900c1.500.800 2.300 2.400 2.500 5.100"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  print: '<path d="M7 8V3.500h10V8"/><path d="M5 17H3.500V8.500h17V17H19"/><path d="M7 14h10v6.500H7z"/>',
  back: '<path d="M14 6l-6 6 6 6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V7M17 16v-8"/>',
  trash: '<path d="M4.5 7h15M10 11v6M14 11v6"/><path d="M6.5 7l.8 12.5h9.4L17.5 7M9.5 7V4.5h5V7"/>',
};
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

/* ---------- small UI helpers ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

function closeModal() { $('#modal-root').innerHTML = ''; }
function modal(title, body, onSubmit, { submit = 'Save', wide = false } = {}) {
  $('#modal-root').innerHTML = `<div class="modal-back"><form class="modal ${wide ? 'wide' : ''}" autocomplete="off">
    <header><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-act="close-modal" aria-label="Close">${icon('x')}</button></header>
    <div class="modal-body">${body}</div>
    ${onSubmit ? `<footer><button type="button" class="btn ghost" data-act="close-modal">Cancel</button><button class="btn primary">${esc(submit)}</button></footer>` : ''}
  </form></div>`;
  const form = $('#modal-root form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (onSubmit && onSubmit(Object.fromEntries(new FormData(form))) !== false) closeModal();
  });
  const first = $('input:not([type=hidden]),textarea,select', form);
  if (first) first.focus();
}

function fitSheets() {
  $$('.sheet-fit').forEach((el) => {
    const sh = el.firstElementChild;
    if (sh) sh.style.zoom = Math.min(1, el.clientWidth / 794);
  });
}
function setPreview(html) {
  const p = $('#preview');
  if (!p) return;
  p.innerHTML = html;
  $('#print-root').innerHTML = html;
  fitSheets();
}
/* Printing uses the same fixed A4 pages as the preview and the PDF. Each page is printed at
   84% so it fits inside whatever margins a phone or printer adds (see the print styles). */
function preparePrint() {}

function printSheet(d) {
  const old = document.title;
  if (d) document.title = `${d.number} - ${d.customer.name || DOC_TYPES[d.type].label}`;
  window.print();
  document.title = old;
}

const pill = (st) => `<span class="pill pill-${st.key}">${esc(st.label)}</span>`;
const plate = (d) => `<span class="plate plate-${d.type}">${esc(d.number)}</span>`;

/* generic form field. attr is `data-f` (editor draft), `data-s` (settings) or `name` (modals) */
function fld(label, attr, key, value, o = {}) {
  const a = `${attr}="${esc(key)}"`;
  const common = `${a} ${o.optnum ? 'data-optnum type="number" step="any" min="0" inputmode="decimal"' : o.num ? 'data-num type="number" step="any" min="0"' : `type="${o.type || 'text'}"`} ${o.ph ? `placeholder="${esc(o.ph)}"` : ''} ${o.list ? `list="${o.list}"` : ''} ${o.req ? 'required' : ''}`;
  const input = o.area
    ? `<textarea ${a} rows="${o.area}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ''}>${esc(value)}</textarea>`
    : o.options
      ? `<select ${a}>${o.options.map((x) => `<option ${x === value ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`
      : `<input ${common} value="${esc(o.optnum ? (value === undefined || value === null ? '' : value) : o.num && !num(value) && !o.keepZero ? '' : value)}">`;
  return `<label class="fld ${o.cls || ''}"><span>${esc(label)}</span>${input}</label>`;
}

/* ---------- sidebar ---------- */
function renderSide() {
  const s = db.settings;
  const page = (location.hash.split('/')[1] || 'dashboard');
  const is = (...p) => (p.includes(page) ? 'on' : '');
  document.documentElement.style.setProperty('--accent', s.accent);
  document.documentElement.style.setProperty('--on-accent', onAccent(s.accent));
  const sy = Sync.status();
  const lastB = sy.signedIn ? sy.text : s.lastBackup ? `Backed up ${fmtDate(s.lastBackup)}` : 'Not backed up yet';
  $('#side').innerHTML = `
    <a class="brand" href="#/dashboard">
      ${s.logo ? `<img src="${esc(s.logo)}" alt="">` : `<span class="brand-mono">${esc(monogram(s.company.name))}</span>`}
      <span><b>${esc(s.company.name)}</b><i>Point of sale</i></span>
    </a>
    <div class="newbox">
      <button class="btn primary block" data-act="new" data-type="invoice">${icon('plus')} New invoice</button>
      <div class="newrow">
        <button class="btn dark" data-act="new" data-type="quote">Quotation</button>
        <button class="btn dark" data-act="new" data-type="refund">Refund</button>
      </div>
    </div>
    <nav>
      <a class="${is('dashboard')}" href="#/dashboard">${icon('home')} Dashboard</a>
      <a class="${is('documents', 'doc', 'new', 'edit')}" href="#/documents/all">${icon('doc')} Documents</a>
      <a class="${is('stock')}" href="#/stock">${icon('box')} Stock</a>
      <a class="${is('customers')}" href="#/customers">${icon('users')} Customers</a>
      <a class="${is('reports')}" href="#/reports">${icon('chart')} Reports</a>
      <a class="${is('settings')}" href="#/settings">${icon('gear')} Settings</a>
    </nav>
    <a class="side-foot" href="#/settings"><span class="dot ${(sy.signedIn ? sy.ok : s.lastBackup) ? 'ok' : ''}"></span><span id="side-status">${esc(lastB)}</span></a>`;
}

/* ---------- router ---------- */
function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }

function route() {
  const hash = location.hash || '#/dashboard';
  if (dirty && hash !== currentHash) {
    if (!confirm('You have unsaved changes on this document. Leave without saving?')) {
      history.replaceState(null, '', currentHash);
      return;
    }
  }
  if (hash !== currentHash) { dirty = false; }
  currentHash = hash;
  closeModal();
  redraw = null;
  if (typeof hideTip === 'function') hideTip();
  const [, page, arg] = hash.split('/');
  renderSide();
  window.scrollTo(0, 0);
  if (page === 'documents') viewDocuments(arg || 'all');
  else if (page === 'doc') viewDoc(arg);
  else if (page === 'new' && DOC_TYPES[arg]) { draft = pendingDraft || newDoc(arg); pendingDraft = null; viewEditor(); }
  else if (page === 'edit') {
    const d = db.docs.find((x) => x.id === arg);
    if (!d) return go('#/documents/all');
    draft = structuredClone(d); viewEditor();
  }
  else if (page === 'stock') viewItems();
  else if (page === 'customers') viewCustomers();
  else if (page === 'reports') viewReports();
  else if (page === 'settings') viewSettings();
  else viewDashboard();
  if (!db.settings.setupDone) { if (Sync.status().signedIn) setupModal(); else welcomeModal(); }
}

/* ---------- dashboard ---------- */
function viewDashboard() {
  const month = today().slice(0, 7);
  const inv = db.docs.filter((d) => d.type === 'invoice');
  const netFor = (m) => round2(db.docs.reduce((a, d) => {
    if (!d.date.startsWith(m)) return a;
    if (d.type === 'invoice') return a + calcDoc(d).total;
    if (d.type === 'refund') return a - calcDoc(d).total;
    return a;
  }, 0));
  const owed = inv.reduce((a, d) => a + outstanding(d), 0);
  const openQ = db.docs.filter((d) => d.type === 'quote' && docStatus(d).label === 'Open');
  const inStock = db.products.filter((x) => x.onHand > 0);
  const units = inStock.reduce((a, x) => a + x.onHand, 0);
  const gpMonth = profitReport(month + '-01', month + '-31');

  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = localISO(dt).slice(0, 7);
    months.push({ key, label: MONTHS[dt.getMonth()], val: netFor(key) });
  }

  const attention = [
    ...inv.filter((d) => docStatus(d).label === 'Overdue').map((d) => ({ d, why: `Overdue since ${fmtDate(d.dueDate)}`, amt: outstanding(d) })),
    ...openQ.filter((d) => d.dueDate && d.dueDate <= addDays(today(), 3)).map((d) => ({ d, why: `Quote expires ${fmtDate(d.dueDate)}`, amt: calcDoc(d).total })),
  ];
  const low = db.products.filter((p) => num(p.low) > 0 && p.onHand <= num(p.low));
  const recent = [...db.docs].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 7);
  const hr = new Date().getHours();
  const hello = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';

  view.innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">${fmtDate(today())}</div><h1>${hello}</h1></div>
    </div>
    ${Sync.status().signedIn ? '' : `<section class="card pad sync-nudge"><div><b>Sync is off on this device.</b><p class="hint">Sign in to keep this computer and your phone in step, with an online copy of everything.</p></div><button class="btn primary" data-act="signin-modal">Sign in</button></section>`}
    <div class="stats stats-5">
      <div class="stat stat-hero"><span>Sales this month</span><b>${money(months[5].val)}</b><i>${inv.filter((d) => d.date.startsWith(month)).length} invoice(s) · net of refunds</i></div>
      <div class="stat"><span>Gross profit this month</span><b>${money(gpMonth.gp)}</b><i>${pct(gpMonth.margin)} margin · ${pct(gpMonth.markup)} markup${gpMonth.missing ? ` · ${gpMonth.missing} line(s) without cost` : ''}</i></div>
      <div class="stat"><span>Owed to you</span><b>${money(owed)}</b><i>${inv.filter((d) => outstanding(d) > 0).length} unpaid invoice(s)</i></div>
      <div class="stat"><span>Open quotations</span><b>${money(openQ.reduce((a, d) => a + calcDoc(d).total, 0))}</b><i>${openQ.length} waiting on customers</i></div>
      <div class="stat"><span>Items in stock</span><b>${units}</b><i>${money(inStock.reduce((a, x) => a + x.onHand * num(x.price), 0))} at selling price</i></div>
    </div>
    <div class="dash-grid">
      <section class="card">
        <div class="card-head"><h3>Recent documents</h3><a href="#/documents/all">View all</a></div>
        ${recent.length ? docTable(recent) : `<div class="empty"><b>Nothing yet.</b><p>Create your first invoice or quotation — it takes under a minute.</p><button class="btn primary" data-act="new" data-type="invoice">${icon('plus')} New invoice</button></div>`}
      </section>
      <div class="dash-col">
        <section class="card">
          <div class="card-head"><h3>Last 6 months</h3><a href="#/reports">See reports</a></div>
          <div class="viz-host dash-viz" id="viz-dash"></div>
        </section>
        <section class="card">
          <div class="card-head"><h3>Needs attention</h3></div>
          ${attention.length || low.length ? attention.map((a) => `<a class="attn" href="#/doc/${a.d.id}">${plate(a.d)}<span><b>${esc(a.d.customer.name)}</b><i>${esc(a.why)}</i></span><strong>${money(a.amt)}</strong></a>`).join('')
            + low.map((p) => `<a class="attn" href="#/stock"><span class="plate plate-quote">Stock</span><span><b>${esc(p.name)}</b><i>${p.onHand <= 0 ? 'Out of stock' : `Only ${p.onHand} left`}</i></span><strong>${p.onHand}</strong></a>`).join('')
            : '<p class="quiet">All clear — nothing overdue, about to expire or running low.</p>'}
        </section>
      </div>
    </div>`;
  drawDashChart();
}

/* ---------- documents list ---------- */
function docTable(list) {
  return `<table class="tbl tbl-docs"><thead><tr><th>Number</th><th>Date</th><th>Customer</th><th class="r">Total</th><th>Status</th></tr></thead><tbody>
    ${list.map((d) => `<tr data-act="open-doc" data-id="${d.id}"><td>${plate(d)}</td><td class="nowrap">${fmtDate(d.date)}</td><td class="who"><b>${esc(d.customer.name)}</b><span>${esc(docSummary(d))}</span></td><td class="r nowrap"><b>${d.type === 'refund' ? '−' : ''}${money(calcDoc(d).total)}</b></td><td>${pill(docStatus(d))}</td></tr>`).join('')}
  </tbody></table>`;
}

function drawDashChart() {
  const host = $('#viz-dash');
  if (!host) return;
  const dt = new Date(); dt.setDate(1); dt.setMonth(dt.getMonth() - 5);
  const from = localISO(dt), to = today();
  const pb = profitBuckets(profitReport(from, to).days, from, to);
  redraw = () => drawProfitColumns(host, pb.buckets);
  redraw();
}

function viewDocuments(type) {
  const tabs = [['all', 'All'], ['invoice', 'Invoices'], ['quote', 'Quotations'], ['refund', 'Refunds']];
  view.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">Records</div><h1>Documents</h1></div>
      <input class="search" id="doc-search" type="search" placeholder="Search number, customer, item or any detail…" value="${esc(listQuery)}">
    </div>
    <div class="tabs">${tabs.map(([k, l]) => `<a class="${k === type ? 'on' : ''}" href="#/documents/${k}">${l}<i>${k === 'all' ? db.docs.length : db.docs.filter((d) => d.type === k).length}</i></a>`).join('')}</div>
    <section class="card" id="doc-list"></section>`;
  const draw = () => {
    const q = listQuery.trim().toLowerCase();
    const list = db.docs.filter((d) => (type === 'all' || d.type === type) && (!q || JSON.stringify([d.number, d.customer, d.items, d.refNumber, d.reference]).toLowerCase().includes(q)))
      .sort((a, b) => (b.date + (b.createdAt || 0)).localeCompare(a.date + (a.createdAt || 0)));
    $('#doc-list').innerHTML = list.length ? docTable(list) : `<div class="empty"><b>${q ? 'No matches.' : 'Nothing here yet.'}</b><p>${q ? 'Try a different search.' : 'Documents you create will be listed here.'}</p></div>`;
  };
  draw();
  $('#doc-search').addEventListener('input', (e) => { listQuery = e.target.value; draw(); });
}

/* ---------- document view ---------- */
function viewDoc(id) {
  const d = db.docs.find((x) => x.id === id);
  if (!d) return go('#/documents/all');
  const c = calcDoc(d), st = docStatus(d), T = DOC_TYPES[d.type];
  const links = [];
  const src = d.refOf && db.docs.find((x) => x.id === d.refOf);
  if (src) links.push([src, d.type === 'refund' ? 'Refund against' : 'Created from']);
  const conv = d.convertedTo && db.docs.find((x) => x.id === d.convertedTo);
  if (conv) links.push([conv, 'Invoiced as']);
  refundsFor(d.id).forEach((r) => links.push([r, 'Refunded by']));

  // touch devices share (WhatsApp, email…); computers download. Both get the same one-page PDF.
  const touch = matchMedia('(pointer: coarse)').matches;
  const share = canShareFiles();
  const acts = [
    share ? `<button class="btn ${touch ? 'primary' : ''}" data-act="pdf-share" data-id="${d.id}" disabled>${icon('doc')} Share PDF</button>` : '',
    `<button class="btn ${touch && share ? '' : 'primary'}" data-act="pdf-download" data-id="${d.id}" disabled>${icon('doc')} Download PDF</button>`,
    `<button class="btn" data-act="print" data-id="${d.id}">${icon('print')} Print</button>`,
  ].filter(Boolean);
  if (d.type === 'invoice' && outstanding(d) > 0) acts.push(`<button class="btn accent" data-act="pay" data-id="${d.id}">Record payment</button>`);
  if (d.type === 'quote' && !conv) acts.push(`<button class="btn accent" data-act="convert" data-id="${d.id}">Convert to invoice</button>`);
  if (d.type === 'invoice' && st.label !== 'Refunded') acts.push(`<button class="btn" data-act="refund" data-id="${d.id}">Refund</button>`);
  acts.push(`<a class="btn" href="#/edit/${d.id}">Edit</a>`, `<button class="btn" data-act="dup" data-id="${d.id}">Duplicate</button>`, `<button class="btn danger" data-act="del-doc" data-id="${d.id}">Delete</button>`);

  view.innerHTML = `
    <div class="page-head">
      <div><a class="backlink" href="#/documents/${d.type}">${icon('back')} ${T.plural}</a>
        <h1>${plate(d)} <span class="h1-name">${esc(d.customer.name)}</span> ${pill(st)}</h1></div>
    </div>
    <div class="toolbar">${acts.join('')}</div>
    <div class="docview">
      <div class="sheet-fit" id="preview"></div>
      <aside class="doc-side">
        <section class="card pad">
          <div class="kv"><span>Total</span><b>${money(c.total)}</b></div>
          ${d.type === 'invoice' ? `<div class="kv"><span>Paid</span><b>${money(c.paid)}</b></div><div class="kv kv-big"><span>Balance</span><b>${money(outstanding(d))}</b></div>` : ''}
          ${d.type === 'quote' ? `<div class="kv"><span>Valid until</span><b>${fmtDate(d.dueDate)}</b></div>` : ''}
        </section>
        ${d.type === 'invoice' ? `<section class="card pad"><h3>Payments</h3>
          ${d.payments.length ? d.payments.map((p, i) => `<div class="payrow"><span><b>${money(num(p.amount))}</b><i>${fmtDate(p.date)} · ${esc(p.method)}${p.ref ? ' · ' + esc(p.ref) : ''}</i></span><button class="icon-btn" title="Remove payment" data-act="del-pay" data-id="${d.id}" data-i="${i}">${icon('x')}</button></div>`).join('') : '<p class="quiet">No payments recorded yet.</p>'}
          ${outstanding(d) > 0 ? `<button class="btn block" data-act="pay-full" data-id="${d.id}">Mark paid in full</button>` : ''}
        </section>` : ''}
        ${d.type !== 'refund' ? `<section class="card pad gp-card">${gpCard(docProfit(d), 'Profit')}</section>` : ''}
        ${links.length ? `<section class="card pad"><h3>Linked</h3>${links.map(([x, l]) => `<a class="linkrow" href="#/doc/${x.id}"><i>${l}</i>${plate(x)}</a>`).join('')}</section>` : ''}
      </aside>
    </div>`;
  setPreview(renderSheet(d));
  makePdf(d);
}

/* The PDF is made as soon as a document opens, so Share can open the share sheet straight from
   the tap (phones only allow that directly from a tap, not after a wait). */
let pdfReady = null;
function makePdf(d, attempt = 1) {
  const job = { id: d.id, file: null };
  pdfReady = job;
  const btns = $$('[data-act="pdf-share"], [data-act="pdf-download"]');
  btns.forEach((b) => { b.dataset.label = b.innerHTML; b.textContent = 'Preparing PDF…'; });
  docPdfFile(d).then((file) => {
    job.file = file;
    if (pdfReady !== job) return;
    btns.forEach((b) => { b.innerHTML = b.dataset.label; b.disabled = false; });
  }).catch((e) => {
    if (pdfReady !== job) return;
    // e.g. the print dialog was opened while the PDF was being drawn: try again shortly
    if (attempt < 3) { btns.forEach((b) => { b.innerHTML = b.dataset.label; }); setTimeout(() => { if (pdfReady === job) makePdf(d, attempt + 1); }, 1200); return; }
    console.error(e);
    btns.forEach((b) => { b.textContent = 'PDF unavailable — use Print'; });
  });
}
function readyPdf(id) {
  return pdfReady && pdfReady.id === id && pdfReady.file;
}

/* ---------- editor ---------- */
function viewEditor() {
  const d = draft, T = DOC_TYPES[d.type], s = db.settings;
  const f = (label, path, o) => fld(label, 'data-f', path, getPath(d, path), o);
  view.innerHTML = `
    <div class="editor">
      <div class="ed-form">
        <div class="page-head"><div><div class="eyebrow">${d.id ? 'Editing' : 'New'} ${T.label.toLowerCase()}${d.refNumber ? ` · from ${esc(d.refNumber)}` : ''}</div><h1>${d.id ? esc(d.number) : T.label}</h1></div></div>

        <section class="card pad">
          <h3>Customer</h3>
          <div class="grid g2">
            ${f('Name', 'customer.name', { list: 'custlist', ph: 'Start typing — saved customers appear' })}
            ${f('Phone', 'customer.phone')}
            ${f('Email', 'customer.email')}
            ${f(`${s.tax.name || 'Tax'} no`, 'customer.taxNo')}
            ${f('ID / company reg no', 'customer.idNo')}
            ${f('Address', 'customer.address', { area: 2 })}
          </div>
          <datalist id="custlist">${db.customers.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
        </section>

        <section class="card pad">
          <h3>Items</h3>
          <div id="lines"></div>
          <div class="addrow">
            ${db.products.length && d.type !== 'refund' ? `<button class="btn" data-act="pick-stock">${icon('box')} From stock</button>` : ''}
            <button class="btn" data-act="add-line">${icon('plus')} Add item</button>
          </div>
        </section>

        <section class="card pad gp-card" id="gp-card"></section>

        <section class="card pad">
          <h3>Details</h3>
          <div class="grid g3">
            ${f('Number', 'number')}
            ${f('Date', 'date', { type: 'date' })}
            ${T.dateLabel ? f(T.dateLabel, 'dueDate', { type: 'date' }) : f('Against invoice', 'refNumber')}
            ${f('Reference', 'reference', { ph: 'e.g. order or job number' })}
            ${f('Overall discount', 'discount', { num: true, ph: '0.00' })}
            ${f(`${s.tax.name || 'Tax'} rate %`, 'taxRate', { num: true, ph: '0' })}
            <div class="fld span4 checks"><span>${esc(s.tax.name || 'Tax')}</span>
              <label class="check"><input type="checkbox" data-f="taxEnabled" ${d.taxEnabled ? 'checked' : ''}> Charge ${esc(s.tax.name || 'tax')}</label>
              <label class="check"><input type="checkbox" data-f="taxInclusive" ${d.taxInclusive ? 'checked' : ''}> Prices already include it</label>
            </div>
          </div>
          ${d.type === 'refund' ? `<div class="grid g3">${f('Refunded by', 'refundMethod', { options: PAY_METHODS })}${f('Reason for refund', 'reason', { cls: 'span2g3' })}</div>` : ''}
        </section>

        <section class="card pad">
          <h3>Notes &amp; terms</h3>
          <div class="grid g2">
            ${f('Notes (shown on the document)', 'notes', { area: 3 })}
            ${f('Terms', 'terms', { area: 3 })}
          </div>
        </section>
      </div>
      <div class="ed-prev"><div class="prev-label">Live preview</div><div class="sheet-fit" id="preview"></div></div>
    </div>
    <div class="actionbar">
      <div class="ab-total"><span>Total</span><b id="ed-total"></b></div>
      <a class="btn ghost-dark" href="${d.id ? '#/doc/' + d.id : '#/documents/all'}">Cancel</a>
      <button class="btn" data-act="save-doc">Save</button>
      <button class="btn primary" data-act="save-doc" data-print="1">${icon('print')} Save &amp; print</button>
    </div>`;
  renderLines();
  refreshEditor();
}

function renderLines() {
  const f = (label, path, o) => fld(label, 'data-f', path, getPath(draft, path), o);
  $('#lines').innerHTML = draft.items.map((it, i) => {
    const p = `items.${i}`;
    const head = `<div class="line-top"><span class="line-tag">${String(i + 1).padStart(2, '0')} · ${it.kind === 'vehicle' ? 'Vehicle' : 'Item'}${it.vehicleId || it.productId ? ' · from stock' : ''}</span><button class="icon-btn" title="Remove" data-act="del-line" data-i="${i}">${icon('x')}</button></div>`;
    if (it.kind === 'vehicle') {
      return `<div class="line">${head}
        <div class="grid g4">
          ${f('Make', `${p}.vehicle.make`, { ph: 'Toyota' })}
          ${f('Model', `${p}.vehicle.model`, { ph: 'Hilux 2.8 GD-6', cls: 'span2' })}
          ${f('Year', `${p}.vehicle.year`)}
          ${f('VIN / chassis no', `${p}.vehicle.vin`, { cls: 'span2' })}
          ${f('Registration', `${p}.vehicle.reg`)}
          ${f('Mileage', `${p}.vehicle.mileage`)}
          ${f('Colour', `${p}.vehicle.colour`)}
          ${f('Engine no', `${p}.vehicle.engineNo`)}
          ${f('Price', `${p}.price`, { num: true, ph: '0.00' })}
          ${f('Discount', `${p}.discount`, { num: true, ph: '0.00' })}
          ${f('Extra detail (optional)', `${p}.desc`, { cls: 'span4', ph: 'Service history, extras, condition…' })}
        </div></div>`;
    }
    const dets = (it.details || []).map((x, j) => `<div class="det-row">
        <input data-f="${p}.details.${j}.label" value="${esc(x.label)}" placeholder="e.g. Serial no" list="detail-hints" aria-label="Detail name">
        <input data-f="${p}.details.${j}.value" value="${esc(x.value)}" placeholder="Value" aria-label="Detail value">
        <button type="button" class="icon-btn" title="Remove detail" data-act="del-detail" data-i="${i}" data-j="${j}">${icon('x')}</button></div>`).join('');
    return `<div class="line">${head}
      <div class="grid g4">
        ${f('Description', `${p}.desc`, { cls: 'span4', area: 1, ph: 'What you are selling or charging for' })}
        <div class="fld span4"><span>Details (printed under the description)</span>${dets}<button type="button" class="btn sm ghost det-add" data-act="add-detail" data-i="${i}">${icon('plus')} Add detail</button></div>
        ${f('Qty', `${p}.qty`, { num: true, keepZero: true })}
        ${f('Unit price', `${p}.price`, { num: true, ph: '0.00' })}
        ${f('Discount', `${p}.discount`, { num: true, ph: '0.00' })}
        <div class="fld"><span>Amount</span><output data-line="${i}"></output></div>
        ${f('Cost each (private)', `${p}.cost`, { optnum: true, ph: 'excl. VAT · not printed' })}
        <div class="fld span3 gp-line"><span>Line profit — private</span><output data-gp="${i}"></output></div>
      </div></div>`;
  }).join('') || '<p class="quiet">No items yet. Add one below, or pick one from stock.</p>';
  if (!$('#detail-hints')) document.body.insertAdjacentHTML('beforeend', `<datalist id="detail-hints">${DETAIL_HINTS.map((h) => `<option value="${h}">`).join('')}</datalist>`);
}

function gpCard(pr, title) {
  return `<h3>${title} <span class="private">Private — never printed</span></h3>
    <div class="gp-grid">
      <div><span>Selling, excl. VAT</span><b>${money(pr.sales)}</b></div>
      <div><span>Cost</span><b>${money(pr.cost)}</b></div>
      <div><span>Gross profit</span><b class="${pr.gp < 0 ? 'neg' : 'pos'}">${money(pr.gp)}</b></div>
      <div><span>GP margin</span><b>${pct(pr.margin)}</b></div>
      <div><span>Markup</span><b>${pct(pr.markup)}</b></div>
    </div>
    ${pr.missing ? `<p class="hint">${pr.missing} line(s) have no cost yet, so they are left out of GP. Add a cost on each line to include them.</p>` : ''}`;
}

function refreshEditor() {
  const c = calcDoc(draft);
  const pr = docProfit(draft);
  const card = $('#gp-card');
  if (card) card.innerHTML = gpCard(pr, 'Profit');
  $$('[data-gp]').forEach((o) => {
    const l = pr.lines[+o.dataset.gp];
    o.innerHTML = !l || l.cost === null ? '<span class="dim">Enter a cost to see the profit</span>'
      : `<b class="${l.gp < 0 ? 'neg' : 'pos'}">${money(l.gp)}</b> <span class="dim">· ${pct(gpRatios(l.gp, l.sales, l.cost).margin)} margin · ${pct(gpRatios(l.gp, l.sales, l.cost).markup)} markup</span>`;
  });
  $('#ed-total').textContent = money(c.total);
  $$('[data-line]').forEach((o) => { o.textContent = money(c.lines[+o.dataset.line] || 0); });
  setPreview(renderSheet(draft));
}

function saveDraft(andPrint) {
  const d = draft;
  if (!d.customer.name.trim()) { toast('Add the customer\'s name first'); $('[data-f="customer.name"]').focus(); return; }
  if (!d.items.length) { toast('Add at least one item'); return; }
  d.number = String(d.number || '').trim() || peekNumber(d.type);
  if (db.docs.some((x) => x.type === d.type && x.number === d.number && x.id !== d.id)) { toast(`${d.number} is already used — change the number`); return; }
  if (d.type === 'invoice') {
    const saved = db.docs.find((x) => x.id === d.id);
    const short = [];
    for (const pid of new Set(d.items.map((it) => it.productId).filter(Boolean))) {
      const prod = db.products.find((x) => x.id === pid);
      if (!prod) continue;
      const available = prod.onHand + qtyOnDoc(saved, pid);
      const need = qtyOnDoc(d, pid);
      if (need > available) short.push(`${prod.name}: selling ${need}, only ${Math.max(0, available)} in stock`);
    }
    if (short.length && !confirm(`Not enough stock:\n\n${short.join('\n')}\n\nSave anyway? The stock count will go below zero until you receive more.`)) return;
  }
  d.customerId = upsertCustomer(d.customer);
  if (!d.id) {
    d.id = uid();
    d.createdAt = Date.now();
    claimNumber(d.type, d.number);
    db.docs.push(d);
    if (d.type === 'invoice' && d.refOf) {
      const q = db.docs.find((x) => x.id === d.refOf && x.type === 'quote');
      if (q) q.convertedTo = d.id;
    }
  } else {
    db.docs[db.docs.findIndex((x) => x.id === d.id)] = d;
  }
  if (!saveDb()) return;
  dirty = false;
  draft = null;
  toast(`${d.number} saved`);
  go('#/doc/' + d.id);
  if (andPrint) setTimeout(() => printSheet(d), 200);
}

function copyItems(d) {
  return structuredClone(d.items).map((it) => ({ ...it, id: uid() }));
}

/* ---------- stock ---------- */
let itemQuery = '';
function viewItems() {
  const all = db.products;
  const inStock = (x) => x.onHand > 0;
  const value = all.reduce((a, x) => a + Math.max(0, x.onHand) * num(x.cost), 0);
  const lowCount = all.filter((x) => num(x.low) > 0 && x.onHand <= num(x.low)).length;
  const count = (k) => all.filter((x) => k === 'all' || (k === 'stock') === inStock(x)).length;
  view.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">Everything you sell</div><h1>Stock</h1></div>
      <button class="btn primary" data-act="item-edit">${icon('plus')} Add item</button></div>
    ${all.length ? `<div class="item-bar"><div class="tabs">${[['stock', 'In stock'], ['out', 'Sold / out'], ['all', 'All']].map(([k, l]) => `<a href="#/stock" data-act="stock-filter" data-k="${k}" class="${k === stockFilter ? 'on' : ''}">${l}<i>${count(k)}</i></a>`).join('')}</div>
      <input class="search" id="item-search" type="search" placeholder="Search name, code or any detail…" value="${esc(itemQuery)}">
      <span class="dim">Stock value at cost <b>${money(value)}</b>${lowCount ? ` · <span class="neg">${lowCount} running low</span>` : ''}</span></div>` : ''}
    <section class="card" id="item-list"></section>`;
  const draw = () => {
    const q = itemQuery.trim().toLowerCase();
    const list = all.filter((x) => (stockFilter === 'all' || (stockFilter === 'stock') === inStock(x))
        && (!q || JSON.stringify([x.name, x.code, x.details, x.notes]).toLowerCase().includes(q)))
      .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    $('#item-list').innerHTML = !all.length
      ? `<div class="empty"><b>Nothing in stock yet.</b><p>Add anything you sell — products, parts, vehicles or services. Give it a name, a price and how many you have, plus any details you like (serial no, size, colour…). Then pick it onto an invoice in one tap.</p><button class="btn primary" data-act="item-edit">${icon('plus')} Add item</button></div>`
      : !list.length ? `<div class="empty"><b>${q ? 'No matches.' : stockFilter === 'stock' ? 'Nothing in stock.' : 'Nothing here.'}</b><p>${q ? 'Try a different search.' : 'Switch tabs to see the rest.'}</p></div>`
      : `<table class="tbl tbl-items"><thead><tr><th>Item</th><th class="r">On hand</th><th class="r">Cost</th><th class="r">Price</th><th class="r">Value</th><th></th></tr></thead><tbody>
        ${list.map((x) => {
          const st = x.onHand <= 0 ? { key: x.sold > 0 ? 'ok' : 'bad', label: x.sold > 0 && num(x.qtyIn) <= x.sold ? 'Sold' : 'Out' } : num(x.low) > 0 && x.onHand <= num(x.low) ? { key: 'warn', label: 'Low' } : null;
          const sub = [x.code, ...(x.details || []).filter((d) => d.value).slice(0, 3).map((d) => d.value)].filter(Boolean).map(esc).join(' · ');
          return `<tr data-act="item-edit" data-id="${x.id}">
            <td class="who"><b>${esc(x.name)}</b><span>${sub}</span></td>
            <td class="r nowrap"><b>${x.onHand}</b> ${st ? pill(st) : ''}</td>
            <td class="r nowrap">${num(x.cost) ? money(num(x.cost)) : '—'}</td>
            <td class="r nowrap">${money(num(x.price))}</td>
            <td class="r nowrap dim">${num(x.cost) ? money(Math.max(0, x.onHand) * num(x.cost)) : '—'}</td>
            <td class="r nowrap">${x.onHand > 0 ? `<button class="btn sm" data-act="item-receive" data-id="${x.id}">Receive</button> <button class="btn sm" data-act="item-sell" data-type="quote" data-id="${x.id}">Quote</button> <button class="btn sm primary" data-act="item-sell" data-type="invoice" data-id="${x.id}">Sell</button>` : `<button class="btn sm" data-act="item-receive" data-id="${x.id}">Restock</button>`}</td>
          </tr>`;
        }).join('')}</tbody></table>`;
  };
  draw();
  const search = $('#item-search');
  if (search) search.addEventListener('input', (e) => { itemQuery = e.target.value; draw(); });
}

function detailRow(d = {}) {
  return `<div class="det-row"><input data-dl value="${esc(d.label || '')}" placeholder="e.g. Serial no" list="detail-hints" aria-label="Detail name"><input data-dv value="${esc(d.value || '')}" placeholder="Value" aria-label="Detail value"><button type="button" class="icon-btn" title="Remove detail" data-act="modal-del-detail">${icon('x')}</button></div>`;
}

function itemModal(id) {
  const x = db.products.find((y) => y.id === id) || { name: '', code: '', cost: '', price: '', low: '', notes: '', onHand: 1, details: [] };
  const f = (l, k, o) => fld(l, 'name', k, x[k], o);
  modal(id ? 'Edit item' : 'Add item', `
    <div class="grid g4">
      ${f('Name', 'name', { cls: 'span4', req: true, ph: 'What it is — a product, part, vehicle or service' })}
      <div class="fld span4"><span>Details — add whatever you need (printed on the invoice)</span><div id="det-list">${(x.details || []).map(detailRow).join('')}</div>
        <button type="button" class="btn sm ghost det-add" data-act="modal-add-detail">${icon('plus')} Add detail</button></div>
      ${fld(id ? 'On hand now' : 'How many do you have?', 'name', 'onHand', x.onHand, { num: true, keepZero: true })}
      ${f('Cost each, excl. VAT (private)', 'cost', { num: true })}${f('Selling price', 'price', { num: true })}${f('Warn when down to', 'low', { num: true, ph: 'Off' })}
      ${f('Code / stock no (optional)', 'code')}${f('Extra note (optional, printed)', 'notes', { cls: 'span3', ph: 'Condition, warranty, anything else to print' })}
    </div>
    <p class="hint">Cost is private — it never appears on a quotation or invoice.${id ? ' Changing "On hand now" corrects the count, for example after a stock-take.' : ''}</p>
    ${id ? `<button type="button" class="btn danger" data-act="item-del" data-id="${id}">Remove from stock</button>` : ''}`,
  (data) => {
    if (!data.name.trim()) { toast('Give the item a name'); return false; }
    const details = $$('#det-list .det-row').map((r) => ({ label: $('[data-dl]', r).value.trim(), value: $('[data-dv]', r).value.trim() })).filter((d) => d.label || d.value);
    const rec = db.products.find((y) => y.id === id) || { id: uid(), addedAt: Date.now(), qtyIn: 0, sold: 0 };
    Object.assign(rec, { name: data.name.trim(), code: data.code.trim(), notes: data.notes, details, cost: num(data.cost), price: num(data.price), low: num(data.low) });
    // received = what should be on hand + what has (net) gone out on invoices
    rec.qtyIn = Math.round(num(data.onHand)) + num(rec.sold);
    if (!id) db.products.push(rec);
    saveDb(); route();
  }, { wide: true });
  if (!$('#detail-hints')) document.body.insertAdjacentHTML('beforeend', `<datalist id="detail-hints">${DETAIL_HINTS.map((h) => `<option value="${h}">`).join('')}</datalist>`);
}

function receiveModal(id) {
  const p = db.products.find((x) => x.id === id);
  modal(`Receive stock — ${p.name}`, `
    <div class="grid g2">${fld('How many came in?', 'name', 'qty', '', { num: true, req: true })}${fld('New cost each (optional)', 'name', 'cost', '', { num: true, ph: money(num(p.cost)) })}</div>
    <p class="hint">On hand now: <b>${p.onHand}</b></p>`,
  (data) => {
    const n = Math.round(num(data.qty));
    if (n <= 0) { toast('Enter how many came in'); return false; }
    p.qtyIn = num(p.qtyIn) + n;
    if (num(data.cost) > 0) p.cost = num(data.cost);
    saveDb(); toast(`${n} × ${p.name} added`); route();
  }, { submit: 'Add to stock' });
}

function productLine(p) {
  return { id: uid(), kind: 'general', productId: p.id, desc: p.name + (p.notes ? '\n' + p.notes : ''), details: structuredClone(p.details || []), qty: 1, price: num(p.price), cost: num(p.cost) > 0 ? num(p.cost) : '', discount: 0 };
}

/* ---------- customers ---------- */
let custQuery = '';
function viewCustomers() {
  const rows = db.customers.map((c) => {
    const docs = db.docs.filter((d) => d.customerId === c.id);
    return { c, n: docs.length, spent: docs.filter((d) => d.type === 'invoice').reduce((a, d) => a + calcDoc(d).total, 0), owed: docs.reduce((a, d) => a + outstanding(d), 0) };
  }).sort((a, b) => a.c.name.localeCompare(b.c.name));
  view.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">People</div><h1>Customers</h1></div>
      <button class="btn primary" data-act="cust-edit">${icon('plus')} Add customer</button></div>
    ${rows.length ? `<div class="item-bar"><input class="search" id="cust-search" type="search" placeholder="Search name, phone or email…" value="${esc(custQuery)}"><span class="dim">${rows.length} customer(s)</span></div>` : ''}
    <section class="card" id="cust-list"></section>`;
  const draw = () => {
    const q = custQuery.trim().toLowerCase();
    const list = rows.filter(({ c }) => !q || [c.name, c.phone, c.email].join(' ').toLowerCase().includes(q));
    $('#cust-list').innerHTML = !rows.length
      ? '<div class="empty"><b>No customers yet.</b><p>They are saved automatically the first time you invoice or quote someone.</p></div>'
      : !list.length ? '<div class="empty"><b>No matches.</b><p>Try a different search.</p></div>'
      : `<table class="tbl tbl-cust"><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th class="r">Documents</th><th class="r">Invoiced</th><th class="r">Owing</th><th></th></tr></thead><tbody>
        ${list.map(({ c, n, spent, owed }) => `<tr data-act="cust-edit" data-id="${c.id}">
          <td class="who"><b>${esc(c.name)}</b><span>${esc([c.phone, c.email].filter(Boolean).join(' · '))}</span></td>
          <td>${esc(c.phone)}</td><td class="dim">${esc(c.email)}</td><td class="r">${n}</td><td class="r">${money(spent)}</td>
          <td class="r">${owed > 0 ? `<b class="neg">${money(owed)}</b>` : '—'}</td>
          <td class="r nowrap"><button class="btn sm" data-act="cust-invoice" data-id="${c.id}">Invoice</button> <button class="icon-btn del-btn" title="Delete customer" aria-label="Delete ${esc(c.name)}" data-act="cust-del" data-id="${c.id}">${icon('trash')}</button></td>
        </tr>`).join('')}
        </tbody></table>`;
  };
  draw();
  const search = $('#cust-search');
  if (search) search.addEventListener('input', (e) => { custQuery = e.target.value; draw(); });
}

function customerModal(id) {
  const c = db.customers.find((x) => x.id === id) || {};
  const f = (l, k, o) => fld(l, 'name', k, c[k] || '', o);
  modal(id ? 'Edit customer' : 'Add customer', `
    <div class="grid g2">${f('Name', 'name', { req: true })}${f('Phone', 'phone')}${f('Email', 'email')}${f('ID / company reg no', 'idNo')}${f('Tax no', 'taxNo')}${f('Address', 'address', { area: 2, cls: 'span2' })}</div>
    ${id ? `<button type="button" class="btn danger" data-act="cust-del" data-id="${id}">${icon('trash')} Delete customer</button>` : ''}`,
  (data) => {
    if (id) Object.assign(c, data); else db.customers.push({ id: uid(), ...data });
    saveDb(); route();
  });
}

/* ---------- reports ---------- */
/* Invoices count as sales, refunds take sales and cost back off; quotations are shown separately. */
function profitReport(from, to) {
  const inRange = (d) => (!from || d.date >= from) && (!to || d.date <= to);
  const r = { sales: 0, covered: 0, cost: 0, gp: 0, vat: 0, invoices: 0, refunds: 0, missing: 0, months: {}, days: {}, items: {}, customers: {}, rows: [], quotes: { n: 0, sales: 0, covered: 0, cost: 0, gp: 0 } };
  const bump = (map, key, name, l, sign) => {
    const x = map[key] || (map[key] = { name, qty: 0, sales: 0, covered: 0, cost: 0, gp: 0, known: 0 });
    x.qty += sign * lineQty(l.it); x.sales += sign * l.sales;
    if (l.cost !== null) { x.known++; x.covered += sign * l.sales; x.cost += sign * l.cost; x.gp += sign * l.gp; }
  };
  for (const d of db.docs) {
    if (!inRange(d)) continue;
    const pr = docProfit(d);
    if (d.type === 'quote') {
      if (docStatus(d).label === 'Open') { r.quotes.n++; r.quotes.sales += pr.sales; r.quotes.covered += pr.covered; r.quotes.cost += pr.cost; r.quotes.gp += pr.gp; }
      continue;
    }
    const sign = d.type === 'refund' ? -1 : 1;
    if (sign > 0) r.invoices++; else r.refunds++;
    r.sales += sign * pr.sales; r.covered += sign * pr.covered; r.cost += sign * pr.cost; r.gp += sign * pr.gp;
    r.vat += sign * calcDoc(d).tax; r.missing += pr.missing;
    const m = d.date.slice(0, 7);
    const mm = r.months[m] || (r.months[m] = { sales: 0, covered: 0, cost: 0, gp: 0, known: 0 });
    mm.known += pr.lines.length - pr.missing;
    mm.sales += sign * pr.sales; mm.covered += sign * pr.covered; mm.cost += sign * pr.cost; mm.gp += sign * pr.gp;
    const dd = r.days[d.date] || (r.days[d.date] = { sales: 0, covered: 0, cost: 0, gp: 0 });
    dd.sales += sign * pr.sales; dd.covered += sign * pr.covered; dd.cost += sign * pr.cost; dd.gp += sign * pr.gp;
    for (const l of pr.lines) {
      const name = itemTitle(l.it).split('\n')[0];
      bump(r.items, l.it.productId || name.trim().toLowerCase(), name, l, sign);
      bump(r.customers, d.customerId || (d.customer.name || '').trim().toLowerCase(), d.customer.name || '—', l, sign);
      r.rows.push([d.date, DOC_TYPES[d.type].label, d.number, d.customer.name || '', name, sign * lineQty(l.it), sign * l.sales, l.cost === null ? '' : sign * l.cost, l.gp === null ? '' : sign * l.gp]);
    }
  }
  Object.assign(r, gpRatios(r.gp, r.covered, r.cost));
  return r;
}

let reportRange = 'month';
let reportFrom = '', reportTo = '';
function reportDates() {
  const t = today(), y = +t.slice(0, 4), m = +t.slice(5, 7);
  const ym = (yy, mo) => { const dt = new Date(yy, mo - 1, 1); return localISO(dt).slice(0, 7); };
  const last = (key) => localISO(new Date(+key.slice(0, 4), +key.slice(5, 7), 0));
  switch (reportRange) {
    case 'month': return [t.slice(0, 7) + '-01', t];
    case 'lastmonth': { const k = ym(y, m - 1); return [k + '-01', last(k)]; }
    case 'year': return [`${y}-01-01`, t];
    case '12m': return [ym(y, m - 11) + '-01', t];
    case 'all': return ['', ''];
    default: return [reportFrom, reportTo];
  }
}

function viewReports() {
  const [from, to] = reportDates();
  const r = profitReport(from, to);
  const ranges = [['month', 'This month'], ['lastmonth', 'Last month'], ['year', 'This year'], ['12m', 'Last 12 months'], ['all', 'All time'], ['custom', 'Custom']];
  const row = (name, x, extra = '') => `<tr><td class="who"><b>${esc(name)}</b>${extra}</td><td class="r">${money(x.sales)}</td><td class="r">${x.known ? money(x.cost) : '—'}</td><td class="r">${x.known ? `<b class="${x.gp < 0 ? 'neg' : ''}">${money(x.gp)}</b>` : '<span class="dim">no cost</span>'}</td><td class="r">${pct(gpRatios(x.gp, x.covered, x.cost).margin)}</td><td class="r">${pct(gpRatios(x.gp, x.covered, x.cost).markup)}</td></tr>`;
  const head = (first) => `<thead><tr><th>${first}</th><th class="r">Sales excl. VAT</th><th class="r">Cost</th><th class="r">GP</th><th class="r">GP %</th><th class="r">Markup</th></tr></thead>`;
  const months = Object.keys(r.months).sort().reverse();
  const items = Object.values(r.items).sort((a, b) => b.gp - a.gp || b.sales - a.sales);
  const custs = Object.values(r.customers).sort((a, b) => b.sales - a.sales);
  const empty = !r.invoices && !r.refunds;
  const pb = profitBuckets(r.days, from, to);
  view.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">Private — for you, never printed</div><h1>Reports</h1></div>
      <button class="btn" data-act="report-csv" ${empty ? 'disabled' : ''}>Download for Excel</button></div>
    <div class="item-bar"><div class="tabs">${ranges.map(([k, l]) => `<a href="#/reports" data-act="report-range" data-k="${k}" class="${k === reportRange ? 'on' : ''}">${l}</a>`).join('')}</div>
      ${reportRange === 'custom' ? `<label class="fld inline"><span>From</span><input type="date" id="rep-from" value="${esc(reportFrom)}"></label><label class="fld inline"><span>To</span><input type="date" id="rep-to" value="${esc(reportTo)}"></label>` : `<span class="dim">${from ? `${fmtDate(from)} – ${fmtDate(to)}` : 'Everything so far'}</span>`}</div>
    <div class="stats stats-6">
      <div class="stat stat-hero"><span>Gross profit</span><b>${money(r.gp)}</b><i>${pct(r.margin)} margin · ${pct(r.markup)} markup</i></div>
      <div class="stat"><span>Sales, excl. VAT</span><b>${money(r.sales)}</b><i>${r.invoices} invoice(s)${r.refunds ? ` · ${r.refunds} refund(s)` : ''}</i></div>
      <div class="stat"><span>Cost of sales</span><b>${money(r.cost)}</b><i>${r.invoices ? `average sale ${money(r.sales / Math.max(1, r.invoices))}` : '&nbsp;'}</i></div>
      <div class="stat"><span>${esc(db.settings.tax.name || 'VAT')} on sales</span><b>${money(r.vat)}</b><i>collected on invoices, less refunds</i></div>
    </div>
    ${r.missing ? `<p class="hint warn-line">${r.missing} invoice line(s) in this period have no cost, so they are left out of GP, margin and markup. Edit those invoices and add a cost to include them.</p>` : ''}
    ${empty ? `<section class="card"><div class="empty"><b>No sales in this period.</b><p>Reports fill in as you invoice. Add a cost to each line (it is never printed) to see GP and markup.</p></div></section>` : `
    <div class="chart-grid">
      <section class="card pad chart-card chart-wide"><div class="chart-head"><h3>Sales, cost and gross profit</h3><span class="dim">by ${pb.unit}</span></div><div class="viz-host" id="viz-cols"></div></section>
      <section class="card pad chart-card"><div class="chart-head"><h3>GP margin</h3><span class="dim">by ${pb.unit}</span></div><div class="viz-host" id="viz-margin"></div></section>
      <section class="card pad chart-card"><div class="chart-head"><h3>Top items by gross profit</h3></div>${rankBarsHtml(Object.values(r.items), 'No items with a cost in this period.')}</section>
      <section class="card pad chart-card"><div class="chart-head"><h3>Top customers by gross profit</h3></div>${rankBarsHtml(Object.values(r.customers), 'No customers with costed sales in this period.')}</section>
    </div>
    <div class="report-grid">
      <section class="card"><div class="card-head"><h3>By month</h3></div><table class="tbl tbl-rep">${head('Month')}<tbody>${months.map((k) => row(`${MONTHS[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`, r.months[k])).join('')}</tbody></table></section>
      <section class="card"><div class="card-head"><h3>By item</h3><span class="dim">best GP first</span></div><table class="tbl tbl-rep">${head('Item')}<tbody>${items.slice(0, 25).map((x) => row(x.name, x, `<span>${x.qty} sold</span>`)).join('')}</tbody></table></section>
      <section class="card"><div class="card-head"><h3>By customer</h3><span class="dim">biggest first</span></div><table class="tbl tbl-rep">${head('Customer')}<tbody>${custs.slice(0, 25).map((x) => row(x.name, x)).join('')}</tbody></table></section>
    </div>`}
    ${r.quotes.n ? `<section class="card pad quotes-gp"><h3>Open quotations in this period</h3><p>${r.quotes.n} quote(s) worth <b>${money(r.quotes.sales)}</b> excl. VAT, with <b>${money(r.quotes.gp)}</b> potential GP (${pct(gpRatios(r.quotes.gp, r.quotes.covered, r.quotes.cost).margin)} margin) if they are accepted.</p></section>` : ''}`;
  if (!empty) {
    redraw = () => { drawProfitColumns($('#viz-cols'), pb.buckets); drawMarginLine($('#viz-margin'), pb.buckets); };
    redraw();
  }
  const rf = $('#rep-from'), rt = $('#rep-to');
  if (rf) rf.addEventListener('change', () => { reportFrom = rf.value; viewReports(); });
  if (rt) rt.addEventListener('change', () => { reportTo = rt.value; viewReports(); });
}

function reportCsv() {
  const [from, to] = reportDates();
  const r = profitReport(from, to);
  const cell = (v) => (typeof v === 'number' ? v.toFixed(2).replace(/\.00$/, (m) => (Number.isInteger(v) ? '' : m)) : `"${String(v).replace(/"/g, '""')}"`);
  const lines = [['Date', 'Type', 'Number', 'Customer', 'Item', 'Qty', 'Sales excl VAT', 'Cost', 'GP'], ...r.rows].map((x) => x.map(cell).join(','));
  const name = `GP report ${from || 'start'} to ${to || today()}.csv`;
  downloadFile(new File(['﻿' + lines.join('\r\n')], name, { type: 'text/csv' }));
  toast('Report downloaded');
}

/* ---------- payments ---------- */
function paymentModal(id) {
  const d = db.docs.find((x) => x.id === id);
  modal(`Payment for ${d.number}`, `
    <div class="grid g2">
      ${fld('Amount', 'name', 'amount', outstanding(d), { num: true, req: true })}
      ${fld('Date', 'name', 'date', today(), { type: 'date' })}
      ${fld('Method', 'name', 'method', 'Bank transfer', { options: PAY_METHODS })}
      ${fld('Reference (optional)', 'name', 'ref', '')}
    </div><p class="hint">Balance owing: <b>${money(outstanding(d))}</b></p>`,
  (data) => {
    if (num(data.amount) <= 0) { toast('Enter an amount'); return false; }
    d.payments.push({ amount: num(data.amount), date: data.date || today(), method: data.method, ref: data.ref });
    saveDb(); toast('Payment recorded'); route();
  }, { submit: 'Record payment' });
}

/* ---------- settings ---------- */
function viewSettings() {
  const s = db.settings;
  const f = (label, path, o) => fld(label, 'data-s', path, getPath(s, path), o);
  const swatches = ['#0f4d3a', '#14294b', '#6b1d2a', '#8a6a3b', '#3b4a5a', '#151a18'];
  view.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">Changes save as you type</div><h1>Settings</h1></div></div>
    <div class="editor">
      <div class="ed-form">
        <section class="card pad"><h3>Company</h3><div class="grid g2">
          ${f('Company name', 'company.name')}${f('Tagline', 'company.tagline')}
          ${f('Phone', 'company.phone')}${f('Email', 'company.email')}
          ${f('Website', 'company.website')}${f('Company reg no', 'company.regNo')}
          ${f('Tax / VAT no', 'company.taxNo')}<div></div>
          ${f('Address', 'company.address', { area: 3, cls: 'span2' })}
        </div></section>

        <section class="card pad"><h3>Letterhead</h3>
          <div class="lh-opts">
            <div class="fld"><span>Logo</span><div class="logo-row">
              ${s.logo ? `<img src="${esc(s.logo)}" alt="">` : '<div class="logo-none">No logo — using monogram</div>'}
              <label class="btn">Upload<input type="file" id="logo-file" accept="image/*" hidden></label>
              ${s.logo ? '<button class="btn ghost" data-act="logo-clear">Remove</button>' : ''}
            </div></div>
            <div class="fld"><span>Accent colour</span><div class="swatches">
              ${swatches.map((c) => `<button class="sw ${c === s.accent ? 'on' : ''}" style="background:${c}" data-act="accent" data-c="${c}" aria-label="${c}"></button>`).join('')}
              <input type="color" data-s="accent" value="${esc(s.accent)}" title="Custom colour">
            </div></div>
            <div class="fld"><span>Style</span><div class="seg">
              ${[['slim', 'Slim'], ['band', 'Bold band'], ['centre', 'Centred']].map(([k, l]) => `<button class="${s.letterhead === k ? 'on' : ''}" data-act="lh-style" data-k="${k}">${l}</button>`).join('')}
            </div></div>
          </div>
          <div class="grid g2">${f('Footer line', 'footer')}
            ${f('Acceptance wording (next to signatures)', 'acceptText')}
            ${f('Queries line (printed above the footer)', 'contactLine', { cls: 'span2', ph: 'If you have any questions concerning this invoice, contact …' })}
            <div class="fld span2 checks"><span>Options</span>
              <label class="check"><input type="checkbox" data-s="signatures" ${s.signatures ? 'checked' : ''}> Show customer acceptance and signature lines</label>
              <label class="check"><input type="checkbox" data-s="eoe" ${s.eoe ? 'checked' : ''}> Print E&amp;OE under the total</label></div></div>
        </section>

        <section class="card pad"><h3>Money &amp; tax</h3><div class="grid g4">
          ${f('Currency symbol', 'currency', { ph: 'e.g. R, $, £, AED' })}
          ${f('Tax name', 'tax.name', { ph: 'VAT' })}
          ${f('Tax rate %', 'tax.rate', { num: true, ph: '0 = no tax' })}
          <div class="fld"><span>Pricing</span><label class="check"><input type="checkbox" data-s="tax.inclusive" ${s.tax.inclusive ? 'checked' : ''}> Prices include tax</label></div>
          ${f('Invoice due (days)', 'dueDays', { num: true, keepZero: true })}
          ${f('Quote valid (days)', 'validDays', { num: true, keepZero: true })}
        </div></section>

        <section class="card pad"><h3>Banking details</h3>
          ${f('Printed on invoices and quotations', 'bank', { area: 4, ph: 'Bank: …\nAccount name: …\nAccount no: …\nBranch code: …' })}
        </section>

        <section class="card pad"><h3>Default terms</h3>
          ${f('Invoices', 'terms.invoice', { area: 2 })}${f('Quotations', 'terms.quote', { area: 2 })}${f('Refunds', 'terms.refund', { area: 2 })}
        </section>

        <section class="card pad"><h3>Numbering</h3><div class="grid g3">
          ${['invoice', 'quote', 'refund'].map((t) => `<div class="numbox"><b>${DOC_TYPES[t].plural}</b>${f('Prefix', `numbering.${t}.prefix`)}${f('Next number', `numbering.${t}.next`, { num: true })}</div>`).join('')}
        </div></section>

        <section class="card pad" id="cloud-card">${cloudCard()}</section>
        ${lockCard()}

        <section class="card pad"><h3>Backup</h3>
          <p class="hint">Everything is stored on this computer, in this browser. Export a backup regularly and keep it somewhere safe (USB, Google Drive, email it to yourself).</p>
          <div class="addrow"><button class="btn primary" data-act="export">Export backup</button>
            <label class="btn">Restore backup or load setup file<input type="file" id="import-file" accept="application/json,.json" hidden></label></div>
          <p class="hint">${s.lastBackup ? `Last backup: ${fmtDate(s.lastBackup)}` : 'No backup made yet.'} · ${db.docs.length} documents, ${db.customers.length} customers, ${db.products.length} stock items.</p>
        </section>
      </div>
      <div class="ed-prev"><div class="prev-label">Your letterhead</div><div class="sheet-fit" id="preview"></div></div>
    </div>`;
  setPreview(renderSheet(sampleDoc()));
  $('#logo-file').addEventListener('change', (e) => readLogo(e.target.files[0]));
  $('#import-file').addEventListener('change', (e) => importBackup(e.target.files[0]));
}

function readLogo(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 520 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      db.settings.logo = cv.toDataURL('image/png');
      saveDb(); route();
    };
    img.onerror = () => toast('That file is not an image');
    img.src = r.result;
  };
  r.readAsDataURL(file);
}

function exportBackup() {
  db.settings.lastBackup = today();
  saveDb();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }));
  a.download = `${db.settings.company.name.replace(/[^\w]+/g, '-').toLowerCase()}-backup-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Backup downloaded');
  route();
}

function importBackup(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      // a setup file only fills in company details and preferences; it never touches records
      if (data.kind === 'nn-pos-setup' && data.settings) {
        mergeDeep(db.settings, data.settings);
        saveDb(); toast('Company details loaded'); route();
        return;
      }
      if (!data.settings || !Array.isArray(data.docs)) throw new Error('bad');
      if (!confirm(`Restore this backup (${data.docs.length} documents)? It replaces everything currently in the app.`)) return;
      db = mergeDeep(defaultData(), data);
      saveDb(); toast('Backup restored'); go('#/dashboard');
    } catch (e) { toast('That file is not a valid backup'); }
  };
  r.readAsText(file);
}

/* ---------- cloud sync ---------- */
function cloudCard() {
  const sy = Sync.status();
  if (sy.signedIn) {
    return `<h3>Cloud sync</h3>
      <p class="hint">Signed in as <b>${esc(sy.email)}</b>. Everything you do here is copied to the cloud and to any other device signed in with this account.</p>
      <p class="sync-line"><span class="dot ${sy.ok ? 'ok' : ''}"></span>${esc(sy.text)}</p>
      <div class="addrow"><button class="btn primary" data-act="sync-now">Sync now</button><button class="btn" data-act="new-pass">Change password</button><button class="btn ghost" data-act="sign-out">Sign out on this device</button></div>`;
  }
  return `<h3>Cloud sync</h3>
    <p class="hint">Use the same records on the office computer and the phone, with an automatic online copy. Sign in with the email and password you were given, on each device.</p>
    <div class="grid g2">
      <label class="fld"><span>Email</span><input type="email" id="cloud-email" autocomplete="username"></label>
      <label class="fld"><span>Password</span><input type="password" id="cloud-pass" autocomplete="current-password"></label>
    </div>
    <div class="addrow cloud-acts"><button class="btn primary" data-act="cloud-in">Sign in</button><button class="btn ghost" data-act="cloud-forgot">Forgot password?</button></div>`;
}

async function cloudAuth(email, password, btn) {
  email = (email || '').trim();
  if (!email || !password) { toast('Enter your email and password'); return false; }
  const label = btn && btn.textContent;
  if (btn) { btn.disabled = true; btn.textContent = 'Please wait…'; }
  try {
    await Sync.signIn(email, password);
    closeModal(); route();
    if (Sync.mustChange()) newPasswordModal(true);
    else toast('Signed in — records are syncing');
    return true;
  } catch (e) {
    toast(e instanceof TypeError ? 'No internet connection' : e.message);
    return false;
  } finally {
    if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = label; }
  }
}

function signInModal() {
  modal('Sign in', `
    <p class="hint">Use the email and password of the business account. Your records will appear on this device.</p>
    <div class="grid g2">${fld('Email', 'name', 'email', '', { type: 'email', req: true })}${fld('Password', 'name', 'password', '', { type: 'password', req: true })}</div>`,
  (data) => { cloudAuth(data.email, data.password, $('#modal-root .btn.primary')); return false; }, { submit: 'Sign in' });
}

/* first = a new account's first sign-in, which must choose its own password before carrying on */
function newPasswordModal(first) {
  modal(first ? 'Welcome — choose your own password' : 'Choose a new password', `
    <p class="hint">${first ? 'You signed in with a temporary password. Choose your own now; the temporary one stops working.' : ''} Use a long password that you do not use anywhere else.</p>
    <div class="grid g2">${fld('New password (10+ characters)', 'name', 'p1', '', { type: 'password', req: true })}${fld('Type it again', 'name', 'p2', '', { type: 'password', req: true })}</div>`,
  (data) => {
    if (data.p1.length < 10) { toast('Use at least 10 characters'); return false; }
    if (data.p1 !== data.p2) { toast('The two passwords do not match'); return false; }
    Sync.setPassword(data.p1).then(() => { closeModal(); toast('Password saved'); if (!db.settings.setupDone) route(); }).catch((e) => toast(e instanceof TypeError ? 'No internet connection' : e.message));
    return false;
  }, { submit: 'Save password' });
  // the compulsory version has no way out except choosing a password
  if (first) $$('#modal-root [data-act="close-modal"]').forEach((el) => { el.hidden = true; el.dataset.act = ''; });
}

function forgotModal() {
  modal('Forgot your password?', `
    <p class="hint">For security, passwords are reset by the person who set up this app. Ask them for a new temporary password, then sign in with it; you will be asked to choose your own straight away.</p>`, null);
}

/* ---------- app lock (PIN) ----------
   Keeps a casual pair of hands out of an unlocked phone or computer. The PIN is per device
   and is not a substitute for the device's own passcode. */
const PIN_KEY = 'nn-pos-pin';
const Lock = (() => {
  let hiddenAt = 0, fails = 0;
  const get = () => { try { return JSON.parse(localStorage.getItem(PIN_KEY) || 'null'); } catch (e) { return null; } };
  const available = () => !!(window.crypto && crypto.subtle);
  async function digest(salt, pin) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
    return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  async function set(pin) { const salt = uid() + uid(); localStorage.setItem(PIN_KEY, JSON.stringify({ salt, hash: await digest(salt, pin) })); }
  async function check(pin) { const p = get(); return !!p && p.hash === await digest(p.salt, pin); }
  function show() {
    if (!get() || !available() || $('#lock')) return;
    closeModal();
    document.body.classList.add('locked');
    const el = document.createElement('div');
    el.id = 'lock';
    el.innerHTML = `<form autocomplete="off"><div class="lock-mono">${esc(monogram(db.settings.company.name))}</div><h2>${esc(db.settings.company.name)}</h2><p>Enter your PIN to open</p>
      <input type="password" inputmode="numeric" maxlength="8" aria-label="PIN" autocomplete="off"><button class="btn primary block">Unlock</button><p class="lock-msg" role="alert"></p></form>`;
    document.body.appendChild(el);
    const input = $('input', el), msg = $('.lock-msg', el), btn = $('button', el);
    input.focus();
    $('form', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      if (btn.disabled) return;
      if (await check(input.value)) { fails = 0; el.remove(); document.body.classList.remove('locked'); return; }
      fails++; input.value = '';
      if (fails >= 5) {
        btn.disabled = true; msg.textContent = 'Too many tries. Wait 30 seconds.';
        setTimeout(() => { btn.disabled = false; msg.textContent = ''; fails = 0; }, 30000);
      } else msg.textContent = 'Wrong PIN';
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 120000) show();
  });
  return { has: () => !!get(), available, set, check, clear: () => localStorage.removeItem(PIN_KEY), show };
})();

function lockCard() {
  if (!Lock.available()) return '';
  return `<section class="card pad"><h3>App lock</h3>
    <p class="hint">${Lock.has() ? 'A PIN is asked for when the app opens on this device, and again after two minutes away.' : 'Ask for a PIN whenever the app opens on this device. Set it separately on each device.'} It stops someone who picks up an unlocked phone or computer; keep the device's own passcode on as well.</p>
    <div class="addrow">${Lock.has() ? '<button class="btn" data-act="pin-set">Change PIN</button><button class="btn ghost" data-act="pin-off">Turn off</button>' : '<button class="btn primary" data-act="pin-set">Set a PIN</button>'}</div></section>`;
}
function pinModal(turnOff) {
  const has = Lock.has();
  modal(turnOff ? 'Turn off app lock' : has ? 'Change PIN' : 'Set a PIN', `
    <div class="grid g2">${has ? fld('Current PIN', 'name', 'cur', '', { type: 'password', req: true }) : ''}${turnOff ? '' : fld('New PIN (4 to 8 digits)', 'name', 'pin', '', { type: 'password', req: true })}</div>
    ${turnOff ? '' : '<p class="hint">Forgotten PINs cannot be recovered. If that happens, clear this site\'s data in the browser and sign in to Cloud sync again; your records come back from the cloud.</p>'}`,
  (data) => {
    (async () => {
      if (has && !(await Lock.check(data.cur))) { toast('Current PIN is wrong'); return; }
      if (turnOff) { Lock.clear(); toast('App lock turned off'); }
      else {
        if (!/^\d{4,8}$/.test(data.pin)) { toast('Use 4 to 8 digits'); return; }
        await Lock.set(data.pin); toast('PIN set');
      }
      closeModal(); route();
    })();
    return false;
  }, { submit: turnOff ? 'Turn off' : 'Save PIN' });
}

/* called by sync.js */
function onSyncStatus() {
  const sy = Sync.status();
  const el = $('#side-status');
  if (el && sy.signedIn) { el.textContent = sy.text; el.previousElementSibling.classList.toggle('ok', sy.ok); }
  const line = $('#cloud-card .sync-line');
  if (line) line.innerHTML = `<span class="dot ${sy.ok ? 'ok' : ''}"></span>${esc(sy.text)}`;
}
function onSyncApplied() {
  // new records arrived from another device: refresh the screen unless the user is mid-edit
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
  if (/^#\/(new|edit)\//.test(location.hash) || typing || $('#modal-root').children.length) { renderSide(); return; }
  route();
}

/* A fresh device opens on sign-in, so the records are the same on every computer and phone. */
function welcomeModal() {
  modal(`Welcome to ${db.settings.company.name || 'your point of sale'}`, `
    <p class="hint">Sign in with your email and password. Your invoices, quotations, stock and letterhead are kept in sync across your computer and phone.</p>
    <div class="grid g2">${fld('Email', 'name', 'email', '', { type: 'email', req: true })}${fld('Password', 'name', 'password', '', { type: 'password', req: true })}</div>
    <p class="hint">Forgot your password? Ask the person who set up the app for a new temporary one.</p>
    <p class="hint"><a class="link" href="#" data-act="local-setup">Use without an account (this device only, no sync)</a></p>`,
  (data) => { cloudAuth(data.email, data.password, $('#modal-root .btn.primary')); return false; }, { submit: 'Sign in' });
  // this first screen can only be left by signing in or choosing this-device-only
  $$('#modal-root [data-act="close-modal"]').forEach((el) => { el.hidden = true; el.dataset.act = ''; });
}

function setupModal() {
  const s = db.settings;
  modal('Welcome — let\'s set up your letterhead', `
    <p class="hint">Two minutes now, and every invoice, quotation and refund comes out on your letterhead. You can change all of this later in Settings.</p>
    ${Sync.status().signedIn ? '' : '<p class="hint">Have an account? <a class="link" href="#" data-act="signin-modal">Sign in instead to sync your records</a>.</p>'}
    <div class="grid g2">
      ${fld('Company name', 'name', 'name', s.company.name, { req: true })}
      ${fld('Phone', 'name', 'phone', s.company.phone)}
      ${fld('Email', 'name', 'email', s.company.email)}
      ${fld('Currency symbol', 'name', 'currency', s.currency, { req: true, ph: 'e.g. R, $, £, AED' })}
      ${fld('Tax name', 'name', 'taxName', s.tax.name, { ph: 'VAT' })}
      ${fld('Tax rate % (0 if not registered)', 'name', 'taxRate', s.tax.rate, { num: true, keepZero: true })}
      ${fld('Address', 'name', 'address', s.company.address, { area: 2, cls: 'span2' })}
    </div>`,
  (data) => {
    Object.assign(s.company, { name: data.name.trim(), phone: data.phone, email: data.email, address: data.address });
    s.currency = data.currency.trim();
    s.tax.name = data.taxName.trim() || 'Tax';
    s.tax.rate = num(data.taxRate);
    s.setupDone = true;
    saveDb(); route();
  }, { submit: 'Start using the app' });
}

/* ---------- actions ---------- */
const ACT = {
  'close-modal': () => closeModal(),
  new: (t) => { pendingDraft = null; draft = null; go('#/new/' + t.dataset.type); },
  'open-doc': (t) => go('#/doc/' + t.dataset.id),
  print: (t) => printSheet(db.docs.find((x) => x.id === t.dataset.id)),
  'pdf-download': (t) => {
    const file = readyPdf(t.dataset.id);
    if (file) { downloadFile(file); toast('PDF downloaded'); }
  },
  'pdf-share': (t) => {
    const file = readyPdf(t.dataset.id);
    if (!file) return;
    navigator.share({ files: [file], title: file.name.replace(/\.pdf$/, '') }).catch((e) => {
      if (e && e.name === 'AbortError') return; // closed the share sheet
      downloadFile(file); toast('Sharing is not available here — the PDF was downloaded instead');
    });
  },
  'save-doc': (t) => saveDraft(!!t.dataset.print),
  'add-line': (t) => {
    draft.items.push({ id: uid(), kind: 'general', desc: '', details: [], qty: 1, price: 0, discount: 0 });
    dirty = true; renderLines(); refreshEditor();
    const inputs = $$('#lines .line:last-child input, #lines .line:last-child textarea');
    if (inputs[0]) inputs[0].focus();
  },
  'add-detail': (t) => {
    const it = draft.items[+t.dataset.i];
    (it.details = it.details || []).push({ label: '', value: '' });
    dirty = true; renderLines(); refreshEditor();
    const rows = $$(`#lines .line:nth-child(${+t.dataset.i + 1}) .det-row input[list]`);
    if (rows.length) rows[rows.length - 1].focus();
  },
  'del-detail': (t) => { draft.items[+t.dataset.i].details.splice(+t.dataset.j, 1); dirty = true; renderLines(); refreshEditor(); },
  'modal-add-detail': () => { $('#det-list').insertAdjacentHTML('beforeend', detailRow()); const r = $$('#det-list [data-dl]'); r[r.length - 1].focus(); },
  'modal-del-detail': (t) => { t.closest('.det-row').outerHTML = ''; },
  'del-line': (t) => { draft.items.splice(+t.dataset.i, 1); dirty = true; renderLines(); refreshEditor(); },
  'pick-stock': () => {
    const prods = [...db.products].sort((a, b) => (b.onHand > 0) - (a.onHand > 0) || a.name.localeCompare(b.name));
    modal('Add from stock', `
      ${prods.length > 6 ? '<input class="search pick-search" id="pick-search" type="search" placeholder="Search…">' : ''}
      ${prods.map((x) => `<button type="button" class="pickrow" data-act="choose-item" data-id="${x.id}"><span><b>${esc(x.name)}</b><i>${x.onHand > 0 ? `${x.onHand} in stock` : 'None in stock'}${[x.code, ...(x.details || []).filter((d) => d.value).slice(0, 2).map((d) => d.value)].filter(Boolean).map((v) => ' · ' + esc(v)).join('')}</i></span><strong>${money(num(x.price))}</strong></button>`).join('') || '<p class="quiet">Nothing in stock to add.</p>'}`, null);
    const ps = $('#pick-search');
    if (ps) ps.addEventListener('input', () => { const q = ps.value.toLowerCase(); $$('#modal-root .pickrow').forEach((el) => { el.hidden = !el.textContent.toLowerCase().includes(q); }); });
  },
  'choose-item': (t) => {
    const p = db.products.find((x) => x.id === t.dataset.id);
    const already = draft.items.find((it) => it.productId === p.id);
    if (already) already.qty = num(already.qty) + 1; else draft.items.push(productLine(p));
    dirty = true; closeModal(); renderLines(); refreshEditor();
  },
  pay: (t) => paymentModal(t.dataset.id),
  'pay-full': (t) => {
    const d = db.docs.find((x) => x.id === t.dataset.id);
    d.payments.push({ amount: outstanding(d), date: today(), method: 'Bank transfer', ref: '' });
    saveDb(); toast('Marked as paid'); route();
  },
  'del-pay': (t) => {
    if (!confirm('Remove this payment?')) return;
    db.docs.find((x) => x.id === t.dataset.id).payments.splice(+t.dataset.i, 1);
    saveDb(); route();
  },
  convert: (t) => {
    const q = db.docs.find((x) => x.id === t.dataset.id);
    const d = newDoc('invoice');
    Object.assign(d, { customer: { ...q.customer }, items: copyItems(q), discount: q.discount, taxEnabled: q.taxEnabled, taxRate: q.taxRate, taxInclusive: q.taxInclusive, notes: q.notes, refOf: q.id, refNumber: q.number });
    pendingDraft = d; go('#/new/invoice');
  },
  refund: (t) => {
    const inv = db.docs.find((x) => x.id === t.dataset.id);
    const d = newDoc('refund');
    Object.assign(d, { customer: { ...inv.customer }, items: copyItems(inv), discount: inv.discount, taxEnabled: inv.taxEnabled, taxRate: inv.taxRate, taxInclusive: inv.taxInclusive, refOf: inv.id, refNumber: inv.number });
    pendingDraft = d; go('#/new/refund');
  },
  dup: (t) => {
    const src = db.docs.find((x) => x.id === t.dataset.id);
    const d = newDoc(src.type);
    Object.assign(d, { customer: { ...src.customer }, items: copyItems(src).map((it) => (src.type === 'invoice' ? { ...it, vehicleId: '' } : it)), discount: src.discount, taxEnabled: src.taxEnabled, taxRate: src.taxRate, taxInclusive: src.taxInclusive, notes: src.notes, terms: src.terms });
    pendingDraft = d; go('#/new/' + src.type);
  },
  'del-doc': (t) => {
    const d = db.docs.find((x) => x.id === t.dataset.id);
    if (!confirm(`Delete ${d.number} for ${d.customer.name}? This cannot be undone.`)) return;
    db.docs = db.docs.filter((x) => x.id !== d.id);
    saveDb(); toast(`${d.number} deleted`); go('#/documents/' + d.type);
  },
  'report-range': (t, e) => {
    e.preventDefault();
    reportRange = t.dataset.k;
    if (reportRange === 'custom' && !reportFrom) { reportFrom = today().slice(0, 7) + '-01'; reportTo = today(); }
    viewReports();
  },
  'report-csv': () => reportCsv(),
  'stock-filter': (t, e) => { e.preventDefault(); stockFilter = t.dataset.k; viewItems(); },
  'item-edit': (t) => itemModal(t.dataset.id),
  'item-receive': (t) => receiveModal(t.dataset.id),
  'item-sell': (t) => {
    const type = t.dataset.type || 'invoice';
    const d = newDoc(type);
    d.items.push(productLine(db.products.find((x) => x.id === t.dataset.id)));
    pendingDraft = d; go('#/new/' + type);
  },
  'item-del': (t) => {
    const p = db.products.find((x) => x.id === t.dataset.id);
    if (!confirm(`Remove ${p.name} from stock? Invoices that include it are kept.`)) return;
    db.products = db.products.filter((x) => x.id !== p.id);
    saveDb(); route();
  },
  'cust-edit': (t) => customerModal(t.dataset.id),
  'cust-del': (t) => {
    const c = db.customers.find((x) => x.id === t.dataset.id);
    if (!c) return;
    const n = db.docs.filter((d) => d.customerId === c.id).length;
    const kept = n ? `\n\nTheir ${n} invoice(s), quotation(s) and refund(s) are kept and still show their name.` : '';
    if (!confirm(`Delete ${c.name} from your customers?${kept}`)) return;
    db.customers = db.customers.filter((x) => x.id !== c.id);
    saveDb(); toast(`${c.name} deleted`); route();
  },
  'cust-invoice': (t) => {
    const c = db.customers.find((x) => x.id === t.dataset.id);
    const d = newDoc('invoice');
    d.customer = { name: c.name, phone: c.phone || '', email: c.email || '', address: c.address || '', idNo: c.idNo || '', taxNo: c.taxNo || '' };
    pendingDraft = d; go('#/new/invoice');
  },
  accent: (t) => { db.settings.accent = t.dataset.c; saveDb(); route(); },
  'lh-style': (t) => { db.settings.letterhead = t.dataset.k; saveDb(); route(); },
  'logo-clear': () => { db.settings.logo = ''; saveDb(); route(); },
  export: () => exportBackup(),
  'signin-modal': (t, e) => { e.preventDefault(); signInModal(); },
  'local-setup': (t, e) => { e.preventDefault(); setupModal(); },
  'cloud-in': (t) => cloudAuth($('#cloud-email').value, $('#cloud-pass').value, t),
  'sync-now': () => { Sync.run(); toast('Syncing…'); },
  'new-pass': () => newPasswordModal(),
  'cloud-forgot': () => forgotModal(),
  'pin-set': () => pinModal(false),
  'pin-off': () => pinModal(true),
  'sign-out': () => {
    if (!confirm('Sign out on this device? Your records stay on this device and in the cloud.')) return;
    Sync.signOut(); route();
  },
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  // a button inside a clickable row wins over the row
  if (t.tagName === 'TR' && e.target.closest('button,a')) return;
  const fn = ACT[t.dataset.act];
  if (fn) { if (t.tagName === 'BUTTON') e.preventDefault(); fn(t, e); }
});

function readInput(el) {
  if (el.type === 'checkbox') return el.checked;
  if (el.hasAttribute('data-optnum')) return el.value.trim() === '' ? '' : num(el.value);
  if (el.hasAttribute('data-num')) return num(el.value);
  return el.value;
}

let saveTimer;
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.f && draft) {
    setPath(draft, el.dataset.f, readInput(el));
    dirty = true;
    refreshEditor();
  } else if (el.dataset.s) {
    setPath(db.settings, el.dataset.s, readInput(el));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveDb(); renderSide(); }, 250);
    setPreview(renderSheet(sampleDoc()));
  }
});

// picking a saved customer fills in the rest of their details
document.addEventListener('change', (e) => {
  if (e.target.dataset.f !== 'customer.name' || !draft) return;
  const c = db.customers.find((x) => x.name.toLowerCase() === e.target.value.trim().toLowerCase());
  if (!c) return;
  for (const k of ['phone', 'email', 'address', 'idNo', 'taxNo']) {
    draft.customer[k] = c[k] || '';
    const inp = $(`[data-f="customer.${k}"]`);
    if (inp) inp.value = c[k] || '';
  }
  refreshEditor();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#modal-root [data-act="close-modal"]')) closeModal();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && draft && /^#\/(new|edit)\//.test(location.hash)) { e.preventDefault(); saveDraft(false); }
});
window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
window.addEventListener('resize', fitSheets);
let redrawTimer;
window.addEventListener('resize', () => { clearTimeout(redrawTimer); redrawTimer = setTimeout(() => redraw && redraw(), 150); });
window.addEventListener('hashchange', route);

/* liquid glass: the light on a surface follows the pointer (mouse and trackpad only) */
if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let frame = 0, last = null;
  document.addEventListener('pointermove', (e) => {
    last = e;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const el = last.target.closest && last.target.closest('.card, .stat, .side, .modal');
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${last.clientX - r.left}px`);
      el.style.setProperty('--my', `${last.clientY - r.top}px`);
    });
  }, { passive: true });
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => {
    if (!$('#preview')) return;
    if (draft && /^#\/(new|edit)\//.test(location.hash)) refreshEditor(); else route();
  });
}

loadDb();
syncStock();
route();
Lock.show();
Sync.schedule(400);
// signed in with a temporary password but left before choosing a new one
if (Sync.mustChange()) newPasswordModal(true);
