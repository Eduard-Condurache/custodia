<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;
use ZipArchive;

class ArchiveController extends Controller
{
    private const TABLES = ['documents' => 'documents', 'health' => 'health_records', 'appointments' => 'appointments', 'transactions' => 'transactions'];

    public function index()
    {
        $data = [];
        foreach (self::TABLES as $resource => $table) {
            $data[$resource] = DB::table($table)->orderByDesc('id')->get()->map(function ($row) {
                unset($row->file_path);

                return $row;
            });
        }

        return response()->json($data);
    }

    public function store(Request $request, string $resource)
    {
        return $this->save($request, $resource);
    }

    public function update(Request $request, string $resource, int $id)
    {
        return $this->save($request, $resource, $id);
    }

    private function save(Request $request, string $resource, ?int $id = null)
    {
        $rules = ['title' => 'required|string|max:255', 'notes' => 'nullable|string|max:20000'];
        if ($resource === 'documents') {
            $rules += [
                'category' => ['required', Rule::in(['Salute', 'Personali', 'Finanze', 'Casa', 'Lavoro', 'Altro'])],
                'date' => 'required|date_format:Y-m-d', 'expires_on' => 'nullable|date_format:Y-m-d|after_or_equal:date',
                'tags' => 'nullable|string|max:255',
                'health_type' => ['nullable', Rule::in(['Visita', 'Prescrizione', 'Referto', 'Esame'])],
                'provider' => 'nullable|string|max:255',
                'file' => [($id ? 'nullable' : 'required'), 'file', 'mimes:pdf,jpg,jpeg,png,webp', 'max:20480'],
            ];
        } else {
            $rules['document_id'] = 'nullable|integer|exists:documents,id';
        }
        if ($resource === 'health') {
            $rules += ['date' => 'required|date_format:Y-m-d', 'type' => ['required', Rule::in(['Visita', 'Prescrizione', 'Referto', 'Esame'])], 'provider' => 'nullable|string|max:255'];
        }
        if ($resource === 'appointments') {
            $rules += ['starts_at' => 'required|date_format:Y-m-d\TH:i', 'location' => 'nullable|string|max:255', 'status' => ['required', Rule::in(['planned', 'completed', 'cancelled'])]];
        }
        if ($resource === 'transactions') {
            $rules += ['date' => 'required|date_format:Y-m-d', 'type' => ['required', Rule::in(['income', 'expense'])], 'amount' => ['required', 'regex:/^\d{1,9}(\.\d{1,2})?$/', 'numeric', 'gt:0'], 'category' => ['required', Rule::in(['Salute', 'Casa', 'Alimentari', 'Trasporti', 'Tempo libero', 'Stipendio', 'Altro'])]];
        }
        $data = $request->validate($rules, [
            'required' => 'Questo campo è obbligatorio.', 'max' => 'Il valore supera il limite consentito.',
            'file.mimes' => 'Carica un PDF o un’immagine JPG, PNG o WebP.', 'file.max' => 'Il file deve essere al massimo di 20 MB.',
            'amount.regex' => 'Inserisci un importo con al massimo due decimali.', 'amount.gt' => 'L’importo deve essere maggiore di zero.',
            'expires_on.after_or_equal' => 'La scadenza deve essere successiva o uguale alla data del documento.',
            'document_id.exists' => 'Il documento collegato non esiste più.',
        ]);
        unset($data['file']);
        if ($resource === 'transactions') {
            [$whole, $decimal] = array_pad(explode('.', (string) $data['amount']), 2, '');
            $data['amount_cents'] = ((int) $whole * 100) + (int) str_pad($decimal, 2, '0');
            unset($data['amount']);
        }
        if ($resource === 'appointments') {
            $data['starts_at'] = str_replace('T', ' ', $data['starts_at']).':00';
        }

        return Cache::lock('archive-write', 300)->block(10, function () use ($request, $resource, $id, $data) {
            $table = self::TABLES[$resource];
            $old = $id ? DB::table($table)->find($id) : null;
            abort_if($id && ! $old, 404);
            $newPath = null;
            try {
                if ($resource === 'documents' && $request->hasFile('file')) {
                    $file = $request->file('file');
                    $newPath = $file->store('documents', 'local');
                    $data += ['file_path' => $newPath, 'file_name' => $file->getClientOriginalName(), 'mime_type' => $file->getMimeType(), 'file_size' => $file->getSize()];
                }
                $data['updated_at'] = now();
                $savedId = DB::transaction(function () use ($id, $table, $data) {
                    if ($id) {
                        DB::table($table)->where('id', $id)->update($data);

                        return $id;
                    }

                    return DB::table($table)->insertGetId($data + ['created_at' => now()]);
                });
            } catch (Throwable $e) {
                if ($newPath) {
                    Storage::disk('local')->delete($newPath);
                }
                throw $e;
            }
            if ($newPath && $old) {
                Storage::disk('local')->delete($old->file_path);
            }

            return response()->json(['id' => $savedId], $id ? 200 : 201);
        });
    }

