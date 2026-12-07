'use strict';
/* NN Trading POS — renders a document on the company letterhead (A4) */

function monogram(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '··';
  if (words[0].length <= 3) return words[0].toUpperCase();
  return words.slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

/* accent mixed with white, as a plain hex colour */
function softTint(hex, amount) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#eef3f0';
  const n = parseInt(m[1], 16);
  const mix = (c) => Math.round(c * amount + 255 * (1 - amount)).toString(16).padStart(2, '0');
  return '#' + mix(n >> 16) + mix((n >> 8) & 255) + mix(n & 255);
}

function docTitle(d) {
  if (d.type === 'quote') return 'Quotation';
  if (d.type === 'refund') return 'Credit Note';
  return d.taxEnabled && num(d.taxRate) > 0 ? 'Tax Invoice' : 'Invoice';
}

function nl2br(s) { return esc(s).replace(/\n/g, '<br>'); }

function renderSheet(d) {
  const s = db.settings, co = s.company, c = calcDoc(d), T = DOC_TYPES[d.type];
  const st = d.id ? docStatus(d) : null;
  const taxName = esc(s.tax.name || 'Tax');
  const cust = d.customer || {};

  const contact = [
    co.address && `<div>${nl2br(co.address)}</div>`,
    (co.phone || co.email) && `<div>${[co.phone && `<b>T</b> ${esc(co.phone)}`, co.email && `<b>E</b> ${esc(co.email)}`].filter(Boolean).join('&ensp;')}</div>`,
    co.website && `<div><b>W</b> ${esc(co.website)}</div>`,
    co.taxNo && `<div><b>${taxName} no</b> ${esc(co.taxNo)}</div>`,
  ].filter(Boolean).join('');

  const mark = s.logo
    ? `<img class="lh-logo" src="${esc(s.logo)}" alt="">`
    : `<div class="lh-mono">${esc(monogram(co.name))}</div>`;

  const meta = [
    ['Date', fmtDate(d.date)],
    T.dateLabel && d.dueDate ? [T.dateLabel, fmtDate(d.dueDate)] : null,
    d.reference ? ['Reference', esc(d.reference)] : null,
    d.refNumber ? [d.type === 'refund' ? 'Against invoice' : 'Quotation', esc(d.refNumber)] : null,
  ].filter(Boolean).map(([k, v]) => `<div class="meta-row"><span>${k}</span><b>${v}</b></div>`).join('');

  const custLines = [
    cust.address && nl2br(cust.address),
    [cust.phone, cust.email].filter(Boolean).map(esc).join(' · '),
    [cust.idNo && `ID / Reg no: ${esc(cust.idNo)}`, cust.taxNo && `${taxName} no: ${esc(cust.taxNo)}`].filter(Boolean).join(' · '),
  ].filter(Boolean).map((l) => `<div>${l}</div>`).join('');

  const rowHtml = d.items.map((it, i) => {
    let body;
    if (it.kind === 'vehicle') {
      const v = it.vehicle || {};
      const specs = [
        ['VIN', v.vin], ['Reg', v.reg], ['Mileage', v.mileage && `${Number(String(v.mileage).replace(/[^\d.]/g, '')).toLocaleString('en-US')} ${s.distanceUnit || 'km'}`],
        ['Colour', v.colour], ['Engine no', v.engineNo],
      ].filter(([, val]) => val).map(([k, val]) => `<span class="spec"><i>${k}</i>${esc(val)}</span>`).join('');
      body = `<div class="it-title">${esc(vTitle(v))}</div>${specs ? `<div class="specs">${specs}</div>` : ''}${it.desc ? `<div class="it-note">${nl2br(it.desc)}</div>` : ''}`;
    } else {
      const [first, ...rest] = String(it.desc || '').split('\n');
      const specs = (it.details || []).filter((x) => x && String(x.value || '').trim())
        .map((x) => `<span class="spec">${x.label ? `<i>${esc(x.label)}</i>` : ''}${esc(x.value)}</span>`).join('');
      body = `<div class="it-title">${esc(first || 'Item')}</div>${specs ? `<div class="specs">${specs}</div>` : ''}${rest.length ? `<div class="it-note">${nl2br(rest.join('\n'))}</div>` : ''}`;
    }
    const qty = it.kind === 'vehicle' ? 1 : num(it.qty);
    return `<tr>
      <td class="c-n">${String(i + 1).padStart(2, '0')}</td>
      <td>${body}</td>
      <td class="r">${qty}</td>
      <td class="r">${fmtNum(num(it.price))}</td>
      ${c.hasLineDisc ? `<td class="r">${num(it.discount) > 0 ? '−' + fmtNum(num(it.discount)) : ''}</td>` : ''}
      <td class="r"><b>${fmtNum(c.lines[i])}</b></td>
    </tr>`;
  });
  const emptyRow = `<tr><td></td><td class="it-empty" colspan="${c.hasLineDisc ? 5 : 4}">No items yet</td></tr>`;

  const tot = [];
  if (c.discount > 0) {
    tot.push(`<div class="t-row"><span>Subtotal</span><span>${money(c.itemsTotal)}</span></div>`);
    tot.push(`<div class="t-row"><span>Discount</span><span>−${money(c.discount)}</span></div>`);
  }
  if (c.rate > 0) {
    tot.push(`<div class="t-row"><span>Total excl. ${taxName}</span><span>${money(c.subtotal)}</span></div>`);
    tot.push(`<div class="t-row"><span>${taxName} @ ${c.rate}%</span><span>${money(c.tax)}</span></div>`);
  }
  tot.push(`<div class="t-row t-total"><span>${d.type === 'refund' ? 'Total refund' : 'Total'}</span><span>${money(c.total)}</span></div>`);
  if (s.eoe && d.type !== 'refund') tot.push('<div class="t-row t-small"><span></span><span>E&amp;OE</span></div>');
  if (d.type === 'invoice' && c.paid > 0) {
    tot.push(`<div class="t-row"><span>Paid</span><span>−${money(c.paid)}</span></div>`);
    tot.push(`<div class="t-row t-due"><span>Balance due</span><span>${money(Math.max(0, c.balance))}</span></div>`);
  }

  const left = [];
  if (d.type === 'refund') {
    if (d.reason) left.push(`<div class="blk"><h4>Reason for refund</h4><p>${nl2br(d.reason)}</p></div>`);
    if (d.refundMethod) left.push(`<div class="blk"><h4>Refunded by</h4><p>${esc(d.refundMethod)}</p></div>`);
  }
  if (d.type === 'invoice' && (d.payments || []).length) {
    left.push(`<div class="blk"><h4>Payments received</h4>${d.payments.map((p) => `<p class="payline"><span>${fmtDate(p.date)} · ${esc(p.method)}${p.ref ? ' · ' + esc(p.ref) : ''}</span><b>${money(num(p.amount))}</b></p>`).join('')}</div>`);
  }
  if (d.type !== 'refund' && s.bank) left.push(`<div class="blk"><h4>Banking details</h4><p class="bank">${String(s.bank).split('\n').filter((l) => l.trim()).map((l) => `<span>${esc(l)}</span>`).join('')}</p></div>`);
  if (d.notes) left.push(`<div class="blk"><h4>Notes</h4><p>${nl2br(d.notes)}</p></div>`);

  const stamp = st && d.type === 'invoice' && (st.label === 'Paid' || st.label === 'Refunded')
    ? `<div class="stamp ${st.label === 'Refunded' ? 'stamp-ref' : ''}">${st.label}</div>` : '';

  const sigs = s.signatures ? `<div class="sigs">
      <p class="sigs-head">For and on behalf of <b>${esc(cust.name) || 'the customer'}</b>${s.acceptText ? ` — ${esc(s.acceptText)}` : ''}</p>
      <div><span></span><em>Print name</em></div>
      <div><span></span><em>Signature</em></div>
      <div><span></span><em>Date</em></div>
    </div>` : '';

  const legal = co.regNo ? `Reg no ${esc(co.regNo)}` : '';

  const parts = {
    attrs: `class="sheet lh-${esc(s.letterhead)}" style="--accent:${esc(s.accent)};--on-accent:${onAccent(s.accent)};--soft:${softTint(s.accent, 0.08)}"`,
    top: `<header class="lh">
      <div class="lh-brand">${mark}<div><div class="lh-name">${esc(co.name)}</div>${co.tagline ? `<div class="lh-tag">${esc(co.tagline)}</div>` : ''}</div></div>
      <div class="lh-contact">${contact}</div>
    </header>
    <div class="lh-rule"></div>
    <section class="doc-head">
      <div class="doc-left">
        <div class="doc-titlerow"><div class="doc-title">${docTitle(d)}</div><div class="plate">${esc(d.number || '—')}</div></div>
        <section class="party">
          <h4>${T.party}</h4>
          <div class="party-name">${esc(cust.name) || '<span class="ghost">Customer name</span>'}</div>
          <div class="party-lines">${custLines}</div>
        </section>
      </div>
      <div class="meta">${meta}</div>
    </section>`,
    cont: `<header class="cont-head">
      <div><span class="cont-co">${esc(co.name)}</span><span class="cont-doc">${docTitle(d)} ${esc(d.number || '')} · continued</span></div>
      <span class="cont-cust">${esc(cust.name)}</span>
    </header>
    <div class="lh-rule"></div>`,
    thead: `<thead><tr><th class="c-n">#</th><th>Description</th><th class="r">Qty</th><th class="r">Unit price</th>${c.hasLineDisc ? '<th class="r">Discount</th>' : ''}<th class="r">Amount</th></tr></thead>`,
    rows: rowHtml,
    emptyRow,
    end: `<section class="summary">
      <div class="sum-left">${left.join('')}</div>
      <div class="totals">${tot.join('')}${stamp}</div>
    </section>
    ${sigs}
    ${d.terms ? `<div class="terms"><h4>Terms</h4><p>${nl2br(d.terms)}</p></div>` : ''}
    ${s.contactLine ? `<p class="queries">${nl2br(s.contactLine)}</p>` : ''}`,
    foot: esc(s.footer),
    legal,
  };
  return buildPages(parts, planPages(parts));
}

