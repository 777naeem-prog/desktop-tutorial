'use strict';
/* NN Trading POS — a one-page A4 PDF of a document, made in the browser.
   The letterhead sheet is drawn to an image (html2canvas), shrunk if a long document
   would not otherwise fit, and wrapped in a single-page PDF. Because it does not go
   through the phone's or computer's print settings, it is always exactly one A4 page. */

const PDF_W = 595.28, PDF_H = 841.89; // A4 in points
const SHEET_W = 794, SHEET_H = 1123;   // A4 at 96 px per inch, the sheet's design size
const PDF_SCALE = 2;                    // pixels per CSS pixel: sharp when zoomed, small enough for WhatsApp

function pdfFileName(d) {
  const who = (d.customer && d.customer.name) || DOC_TYPES[d.type].label;
  return `${d.number} ${who}`.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim() + '.pdf';
}

/* the sheet as a canvas exactly one A4 page in proportion */
async function sheetCanvas(d) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const host = document.createElement('div');
  host.className = 'pdf-host';
  host.innerHTML = renderSheet(d);
  document.body.appendChild(host);
  try {
    const sheet = host.firstElementChild;
    const h = Math.max(SHEET_H, Math.ceil(sheet.getBoundingClientRect().height));
    const shot = await html2canvas(sheet, {
      scale: PDF_SCALE, backgroundColor: '#ffffff', logging: false,
      width: SHEET_W, height: h, windowWidth: SHEET_W, windowHeight: h, scrollX: 0, scrollY: 0,
    });
    const out = document.createElement('canvas');
    out.width = SHEET_W * PDF_SCALE; out.height = SHEET_H * PDF_SCALE;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, out.width, out.height);
    // a document longer than one page is shrunk to fit, and centred
    const k = Math.min(out.width / shot.width, out.height / shot.height);
    const w = shot.width * k, hh = shot.height * k;
    ctx.drawImage(shot, (out.width - w) / 2, 0, w, hh);
    return out;
  } finally {
    host.remove();
  }
}

/* minimal single-page PDF holding one JPEG that fills an A4 page */
function jpegToPdf(jpeg, pxW, pxH, title) {
  const enc = new TextEncoder();
  const parts = [], at = [];
  let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, dict, stream) => {
    at[n] = len;
    push(`${n} 0 obj\n${dict}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  const text = (s) => String(s).replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, '\\$&');
  const draw = enc.encode(`q ${PDF_W} 0 0 ${PDF_H} 0 0 cm /Im0 Do Q`);
  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_W} ${PDF_H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  obj(5, `<< /Length ${draw.length} >>`, draw);
  obj(6, `<< /Title (${text(title)}) /Producer (NN Trading POS) >>`);
  const xref = len;
  let table = 'xref\n0 7\n0000000000 65535 f \n';
  for (let n = 1; n <= 6; n++) table += `${String(at[n]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

/* → a File ready to download or share */
async function docPdfFile(d) {
  const canvas = await sheetCanvas(d);
  const blob = await new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('Could not draw the page'))), 'image/jpeg', 0.9));
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  const name = pdfFileName(d);
  return new File([jpegToPdf(jpeg, canvas.width, canvas.height, name.replace(/\.pdf$/, ''))], name, { type: 'application/pdf' });
}

function canShareFiles() {
  try {
    return !!(navigator.canShare && navigator.share && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }));
  } catch (e) { return false; }
}

function downloadFile(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
