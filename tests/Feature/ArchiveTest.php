<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class ArchiveTest extends TestCase
{
    use DatabaseMigrations;

    private function document(): int
    {
        return $this->post('/api/documents', [
            'title' => 'Referto di controllo', 'category' => 'Salute', 'date' => '2026-09-09',
            'file' => UploadedFile::fake()->createWithContent('referto.pdf', "%PDF-1.4\nDocumento di prova\n%%EOF"),
        ], ['Accept' => 'application/json'])->assertCreated()->json('id');
    }

    public function test_document_upload_edit_download_and_linked_record_survives_deletion(): void
    {
        Storage::fake('local');
        $id = $this->document();
        $original = DB::table('documents')->find($id);
        Storage::disk('local')->assertExists($original->file_path);
        $this->get('/documents/'.$id.'/download')->assertDownload('referto.pdf');
        $health = $this->postJson('/api/health', ['title' => 'Controllo', 'type' => 'Visita', 'date' => '2026-09-09', 'document_id' => $id])->assertCreated()->json('id');
        $this->postJson('/api/documents/'.$id, ['title' => 'Titolo aggiornato', 'category' => 'Salute', 'date' => '2026-09-09', 'tags' => 'controllo'])->assertOk();
        $this->assertDatabaseHas('documents', ['id' => $id, 'title' => 'Titolo aggiornato', 'file_path' => $original->file_path]);
        $this->getJson('/api/archive')->assertOk()->assertJsonPath('documents.0.title', 'Titolo aggiornato')->assertJsonMissingPath('documents.0.file_path');
        $this->deleteJson('/api/documents/'.$id)->assertNoContent();
        Storage::disk('local')->assertMissing($original->file_path);
        $this->assertDatabaseHas('health_records', ['id' => $health, 'document_id' => null]);
        $this->get('/documents/'.$id.'/download')->assertNotFound();
    }

    public function test_replacement_removes_old_file_and_invalid_upload_does_not_create_record(): void
    {
        Storage::fake('local');
        $id = $this->document();
        $oldPath = DB::table('documents')->find($id)->file_path;
        $this->post('/api/documents/'.$id, ['title' => 'Nuovo referto', 'category' => 'Salute', 'date' => '2026-09-09', 'file' => UploadedFile::fake()->createWithContent('nuovo.pdf', "%PDF-1.4\nNuovo file\n%%EOF")], ['Accept' => 'application/json'])->assertOk();
        Storage::disk('local')->assertMissing($oldPath);
        Storage::disk('local')->assertExists(DB::table('documents')->find($id)->file_path);
        $this->post('/api/documents', ['title' => 'Script', 'category' => 'Altro', 'date' => '2026-09-09', 'file' => UploadedFile::fake()->createWithContent('script.html', '<script>alert(1)</script>')], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('file');
        $this->assertDatabaseCount('documents', 1);
    }

    public function test_money_is_stored_as_integer_cents_and_invalid_precision_is_rejected(): void
    {
        foreach (['0.10' => 10, '12.34' => 1234, '100' => 10000] as $amount => $cents) {
            $id = $this->postJson('/api/transactions', ['title' => 'Spesa', 'type' => 'expense', 'category' => 'Salute', 'date' => '2026-09-09', 'amount' => (string) $amount])->assertCreated()->json('id');
            $this->assertDatabaseHas('transactions', ['id' => $id, 'amount_cents' => $cents]);
        }
        foreach (['12.345', '-1', '0', '1e3'] as $amount) {
            $this->postJson('/api/transactions', ['title' => 'Spesa', 'type' => 'expense', 'category' => 'Salute', 'date' => '2026-09-09', 'amount' => $amount])->assertUnprocessable()->assertJsonValidationErrors('amount');
        }
        $this->assertDatabaseCount('transactions', 3);
    }

    public function test_appointment_can_be_rescheduled_completed_and_deleted(): void
    {
        $values = ['title' => 'Visita', 'starts_at' => '2026-09-12T15:30', 'status' => 'planned'];
        $id = $this->postJson('/api/appointments', $values)->assertCreated()->json('id');
        $this->postJson('/api/appointments/'.$id, array_merge($values, ['starts_at' => '2026-09-13T16:00', 'status' => 'completed']))->assertOk();
        $this->assertDatabaseHas('appointments', ['id' => $id, 'starts_at' => '2026-09-13 16:00:00', 'status' => 'completed']);
        $this->deleteJson('/api/appointments/'.$id)->assertNoContent();
        $this->assertDatabaseCount('appointments', 0);
        $this->postJson('/api/health', ['title' => 'Visita', 'date' => '2026-09-09', 'type' => 'Visita', 'document_id' => 999])->assertUnprocessable()->assertJsonValidationErrors('document_id');
    }

    public function test_backup_contains_restorable_database_and_original_document_bytes(): void
    {
        Storage::fake('local');
        $id = $this->document();
        $doc = DB::table('documents')->find($id);
        $response = $this->postJson('/api/backup')->assertOk();
        $path = $response->baseResponse->getFile()->getPathname();
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($path));
        $this->assertSame(Storage::disk('local')->get($doc->file_path), $zip->getFromName($doc->file_path));
        $snapshot = storage_path('framework/testing/restore-test.sqlite');
        file_put_contents($snapshot, $zip->getFromName('database.sqlite'));
        $restored = new \PDO('sqlite:'.$snapshot);
        $this->assertSame('ok', $restored->query('PRAGMA integrity_check')->fetchColumn());
        $this->assertSame('Referto di controllo', $restored->query('SELECT title FROM documents')->fetchColumn());
        $restored = null;
        $zip->close();
        unlink($snapshot);
        unlink($path);
    }

    public function test_access_is_restricted_to_loopback_and_known_hostnames(): void
    {
        $this->withServerVariables(['REMOTE_ADDR' => '192.168.1.50'])->getJson('/api/archive')->assertForbidden();
        $this->withServerVariables(['REMOTE_ADDR' => '127.0.0.1'])->getJson('http://untrusted.example/api/archive')->assertForbidden();
    }

    public function test_health_metadata_is_saved_on_the_document_and_images_are_served_inline(): void
    {
        Storage::fake('local');
        $image = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=');
        $id = $this->post('/api/documents', [
            'title' => 'Prescrizione', 'category' => 'Salute', 'date' => '2026-09-09',
            'health_type' => 'Prescrizione', 'provider' => 'Ambulatorio',
            'file' => UploadedFile::fake()->createWithContent('prescrizione.png', $image),
        ], ['Accept' => 'application/json'])->assertCreated()->json('id');
        $this->assertDatabaseCount('documents', 1);
        $this->assertDatabaseCount('health_records', 0);
        $this->assertDatabaseHas('documents', ['id' => $id, 'health_type' => 'Prescrizione', 'provider' => 'Ambulatorio']);
        $response = $this->get('/documents/'.$id.'/preview')->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->assertStringStartsWith('inline;', $response->headers->get('Content-Disposition'));
        $this->assertSame($image, $response->streamedContent());
        $this->get('/documents/999999/preview')->assertNotFound();
        $pdf = $this->document();
        $this->get('/documents/'.$pdf.'/preview')->assertOk()->assertHeader('Content-Type', 'application/pdf')->assertHeader('X-Frame-Options', 'SAMEORIGIN');
        $this->withServerVariables(['REMOTE_ADDR' => '192.168.1.50'])->get('/documents/'.$id.'/preview')->assertForbidden();
    }
}
