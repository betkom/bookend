import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { audibleImporter } from '../../importers/audible';
import { audibleBooks, audibleEvidenceLabel, confirmAudibleBook, prepareAudibleBooks } from './audible';
import { BookendDB, type LibraryItem } from './db';
import { addPaperBook, findDuplicateBatch, importFile, undoBatch } from './importService';
import { exportBackup, restoreBackup } from './backup';
import { loadReadsData, readingRecords } from './reads';
import { saveReadingReview } from './readReview';
import { buildRecap, entryMinutes, entryRuntime, loadRecapData, recapEntries } from './recap/data';
import { chooseBookMetadata } from './recap/metadata';

const databases: BookendDB[] = [];
const make = () => { const db = new BookendDB(`audible-test-${crypto.randomUUID()}`); databases.push(db); return db; };
afterEach(async () => { vi.restoreAllMocks(); vi.useRealTimers(); for (const db of databases.splice(0)) { db.close(); await db.delete(); } });
const fixture = readFileSync(new URL('../../fixtures/audible/synthetic-library.json', import.meta.url), 'utf8');
const file = (finished: boolean, fields: Record<string, unknown> = {}) => JSON.stringify([{ asin: 'B1', title: 'A Clock Garden', authors: 'Ada Rowan',
  is_finished: finished, percent_complete: finished ? 100 : 0, runtime_length_min: 90, date_added: '2020-01-01', genres: 'Fantasy', ...fields }]);
const records = async (db: BookendDB) => readingRecords(await loadReadsData(db));
const entries = async (db: BookendDB) => recapEntries(await loadRecapData(db));

