// Archivio servito da Laravel sul computer (versione desktop).
async function request(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { Accept: 'application/json', 'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]').content, ...options.headers } });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw { message: response.status === 419 ? 'Sessione scaduta: ricarica la pagina e riprova.' : body.message || 'Operazione non riuscita. Riprova.', errors: body.errors || {} };
  }
  const contentType = response.headers.get('content-type') || '';
  if (response.status !== 204 && !contentType.includes('application/json') && !(url === '/api/backup' && contentType.includes('zip'))) {
    throw { message: 'Il server ha restituito una risposta inattesa. Il salvataggio non è stato confermato.', errors: {} };
  }
  return response;
}

export default {
  platform: 'computer',
  inlinePdf: true,
  async list() { return (await request('/api/archive')).json(); },
  async save(resource, form, file) {
    const body = new FormData();
    Object.entries(form).forEach(([key, value]) => { if (value !== undefined) body.append(key, value ?? ''); });
    if (file) body.append('file', file);
    await request('/api/' + resource + (form.id ? '/' + form.id : ''), { method: 'POST', body });
  },
  async remove(resource, id) { await request('/api/' + resource + '/' + id, { method: 'DELETE' }); },
  async backup(today) {
    const response = await request('/api/backup', { method: 'POST' }), url = URL.createObjectURL(await response.blob());
    const a = document.createElement('a'); a.href = url; a.download = 'custodia-backup-' + today + '.zip'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return 'Backup scaricato: database e allegati inclusi.';
  },
  async previewUrl(doc) { return '/documents/' + doc.id + '/preview'; },
  downloadHref(id) { return '/documents/' + id + '/download'; },
};
