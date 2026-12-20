// Archivio conservato sul dispositivo (app iPhone): stesso schema SQLite e stesse
// regole di ArchiveController, senza server. Il database vive in memoria (sql.js)
// e viene riscritto su disco, insieme agli allegati, a ogni modifica.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { FileViewer } from '@capacitor/file-viewer';
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { zipSync, unzipSync, strToU8 } from 'fflate';

const TABLES = { documents: 'documents', health: 'health_records', appointments: 'appointments', transactions: 'transactions' };
const HEALTH_TYPES = ['Visita', 'Prescrizione', 'Referto', 'Esame'];
const DOCUMENT_CATEGORIES = ['Salute', 'Personali', 'Finanze', 'Casa', 'Lavoro', 'Altro'];
const MONEY_CATEGORIES = ['Salute', 'Casa', 'Alimentari', 'Trasporti', 'Tempo libero', 'Stipendio', 'Altro'];
const MIME_EXTENSIONS = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_FILE_BYTES = 20480 * 1024;
const DIR = Directory.Library, ROOT = 'custodia', DB_FILE = 'database.sqlite', DB_TEMP = 'database.sqlite.tmp';
const native = Capacitor.isNativePlatform();
// Safari su iPhone/iPad (app aggiunta alla schermata Home): i file passano dal foglio di condivisione.
const iosWeb = !native && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const LINK = '"document_id" integer, "created_at" datetime, "updated_at" datetime, foreign key("document_id") references "documents"("id") on delete set null';
const SCHEMA = [
  'create table if not exists "documents" ("id" integer primary key autoincrement not null, "title" varchar not null, "category" varchar not null, "date" date not null, "expires_on" date, "tags" varchar, "notes" text, "file_path" varchar not null, "file_name" varchar not null, "mime_type" varchar not null, "file_size" integer not null, "created_at" datetime, "updated_at" datetime, "health_type" varchar, "provider" varchar)',
  'create table if not exists "health_records" ("id" integer primary key autoincrement not null, "title" varchar not null, "type" varchar not null, "date" date not null, "provider" varchar, "notes" text, ' + LINK + ')',
  'create table if not exists "appointments" ("id" integer primary key autoincrement not null, "title" varchar not null, "starts_at" datetime not null, "location" varchar, "status" varchar not null default \'planned\', "notes" text, ' + LINK + ')',
  'create table if not exists "transactions" ("id" integer primary key autoincrement not null, "title" varchar not null, "type" varchar not null, "amount_cents" integer not null, "category" varchar not null, "date" date not null, "notes" text, ' + LINK + ')',
];

let SQL, db, opening, queue = Promise.resolve(), previewObjectUrl;

const failure = (message, errors = {}) => ({ message, errors });
function exclusive(task) { const run = queue.then(task); queue = run.catch(() => {}); return run; }

function toBase64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
function fromBase64(value) {
  const text = atob(value), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}
const location = path => ({ directory: DIR, path: ROOT + '/' + path });
async function exists(path) { try { await Filesystem.stat(location(path)); return true; } catch { return false; } }
async function writeBytes(path, bytes, directory = DIR) { await Filesystem.writeFile({ directory, path: directory === DIR ? ROOT + '/' + path : path, data: toBase64(bytes), recursive: true }); }
async function readBytes(path, bridgeOnly = false) {
  if (native && !bridgeOnly) {
    try {
      const { uri } = await Filesystem.getUri(location(path)), response = await fetch(Capacitor.convertFileSrc(uri));
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
    } catch {}
  }
  const { data } = await Filesystem.readFile(location(path));
  return data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : fromBase64(data);
}
async function removeFile(path) { try { await Filesystem.deleteFile(location(path)); } catch {} }

