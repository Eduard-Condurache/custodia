<script setup>
import { ref, computed, onMounted, nextTick, defineAsyncComponent } from 'vue';
import api from '#api';
import { photoToPage, pagesToFile } from './scan';
const PdfPages = defineAsyncComponent(() => import('./components/PdfPages.vue'));
import { Archive, LayoutDashboard, Files, HeartPulse, CalendarDays, Wallet, Download, Plus, Search, ArrowUpRight, ChevronLeft, ChevronRight, X, Pencil, Trash2, FileText, ShieldCheck, FolderOpen, Check, LoaderCircle, HardDrive, UserRound, House, BriefcaseBusiness, Folder, Sun, Moon, Upload, Camera } from 'lucide-vue-next';

const nav = [
  { id: 'dashboard', label: 'Panoramica', icon: LayoutDashboard },
  { id: 'documents', label: 'Documenti', icon: Files },
  { id: 'appointments', label: 'Calendario', icon: CalendarDays },
  { id: 'transactions', label: 'Finanze', icon: Wallet },
];
const titles = { dashboard: 'Ogni cosa, al suo posto.', documents: 'Il tuo archivio.', health: 'La tua salute, in ordine.', appointments: 'Spazio ai tuoi impegni.', transactions: 'I tuoi conti, chiari.' };
const subtitles = { dashboard: 'Documenti, salute e impegni. Uno spazio tutto tuo.', documents: 'Conserva e ritrova i documenti che contano.', health: 'Visite, prescrizioni, esami e referti, insieme.', appointments: 'Appuntamenti e scadenze da tenere a mente.', transactions: 'Tieni traccia delle entrate e delle spese personali.' };
const singular = { documents: 'documento', health: 'registrazione sanitaria', appointments: 'appuntamento', transactions: 'movimento' };
const categories = ['Salute', 'Personali', 'Finanze', 'Casa', 'Lavoro', 'Altro'];
const theme = ref(document.documentElement.dataset.theme || 'light');
function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme.value;
  document.documentElement.style.colorScheme = theme.value;
  document.querySelector('meta[name="theme-color"]').content = theme.value === 'dark' ? '#101319' : '#f4f6fa';
  try { localStorage.setItem('custodia-theme', theme.value); } catch {}
}
const categoryIcons = { Salute: HeartPulse, Personali: UserRound, Finanze: Wallet, Casa: House, Lavoro: BriefcaseBusiness, Altro: Folder };
const moneyCategories = ['Salute', 'Casa', 'Alimentari', 'Trasporti', 'Tempo libero', 'Stipendio', 'Altro'];
const statuses = { planned: 'In programma', completed: 'Completato', cancelled: 'Annullato' };
function localDay(date = new Date()) { return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0'); }
const today = localDay(), month = ref(today.slice(0,7)), active = ref('dashboard');
const data = ref({ documents: [], health: [], appointments: [], transactions: [] });
const loading = ref(true), error = ref(''), notice = ref(''), query = ref(''), filter = ref('');
const dialog = ref(null), deleteDialog = ref(null), detailDialog = ref(null);
const form = ref({}), errors = ref({}), saving = ref(false), backupBusy = ref(false), pendingDelete = ref(null), detail = ref(null), resource = ref('documents'), file = ref(null), formKey = ref(0);
let noticeTimer;
function toast(text) { notice.value = text; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => notice.value = '', 4500); }
function navigate(id) { active.value = id === 'health' ? 'documents' : nav.some(n => n.id === id) ? id : 'dashboard'; query.value = ''; filter.value = id === 'health' ? 'Salute' : ''; }
async function refresh() {
  error.value = '';
  try { data.value = await api.list(); }
  catch (e) { error.value = e.message; }
  finally { loading.value = false; }
}
onMounted(() => { navigate(location.hash.slice(1)); window.addEventListener('hashchange', () => navigate(location.hash.slice(1))); refresh(); });
const formatDate = (value, time = false) => value ? new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(new Date(value.includes(' ') ? value.replace(' ', 'T') : value.length === 10 ? value+'T12:00:00' : value)) : '—';
const euro = cents => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cents / 100);
const size = bytes => bytes < 1048576 ? Math.ceil(bytes / 1024)+' KB' : (bytes / 1048576).toFixed(1)+' MB';
const monthLabel = computed(() => new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(new Date(month.value+'-01T12:00:00')));
const monthTransactions = computed(() => data.value.transactions.filter(t => t.date.startsWith(month.value)));
const totals = computed(() => monthTransactions.value.reduce((sum,t) => { sum[t.type] += Number(t.amount_cents); return sum; }, { income: 0, expense: 0 }));
const currentExpenses = computed(() => data.value.transactions.filter(t => t.type==='expense' && t.date.startsWith(today.slice(0,7))).reduce((s,t) => s+Number(t.amount_cents), 0));
const upcoming = computed(() => data.value.appointments.filter(a => a.status==='planned' && a.starts_at.slice(0,10)>=today).sort((a,b) => a.starts_at.localeCompare(b.starts_at)));
const due = computed(() => data.value.documents.filter(d => d.expires_on && d.expires_on <= localDay(new Date(Date.now()+30*86400000))).sort((a,b) => a.expires_on.localeCompare(b.expires_on)));
const recent = computed(() => data.value.documents.slice(0,5));
const filtered = computed(() => {
  let rows = active.value==='transactions' ? monthTransactions.value : data.value[active.value] || [];
  if (active.value==='appointments') rows = rows.filter(a => a.starts_at.startsWith(month.value));
  const search = query.value.toLocaleLowerCase('it');
  return rows.filter(row => (!filter.value || [row.category,row.type,row.status].includes(filter.value)) && [row.title,row.tags,row.notes,row.provider,row.health_type,row.location,row.file_name].filter(Boolean).join(' ').toLocaleLowerCase('it').includes(search))
    .sort((a,b) => active.value==='appointments' ? a.starts_at.localeCompare(b.starts_at) : (b.date || '').localeCompare(a.date || ''));
});
const filterOptions = computed(() => active.value==='documents' ? categories : active.value==='health' ? ['Visita','Prescrizione','Referto','Esame'] : active.value==='transactions' ? moneyCategories : []);
const expenseGroups = computed(() => moneyCategories.map(category => ({ category, total: monthTransactions.value.filter(t => t.type==='expense' && t.category===category).reduce((s,t) => s+Number(t.amount_cents),0) })).filter(g => g.total).sort((a,b) => b.total-a.total));
const days = computed(() => {
  const first = new Date(month.value+'-01T12:00:00'), offset = (first.getDay()+6)%7;
  const count = new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
  return Array.from({ length: Math.ceil((offset+count)/7)*7 }, (_,i) => {
    const day = i-offset+1, date = month.value+'-'+String(day).padStart(2,'0');
    return { day: day>0 && day<=count ? day : null, date, appointments: filtered.value.filter(a => a.starts_at.slice(0,10)===date) };
  });
});
function shiftMonth(step) { const date = new Date(month.value+'-01T12:00:00'); date.setMonth(date.getMonth()+step); month.value = localDay(date).slice(0,7); }
function linked(row) { return data.value.documents.find(d => d.id===Number(row.document_id)); }
const previewDocument = computed(() => detail.value ? detail.value.type === 'documents' ? detail.value.row : linked(detail.value.row) : null);
const previewFailed = ref(false);
const previewExpanded = ref(false), previewSrc = ref('');
const onDevice = api.platform === 'device';
const cameraInput = ref(null), fileInput = ref(null), scanPages = ref([]), scanBusy = ref(false);
const restoreDialog = ref(null), restoreInput = ref(null), restoreFile = ref(null), restoreBusy = ref(false);
const legacyHealth = computed(() => data.value.health.filter(record => !record.document_id));

