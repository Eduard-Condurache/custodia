import { test, expect } from '@playwright/test';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=', 'base64');
function samplePdf() {
  const stream = 'BT /F1 24 Tf 70 720 Td (Documento di prova Custodia) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let text = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(text)); text += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(text);
  text += `xref\n0 6\n0000000000 65535 f \n${offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n ').join('\n')}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(text);
}
const pdf = samplePdf();

function scanPhoto(color) {
  return page => page.evaluate(async fill => { const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 1600; const context = canvas.getContext('2d'); context.fillStyle = fill; context.fillRect(0, 0, 1200, 1600); return [...new Uint8Array(await (await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))).arrayBuffer())]; }, color);
}

async function addDocument(page, title, file) {
  await page.locator('.page-heading').getByRole('button', { name: 'Aggiungi documento' }).click();
  const form = page.getByRole('dialog', { name: 'Aggiungi documento' });
  await form.getByLabel('Titolo').fill(title);
  await form.getByLabel('Scegli il documento').setInputFiles(file);
  await form.getByRole('button', { name: 'Salva', exact: true }).click();
  return form;
}

test('archivio sul dispositivo: salvataggio, persistenza, backup e ripristino', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/#documents');
  await expect(page.getByText('Apertura del tuo archivio…')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Il tuo archivio inizia da qui' })).toBeVisible();

  // Il contenuto del file conta più dell'estensione, come sul computer.
  let form = await addDocument(page, 'Finto PDF', { name: 'finto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('non sono un pdf') });
  await expect(form.getByRole('alert')).toContainText('Carica un PDF o un’immagine JPG, PNG o WebP.');
  await form.getByLabel('Scegli il documento').setInputFiles([]);
  await form.getByRole('button', { name: 'Annulla' }).click();

  form = await addDocument(page, 'Tessera', { name: 'tessera.png', mimeType: 'image/png', buffer: png });
  await expect(form).not.toBeVisible();
  form = await addDocument(page, 'Contratto', { name: 'contratto.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(form).not.toBeVisible();

  await page.getByRole('button', { name: 'Tessera', exact: true }).click();
  let detail = page.getByRole('dialog', { name: 'Tessera' });
  const image = detail.getByRole('img', { name: 'Anteprima di Tessera' });
  await expect.poll(() => image.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await detail.locator('.modal-footer').getByRole('button', { name: 'Chiudi' }).click();
  await page.getByRole('button', { name: 'Contratto', exact: true }).click();
  detail = page.getByRole('dialog', { name: 'Contratto' });
  await expect(detail.locator('iframe')).toHaveAttribute('src', /^blob:.*#view=FitH$/);
  await detail.locator('.modal-footer').getByRole('button', { name: 'Chiudi' }).click();

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Scarica Contratto' }).click();
  expect((await download).suggestedFilename()).toBe('contratto.pdf');

  await page.getByRole('navigation').getByRole('link', { name: 'Finanze' }).click();
  await page.getByRole('button', { name: 'Nuovo movimento' }).click();
  form = page.getByRole('dialog', { name: 'Aggiungi movimento' });
  await form.getByLabel('Titolo').fill('Bolletta');
  await form.getByLabel('Importo').fill('12.34');
  await form.getByLabel('Documento collegato').selectOption({ label: 'Contratto' });
  await form.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(form).not.toBeVisible();
  await expect(page.locator('.accent-stat')).toContainText('-12,34');

  await page.getByRole('navigation').getByRole('link', { name: 'Calendario' }).click();
  await page.getByRole('button', { name: 'Nuovo appuntamento' }).click();
  form = page.getByRole('dialog', { name: 'Aggiungi appuntamento' });
  await form.getByLabel('Titolo').fill('Notaio');
  await form.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(form).not.toBeVisible();
  await expect(page.locator('.calendar-event', { hasText: 'Notaio' })).toBeVisible();

  // I dati sopravvivono alla chiusura dell'app.
  await page.reload();
  await page.getByRole('navigation').getByRole('link', { name: 'Documenti' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(2);

  const backupDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Backup', exact: true }).click();
  const backup = await backupDownload;
  expect(backup.suggestedFilename()).toMatch(/^custodia-backup-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/);
  const backupPath = await backup.path();

  // Eliminare il documento scollega il movimento senza cancellarlo.
  await page.getByRole('button', { name: 'Elimina Contratto' }).click();
  let confirmation = page.getByRole('dialog', { name: 'Eliminare questo elemento?' });
  await confirmation.getByRole('button', { name: 'Elimina', exact: true }).click();
  await expect(confirmation).not.toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('navigation').getByRole('link', { name: 'Finanze' }).click();
  const linkedFile = async () => { await page.getByRole('button', { name: 'Bolletta', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Bolletta' }); await expect(dialog).toBeVisible(); const count = await dialog.locator('.download-detail').count(); await dialog.locator('.modal-footer').getByRole('button', { name: 'Chiudi' }).click(); return count; };
  expect(await linkedFile()).toBe(0);

  await page.getByLabel('Scegli un backup da ripristinare').setInputFiles({ name: 'non-un-backup.zip', mimeType: 'application/zip', buffer: Buffer.from('xx') });
  confirmation = page.getByRole('dialog', { name: 'Ripristinare questo backup?' });
  await confirmation.getByRole('button', { name: 'Ripristina', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('non è un backup ZIP valido');
  await expect(page.locator('tbody tr').filter({ hasText: 'Bolletta' })).toHaveCount(1);

  await page.getByLabel('Scegli un backup da ripristinare').setInputFiles(backupPath);
  await confirmation.getByRole('button', { name: 'Ripristina', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Backup ripristinato: 2 documenti.');
  expect(await linkedFile()).toBe(1);
  await page.reload();
  await page.getByRole('navigation').getByRole('link', { name: 'Documenti' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Contratto', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Contratto' }).locator('iframe')).toHaveAttribute('src', /^blob:/);

  await page.getByRole('dialog', { name: 'Contratto' }).locator('.modal-footer').getByRole('button', { name: 'Chiudi' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/app-iphone-documenti.png' });
  expect(errors).toEqual([]);
});

test('installata da Safari su iPhone: si apre offline e consegna i file dal foglio di condivisione', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.shared = [];
    navigator.canShare = data => Boolean(data?.files?.length);
    navigator.share = async data => { window.shared.push(data.files[0].name + ':' + data.files[0].type); };
  });
  await page.goto('/#documents');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  const form = await addDocument(page, 'Contratto', { name: 'contratto.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(form).not.toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Contratto', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Contratto', exact: true }).click();
  const detail = page.getByRole('dialog', { name: 'Contratto' });
  // Il PDF si legge dentro l'app, senza iframe né applicazioni esterne.
  await expect(detail.locator('iframe')).toHaveCount(0);
  await expect(detail.getByRole('img', { name: 'Pagina 1 di 1' })).toHaveAttribute('data-rendered', 'true');
  await detail.getByRole('link', { name: 'contratto.pdf' }).click();
  await expect.poll(() => page.evaluate(() => window.shared)).toEqual(['contratto.pdf:application/pdf']);
  await detail.locator('.modal-footer').getByRole('button', { name: 'Chiudi' }).click();

  // Scansione con la fotocamera: due foto diventano un PDF di due pagine.
  await page.getByRole('navigation').getByRole('link', { name: 'Panoramica' }).click();
  await page.getByRole('button', { name: 'Scansiona', exact: true }).click();
  const scanForm = page.getByRole('dialog', { name: 'Aggiungi documento' });
  for (const color of ['#c33', '#36c']) await scanForm.getByLabel('Fotografa una pagina').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from(await scanPhoto(color)(page)) });
  await expect(scanForm.getByRole('list', { name: 'Pagine acquisite' }).getByRole('listitem')).toHaveCount(2);
  await scanForm.getByLabel('Titolo').fill('Bolletta scansionata');
  await scanForm.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(scanForm).not.toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Documenti' }).click();
  await page.getByRole('button', { name: 'Bolletta scansionata', exact: true }).click();
  const scanned = page.getByRole('dialog', { name: 'Bolletta scansionata' });
  await expect(scanned.getByRole('img', { name: 'Pagina 1 di 2' })).toHaveAttribute('data-rendered', 'true');
  await expect(scanned.getByRole('link', { name: 'Bolletta scansionata.pdf' })).toBeVisible();
  // Dal dettaglio si elimina senza tornare all'elenco.
  await scanned.getByRole('button', { name: 'Elimina', exact: true }).click();
  await page.getByRole('dialog', { name: 'Eliminare questo elemento?' }).getByRole('button', { name: 'Elimina', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Bolletta scansionata', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Backup', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Backup pronto');
  expect(await page.evaluate(() => window.shared.at(-1))).toMatch(/^custodia-backup-.*\.zip:application\/zip$/);
  await context.close();
});
