// Scansione con la fotocamera del telefono: ogni foto viene ridotta e, se le pagine
// sono più di una, riunita in un unico PDF.
const MAX_SIDE = 2000, PAGE_WIDTH = 595;

export async function photoToPage(file) {
  const source = URL.createObjectURL(file), image = new Image();
  try {
    image.src = source;
    await image.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob) throw new Error('conversione non riuscita');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height, url: URL.createObjectURL(blob) };
  } finally { URL.revokeObjectURL(source); }
}

function buildPdf(pages) {
  const encoder = new TextEncoder(), parts = [], offsets = [];
  let length = 0;
  const push = part => { const bytes = typeof part === 'string' ? encoder.encode(part) : part; parts.push(bytes); length += bytes.length; };
  const object = (number, ...content) => { offsets[number] = length; push(number + ' 0 obj\n'); content.forEach(push); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [' + pages.map((_, index) => (3 + index * 3) + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>');
  pages.forEach((page, index) => {
    const first = 3 + index * 3, height = (PAGE_WIDTH * page.height / page.width).toFixed(2), draw = 'q ' + PAGE_WIDTH + ' 0 0 ' + height + ' 0 0 cm /Im0 Do Q';
    object(first, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PAGE_WIDTH + ' ' + height + '] /Resources << /XObject << /Im0 ' + (first + 2) + ' 0 R >> >> /Contents ' + (first + 1) + ' 0 R >>');
    object(first + 1, '<< /Length ' + draw.length + ' >>\nstream\n' + draw + '\nendstream');
    object(first + 2, '<< /Type /XObject /Subtype /Image /Width ' + page.width + ' /Height ' + page.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + page.bytes.length + ' >>\nstream\n', page.bytes, '\nendstream');
  });
  const xref = length, count = 3 + pages.length * 3;
  push('xref\n0 ' + count + '\n0000000000 65535 f \n' + Array.from({ length: count - 1 }, (_, index) => String(offsets[index + 1]).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
  const pdf = new Uint8Array(length);
  parts.reduce((position, bytes) => { pdf.set(bytes, position); return position + bytes.length; }, 0);
  return pdf;
}

export function pagesToFile(pages, title) {
  const name = (String(title || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim() || 'scansione').slice(0, 80);
  return pages.length === 1 ? new File([pages[0].bytes], name + '.jpg', { type: 'image/jpeg' }) : new File([buildPdf(pages)], name + '.pdf', { type: 'application/pdf' });
}