function rows(sql, params = [], database = db) {
  const statement = database.prepare(sql);
  try {
    statement.bind(params);
    const result = [];
    while (statement.step()) result.push(statement.getAsObject());
    return result;
  } finally { statement.free(); }
}
function prepare(database) {
  SCHEMA.forEach(sql => database.run(sql));
  const columns = rows('pragma table_info("documents")', [], database).map(column => column.name);
  ['health_type', 'provider'].forEach(column => { if (!columns.includes(column)) database.run('alter table "documents" add column "' + column + '" varchar'); });
  database.run('pragma foreign_keys = on');
}
async function load() {
  if (!native) navigator.storage?.persist?.().catch(() => {}); // chiede a Safari di non svuotare l'archivio
  SQL ||= await initSqlJs({ wasmBinary: await (await fetch(wasmUrl)).arrayBuffer() });
  // Un file temporaneo senza database definitivo è un salvataggio interrotto dopo la scrittura: è completo.
  const source = await exists(DB_FILE) ? DB_FILE : await exists(DB_TEMP) ? DB_TEMP : null;
  const database = source ? new SQL.Database(await readBytes(source, true)) : new SQL.Database();
  prepare(database);
  db?.close();
  db = database;
}
function ready() { return opening ||= load().catch(error => { opening = null; throw failure('Impossibile aprire l’archivio su questo dispositivo.' + (error?.message ? ' ' + error.message : '')); }); }
function snapshot() {
  const bytes = db.export();
  db.run('pragma foreign_keys = on'); // export() riapre il database e azzera i pragma
  return bytes;
}
async function persist() {
  await writeBytes(DB_TEMP, snapshot());
  const move = { from: ROOT + '/' + DB_TEMP, to: ROOT + '/' + DB_FILE, directory: DIR, toDirectory: DIR };
  try { await Filesystem.rename(move); } catch { await removeFile(DB_FILE); await Filesystem.rename(move); }
}
// Dopo un salvataggio fallito la memoria torna allo stato presente su disco.
async function reload() { opening = null; if (await exists(DB_FILE)) await removeFile(DB_TEMP); await ready().catch(() => {}); }

const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T12:00:00Z')) && new Date(value + 'T12:00:00Z').toISOString().startsWith(value);
function sniffMime(bytes) {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  if (head.startsWith('%PDF-')) return 'application/pdf';
  if (head.startsWith('\xFF\xD8\xFF')) return 'image/jpeg';
  if (head.startsWith('\x89PNG\r\n\x1A\n')) return 'image/png';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  return null;
}
function validate(resource, form, file, id) {
  const errors = {}, data = {};
  const fail = (field, message) => { errors[field] ||= [message]; };
  const text = (field, max, required = false) => {
    const value = form[field] == null ? '' : String(form[field]).trim();
    data[field] = value === '' ? null : value;
    if (required && value === '') fail(field, 'Questo campo è obbligatorio.');
    else if (value.length > max) fail(field, 'Il valore supera il limite consentito.');
    return value;
  };
  const choice = (field, options, required = true) => { const value = text(field, 255, required); if (value && !options.includes(value)) fail(field, 'Il valore selezionato non è valido.'); };
  const date = (field, required = true) => { const value = text(field, 10, required); if (value && !validDate(value)) fail(field, 'Inserisci una data valida.'); return value; };

  text('title', 255, true);
  text('notes', 20000);
  if (resource === 'documents') {
    choice('category', DOCUMENT_CATEGORIES);
    const day = date('date'), expiry = date('expires_on', false);
    if (day && expiry && !errors.expires_on && expiry < day) fail('expires_on', 'La scadenza deve essere successiva o uguale alla data del documento.');
    text('tags', 255);
    choice('health_type', HEALTH_TYPES, false);
    text('provider', 255);
    if (!file && !id) fail('file', 'Questo campo è obbligatorio.');
    else if (file && file.size > MAX_FILE_BYTES) fail('file', 'Il file deve essere al massimo di 20 MB.');
  } else {
    const linked = text('document_id', 20);
    data.document_id = linked ? Number(linked) : null;
    if (linked && (!/^\d+$/.test(linked) || !rows('select id from documents where id = ?', [Number(linked)]).length)) fail('document_id', 'Il documento collegato non esiste più.');
  }
  if (resource === 'health') { date('date'); choice('type', HEALTH_TYPES); text('provider', 255); }
  if (resource === 'appointments') {
    const start = text('starts_at', 16, true);
    if (start && !(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(start) && validDate(start.slice(0, 10)))) fail('starts_at', 'Inserisci data e ora valide.');
    else if (start) data.starts_at = start.replace('T', ' ') + ':00';
    text('location', 255);
    choice('status', ['planned', 'completed', 'cancelled']);
  }
  if (resource === 'transactions') {
    date('date');
    choice('type', ['income', 'expense']);
    const amount = text('amount', 20, true);
    delete data.amount;
    if (amount && !/^\d{1,9}(\.\d{1,2})?$/.test(amount)) fail('amount', 'Inserisci un importo con al massimo due decimali.');
    else if (amount) {
      const [whole, decimal = ''] = amount.split('.');
      data.amount_cents = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
      if (data.amount_cents <= 0) fail('amount', 'L’importo deve essere maggiore di zero.');
    }
    choice('category', MONEY_CATEGORIES);
  }
  if (Object.keys(errors).length) throw failure(Object.values(errors)[0][0], errors);
  return data;
}