describe('Audible library lifecycle', () => {
  it('makes library books visible immediately without creating dated reads or measured listening', async () => {
    const db = make();
    const { batch } = await importFile(db, audibleImporter, fixture, 'library.json');
    expect(batch).toMatchObject({ source: 'audible', itemCount: 6, eventCount: 0 });
    expect(await db.events.count()).toBe(0);
    expect(await db.reads.count()).toBe(0);
    expect(await db.works.count()).toBe(6);
    expect(await db.editions.count()).toBe(6);
    const items = await records(db);
    expect(Object.fromEntries(items.map((item) => [item.audible?.asin, item.status]))).toEqual({
      B000TEST01: 'needs-review', B000TEST02: 'in-progress', B000TEST03: 'not-started',
      B000TEST04: 'needs-review', B000TEST05: 'needs-review', B000TEST06: 'needs-review',
    });
    expect(items.every((item) => !item.activityAt && item.minutesListened === undefined)).toBe(true);
    expect(items.find((item) => item.id === 'audible:B000TEST01')?.coverUrls).toEqual(['https://m.media-amazon.com/images/I/synthetic-clock.jpg']);
    expect(await entries(db)).toHaveLength(0);
    expect(await findDuplicateBatch(db, fixture)).toMatchObject({ id: batch.id });
  });

  it('keeps a single title across snapshots, shares Reads reviews with Recap, and undoes imports', async () => {
    const db = make();
    const manual = await addPaperBook(db, { title: 'An unrelated book', authors: [], finishedAt: '2026-06-01' });
    const first = await importFile(db, audibleImporter, file(false), 'first.json');
    const second = await importFile(db, audibleImporter, file(true, { runtime_length_min: 120 }), 'second.json');
    expect((await records(db)).filter((record) => record.id === 'audible:B1')).toHaveLength(1);
    expect(second.batch.itemCount).toBe(0);
    expect(await db.libraryItems.count()).toBe(1);
    expect((await records(db)).find((record) => record.id === 'audible:B1')?.status).toBe('not-started');
    await saveReadingReview(db, 'audible:B1', 'finished', '2026-06-10', '');
    const entry = (await entries(db)).find((entry) => entry.id === 'audible:B1')!;
    expect(entry).toMatchObject({ finishedAt: '2026-06-10T12:00:00.000Z', sources: ['audible'], genres: ['Fantasy'] });
    expect(entryMinutes(entry)).toBeUndefined();
    expect(entryRuntime(entry)).toBe(90);
    expect(buildRecap([entry], { year: 2026 }).total).toBe(1);
    expect(buildRecap([entry], { year: 2020 }).total).toBe(0);
    await undoBatch(db, second.batch.id);
    expect(await db.reads.get('audible:B1')).toBeTruthy();
    expect(entryRuntime((await entries(db)).find((entry) => entry.id === 'audible:B1')!)).toBe(90);
    expect((await records(db)).find((item) => item.id === 'audible:B1')?.audible?.isFinished).toBe(false);
    await undoBatch(db, first.batch.id);
    expect(await db.reads.get('audible:B1')).toBeUndefined();
    expect((await records(db)).map((record) => record.work.id)).toEqual([manual.work.id]);
  });

  it('uses timestamps rather than UUID or array order to select the earliest snapshot', () => {
    const item = { source: 'audible', asin: 'B1', title: 'Book', authors: [], narrators: [], genres: [] } as const;
    const newer = { ...item, id: 'a', batchId: 'a-new', percentComplete: 50 } as unknown as LibraryItem;
    const older = { ...item, id: 'z', batchId: 'z-old', percentComplete: 0 } as unknown as LibraryItem;
    const batches = [{ id: 'a-new', importedAt: '2026-02-01T00:00:00.000Z' }, { id: 'z-old', importedAt: '2026-01-01T00:00:00.000Z' }];
    expect(audibleBooks([newer, older], batches)).toEqual([older]);
  });

  it('stores only one copy when imports race within the same millisecond', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const db = make();
    const results = await Promise.all([
      importFile(db, audibleImporter, file(false), 'first.json'),
      importFile(db, audibleImporter, file(true), 'second.json'),
    ]);
    expect(results.map(({ batch }) => batch.itemCount).sort()).toEqual([0, 1]);
    expect(await db.importBatches.count()).toBe(1);
    const saved = (await records(db))[0].audible!;
    expect(saved.batchId).toBe(results.find(({ batch }) => batch.itemCount === 1)?.batch.id);
    expect(saved.isFinished).toBe(saved.batchId === results[1].batch.id);
  });

  it('preserves original metadata, reviewed matches and manual runtime, and omits unsafe covers', async () => {
    const db = make();
    await importFile(db, audibleImporter, file(false, { cover_url: 'https://example.com/untrusted.jpg' }), 'first.json');
    expect((await records(db))[0].coverUrls).toEqual([]);
    const next = await importFile(db, audibleImporter, file(false, { title: 'Revised title', authors: 'New Author', narrators: 'New Narrator', runtime_length_min: 100 }), 'next.json');
    expect(await db.works.get('audible:B1')).toMatchObject({ title: 'A Clock Garden', authors: ['Ada Rowan'] });
    await chooseBookMetadata(db, 'audible:B1:audio', { title: 'Matched title', authors: ['Ada Rowan'], openLibraryWorkId: 'OL1W', coverUrl: 'https://covers.openlibrary.org/b/id/42-M.jpg' });
    await db.editions.update('audible:B1:audio', { durationMinutes: 150, durationSource: 'manual' });
    await importFile(db, audibleImporter, file(true, { cover_url: 'https://m.media-amazon.com/images/I/new.jpg' }), 'latest.json');
    expect(await db.works.get('audible:B1')).toMatchObject({ title: 'A Clock Garden', authors: ['Ada Rowan'], openLibraryWorkId: 'OL1W', coverUrl: 'https://covers.openlibrary.org/b/id/42-M.jpg' });
    expect(await db.editions.get('audible:B1:audio')).toMatchObject({ durationMinutes: 150, durationSource: 'manual' });
    await undoBatch(db, next.batch.id);
    expect(await db.editions.get('audible:B1:audio')).toMatchObject({ durationMinutes: 150, durationSource: 'manual' });
  });

  it('keeps an unknown original runtime and suppresses missing covers', async () => {
    const db = make();
    const cover = 'https://m.media-amazon.com/images/I/synthetic.jpg';
    await importFile(db, audibleImporter, file(false, { runtime_length_min: null, cover_url: cover }), 'first.json');
    const second = await importFile(db, audibleImporter, file(false, { cover_url: cover }), 'second.json');
    expect(second.batch.itemCount).toBe(0);
    expect((await db.editions.get('audible:B1:audio'))?.durationMinutes).toBeUndefined();
    await db.works.update('audible:B1', { missingCoverUrls: [cover], coverUrl: undefined });
    await prepareAudibleBooks(db);
    expect((await records(db))[0].coverUrls).toEqual([]);
    await undoBatch(db, second.batch.id);
    expect((await db.editions.get('audible:B1:audio'))?.durationMinutes).toBeUndefined();
  });

  it('supports progress, abandonment, exclusion and resetting review without losing original evidence', async () => {
    const db = make();
    await importFile(db, audibleImporter, file(true), 'library.json');
    await saveReadingReview(db, 'audible:B1', 'finished', '', '2026-04-01');
    expect((await records(db))[0]).toMatchObject({ status: 'in-progress', startedAt: '2026-04-01T12:00:00.000Z', endedAt: undefined });
    expect(buildRecap(await entries(db), { year: 2026 }).total).toBe(0);
    await confirmAudibleBook(db, 'B1', 'abandoned', '2026-04-02', '2026-04-01');
    expect(buildRecap(await entries(db), { year: 2026 }).abandoned).toBe(1);
    await saveReadingReview(db, 'audible:B1', 'not-read', '', '');
    expect(await records(db)).toEqual([]);
    await db.reads.delete('audible:B1');
    expect((await records(db))[0].status).toBe('needs-review');
    expect(await db.libraryItems.count()).toBe(1);
  });

  it('round-trips snapshots, metadata and reviews through backup, while accepting version 1 backups', async () => {
    const db = make(), restored = make();
    const { batch } = await importFile(db, audibleImporter, fixture, 'library.json');
    await confirmAudibleBook(db, 'B000TEST01', 'finished', '2026-06-01', '');
    const backup = await exportBackup(db);
    await restoreBackup(restored, JSON.stringify(backup));
    expect(await records(restored)).toEqual(await records(db));
    expect(await entries(restored)).toEqual(await entries(db));
    await undoBatch(restored, batch.id);
    expect(await records(restored)).toEqual([]);
    const legacy = JSON.parse(JSON.stringify(backup));
    legacy.version = 1; delete legacy.tables.libraryItems;
    legacy.tables.reads = []; legacy.tables.works = []; legacy.tables.editions = []; legacy.tables.importBatches = [];
    await restoreBackup(db, JSON.stringify(legacy));
    expect(await db.libraryItems.count()).toBe(0);
  });

  it('migrates existing databases without losing existing books', async () => {
    const db = make();
    const old = new Dexie(db.name);
    old.version(1).stores({ works: 'id, openLibraryWorkId, title', editions: 'id, workId, isbn, asin, format',
      events: 'id, batchId, source, type, timestamp, editionId, isbn, [source+sourceItemId]', reads: 'id, workId, status, finishedAt', importBatches: 'id, source, importedAt, contentHash' });
    await old.table('works').add({ id: 'existing', title: 'Existing book', authors: [], genres: [] });
    old.close();
    await importFile(db, audibleImporter, file(false), 'library.json');
    expect(await db.works.get('existing')).toBeTruthy();
    expect(await db.libraryItems.count()).toBe(1);
  });

  it('rolls back the whole import if metadata preparation fails', async () => {
    const db = make();
    vi.spyOn(db.works, 'put').mockRejectedValueOnce(new Error('Storage unavailable'));
    await expect(importFile(db, audibleImporter, file(false), 'library.json')).rejects.toThrow(/Storage unavailable/);
    expect(await db.importBatches.count()).toBe(0);
    expect(await db.libraryItems.count()).toBe(0);
  });

  it('rejects invalid dates and stale reviews after the last import is removed', async () => {
    const db = make();
    const { batch } = await importFile(db, audibleImporter, file(false), 'library.json');
    await expect(confirmAudibleBook(db, 'B1', 'finished', '', '')).rejects.toThrow(/finish date/);
    await expect(confirmAudibleBook(db, 'B1', 'finished', '2026-04-01', '2026-04-02')).rejects.toThrow(/on or before/);
    await undoBatch(db, batch.id);
    await expect(confirmAudibleBook(db, 'B1', 'finished', '2026-04-01', '')).rejects.toThrow(/removed/);
    await expect(saveReadingReview(db, 'audible:B1', 'finished', '2026-04-01', '')).rejects.toThrow(/removed/);
  });

  it('reports finished flags and progress independently', async () => {
    const db = make();
    await importFile(db, audibleImporter, file(true, { percent_complete: 0 }), 'library.json');
    expect(audibleEvidenceLabel((await records(db))[0].audible!)).toBe('Marked finished by Audible · 0% reported');
  });
});