/* ---------- pages ----------
   Every page is a fixed A4 sheet (794 x 1123 px) that never stretches or shrinks.
   Up to ITEMS_PER_PAGE items per page; the totals, signatures and terms go on the last page.
   If something does not fit, the last item on that page moves to the next one. */
const ITEMS_PER_PAGE = 10;
const PAGE_H = 1123;

function buildPages(parts, plan) {
  const total = plan.length;
  return `<div class="sheet-stack">${plan.map((idx, p) => {
    const first = p === 0, last = p === total - 1;
    const rows = idx.map((i) => parts.rows[i]).join('') || (first && !parts.rows.length ? parts.emptyRow : '');
    const table = rows ? `<table class="items">${parts.thead}<tbody>${rows}</tbody></table>` : '';
    const pageNo = total > 1 ? `Page ${p + 1} of ${total}` : '';
    return `<article ${parts.attrs.replace('class="sheet ', `class="sheet${last ? ' last' : ''} `)}>
      ${first ? parts.top : parts.cont}
      ${table}
      ${last ? parts.end : `<p class="cont-note">Continued on page ${p + 2}</p>`}
      <footer class="sheet-foot"><span>${parts.foot}</span><span>${[parts.legal, pageNo].filter(Boolean).join(' · ')}</span></footer>
    </article>`;
  }).join('')}</div>`;
}