const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const safeName = name => (String(name || 'documento').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'documento').slice(0, 120);
function documentRow(id) {
  const row = rows('select * from documents where id = ?', [Number(id)])[0];
  if (!row) throw failure('Il documento non esiste più.');
  return row;
}
// Copia con il nome originale: è quello che vedono Anteprima e il foglio di condivisione di iOS.
async function shareableCopy(row) {
  const path = 'custodia-condivisi/' + safeName(row.file_name);
  try { await Filesystem.deleteFile({ directory: Directory.Cache, path }); } catch {}
  try { await Filesystem.mkdir({ directory: Directory.Cache, path: 'custodia-condivisi', recursive: true }); } catch {}
  return (await Filesystem.copy({ from: ROOT + '/' + row.file_path, to: path, directory: DIR, toDirectory: Directory.Cache })).uri;
}
// Restituisce false solo se l'utente annulla la condivisione.
async function browserDownload(bytes, name, type) {
  if (iosWeb) {
    const files = [new File([bytes], name, { type })];
    if (navigator.canShare?.({ files })) {
      try { await navigator.share({ files }); return true; } catch (error) { if (error?.name === 'AbortError') return false; }
    }
  }
  const url = URL.createObjectURL(new Blob([bytes], { type })), a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}
async function browserUrl(row) {
  if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
  return previewObjectUrl = URL.createObjectURL(new Blob([await readBytes(row.file_path)], { type: row.mime_type }));
}

