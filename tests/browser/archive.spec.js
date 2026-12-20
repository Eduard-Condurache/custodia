import { test, expect } from '@playwright/test';

async function checkPaletteContrast(page) {
  const checks = await page.evaluate(() => {
    const rgb = value => value.match(/[\d.]+/g).slice(0,3).map(Number);
    const luminance = values => values.map(n => { n/=255; return n<=0.04045 ? n/12.92 : ((n+0.055)/1.055)**2.4; }).reduce((sum,n,i) => sum+n*[0.2126,0.7152,0.0722][i],0);
    return ['.page-heading p','.page-heading .primary','.panel-heading p','.stat-foot','.theme-toggle'].map(selector => {
      const element = document.querySelector(selector);
      let parent = element;
      while (parent.parentElement && ['rgba(0, 0, 0, 0)','transparent'].includes(getComputedStyle(parent).backgroundColor)) parent=parent.parentElement;
      const fg = luminance(rgb(getComputedStyle(element).color));
      const bg = luminance(rgb(getComputedStyle(parent).backgroundColor));
      return {selector,ratio:(Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05)};
    });
  });
  for (const check of checks) expect(check.ratio,check.selector+' contrast').toBeGreaterThanOrEqual(4.5);
}

test('tema scuro segue il sistema e conserva la scelta dopo il ricaricamento', async ({page}) => {
  await page.emulateMedia({colorScheme:'dark'});
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.getByRole('button',{name:'Attiva tema chiaro'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.getByRole('button',{name:'Attiva tema scuro'}).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.getByText('Apertura del tuo archivio…')).toHaveCount(0);
  await checkPaletteContrast(page);
  await page.setViewportSize({width:2560,height:1440});
  await page.screenshot({path:'test-results/tema-scuro-2k.png',fullPage:true});
  await page.getByRole('button',{name:'Aggiungi documento',exact:true}).click();
  const form = page.getByRole('dialog',{name:'Aggiungi documento'});
  await expect(form).toHaveCSS('background-color','rgb(25, 30, 39)');
  await form.getByRole('radio',{name:'Salute',exact:true}).check();
  await expect(form.getByLabel('Tipo sanitario')).toBeVisible();
  await page.screenshot({path:'test-results/palette-categorie-dark.png'});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'test-results/tema-scuro-modulo-mobile.png',fullPage:true});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await form.getByRole('button',{name:'Annulla'}).click();
  await expect(page.getByRole('button',{name:'Attiva tema chiaro'})).toBeVisible();
  await page.getByRole('button',{name:'Attiva tema chiaro'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await checkPaletteContrast(page);
  await page.getByRole('button',{name:'Aggiungi documento',exact:true}).click();
  await page.setViewportSize({width:1440,height:1000});
  await page.screenshot({path:'test-results/palette-categorie-light.png'});
});

function samplePdf() {
  const stream = 'BT /F1 24 Tf 70 720 Td (Documento di prova Custodia) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object,index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index+1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => String(offset).padStart(10,'0')+' 00000 n ').join('\n')}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}

test('un solo caricamento in Salute con anteprima immagine senza download', async ({ page }) => {
  let downloads = 0;
  const errors = [];
  page.on('download', () => downloads++);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#documents');
  await expect(page.getByText('Apertura del tuo archivio…')).toHaveCount(0);
  while (await page.getByRole('button', { name:'Elimina Immagine sanitaria', exact:true }).count()) {
    await page.getByRole('button', { name:'Elimina Immagine sanitaria', exact:true }).first().click();
    const refreshed = page.waitForResponse(response => response.url().endsWith('/api/archive') && response.request().method()==='GET');
    await page.getByRole('dialog', { name:'Eliminare questo elemento?' }).getByRole('button', {name:'Elimina',exact:true}).click();
    await refreshed;
    await expect(page.getByRole('dialog', { name:'Eliminare questo elemento?' })).not.toBeVisible();
  }
  await page.getByRole('button', { name: /^Salute/ }).click();
  await page.locator('.page-heading').getByRole('button', { name: 'Aggiungi documento' }).click();
  const form = page.getByRole('dialog', { name: 'Aggiungi documento' });
  await expect(form.getByRole('radio', {name:'Salute',exact:true})).toBeChecked();
  await form.getByLabel('Titolo').fill('Immagine sanitaria');
  await form.getByLabel('Tipo sanitario').selectOption('Prescrizione');
  await form.getByLabel('Medico o struttura').fill('Studio medico');
  await form.locator('input[type=file]').setInputFiles({ name:'ricetta.png', mimeType:'image/png', buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=','base64') });
  await form.getByRole('button', { name:'Salva', exact:true }).click();
  await expect(form).not.toBeVisible();
  await page.getByRole('button', { name:'Immagine sanitaria Studio medico', exact:true }).click();
  const detail = page.getByRole('dialog', { name:'Immagine sanitaria' });
  const image = detail.getByRole('img', { name:'Anteprima di Immagine sanitaria' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate(img => img.complete && img.naturalWidth>0)).toBe(true);
  await expect(detail).toContainText('Prescrizione');
  const initialWidth = (await detail.boundingBox()).width;
  await detail.getByRole('button', { name:'Ingrandisci anteprima' }).click();
  await expect(detail).toHaveClass(/preview-expanded/);
  expect((await detail.boundingBox()).width).toBeGreaterThan(initialWidth);
  await expect.poll(() => image.evaluate(img => img.getBoundingClientRect().height)).toBeGreaterThan(400);
  await detail.getByRole('button', { name:'Riduci anteprima' }).click();
  await expect(detail).not.toHaveClass(/preview-expanded/);
  expect(downloads).toBe(0);
  await detail.locator('.modal-footer').getByRole('button', { name:'Chiudi' }).click();
  await page.getByRole('button', { name:/^Tutti/ }).click();
  await expect(page.locator('tbody tr').filter({hasText:'Immagine sanitaria'})).toHaveCount(1);
  await page.getByRole('button', { name:'Elimina Immagine sanitaria' }).click();
  await page.getByRole('dialog', { name:'Eliminare questo elemento?' }).getByRole('button', {name:'Elimina',exact:true}).click();
  await expect(page.getByRole('dialog', { name:'Eliminare questo elemento?' })).not.toBeVisible();
  expect(errors).toEqual([]);
});

test('archivio personale: documenti, salute, calendario, finanze e backup', async ({ page }) => {
  const browserErrors = [];
  page.on('pageerror', e => browserErrors.push(e.message));
  await page.goto('/');
  await page.getByRole('navigation').getByRole('link', { name:'Documenti' }).click();
  await expect(page.getByText('Apertura del tuo archivio…')).toHaveCount(0);
  if (await page.getByRole('button', {name:'Elimina Referto browser',exact:true}).count()) {
    await page.getByRole('button', {name:'Elimina Referto browser',exact:true}).click();
    const refreshed = page.waitForResponse(response => response.url().endsWith('/api/archive') && response.request().method()==='GET');
    await page.getByRole('dialog', {name:'Eliminare questo elemento?'}).getByRole('button', {name:'Elimina',exact:true}).click();
    await refreshed;
    await expect(page.getByRole('dialog', {name:'Eliminare questo elemento?'})).not.toBeVisible();
  }
  await page.getByRole('navigation').getByRole('link', {name:'Panoramica'}).click();
  await expect(page.getByRole('heading', { name: 'Ogni cosa, al suo posto.' })).toBeVisible();
  await expect(page.getByText('Apertura del tuo archivio…')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/panoramica-desktop.png', fullPage: true });
  await page.setViewportSize({ width:2560, height:1440 });
  await expect.poll(() => page.locator('.page-heading p').evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(17);
  await page.screenshot({ path:'test-results/panoramica-2k.png',fullPage:true });
  await page.setViewportSize({ width:1440,height:1000 });
  await page.getByRole('button', { name: 'Aggiungi documento', exact: true }).click();
  let modal = page.getByRole('dialog', { name: 'Aggiungi documento' });
  await modal.getByLabel('Titolo').fill('Referto browser');
  await modal.getByRole('radio', {name:'Salute',exact:true}).check();
  await modal.locator('input[type=file]').setInputFiles({ name: 'referto.pdf', mimeType: 'application/pdf', buffer: samplePdf() });
  await modal.getByLabel('Note').fill('Controllo di prova');
  await modal.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(modal).not.toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Documenti' }).click();
  await expect(page.getByRole('button', { name: 'Referto browser', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Referto browser', exact: true }).click();
  const pdfDetail = page.getByRole('dialog', { name:'Referto browser' });
  await expect(pdfDetail.locator('iframe')).toHaveAttribute('src', /\/preview#view=FitH$/);
  await expect(pdfDetail.locator('iframe')).toBeVisible();
  await pdfDetail.getByRole('button', { name:'Ingrandisci anteprima' }).click();
  await expect(pdfDetail).toHaveClass(/preview-expanded/);
  expect(await pdfDetail.locator('iframe').evaluate(frame => frame.getBoundingClientRect().height)).toBeGreaterThan(500);
  await page.screenshot({path:'test-results/anteprima-pdf-ingrandita.png'});
  await pdfDetail.getByRole('button', { name:'Riduci anteprima' }).click();
  await pdfDetail.locator('.modal-footer').getByRole('button', {name:'Chiudi'}).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Scarica Referto browser' }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('referto.pdf');
  await page.getByRole('button', { name: 'Modifica Referto browser' }).click();
  modal = page.getByRole('dialog', { name: 'Modifica documento' });
  await modal.getByLabel('Titolo').fill('Referto aggiornato');
  await modal.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(modal).not.toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Referto aggiornato', exact: true })).toBeVisible();
  await page.getByLabel("Cerca nell'archivio").fill('inesistente');
  await expect(page.getByRole('heading', { name: 'Nessun risultato' })).toBeVisible();
  await page.getByLabel("Cerca nell'archivio").fill('');

  await expect(page.getByRole('navigation').getByRole('link', { name: 'Salute' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Salute/ }).click();
  await expect(page.getByRole('button', { name: 'Referto aggiornato', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Casa/ }).click();
  await expect(page.getByRole('button', { name: 'Referto aggiornato', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^Tutti/ }).click();
  await expect(page.getByRole('button', { name: 'Referto aggiornato', exact: true })).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: 'Calendario' }).click();
  await page.getByRole('button', { name: 'Nuovo appuntamento' }).click();
  modal = page.getByRole('dialog', { name: 'Aggiungi appuntamento' });
  await modal.getByLabel('Titolo').fill('Controllo browser');
  await modal.getByLabel('Luogo').fill('Ambulatorio');
  await modal.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(modal).not.toBeVisible();
  await expect(page.locator('.calendar-event', { hasText: 'Controllo browser' })).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: 'Finanze' }).click();
  for (const [title, type, amount] of [['Spesa browser', 'expense', '12.34'], ['Entrata browser', 'income', '100']]) {
    await page.getByRole('button', { name: 'Nuovo movimento' }).click();
    modal = page.getByRole('dialog', { name: 'Aggiungi movimento' });
    await modal.getByLabel('Titolo').fill(title);
    await modal.getByLabel('Tipo').selectOption(type);
    await modal.getByLabel('Importo').fill(amount);
    await modal.getByRole('button', { name: 'Salva', exact: true }).click();
    await expect(modal).not.toBeVisible();
  }
  await expect(page.locator('.accent-stat')).toContainText('87,66');
  const backupPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Scarica backup', exact: true }).click();
  const backup = await backupPromise;
  expect(backup.suggestedFilename()).toMatch(/custodia-backup-.*\.zip/);
  expect(await backup.failure()).toBeNull();

  // Clean only records created by this test; never use the user's database.
  for (const [section, title] of [['Documenti','Referto aggiornato'], ['Calendario','Controllo browser'], ['Finanze','Spesa browser'], ['Finanze','Entrata browser']]) {
    await page.getByRole('navigation').getByRole('link', { name: section }).click();
    await page.getByRole('button', { name: 'Elimina '+title }).click();
    const confirmation = page.getByRole('dialog', { name: 'Eliminare questo elemento?' });
    await confirmation.getByRole('button', { name: 'Elimina', exact: true }).click();
    await expect(confirmation).not.toBeVisible();
  }
  await page.getByRole('navigation').getByRole('link', { name: 'Panoramica' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/panoramica-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(browserErrors).toEqual([]);
});