/* split the items over pages, checking the real height of each page */
let pageMeasure = null;
function planPages(parts) {
  const n = parts.rows.length;
  const plan = [];
  for (let i = 0; i < n; i += ITEMS_PER_PAGE) plan.push(Array.from({ length: Math.min(ITEMS_PER_PAGE, n - i) }, (_, k) => i + k));
  if (!plan.length) plan.push([]);
  if (typeof document === 'undefined' || !document.body) return plan;
  if (!pageMeasure || !pageMeasure.isConnected) {
    pageMeasure = document.createElement('div');
    pageMeasure.className = 'page-measure';
    pageMeasure.setAttribute('aria-hidden', 'true');
    document.body.appendChild(pageMeasure);
  }
  // keep every page at or under the item limit by pushing extras forward
  const cascade = () => {
    for (let k = 0; k < plan.length; k++) {
      while (plan[k].length > ITEMS_PER_PAGE) {
        if (!plan[k + 1]) plan.push([]);
        plan[k + 1].unshift(plan[k].pop());
      }
    }
  };
  for (let guard = 0; guard < 4 * n + 8; guard++) {
    pageMeasure.innerHTML = buildPages(parts, plan);
    const pages = pageMeasure.querySelectorAll('.sheet');
    let k = -1;
    for (let i = 0; i < pages.length; i++) if (pages[i].scrollHeight > PAGE_H + 1) { k = i; break; }
    if (k < 0) break;
    if (plan[k].length > 1) {
      // move this page's last item to the next page
      if (!plan[k + 1]) plan.push([]);
      plan[k + 1].unshift(plan[k].pop());
      cascade();
    } else if (k === plan.length - 1 && plan[k].length === 1 && k > 0 && plan[k - 1].length < ITEMS_PER_PAGE) {
      break; // a single very tall item: nothing more to do
    } else if (k === plan.length - 1 && plan[k].length === 1) {
      plan.push([]); // the totals go on a page of their own
    } else {
      break; // one item taller than a page: leave it
    }
  }
  pageMeasure.textContent = '';
  return plan;
}

function sampleDoc() {
  const d = newDoc('invoice');
  d.number = peekNumber('invoice');
  d.customer = { name: 'Sample Customer', phone: '000 000 0000', email: 'customer@example.com', address: '12 Example Street\nYour City', idNo: '', taxNo: '' };
  d.items = [
    { id: 'a', kind: 'general', desc: 'Sample product', details: [{ label: 'Serial no', value: 'SN-104552' }, { label: 'Colour', value: 'Black' }], qty: 2, price: 4500, discount: 0 },
    { id: 'b', kind: 'general', desc: 'Delivery and installation', details: [], qty: 1, price: 850, discount: 0 },
  ];
  return d;
}