export default {
  platform: 'device',
  inlinePdf: !native && !iosWeb, // su iPhone i PDF incorporati mostrano solo la prima pagina: si aprono a parte
  list() {
    return exclusive(async () => {
      await ready();
      return Object.fromEntries(Object.entries(TABLES).map(([resource, table]) => [resource, rows('select * from "' + table + '" order by id desc').map(({ file_path, ...row }) => row)]));
    });
  },
  save(resource, form, file) {
    return exclusive(async () => {
      await ready();
      const table = TABLES[resource], id = form.id ? Number(form.id) : null;
      const data = validate(resource, form, file, id);
      const old = id ? rows('select * from "' + table + '" where id = ?', [id])[0] : null;
      if (id && !old) throw failure('L’elemento non esiste più.');
      let newPath = null;
      try {
        if (resource === 'documents' && file) {
          const bytes = new Uint8Array(await file.arrayBuffer()), mime = sniffMime(bytes);
          if (!mime) throw failure('Carica un PDF o un’immagine JPG, PNG o WebP.', { file: ['Carica un PDF o un’immagine JPG, PNG o WebP.'] });
          newPath = 'documents/' + crypto.randomUUID() + '.' + MIME_EXTENSIONS[mime];
          await writeBytes(newPath, bytes);
          Object.assign(data, { file_path: newPath, file_name: file.name, mime_type: mime, file_size: bytes.length });
        }
        data.updated_at = now();
        if (!id) data.created_at = data.updated_at;
        const columns = Object.keys(data), values = Object.values(data);
        if (id) db.run('update "' + table + '" set ' + columns.map(column => '"' + column + '" = ?').join(', ') + ' where id = ?', [...values, id]);
        else db.run('insert into "' + table + '" (' + columns.map(column => '"' + column + '"').join(', ') + ') values (' + columns.map(() => '?').join(', ') + ')', values);
        await persist();
      } catch (error) {
        if (newPath) await removeFile(newPath);
        await reload();
        throw error?.errors ? error : failure('Salvataggio non riuscito. Riprova.');
      }
      if (newPath && old) await removeFile(old.file_path);
    });
  },
  remove(resource, id) {
    return exclusive(async () => {
      await ready();
      const table = TABLES[resource], row = rows('select * from "' + table + '" where id = ?', [Number(id)])[0];
      if (!row) throw failure('L’elemento non esiste più.');
      try {
        if (resource === 'documents') ['health_records', 'appointments', 'transactions'].forEach(linked => db.run('update "' + linked + '" set document_id = null where document_id = ?', [row.id]));
        db.run('delete from "' + table + '" where id = ?', [row.id]);
        await persist();
      } catch { await reload(); throw failure('Eliminazione non riuscita. Riprova.'); }
      if (resource === 'documents') await removeFile(row.file_path);
    });
  },
  backup() {
    return exclusive(async () => {
      await ready();
      const stamp = new Date(), pad = value => String(value).padStart(2, '0');
      const name = 'custodia-backup-' + stamp.getFullYear() + '-' + pad(stamp.getMonth() + 1) + '-' + pad(stamp.getDate()) + '-' + pad(stamp.getHours()) + pad(stamp.getMinutes()) + pad(stamp.getSeconds()) + '.zip';
      const files = { 'database.sqlite': snapshot() };
      for (const document of rows('select file_path, file_name from documents')) {
        try { files[document.file_path] = await readBytes(document.file_path); } catch { throw failure('Allegato mancante: ' + document.file_name); }
      }
      files['LEGGIMI.txt'] = strToU8('Backup Custodia, versione 1\nCreato: ' + stamp.toISOString() + '\n\nPer ripristinare sull’iPhone: apri Custodia, scorri in fondo e scegli «Ripristina». Sul computer: ferma l’app, sostituisci database/database.sqlite con database.sqlite e copia documents in storage/app/private/documents.\nIl backup contiene dati personali e non è cifrato.\n');
      const zip = zipSync(files, { level: 0 }); // PDF e immagini sono già compressi
      if (!native) return !await browserDownload(zip, name, 'application/zip') ? 'Backup annullato.' : iosWeb ? 'Backup pronto: conservalo in File o su un altro dispositivo.' : 'Backup scaricato: database e allegati inclusi.';
      await writeBytes(name, zip, Directory.Cache);
      const { uri } = await Filesystem.getUri({ directory: Directory.Cache, path: name });
      try { await Share.share({ title: name, files: [uri] }); } catch (error) { if (!/cancel/i.test(error?.message || '')) throw failure('Impossibile condividere il backup.'); return 'Backup annullato.'; } finally { try { await Filesystem.deleteFile({ directory: Directory.Cache, path: name }); } catch {} }
      return 'Backup pronto: conservalo in File o su un altro dispositivo.';
    });
  },
  restore(file) {
    return exclusive(async () => {
      await ready();
      let entries, imported;
      try { entries = unzipSync(new Uint8Array(await file.arrayBuffer())); } catch { throw failure('Il file scelto non è un backup ZIP valido.'); }
      if (!entries['database.sqlite']) throw failure('Il file scelto non è un backup di Custodia: manca database.sqlite.');
      let documents;
      try {
        imported = new SQL.Database(entries['database.sqlite']);
        documents = rows('select file_path, file_name from documents', [], imported);
        Object.values(TABLES).forEach(table => rows('select count(*) from "' + table + '"', [], imported));
        prepare(imported);
      } catch { imported?.close(); throw failure('Il database contenuto nel backup non è leggibile.'); }
      for (const document of documents) {
        if (!/^documents\/[A-Za-z0-9._-]+$/.test(document.file_path) || !entries[document.file_path]) { imported.close(); throw failure('Backup incompleto: manca l’allegato di «' + document.file_name + '».'); }
      }
      try {
        for (const document of documents) await writeBytes(document.file_path, entries[document.file_path]);
        const previous = db;
        db = imported;
        try { await persist(); } catch (error) { db = previous; throw error; }
        previous.close();
      } catch { if (db !== imported) imported.close(); throw failure('Ripristino non riuscito: l’archivio precedente non è stato modificato.'); }
      const kept = new Set(documents.map(document => document.file_path.split('/')[1]));
      try {
        for (const entry of (await Filesystem.readdir(location('documents'))).files) if (!kept.has(entry.name)) await removeFile('documents/' + entry.name);
      } catch {}
      return 'Backup ripristinato: ' + documents.length + (documents.length === 1 ? ' documento.' : ' documenti.');
    });
  },
  async previewUrl(doc) {
    await ready();
    const row = documentRow(doc.id);
    return native ? Capacitor.convertFileSrc((await Filesystem.getUri(location(row.file_path))).uri) : browserUrl(row);
  },
  async open(doc) {
    await ready();
    const row = documentRow(doc.id);
    if (iosWeb) { await browserDownload(await readBytes(row.file_path), safeName(row.file_name), row.mime_type); return; }
    if (!native) { window.open(await browserUrl(row), '_blank'); return; }
    await FileViewer.openDocumentFromLocalPath({ path: await shareableCopy(row) });
  },
  downloadHref() { return '#'; },
  async download(id) {
    await ready();
    const row = documentRow(id);
    if (!native) { await browserDownload(await readBytes(row.file_path), safeName(row.file_name), row.mime_type); return; }
    try { await Share.share({ title: row.title, files: [await shareableCopy(row)] }); } catch (error) { if (!/cancel/i.test(error?.message || '')) throw failure('Impossibile condividere il documento.'); }
  },
};
