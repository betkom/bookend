import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { undoBatch } from '../importService';
import { exportBackup, restoreBackup } from '../backup';
import { previewDuplicateCleanup } from '../duplicateCleanup';

export function DataView() {
  const batches = useLiveQuery(() => db.importBatches.orderBy('importedAt').reverse().toArray(), []);
  const counts = useLiveQuery(
    async () => ({ events: await db.events.count(), works: await db.works.count(), editions: await db.editions.count() }),
    [],
  );
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewDuplicateCleanup>>>();
  const [cleanupMessage, setCleanupMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function checkDuplicates() {
    setBusy(true);
    setPreview(undefined);
    setCleanupMessage('');
    try {
      setPreview(await previewDuplicateCleanup(db));
    } catch (e) {
      setCleanupMessage(e instanceof Error ? e.message : 'Could not check for duplicates.');
    } finally {
      setBusy(false);
    }
  }

  async function removeDuplicates() {
    if (!preview?.batches) return;
    if (!confirm('Remove the duplicates shown in this preview from Bookend in this browser? Restore a backup to reverse this change.')) return;
    setBusy(true);
    setPreview(undefined);
    try {
      await preview.apply();
      setCleanupMessage('Duplicates removed. Your import history is available below.');
    } catch (e) {
      setCleanupMessage(e instanceof Error ? e.message : 'Could not remove duplicates.');
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    const backup = await exportBackup(db);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bookend-backup-${backup.exportedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function restore(file: File | undefined) {
    if (!file) return;
    if (!confirm('Restoring replaces everything currently in Bookend on this device. Continue?')) return;
    try {
      await restoreBackup(db, await file.text());
      setMessage('Backup restored.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Restore failed.');
    }
  }

  async function undo(id: string, name: string) {
    if (!confirm(`Remove "${name}" and all data it added?`)) return;
    await undoBatch(db, id);
  }

  return (
    <section>
      <h2>Your data</h2>
      {counts && (
        <p className="muted">
          {counts.works} books · {counts.events} activities, saved on this device.
        </p>
      )}

      <div className="card">
        <h3>Backup</h3>
        <p className="small">
          Browsers can clear local data. Download a backup now and then, and keep it somewhere safe.
        </p>
        <div className="row">
          <button className="primary" onClick={download}>
            Download backup
          </button>
          <label className="button">
            Restore from file
            <input aria-label="Restore backup" type="file" accept=".json" onChange={(e) => restore(e.target.files?.[0])} />
          </label>
        </div>
        {message && <p className="small">{message}</p>}
      </div>

      <div className="card">
        <h3>Duplicate imports</h3>
        <p className="small">Check this browser for duplicate entries. Bookend keeps the earliest import and separate dated rereads.</p>
        <button disabled={busy} onClick={checkDuplicates}>Check for duplicates</button>
        {preview && (
          <div className="notice warn" role="status">
            {preview.batches ? (
              <>
                <p>Ready to remove {preview.events} events, {preview.libraryItems} library books and {preview.undated} undated entries across {preview.batches} imports.</p>
                <p className="small">Download a backup before continuing. Restore it from the Backup section to reverse this cleanup.</p>
                <div className="row">
                  <button onClick={download}>Download backup</button>
                  <button className="danger" disabled={busy} onClick={removeDuplicates}>Remove duplicates</button>
                  <button onClick={() => setPreview(undefined)}>Cancel</button>
                </div>
              </>
            ) : <p>No duplicates ready to remove.</p>}
            {preview.protectedCount > 0 && <p className="small">Kept {preview.protectedCount} possible duplicates because of saved reviews or uncertain import order.</p>}
          </div>
        )}
        {cleanupMessage && <p role="status" className="small">{cleanupMessage}</p>}
      </div>

      <div className="card">
        <h3>Imports</h3>
        {!batches?.length && <p className="muted small">No imports yet.</p>}
        <ul className="batches">
          {batches?.map((b) => (
            <li key={b.id}>
              <span>
                <strong>{b.fileName}</strong>
                <span className="muted small">
                  {' '}
                  · {new Date(b.importedAt).toLocaleString()} · {b.itemCount !== undefined ? `${b.itemCount} library books` : `${b.eventCount} events`}
                  {b.duplicatesRemoved ? ` · ${b.duplicatesRemoved} duplicates removed` : ''}
                </span>
              </span>
              <button className="link danger" onClick={() => undo(b.id, b.fileName)}>
                Undo
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