async function openForm(type, row = null) {
  resource.value = type; errors.value = {}; file.value = null; clearScan(); formKey.value++;
  form.value = row ? { ...row, starts_at: row.starts_at?.replace(' ','T').slice(0,16), amount: row.amount_cents ? (row.amount_cents/100).toFixed(2) : '' } :
    { title:'', category:type==='transactions' ? 'Altro' : type==='documents' && filter.value ? filter.value : 'Personali', date:today, expires_on:'', tags:'', notes:'', health_type:'', type:type==='health' ? 'Visita' : 'expense', provider:'', document_id:'', starts_at:today+'T09:00', location:'', status:'planned', amount:'' };
  await nextTick(); dialog.value.showModal();
}
function clearScan() { scanPages.value.forEach(page => URL.revokeObjectURL(page.url)); scanPages.value = []; }
function removeScanPage(index) { URL.revokeObjectURL(scanPages.value[index].url); scanPages.value.splice(index, 1); }
function chooseFile(event) { file.value = event.target.files[0] || null; event.target.value = ''; if (file.value) clearScan(); }
async function addScanPage(event) {
  const photo = event.target.files[0]; event.target.value = '';
  if (!photo) return;
  scanBusy.value = true; errors.value = {};
  try { scanPages.value.push(await photoToPage(photo)); file.value = null; }
  catch { errors.value = { file:['Impossibile leggere la foto. Riprova.'] }; }
  finally { scanBusy.value = false; }
}
async function scan() { await openForm('documents'); cameraInput.value?.click(); }
async function save() {
  saving.value = true; errors.value = {};
  try {
    await api.save(resource.value, form.value, scanPages.value.length ? pagesToFile(scanPages.value, form.value.title) : file.value);
    dialog.value.close(); toast('Salvato nel tuo archivio.'); await refresh();
  } catch(e) { errors.value = Object.keys(e.errors || {}).length ? e.errors : { general:[e.message] }; }
  finally { saving.value = false; }
}
async function showDetail(row,type) {
  previewFailed.value = false; previewExpanded.value = false; previewSrc.value = ''; detail.value = {row,type}; await nextTick(); detailDialog.value.showModal();
  const doc = previewDocument.value;
  if (doc) api.previewUrl(doc).then(url => { if (previewDocument.value?.id === doc.id) previewSrc.value = url; }).catch(() => previewFailed.value = true);
}
function download(event,id) { if (!api.download) return; event.preventDefault(); api.download(id).catch(e => error.value = e.message); }
function deleteDetail() { const {row,type} = detail.value; detailDialog.value.close(); confirmDelete(row,type); }
function editDetail() { const {row,type} = detail.value; detailDialog.value.close(); openForm(type,row); }
async function confirmDelete(row,type) { pendingDelete.value = {row,type}; await nextTick(); deleteDialog.value.showModal(); }
async function remove() {
  saving.value = true;
  try { await api.remove(pendingDelete.value.type,pendingDelete.value.row.id); deleteDialog.value.close(); toast('Elemento eliminato.'); await refresh(); }
  catch(e) { error.value = e.message; deleteDialog.value.close(); }
  finally { saving.value = false; }
}
async function backup() {
  backupBusy.value = true;
  try { toast(await api.backup(today)); }
  catch(e) { error.value = e.message; }
  finally { backupBusy.value = false; }
}
async function chooseRestore(event) { restoreFile.value = event.target.files[0] || null; event.target.value = ''; if (!restoreFile.value) return; await nextTick(); restoreDialog.value.showModal(); }
async function restore() {
  restoreBusy.value = true;
  try { const message = await api.restore(restoreFile.value); restoreDialog.value.close(); toast(message); await refresh(); }
  catch(e) { error.value = e.message; restoreDialog.value.close(); }
  finally { restoreBusy.value = false; }
}
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <a href="#dashboard" class="brand" aria-label="Custodia, panoramica"><span class="brand-symbol"><Archive :size="23" /></span><span>custodia<span class="brand-dot">.</span><small>IL TUO SPAZIO PERSONALE</small></span></a>
      <div class="nav-caption">IL TUO ARCHIVIO</div>
      <nav aria-label="Navigazione principale"><a v-for="item in nav" :key="item.id" :href="'#'+item.id" :class="{selected:active===item.id}" :aria-current="active===item.id ? 'page' : undefined"><component :is="item.icon" :size="19" /><span>{{ item.label }}</span><span v-if="item.id==='documents' && data.documents.length" class="nav-count">{{ data.documents.length }}</span></a></nav>
      <div class="sidebar-bottom"><div class="private-card"><ShieldCheck :size="22" /><strong>Solo tuo. Solo qui.</strong><p>I tuoi dati e documenti restano su questo {{ onDevice ? 'dispositivo' : 'computer' }}.</p></div><button class="backup-button" @click="backup" :disabled="backupBusy || loading"><LoaderCircle v-if="backupBusy" class="spin" :size="17" /><Download v-else :size="17" />{{ backupBusy ? 'Preparazione…' : 'Scarica backup' }}</button><div class="local-status"><span></span>Archivio locale <span class="version">v1.0</span></div></div>
    </aside>
    <main>
      <header class="topbar"><span>Il mio spazio <span class="breadcrumb">/ {{ nav.find(n=>n.id===active)?.label }}</span></span><div class="topbar-actions"><button class="theme-toggle" @click="toggleTheme" :aria-label="theme==='dark' ? 'Attiva tema chiaro' : 'Attiva tema scuro'" :title="theme==='dark' ? 'Attiva tema chiaro' : 'Attiva tema scuro'"><Sun v-if="theme==='dark'" :size="20" aria-hidden="true" /><Moon v-else :size="20" aria-hidden="true" /><span>{{ theme==='dark' ? 'Tema chiaro' : 'Tema scuro' }}</span></button><span class="today">{{ formatDate(today) }}<span class="avatar">IO</span></span></div></header>
      <div class="workspace" :data-view="active">
        <div v-if="error" class="alert" role="alert">{{ error }} <button @click="refresh">Riprova</button></div>
        <div class="page-heading"><div><div class="eyebrow">{{ active==='dashboard' ? 'TUTTO SOTTO CONTROLLO' : nav.find(n=>n.id===active)?.label.toUpperCase() }}</div><h1>{{ titles[active] }}</h1><p>{{ subtitles[active] }}</p></div><button class="primary" @click="openForm(active==='dashboard' ? 'documents' : active)" :disabled="loading"><Plus :size="18" />{{ active==='dashboard' || active==='documents' ? 'Aggiungi documento' : active==='health' ? 'Aggiungi registrazione' : active==='appointments' ? 'Nuovo appuntamento' : 'Nuovo movimento' }}</button></div>
        <div v-if="loading" class="loading-state"><LoaderCircle class="spin" />Apertura del tuo archivio…</div>
        <template v-else-if="active==='dashboard'">
          <div v-if="onDevice" class="quick-actions" aria-label="Azioni rapide"><button @click="scan"><Camera :size="22" aria-hidden="true" />Scansiona</button><button @click="openForm('documents')"><FileText :size="22" aria-hidden="true" />Documento</button><button @click="openForm('appointments')"><CalendarDays :size="22" aria-hidden="true" />Impegno</button><button @click="openForm('transactions')"><Wallet :size="22" aria-hidden="true" />Movimento</button></div>
          <section class="stats" aria-label="Riepilogo archivio">
            <article class="stat"><div class="stat-top"><span>Documenti archiviati</span><Files :size="19" /></div><strong>{{ data.documents.length }}</strong><span class="stat-foot">Tutto a portata di mano</span></article>
            <article class="stat"><div class="stat-top"><span>Prossimi appuntamenti</span><CalendarDays :size="19" /></div><strong>{{ upcoming.length }}</strong><span class="stat-foot">{{ upcoming[0] ? 'Il prossimo: '+formatDate(upcoming[0].starts_at) : 'La tua agenda è libera' }}</span></article>
            <article class="stat"><div class="stat-top"><span>Spese di questo mese</span><Wallet :size="19" /></div><strong>{{ euro(currentExpenses) }}</strong><span class="stat-foot">Tutte le categorie di spesa</span></article>
            <article class="stat accent-stat"><div class="stat-top"><span>Scadenze da ricordare</span><Archive :size="19" /></div><strong>{{ due.length }}</strong><span class="stat-foot">Entro 30 giorni e già scadute</span></article>
          </section>
          <div class="dashboard-grid">
            <section class="panel"><div class="panel-heading"><div><h2>Documenti recenti</h2><p>Gli ultimi arrivati nel tuo archivio</p></div><a href="#documents" class="text-link">Vedi tutti <ArrowUpRight :size="16" /></a></div>
              <div v-if="!recent.length" class="empty"><span class="empty-icon"><FolderOpen :size="32" /></span><h3>Un posto per ciò che conta</h3><p>Inizia con un referto, una prescrizione o un documento personale.</p><button class="secondary" @click="openForm('documents')"><Plus :size="16" />Carica il primo documento</button></div>
              <button v-for="doc in recent" :key="doc.id" class="document-row" @click="showDetail(doc,'documents')"><span class="file-icon category-symbol" :data-category="doc.category"><component :is="categoryIcons[doc.category] || Folder" :size="24" aria-hidden="true" /></span><span class="row-content"><strong>{{ doc.title }}</strong><small>{{ formatDate(doc.date) }} · {{ size(doc.file_size) }}</small></span><span class="badge">{{ doc.category }}</span><ChevronRight :size="17" /></button>
            </section>
            <section class="panel"><div class="panel-heading"><div><h2>In agenda</h2><p>I tuoi prossimi impegni</p></div><CalendarDays :size="20" /></div><div v-if="!upcoming.length" class="empty compact"><CalendarDays :size="30" /><h3>Nessun impegno in programma</h3><p>Una visita o un appuntamento?<br>Aggiungilo alla tua agenda.</p><button class="text-link" @click="openForm('appointments')">Aggiungi appuntamento <Plus :size="15" /></button></div><button v-for="a in upcoming.slice(0,4)" :key="a.id" class="agenda-row" @click="showDetail(a,'appointments')"><span class="date-square"><b>{{ a.starts_at.slice(8,10) }}</b>{{ new Date(a.starts_at.replace(' ','T')).toLocaleDateString('it-IT',{month:'short'}) }}</span><span class="row-content"><strong>{{ a.title }}</strong><small>{{ a.starts_at.slice(11,16) }}{{ a.location ? ' · '+a.location : '' }}</small></span></button><a v-if="upcoming.length" href="#appointments" class="panel-footer">Apri il calendario <ArrowUpRight :size="15" /></a></section>
            <section class="panel"><div class="panel-heading"><div><h2>Da ricordare</h2><p>Le scadenze dei tuoi documenti</p></div><span class="little-dot"></span></div><div v-if="!due.length" class="quiet-empty"><Check :size="20" /><div><strong>Nessuna scadenza vicina</strong><p>Qui troverai i documenti da rinnovare.</p></div></div><button v-for="doc in due.slice(0,4)" :key="doc.id" class="deadline-row" @click="showDetail(doc,'documents')"><span class="row-content"><strong>{{ doc.title }}</strong><small>Scadenza: {{ formatDate(doc.expires_on) }}</small></span><span class="badge" :class="{warn:doc.expires_on<today}">{{ doc.expires_on<today ? 'Scaduto' : 'In scadenza' }}</span></button></section>
            <section class="welcome-note"><div class="note-icon"><HardDrive :size="24" /></div><div><span class="eyebrow">UNA BUONA ABITUDINE</span><h2>Prenditi cura del tuo archivio.</h2><p>Scarica regolarmente una copia dei tuoi dati e allegati e conservala in un posto sicuro.</p><button class="text-link" @click="backup" :disabled="backupBusy">Scarica un backup completo <ArrowUpRight :size="16" /></button></div></section>
          </div>
        </template>
        <template v-else>
          <div v-if="active==='transactions'" class="stats finance-stats"><article class="stat"><div class="stat-top">Entrate del mese<Wallet :size="19" /></div><strong class="positive">{{ euro(totals.income) }}</strong></article><article class="stat"><div class="stat-top">Uscite del mese<ArrowUpRight :size="19" /></div><strong>{{ euro(totals.expense) }}</strong></article><article class="stat accent-stat"><div class="stat-top">Saldo del mese<Wallet :size="19" /></div><strong>{{ euro(totals.income-totals.expense) }}</strong><span class="stat-foot">Differenza tra entrate e uscite registrate</span></article></div>
          <section class="panel">
            <div v-if="active==='documents'" class="document-tabs" aria-label="Categorie documenti">
              <button v-for="category in ['',...categories]" :key="category" :class="{selected:filter===category}" :aria-pressed="filter===category" @click="filter=category"><component :is="categoryIcons[category] || Files" :size="21" aria-hidden="true" />{{ category || 'Tutti' }}<span>{{ data.documents.filter(doc => !category || doc.category===category).length }}</span></button>
            </div>
            <div class="toolbar"><div class="search-box"><Search :size="18" /><input v-model="query" aria-label="Cerca nell'archivio" placeholder="Cerca per titolo, note o parole chiave…" /></div><select v-if="filterOptions.length && active!=='documents'" v-model="filter" aria-label="Filtra per categoria"><option value="">Tutte le categorie</option><option v-for="c in filterOptions" :key="c">{{ c }}</option></select><select v-if="active==='appointments'" v-model="filter" aria-label="Filtra per stato"><option value="">Tutti gli stati</option><option v-for="(label,key) in statuses" :key="key" :value="key">{{ label }}</option></select><div v-if="['appointments','transactions'].includes(active)" class="month-switch"><button aria-label="Mese precedente" @click="shiftMonth(-1)"><ChevronLeft :size="18" /></button><label><span class="sr-only">Mese</span><input type="month" v-model="month" required @change="month ||= today.slice(0,7)" /></label><button aria-label="Mese successivo" @click="shiftMonth(1)"><ChevronRight :size="18" /></button></div></div>
            <template v-if="active==='appointments'"><div class="calendar-heading"><h2>{{ monthLabel }}</h2><button class="text-link" @click="month=today.slice(0,7)">Questo mese</button></div><div class="calendar"><div v-for="day in ['Lun','Mar','Mer','Gio','Ven','Sab','Dom']" :key="day" class="weekday">{{ day }}</div><div v-for="(cell,index) in days" :key="index" class="calendar-day" :class="{outside:!cell.day,today:cell.date===today}"><span v-if="cell.day" class="day-number">{{ cell.day }}</span><button v-for="a in cell.appointments" :key="a.id" class="calendar-event" :class="a.status" @click="showDetail(a,'appointments')">{{ a.starts_at.slice(11,16) }} {{ a.title }}</button></div></div></template>
            <div v-if="!filtered.length" class="empty"><span class="empty-icon"><component :is="nav.find(n=>n.id===active).icon" :size="32" /></span><h3>{{ query || filter ? 'Nessun risultato' : active==='appointments' || active==='transactions' ? 'Nessun elemento in questo mese' : 'Il tuo archivio inizia da qui' }}</h3><p>{{ query || filter ? 'Prova a cambiare ricerca o categoria.' : 'Aggiungi il primo elemento: lo ritroverai sempre qui.' }}</p><button v-if="!query && !filter" class="secondary" @click="openForm(active)"><Plus :size="16" />Aggiungi {{ singular[active] }}</button></div>
            <div v-else class="table-wrap"><table><thead><tr><th>Titolo</th><th>{{ active==='appointments' ? 'Quando' : 'Data' }}</th><th>{{ active==='appointments' ? 'Stato' : 'Categoria / tipo' }}</th><th>{{ active==='transactions' ? 'Importo' : active==='documents' ? 'Allegato' : 'Documento' }}</th><th><span class="sr-only">Azioni</span></th></tr></thead><tbody><tr v-for="row in filtered" :key="row.id"><td><button class="title-button" @click="showDetail(row,active)"><span v-if="active==='documents'" class="file-icon category-symbol" :data-category="row.category"><component :is="categoryIcons[row.category] || Folder" :size="24" aria-hidden="true" /></span><span><strong>{{ row.title }}</strong><small v-if="row.provider || row.location">{{ row.provider || row.location }}</small><small v-if="row.tags">{{ row.tags }}</small></span></button></td><td class="nowrap">{{ formatDate(row.date || row.starts_at,active==='appointments') }}</td><td><span class="badge" :class="row.status">{{ active==='appointments' ? statuses[row.status] : row.category || row.type }}</span></td><td><strong v-if="active==='transactions'" class="nowrap" :class="{positive:row.type==='income'}">{{ row.type==='income' ? '+' : '−' }} {{ euro(row.amount_cents) }}</strong><a v-else-if="active==='documents'" :href="api.downloadHref(row.id)" class="download-link" :aria-label="'Scarica '+row.title" @click="download($event,row.id)"><Download :size="16" />{{ size(row.file_size) }}</a><a v-else-if="linked(row)" :href="api.downloadHref(row.document_id)" class="download-link" :title="linked(row).title" @click="download($event,row.document_id)"><FileText :size="16" />Allegato</a><span v-else class="muted">—</span></td><td><div class="actions"><button :aria-label="'Modifica '+row.title" @click="openForm(active,row)"><Pencil :size="16" /></button><button :aria-label="'Elimina '+row.title" @click="confirmDelete(row,active)"><Trash2 :size="16" /></button></div></td></tr></tbody></table><div class="table-footer">{{ filtered.length }} {{ filtered.length===1 ? 'elemento' : 'elementi' }}</div></div>
          </section>
          <section v-if="active==='documents' && (!filter || filter==='Salute') && legacyHealth.length" class="panel category-panel"><div class="panel-heading"><div><h2>Annotazioni sanitarie precedenti</h2><p>Registrazioni già inserite senza documento allegato</p></div></div><button v-for="record in legacyHealth" :key="record.id" class="document-row" @click="showDetail(record,'health')"><HeartPulse :size="20" /><span class="row-content"><strong>{{ record.title }}</strong><small>{{ record.type }} · {{ formatDate(record.date) }}</small></span><ChevronRight :size="17" /></button></section>
          <section v-if="active==='transactions' && expenseGroups.length" class="panel category-panel"><div class="panel-heading"><div><h2>Dove vanno le tue spese</h2><p>Distribuzione delle uscite di {{ monthLabel }}</p></div></div><div class="expense-breakdown"><div v-for="group in expenseGroups" :key="group.category"><div class="expense-label"><span>{{ group.category }}</span><strong>{{ euro(group.total) }}</strong></div><div class="bar-track"><div :style="{width:(group.total/totals.expense*100)+'%'}"></div></div></div></div></section>
        </template>
        <footer class="workspace-footer"><Archive :size="14" /><span>Un po’ di ordine, più spazio per te.</span><span class="footer-right">Custodia · Archivio personale</span><button class="text-link mobile-backup" @click="backup" :disabled="backupBusy">Backup</button><template v-if="api.restore"><button class="text-link restore-backup" @click="restoreInput.click()" :disabled="backupBusy || loading"><Upload :size="15" />Ripristina</button><input ref="restoreInput" type="file" accept=".zip,application/zip" hidden aria-label="Scegli un backup da ripristinare" @change="chooseRestore" /></template></footer>
      </div>
    </main>
    <div v-if="notice" class="toast" role="status"><Check :size="18" />{{ notice }}</div>
    <dialog ref="dialog" class="modal" aria-labelledby="form-title" @cancel="saving && $event.preventDefault()">
      <form @submit.prevent="save" :key="formKey">
        <div class="modal-heading"><div><div class="eyebrow">IL TUO ARCHIVIO</div><h2 id="form-title">{{ form.id ? 'Modifica' : 'Aggiungi' }} {{ singular[resource] }}</h2></div><button type="button" class="icon-button" aria-label="Chiudi" @click="dialog.close()" :disabled="saving"><X :size="21" /></button></div>
        <div class="form-body">
          <div v-if="Object.keys(errors).length" class="alert" role="alert"><div v-for="(messages,key) in errors" :key="key">{{ messages[0] }}</div></div>
          <label>Titolo *<input v-model="form.title" required maxlength="255" autofocus placeholder="Es. Visita di controllo" /></label>
          <div class="form-grid">
            <label v-if="resource!=='appointments'">Data *<input v-model="form.date" type="date" required /></label>
            <fieldset v-if="resource==='documents'" class="category-picker"><legend>Categoria *</legend><div class="category-options"><label v-for="category in categories" :key="category" class="category-option" :class="{chosen:form.category===category}"><input v-model="form.category" type="radio" name="document-category" :value="category" required /><span class="category-symbol" :data-category="category"><component :is="categoryIcons[category]" :size="25" aria-hidden="true" /></span><span>{{ category }}</span><Check v-if="form.category===category" :size="16" class="category-check" aria-hidden="true" /></label></div></fieldset>
            <label v-if="resource==='health'">Tipo *<select v-model="form.type"><option>Visita</option><option>Prescrizione</option><option>Referto</option><option>Esame</option></select></label>
            <label v-if="resource==='appointments'">Data e ora *<input v-model="form.starts_at" type="datetime-local" required /></label>
            <label v-if="resource==='appointments'">Stato<select v-model="form.status"><option v-for="(label,key) in statuses" :key="key" :value="key">{{ label }}</option></select></label>
            <label v-if="resource==='transactions'">Tipo *<select v-model="form.type"><option value="expense">Uscita</option><option value="income">Entrata</option></select></label>
            <label v-if="resource==='transactions'">Importo (€) *<input v-model="form.amount" type="number" min="0.01" max="999999999.99" step="0.01" required placeholder="0,00" /></label>
            <label v-if="resource==='transactions'">Categoria *<select v-model="form.category"><option v-for="c in moneyCategories" :key="c">{{ c }}</option></select></label>
          </div>
          <template v-if="resource==='documents'"><div class="form-grid"><label>Scadenza<input v-model="form.expires_on" type="date" :min="form.date" /></label><label>Tag<input v-model="form.tags" maxlength="255" placeholder="Es. dentista, controllo" /></label></div><div v-if="onDevice" class="capture">
            <div class="capture-actions"><button type="button" class="secondary" :disabled="scanBusy" @click="cameraInput.click()"><Camera :size="20" aria-hidden="true" />{{ scanBusy ? 'Elaborazione…' : scanPages.length ? 'Aggiungi pagina' : 'Scansiona' }}</button><button type="button" class="secondary" @click="fileInput.click()"><FolderOpen :size="20" aria-hidden="true" />File o foto</button></div>
            <input ref="cameraInput" type="file" accept="image/*" capture="environment" hidden aria-label="Fotografa una pagina" @change="addScanPage" />
            <input ref="fileInput" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,image/*,application/pdf" hidden aria-label="Scegli il documento" @change="chooseFile" />
            <ol v-if="scanPages.length" class="scan-pages" aria-label="Pagine acquisite"><li v-for="(page,index) in scanPages" :key="page.url"><img :src="page.url" :alt="'Pagina '+(index+1)" /><span>{{ index+1 }}</span><button type="button" :aria-label="'Rimuovi pagina '+(index+1)" @click="removeScanPage(index)"><X :size="16" /></button></li></ol>
            <small>{{ scanPages.length ? (scanPages.length===1 ? '1 pagina acquisita: verrà salvata come immagine.' : scanPages.length+' pagine acquisite: verranno unite in un PDF.') : file ? file.name : form.id ? 'Allegato attuale: '+form.file_name+'. Aggiungine uno nuovo solo per sostituirlo.' : 'Fotografa il documento, anche su più pagine, oppure scegli un PDF o un’immagine (massimo 20 MB).' }}</small>
          </div><label v-else class="upload-area"><FileText :size="26" /><strong>{{ file ? file.name : form.file_name || 'Scegli il documento da archiviare' }}</strong><small>PDF, JPG, PNG o WebP · massimo 20 MB{{ form.id ? ' · lascia vuoto per mantenere il file attuale' : '' }}</small><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" :required="!form.id" @change="file=$event.target.files[0] || null" /></label></template>
          <div v-if="resource==='documents' && form.category==='Salute'" class="form-grid"><label>Tipo sanitario<select v-model="form.health_type"><option value="">Non specificato</option><option>Visita</option><option>Prescrizione</option><option>Referto</option><option>Esame</option></select></label><label>Medico o struttura<input v-model="form.provider" maxlength="255" placeholder="Es. Dott. Rossi" /></label></div>
          <label v-if="resource==='health'">Medico o struttura<input v-model="form.provider" maxlength="255" placeholder="Es. Dott. Rossi · Ambulatorio" /></label>
          <label v-if="resource==='appointments'">Luogo<input v-model="form.location" maxlength="255" placeholder="Indirizzo o struttura" /></label>
          <label v-if="resource!=='documents'">Documento collegato<select v-model="form.document_id"><option value="">Nessun documento</option><option v-for="doc in data.documents" :key="doc.id" :value="doc.id">{{ doc.title }}</option></select><small v-if="!data.documents.length">Carica un allegato nella sezione Documenti per collegarlo qui.</small></label>
          <label>Note<textarea v-model="form.notes" rows="3" maxlength="20000" placeholder="Aggiungi i dettagli che vuoi ricordare…"></textarea></label>
        </div>
        <div class="modal-footer"><span>I campi con * sono obbligatori</span><button type="button" class="secondary" @click="dialog.close()" :disabled="saving">Annulla</button><button class="primary" :disabled="saving"><LoaderCircle v-if="saving" :size="16" class="spin" />{{ saving ? 'Salvataggio…' : 'Salva' }}</button></div>
      </form>
    </dialog>
    <dialog ref="deleteDialog" class="modal small-modal" aria-labelledby="delete-title" @cancel="saving && $event.preventDefault()"><div class="modal-heading"><h2 id="delete-title">Eliminare questo elemento?</h2></div><div class="form-body"><p>Stai per eliminare <strong>{{ pendingDelete?.row.title }}</strong>.</p><p v-if="pendingDelete?.type==='documents'">Verrà eliminato anche il file allegato. Le registrazioni collegate resteranno, senza questo documento.</p><p>L’operazione non può essere annullata.</p></div><div class="modal-footer"><button class="secondary" @click="deleteDialog.close()" :disabled="saving">Annulla</button><button class="danger" @click="remove" :disabled="saving">{{ saving ? 'Eliminazione…' : 'Elimina' }}</button></div></dialog>
    <dialog v-if="api.restore" ref="restoreDialog" class="modal small-modal" aria-labelledby="restore-title" @cancel="restoreBusy && $event.preventDefault()"><div class="modal-heading"><h2 id="restore-title">Ripristinare questo backup?</h2></div><div class="form-body"><p>Stai per ripristinare <strong>{{ restoreFile?.name }}</strong>.</p><p>Tutti i dati e i documenti presenti ora su questo dispositivo verranno sostituiti da quelli del backup.</p><p>L’operazione non può essere annullata.</p></div><div class="modal-footer"><button class="secondary" @click="restoreDialog.close()" :disabled="restoreBusy">Annulla</button><button class="danger" @click="restore" :disabled="restoreBusy">{{ restoreBusy ? 'Ripristino…' : 'Ripristina' }}</button></div></dialog>
    <dialog ref="detailDialog" class="modal document-dialog" :class="{'preview-expanded':previewExpanded}" aria-labelledby="detail-title"><template v-if="detail"><div class="modal-heading"><div><div class="eyebrow">{{ singular[detail.type] }}</div><h2 id="detail-title">{{ detail.row.title }}</h2></div><button class="icon-button" aria-label="Chiudi" @click="detailDialog.close()"><X :size="21" /></button></div><div class="form-body details">
          <figure v-if="previewDocument && ['application/pdf','image/jpeg','image/png','image/webp'].includes(previewDocument.mime_type)" class="image-preview">
            <div class="preview-toolbar"><strong>{{ previewDocument.mime_type==='application/pdf' ? 'Anteprima PDF' : 'Anteprima immagine' }}</strong><button class="secondary" :aria-pressed="previewExpanded" @click="previewExpanded=!previewExpanded">{{ previewExpanded ? 'Riduci anteprima' : 'Ingrandisci anteprima' }}</button></div>
            <PdfPages v-if="!previewFailed && previewDocument.mime_type==='application/pdf' && !api.inlinePdf" :key="previewDocument.id" :load="() => api.fileBytes(previewDocument)" @error="previewFailed=true" />
            <iframe v-else-if="!previewFailed && previewSrc && previewDocument.mime_type==='application/pdf'" :key="previewDocument.id" :src="previewSrc+'#view=FitH'" :title="'Anteprima PDF di '+previewDocument.title" @error="previewFailed=true"></iframe>
            <img v-else-if="!previewFailed && previewSrc" :key="previewDocument.id" :src="previewSrc" :alt="'Anteprima di '+previewDocument.title" @error="previewFailed=true" />
            <p v-else-if="!previewFailed" class="muted">Apertura anteprima…</p>
            <p v-else role="alert">Anteprima non disponibile. Puoi riprovare riaprendo il documento o scaricare il file.</p>
          </figure>
          <div v-if="detail.row.health_type"><span>Tipo sanitario</span><strong>{{ detail.row.health_type }}</strong></div>
          <div v-for="record in detail.type==='documents' ? data.health.filter(h => Number(h.document_id)===detail.row.id) : []" :key="record.id" class="legacy-note"><span>Annotazione sanitaria precedente · {{ record.type }} · {{ formatDate(record.date) }}</span><strong>{{ record.title }}</strong><p v-if="record.provider">{{ record.provider }}</p><p class="notes">{{ record.notes }}</p><button class="text-link" @click="detailDialog.close(); openForm('health',record)">Modifica annotazione</button></div>
          <div><span>Data</span><strong>{{ formatDate(detail.row.date || detail.row.starts_at,detail.type==='appointments') }}</strong></div><div><span>Categoria / tipo / stato</span><strong>{{ detail.row.category || statuses[detail.row.status] || detail.row.type }}</strong></div><div v-if="detail.row.amount_cents"><span>Importo</span><strong>{{ detail.row.type==='income' ? '+' : '−' }} {{ euro(detail.row.amount_cents) }}</strong></div><div v-if="detail.row.expires_on"><span>Scadenza</span><strong>{{ formatDate(detail.row.expires_on) }}</strong></div><div v-if="detail.row.provider || detail.row.location"><span>{{ detail.row.provider ? 'Medico o struttura' : 'Luogo' }}</span><strong>{{ detail.row.provider || detail.row.location }}</strong></div><div v-if="detail.row.tags"><span>Tag</span><strong>{{ detail.row.tags }}</strong></div><div><span>Note</span><p class="notes">{{ detail.row.notes || 'Nessuna nota aggiunta.' }}</p></div><a v-if="detail.type==='documents' || linked(detail.row)" class="secondary download-detail" :href="api.downloadHref(detail.type==='documents' ? detail.row.id : detail.row.document_id)" @click="download($event,detail.type==='documents' ? detail.row.id : detail.row.document_id)"><Download :size="18" />{{ detail.row.file_name || linked(detail.row)?.title }}</a></div><div class="modal-footer"><button v-if="onDevice" class="secondary delete-detail" @click="deleteDetail"><Trash2 :size="16" />Elimina</button><button class="secondary" @click="detailDialog.close()">Chiudi</button><button class="primary" @click="editDetail"><Pencil :size="16" />Modifica</button></div></template></dialog>
  </div>
</template>
