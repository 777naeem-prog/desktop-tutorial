'use strict';
/* NN Trading POS — an A4 PDF of a document, made in the browser.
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

/* each A4 page of the document as a canvas */
async function sheetCanvases(d) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const tmp = document.createElement('div');
  tmp.innerHTML = renderSheet(d);
  const pages = [...tmp.querySelectorAll('.sheet')];
  const host = document.createElement('div');
  host.className = 'pdf-host';
  document.body.appendChild(host);
  const out = [];
  try {
    for (const page of pages) {
      host.textContent = '';
      host.appendChild(page);
      out.push(await html2canvas(page, {
        scale: PDF_SCALE, backgroundColor: '#ffffff', logging: false,
        width: SHEET_W, height: SHEET_H, windowWidth: SHEET_W, windowHeight: SHEET_H, scrollX: 0, scrollY: 0,
      }));
    }
  } finally {
    host.remove();
  }
  return out;
}

/* minimal PDF: one A4 page per JPEG, each filling its page */
function jpegsToPdf(images, title) {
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
  // objects: 1 catalog, 2 page tree, then three per page (page, image, contents), then info
  const pageObj = (i) => 3 + i * 3;
  const info = 3 + images.length * 3;
  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${images.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${images.length} >>`);
  images.forEach((im, i) => {
    const n = pageObj(i);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_W} ${PDF_H}] /Resources << /XObject << /Im0 ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    obj(n + 1, `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>`, im.jpeg);
    obj(n + 2, `<< /Length ${draw.length} >>`, draw);
  });
  obj(info, `<< /Title (${text(title)}) /Producer (NN Trading POS) >>`);
  const xref = len;
  let table = `xref\n0 ${info + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= info; n++) table += `${String(at[n]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${info + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

/* → a File ready to download or share */
async function docPdfFile(d) {
  const canvases = await sheetCanvases(d);
  const images = [];
  for (const cv of canvases) {
    const blob = await new Promise((ok, fail) => cv.toBlob((b) => (b ? ok(b) : fail(new Error('Could not draw the page'))), 'image/jpeg', 0.9));
    images.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: cv.width, h: cv.height });
  }
  const name = pdfFileName(d);
  return new File([jpegsToPdf(images, name.replace(/\.pdf$/, ''))], name, { type: 'application/pdf' });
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
