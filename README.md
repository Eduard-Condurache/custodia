# Custodia

Archivio personale locale, realizzato con Laravel 13, Vue 3 e SQLite. Interfaccia in italiano, senza servizi cloud o risorse esterne durante l'utilizzo.

## Avvio su questo computer

Fai doppio clic su `avvia.cmd`, oppure esegui `./start.ps1` da PowerShell. Apri http://127.0.0.1:8000 e lascia il terminale aperto. Per fermare l'app premi Ctrl+C.

PHP 8.5.10 è stato preparato in `.tools/php`; le dipendenze e l'interfaccia compilata sono già presenti. Per l'uso quotidiano non occorrono Composer, npm o una connessione Internet.

## Funzioni della prima versione

- Documenti: PDF, JPG, PNG e WebP fino a 20 MB, titolo, categoria, data, scadenza, tag, note, download, modifica e cancellazione con conferma.
- Salute: visite, prescrizioni, referti ed esami, medico/struttura e documento collegato.
- Calendario mensile: appuntamenti, luogo, stati in programma/completato/annullato e documento collegato.
- Finanze: entrate e uscite manuali, categorie, totali e saldo mensili, distribuzione delle spese. Importi memorizzati come centesimi interi.
- Panoramica: ultimi documenti, appuntamenti dal giorno corrente, spese del mese e documenti scaduti o in scadenza entro 30 giorni.
- Ricerca per titolo, note e metadati; filtri per categoria o stato.
- Backup ZIP del database e degli allegati con istruzioni di ripristino.

I documenti vanno caricati prima di collegarli a salute, appuntamenti o movimenti. La cancellazione di un documento rimuove il relativo allegato e scollega le altre registrazioni, senza cancellarle.

Non sono ancora inclusi OCR, estrazione automatica dei dati, notifiche a sistema chiuso, collegamenti bancari, ricorrenze, backup pianificati o ripristino dall'interfaccia. La ricerca riguarda i dati inseriti, non il contenuto dei PDF. Il saldo mensile è la differenza tra i movimenti registrati, non il saldo di un conto bancario.

## Dati e backup

- Database: `database/database.sqlite`.
- Allegati: `storage/app/private/documents` (non pubblici).
- Configurazione locale: `.env`.

Premi **Scarica backup** e conserva lo ZIP anche su un supporto diverso dal disco del computer. Il backup contiene dati personali in chiaro, non è cifrato. Il progetto ignora dati, backup e credenziali nel controllo versione.

Per ripristinare uno ZIP di Custodia su questa stessa versione dell'app:

1. Ferma tutte le istanze dell'app e conserva una copia del database e della cartella allegati attuali.
2. Estrai lo ZIP in una cartella temporanea.
3. Sostituisci `database/database.sqlite` con il `database.sqlite` estratto.
4. Ad applicazione ferma, rimuovi eventuali vecchi `database/database.sqlite-wal` e `database/database.sqlite-shm`.
5. Sostituisci `storage/app/private/documents` con la cartella `documents` estratta (un archivio senza allegati può non contenerla).
6. Riavvia l'app e verifica documenti e registrazioni.

La creazione dello ZIP esclude le scritture applicative concorrenti e usa una snapshot SQLite coerente. Un test verifica integrità del database esportato e contenuto degli allegati.

## Accesso

Questa versione è per un solo utente sul proprio computer: non richiede login. Server e middleware accettano solo localhost/127.0.0.1. I moduli hanno protezione CSRF e gli allegati passano da una rotta controllata. Chi può usare il tuo account Windows può accedere anche ai dati. Prima di pubblicare l'app o aprirla alla rete occorre aggiungere autenticazione e configurare l'ambiente di produzione.

## App iPhone

La stessa interfaccia è impacchettata come app iOS con Capacitor (`ios/`). Sull'iPhone non c'è Laravel: `resources/js/api/device.js` applica le stesse regole di `ArchiveController` su un database SQLite e sugli allegati conservati nel telefono. L'app non usa la rete.

- `npm run build:mobile` compila l'interfaccia per l'app; `npm run ios:sync` la copia anche nel progetto Xcode.
- `npm run test:mobile` prova la build mobile nel browser (salvataggio, anteprime, backup, ripristino).
- La compilazione iOS richiede macOS: `.github/workflows/ios.yml` la esegue su GitHub Actions. Il job `build` compila senza firma; il job `testflight` (avvio manuale) firma e carica su TestFlight e richiede un account Apple Developer e i segreti `APPSTORE_KEY_ID`, `APPSTORE_ISSUER_ID`, `APPSTORE_PRIVATE_KEY`, `APPLE_TEAM_ID`.
- L'identificativo dell'app è `it.custodia.archivio` (in `capacitor.config.json` e nel progetto Xcode): va sostituito con uno proprio prima di pubblicare.
- Per portare i dati dal computer: **Scarica backup** sul PC, trasferisci lo ZIP sull'iPhone (File/iCloud/AirDrop) e nell'app scegli **Ripristina** in fondo alla pagina. Il ripristino sostituisce tutto l'archivio del telefono. Un backup creato da un archivio nato sull'iPhone non contiene le tabelle di servizio di Laravel e non si ripristina direttamente sul PC.

## Sviluppo

Runtime verificato: PHP 8.5 con estensioni curl, fileinfo, mbstring, openssl, pdo_sqlite, sqlite3, zip e intl; Node 24. Laravel e Vue sono bloccati dai rispettivi lockfile.

```powershell
# Backend già installato: test automatici
./.tools/php/php.exe artisan test

# Frontend: ricompilazione dopo modifiche
npm run build

# Frontend: sviluppo con aggiornamento automatico (secondo terminale)
npm run dev
```

Per una nuova installazione con PHP e Composer disponibili nel PATH:

```powershell
composer install
Copy-Item .env.example .env
php artisan key:generate
New-Item -ItemType File database/database.sqlite
php artisan migrate
npm ci
npm run build
php artisan serve --host=127.0.0.1 --port=8000
```

Per i test browser esegui `./test-browser.ps1`. Lo script usa il database separato `.tools/e2e.sqlite` e Chrome installato, avvia il server di prova sulla porta 8001 e lo ferma al termine. Non eseguirlo mentre un altro server usa quella porta. I test creano e cancellano solo dati di prova. Per i test PHP viene usato SQLite in memoria.

PHP portabile non è versionato: su un altro computer installa PHP oppure prepara `.tools/php` e una `upload_tmp_dir` scrivibile nel suo `php.ini`. Laravel Boost è facoltativo e non è necessario per usare questa app.