    public function destroy(string $resource, int $id)
    {
        return Cache::lock('archive-write', 300)->block(10, function () use ($resource, $id) {
            $row = DB::table(self::TABLES[$resource])->find($id);
            abort_unless($row, 404);
            DB::table(self::TABLES[$resource])->where('id', $id)->delete();
            if ($resource === 'documents') {
                Storage::disk('local')->delete($row->file_path);
            }

            return response()->noContent();
        });
    }

    public function download(int $id)
    {
        $row = DB::table('documents')->find($id);
        abort_unless($row && Storage::disk('local')->exists($row->file_path), 404);

        return Storage::disk('local')->download($row->file_path, $row->file_name);
    }

    public function preview(int $id): StreamedResponse
    {
        $row = DB::table('documents')->find($id);
        abort_unless($row && Storage::disk('local')->exists($row->file_path), 404);
        abort_unless(in_array($row->mime_type, ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], true), 415);

        return Storage::disk('local')->response($row->file_path, $row->file_name, [
            'Content-Type' => $row->mime_type,
            'X-Content-Type-Options' => 'nosniff',
        ], 'inline');
    }

    public function backup()
    {
        $path = Cache::lock('archive-write', 300)->block(10, function () {
            $directory = storage_path('app/backups');
            if (! is_dir($directory)) {
                mkdir($directory, 0700, true);
            }
            $base = $directory.'/'.Str::uuid();
            $zip = new ZipArchive;
            try {
                // SQLite creates a consistent snapshot, including data still in its WAL.
                DB::statement('VACUUM INTO '.DB::getPdo()->quote($base.'.sqlite'));
                if ($zip->open($base.'.zip', ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                    throw new \RuntimeException('Impossibile creare il backup.');
                }
                $zip->addFile($base.'.sqlite', 'database.sqlite');
                foreach (DB::table('documents')->get() as $document) {
                    $file = Storage::disk('local')->path($document->file_path);
                    if (! is_file($file)) {
                        throw new \RuntimeException('Allegato mancante: '.$document->file_name);
                    }
                    $zip->addFile($file, $document->file_path);
                }
                $zip->addFromString('LEGGIMI.txt', "Backup Custodia, versione 1\nCreato: ".now()->toIso8601String()."\n\nPer ripristinare: ferma l'app; conserva una copia dei dati attuali; sostituisci database/database.sqlite con database.sqlite e copia documents in storage/app/private/documents. Rimuovi eventuali vecchi database.sqlite-wal e database.sqlite-shm solo ad app ferma. Riavvia l'app.\nIl backup contiene dati personali e non è cifrato.\n");
                if (! $zip->close()) {
                    throw new \RuntimeException('Impossibile completare il backup.');
                }
            } catch (Throwable $e) {
                if (isset($zip->filename) && $zip->filename) {
                    $zip->close();
                }
                if (is_file($base.'.zip')) {
                    unlink($base.'.zip');
                }
                throw $e;
            } finally {
                if (is_file($base.'.sqlite')) {
                    unlink($base.'.sqlite');
                }
            }

            return $base.'.zip';
        });

        return response()->download($path, 'custodia-backup-'.now()->format('Y-m-d-His').'.zip')->deleteFileAfterSend(true);
    }
}
