'use strict';
/* NN Trading POS — profit charts (plain SVG, no library).
   Gross profit is the accent colour; cost is a recessive grey. Each column is one period's
   sales split into cost and gross profit, so its height is the sale. Hover or tap shows the
   figures; the same numbers are in the tables underneath. */

const SVGNS = 'http://www.w3.org/2000/svg';
const VIZ = { gap: 2, round: 4, maxBar: 24, tick: 11 };

/* ---------- small helpers ---------- */
function svgEl(tag, attrs, parent) {
  const el = document.createElementNS(SVGNS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(el);
  return el;
}
function niceStep(range, count) {
  const raw = range / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}
function niceScale(min, max, count) {
  if (min === max) { max = min + 1; }
  const step = niceStep(max - min, count);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { lo, hi, ticks };
}
/* axis money: in full under 10,000, compact above (one style per axis) */
function axisMoney(maxAbs) {
  const cur = db.settings.currency || '';
  return (v) => {
    const a = Math.abs(v), sign = v < 0 ? '−' : '';
    if (maxAbs < 10000) return sign + cur + Math.round(a).toLocaleString('en-US');
    if (maxAbs < 1e6) return sign + cur + (a / 1e3).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'k';
    return sign + cur + (a / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'm';
  };
}
/* column path: square at the baseline, rounded data-end */
function colPath(x, y0, w, y1, r) {
  const up = y1 < y0, h = Math.abs(y1 - y0);
  r = Math.min(r, w / 2, h);
  if (h < 0.5) return '';
  if (up) return `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`;
  return `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
}

/* width available inside the host, without its padding */
function hostWidth(host) {
  const cs = getComputedStyle(host);
  return host.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
}

/* ---------- one shared tooltip (text only, never innerHTML with data) ---------- */
function vizTip() {
  let t = document.getElementById('viz-tip');
  if (!t) { t = document.createElement('div'); t.id = 'viz-tip'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  return t;
}
function showTip(x, y, title, rows) {
  const t = vizTip();
  t.textContent = '';
  const h = document.createElement('div'); h.className = 'tip-title'; h.textContent = title; t.appendChild(h);
  for (const r of rows) {
    const row = document.createElement('div'); row.className = 'tip-row';
    const key = document.createElement('i'); key.className = 'tip-key' + (r.key ? '' : ' none'); if (r.key) key.style.background = r.key;
    const v = document.createElement('b'); v.textContent = r.value;
    const l = document.createElement('span'); l.textContent = r.label;
    row.append(key, v, l); t.appendChild(row);
  }
  t.classList.add('on');
  const w = t.offsetWidth, hgt = t.offsetHeight;
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, x + 14));
  const top = y - hgt - 12 < 8 ? y + 16 : y - hgt - 12;
  t.style.left = left + 'px'; t.style.top = top + 'px';
}
function hideTip() { const t = document.getElementById('viz-tip'); if (t) t.classList.remove('on'); }
window.addEventListener('scroll', hideTip, { passive: true });

function legend(items) {
  const lg = document.createElement('div'); lg.className = 'viz-legend';
  for (const it of items) {
    const s = document.createElement('span');
    const sw = document.createElement('i'); sw.className = 'sw ' + (it.cls || ''); if (it.color) sw.style.background = it.color;
    s.append(sw, document.createTextNode(it.label));
    lg.appendChild(s);
  }
  return lg;
}

/* ---------- 1. sales split into cost + gross profit, per period ---------- */
function drawProfitColumns(host, buckets) {
  host.textContent = '';
  const css = getComputedStyle(host);
  const C = { gp: css.getPropertyValue('--viz-gp').trim(), cost: css.getPropertyValue('--viz-cost').trim(), none: css.getPropertyValue('--viz-none').trim() };
  const anyNone = buckets.some((b) => b.sales - b.covered > 0.005);
  host.appendChild(legend([{ label: 'Gross profit', color: C.gp }, { label: 'Cost', color: C.cost }, ...(anyNone ? [{ label: 'Sales with no cost entered', color: C.none }] : [])]));
  const W = Math.max(260, hostWidth(host)), H = W < 520 ? 190 : 230;
  const tops = buckets.map((b) => Math.max(0, b.gp) + b.cost + Math.max(0, b.sales - b.covered));
  const lows = buckets.map((b) => Math.min(0, b.gp));
  const sc = niceScale(Math.min(0, ...lows), Math.max(1, ...tops), 4);
  const fmt = axisMoney(Math.max(Math.abs(sc.lo), Math.abs(sc.hi)));
  const padL = Math.max(...sc.ticks.map((v) => fmt(v).length)) * 6.6 + 10, padB = 24, padT = 10, padR = 6;
  const pw = W - padL - padR, ph = H - padT - padB;
  const y = (v) => padT + ph * (1 - (v - sc.lo) / (sc.hi - sc.lo));
  const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'viz', role: 'img',
    'aria-label': 'Sales split into cost and gross profit for each period. The figures are in the table below.' }, host);
  for (const v of sc.ticks) {
    svgEl('line', { x1: padL, x2: W - padR, y1: y(v), y2: y(v), class: v === 0 ? 'viz-base' : 'viz-grid' }, svg);
    const t = svgEl('text', { x: padL - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'viz-tick' }, svg); t.textContent = fmt(v);
  }
  const band = pw / buckets.length, bw = Math.max(2, Math.min(VIZ.maxBar, band * 0.62));
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(pw / 46))));
  buckets.forEach((b, i) => {
    const x = padL + band * i + (band - bw) / 2;
    // stack from the baseline: gross profit, then cost, then sales with no cost
    const segs = [];
    let acc = 0;
    if (b.gp >= 0) { segs.push({ v: b.gp, c: C.gp }); }
    segs.push({ v: b.cost, c: C.cost });
    const none = Math.max(0, b.sales - b.covered); if (none > 0.005) segs.push({ v: none, c: C.none });
    const live = segs.filter((s) => s.v > 0.005);
    live.forEach((s, k) => {
      const y0 = y(acc) - (k ? VIZ.gap / 2 : 0), y1 = y(acc + s.v) + (k < live.length - 1 ? VIZ.gap / 2 : 0);
      acc += s.v;
      if (y0 - y1 < 0.5) return;
      if (k === live.length - 1) svgEl('path', { d: colPath(x, y0, bw, y1, VIZ.round), fill: s.c }, svg);
      else svgEl('rect', { x, y: y1, width: bw, height: y0 - y1, fill: s.c }, svg);
    });
    if (b.gp < 0) svgEl('path', { d: colPath(x, y(0), bw, y(b.gp), VIZ.round), fill: C.gp, class: 'viz-loss' }, svg);
    if (i % every === 0 || i === buckets.length - 1 && buckets.length <= 12) {
      const t = svgEl('text', { x: padL + band * i + band / 2, y: H - 7, 'text-anchor': 'middle', class: 'viz-tick' }, svg); t.textContent = b.label;
    }
    // the whole band is the hover / tap / focus target
    const hit = svgEl('rect', { x: padL + band * i, y: padT, width: band, height: ph, class: 'viz-hit', tabindex: 0,
      'aria-label': `${b.title}: sales ${money(b.sales)}, cost ${money(b.cost)}, gross profit ${money(b.gp)}` }, svg);
    const tip = (cx, cy) => showTip(cx, cy, b.title, [
      { key: C.gp, value: money(b.gp), label: 'gross profit' },
      { key: C.cost, value: money(b.cost), label: 'cost' },
      ...(none > 0.005 ? [{ key: C.none, value: money(none), label: 'sales with no cost' }] : []),
      { value: money(b.sales), label: 'sales excl. VAT' },
      { value: pct(gpRatios(b.gp, b.covered, b.cost).margin), label: 'GP margin' },
    ]);
    hit.addEventListener('pointermove', (e) => { hit.classList.add('on'); tip(e.clientX, e.clientY); });
    hit.addEventListener('pointerdown', (e) => tip(e.clientX, e.clientY));
    hit.addEventListener('pointerleave', () => { hit.classList.remove('on'); hideTip(); });
    hit.addEventListener('focus', () => { const r = hit.getBoundingClientRect(); tip(r.left + r.width / 2, r.top + 20); });
    hit.addEventListener('blur', hideTip);
  });
}

/* ---------- 2. GP margin % over time (one series, crosshair) ---------- */
function drawMarginLine(host, buckets) {
  host.textContent = '';
  const pts = buckets.map((b, i) => ({ i, b, m: gpRatios(b.gp, b.covered, b.cost).margin }));
  const vals = pts.filter((p) => p.m !== null).map((p) => p.m);
  if (!vals.length) { host.innerHTML = '<p class="quiet">Add costs to your invoice lines to see the margin trend.</p>'; return; }
  const css = getComputedStyle(host); const col = css.getPropertyValue('--viz-gp').trim();
  const W = Math.max(260, hostWidth(host)), H = W < 520 ? 170 : 200;
  const sc = niceScale(Math.min(0, ...vals), Math.max(10, ...vals), 4);
  const padL = 46, padB = 24, padT = 14, padR = 46;
  const pw = W - padL - padR, ph = H - padT - padB, band = pw / buckets.length;
  const x = (i) => padL + band * i + band / 2, y = (v) => padT + ph * (1 - (v - sc.lo) / (sc.hi - sc.lo));
  const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'viz', role: 'img', 'aria-label': 'Gross profit margin for each period. The figures are in the table below.' }, host);
  for (const v of sc.ticks) {
    svgEl('line', { x1: padL, x2: W - padR, y1: y(v), y2: y(v), class: v === 0 ? 'viz-base' : 'viz-grid' }, svg);
    const t = svgEl('text', { x: padL - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'viz-tick' }, svg); t.textContent = `${Math.round(v)}%`;
  }
  // line with gaps where a period has no costed sales; light wash underneath
  let d = '', area = '', run = [];
  const flush = () => {
    if (run.length > 1) area += `M${x(run[0].i)},${y(Math.max(0, sc.lo))}` + run.map((p) => `L${x(p.i)},${y(p.m)}`).join('') + `L${x(run[run.length - 1].i)},${y(Math.max(0, sc.lo))}Z`;
    run = [];
  };
  pts.forEach((p) => {
    if (p.m === null) { flush(); return; }
    d += (run.length ? 'L' : 'M') + `${x(p.i)},${y(p.m)}`; run.push(p);
  });
  flush();
  if (area) svgEl('path', { d: area, fill: col, opacity: 0.1 }, svg);
  svgEl('path', { d, fill: 'none', stroke: col, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
  const real = pts.filter((p) => p.m !== null);
  const showDots = real.length <= 24;
  for (const p of real) if (showDots || p === real[real.length - 1]) svgEl('circle', { cx: x(p.i), cy: y(p.m), r: 4, fill: col, class: 'viz-dot' }, svg);
  const last = real[real.length - 1];
  const lt = svgEl('text', { x: x(last.i) + 8, y: y(last.m) + 4, class: 'viz-end' }, svg); lt.textContent = pct(last.m);
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(pw / 46))));
  buckets.forEach((b, i) => { if (i % every === 0) { const t = svgEl('text', { x: x(i), y: H - 7, 'text-anchor': 'middle', class: 'viz-tick' }, svg); t.textContent = b.label; } });
  // crosshair: snaps to the nearest period that has a value
  const cross = svgEl('line', { x1: 0, x2: 0, y1: padT, y2: padT + ph, class: 'viz-cross' }, svg);
  const ring = svgEl('circle', { r: 5, fill: col, class: 'viz-dot viz-focus' }, svg);
  const over = svgEl('rect', { x: padL, y: padT, width: pw, height: ph, class: 'viz-hit', tabindex: 0, 'aria-label': `Latest GP margin ${pct(last.m)}` }, svg);
  const at = (clientX, clientY) => {
    const r = svg.getBoundingClientRect(), px = clientX - r.left;
    let best = real[0];
    for (const p of real) if (Math.abs(x(p.i) - px) < Math.abs(x(best.i) - px)) best = p;
    cross.setAttribute('x1', x(best.i)); cross.setAttribute('x2', x(best.i)); cross.classList.add('on');
    ring.setAttribute('cx', x(best.i)); ring.setAttribute('cy', y(best.m)); ring.classList.add('on');
    showTip(clientX, clientY, best.b.title, [{ key: col, value: pct(best.m), label: 'GP margin' }, { value: money(best.b.gp), label: 'gross profit' }, { value: money(best.b.sales), label: 'sales excl. VAT' }]);
  };
  over.addEventListener('pointermove', (e) => at(e.clientX, e.clientY));
  over.addEventListener('pointerdown', (e) => at(e.clientX, e.clientY));
  over.addEventListener('pointerleave', () => { cross.classList.remove('on'); ring.classList.remove('on'); hideTip(); });
  over.addEventListener('focus', () => { const r = svg.getBoundingClientRect(); at(r.left + x(last.i), r.top + y(last.m)); });
  over.addEventListener('blur', () => { cross.classList.remove('on'); ring.classList.remove('on'); hideTip(); });
}

/* ---------- 3. ranked bars (top items / customers by gross profit) ---------- */
function rankBarsHtml(list, emptyText) {
  const rows = list.filter((x) => x.known).sort((a, b) => b.gp - a.gp).slice(0, 8);
  if (!rows.length) return `<p class="quiet">${emptyText}</p>`;
  const max = Math.max(1, ...rows.map((x) => x.gp));
  return `<div class="rank">${rows.map((x) => `<div class="rank-row" title="${esc(x.name)}: gross profit ${esc(money(x.gp))}, ${esc(pct(gpRatios(x.gp, x.covered, x.cost).margin))} margin">
      <span class="rank-name">${esc(x.name)}</span>
      <span class="rank-track">${x.gp > 0 ? `<i style="width:${Math.max(1.5, (x.gp / max) * 100).toFixed(1)}%"></i>` : ''}</span>
      <b class="rank-val ${x.gp < 0 ? 'neg' : ''}">${esc(money(x.gp))}</b></div>`).join('')}</div>`;
}

/* ---------- periods: days, weeks or months depending on the span ---------- */
function profitBuckets(byDay, from, to) {
  const days = Object.keys(byDay).sort();
  const start = from || days[0] || today(), end = to || days[days.length - 1] || today();
  const span = Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1;
  const unit = span <= 31 ? 'day' : span <= 120 ? 'week' : 'month';
  const d0 = new Date(start + 'T12:00:00');
  if (unit === 'week') d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7)); // Monday
  if (unit === 'month') d0.setDate(1);
  const out = [], index = {};
  const step = (dt) => { if (unit === 'day') dt.setDate(dt.getDate() + 1); else if (unit === 'week') dt.setDate(dt.getDate() + 7); else dt.setMonth(dt.getMonth() + 1); };
  for (const dt = new Date(d0); localISO(dt) <= end; step(dt)) {
    const iso = localISO(dt), key = unit === 'month' ? iso.slice(0, 7) : iso;
    const yr = unit === 'month' && span > 370 ? ` ${String(dt.getFullYear()).slice(2)}` : '';
    const label = unit === 'month' ? MONTHS[dt.getMonth()] + yr : `${dt.getDate()} ${MONTHS[dt.getMonth()]}`;
    const title = unit === 'day' ? fmtDate(iso) : unit === 'week' ? `Week of ${fmtDate(iso)}` : `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
    index[key] = out.length;
    out.push({ key, label, title, sales: 0, covered: 0, cost: 0, gp: 0 });
  }
  for (const day of days) {
    if ((from && day < from) || (to && day > to)) continue;
    let key = day;
    if (unit === 'month') key = day.slice(0, 7);
    if (unit === 'week') { const dt = new Date(day + 'T12:00:00'); dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7)); key = localISO(dt); }
    const b = out[index[key]]; if (!b) continue;
    const v = byDay[day];
    b.sales += v.sales; b.covered += v.covered; b.cost += v.cost; b.gp += v.gp;
  }
  return { unit, buckets: out };
}
