import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { exportBackup, restoreBackup } from './backup';
import { BookendDB, type ImportBatch, type ReadingEvent } from './db';
import { previewDuplicateCleanup } from './duplicateCleanup';
import { addPaperBook, undoBatch } from './importService';
import { libbyLoans } from './loans';
import { loadReadsData, readingRecords } from './reads';
import { saveReadingReview } from './readReview';

let db: BookendDB;
beforeEach(() => { db = new BookendDB(`cleanup-${crypto.randomUUID()}`); });
afterEach(async () => { vi.restoreAllMocks(); await db.delete(); });

function batch(id: string, day: number, source: ImportBatch['source'] = 'libby', eventCount = 1): ImportBatch {
  return { id, source, importedAt: new Date(Date.UTC(2025, 0, day)).toISOString(), fileName: 'test', eventCount };
}
function event(id: string, batchId: string, date: string, type: ReadingEvent['type'] = 'borrowed'): ReadingEvent {
  return { id, batchId, rawTitle: 'Garden', rawAuthor: 'Ada Rowan', source: 'libby', type,
    timestamp: `${date}T10:00:00.000Z`, sourceItemId: 'book' };
}
const records = async () => readingRecords(await loadReadsData(db));

it('previews without writes, retains the first import and a reread, and restores the exact backup', async () => {
  const first = event('z', 'z', '2024-01-01');
  const duplicate = { ...event('a', 'a', '2024-01-01'), timestamp: '2024-01-01T20:00:00.000Z' };
  const later = event('later', 'a', '2024-03-01');
  await db.importBatches.bulkAdd([batch('a', 2, 'libby', 3), batch('z', 1)]);
  await db.events.bulkAdd([duplicate, later, first, event('return', 'a', '2024-01-09', 'returned')]);
  const backup = await exportBackup(db);
  const preview = await previewDuplicateCleanup(db);
  expect(preview).toMatchObject({ events: 1, libraryItems: 0, batches: 1, protectedCount: 0 });
  expect((await exportBackup(db)).tables).toEqual(backup.tables);
  await preview.apply();
  expect(await db.events.get('z')).toEqual(first);
  expect(await db.events.get('a')).toBeUndefined();
  expect(await db.importBatches.get('a')).toMatchObject({ eventCount: 2, duplicatesRemoved: 1 });
  expect(libbyLoans(await db.events.toArray()).map((loan) => loan.eventIds)).toEqual([['z', 'return'], ['later']]);
  const again = await previewDuplicateCleanup(db);
  expect(again.batches).toBe(0);
  await again.apply();
  expect(await db.importBatches.get('a')).toMatchObject({ eventCount: 2, duplicatesRemoved: 1 });
  await undoBatch(db, 'a');
  expect(await db.events.toArray()).toEqual([first]);
  await restoreBackup(db, JSON.stringify(backup));
  expect((await exportBackup(db)).tables).toEqual(backup.tables);
});

it('keeps an earlier manual read over a matching loan and preserves the later loan on a different day', async () => {
  const manual = await addPaperBook(db, { title: 'Garden', authors: ['Ada Rowan'], startedAt: '2024-01-01', finishedAt: '2024-01-10' });
  await db.importBatches.update(manual.batch.id, { importedAt: '2024-01-10T00:00:00Z' });
  await db.importBatches.add(batch('loans', 2, 'libby', 3));
  await db.events.bulkAdd([event('borrow', 'loans', '2024-01-01'), event('return', 'loans', '2024-01-11', 'returned'), event('later', 'loans', '2024-02-01')]);
  const preview = await previewDuplicateCleanup(db);
  expect(preview.events).toBe(2);
  await preview.apply();
  expect((await records()).map((record) => record.startedAt ?? record.loan?.borrowedAt)).toEqual(['2024-02-01T10:00:00.000Z', expect.stringMatching(/^2024-01-01/)]);
  expect(await db.editions.get(manual.edition.id)).toEqual(manual.edition);
});

it('removes duplicate manual entries without making them appear as undated books', async () => {
  const first = await addPaperBook(db, { title: 'Garden', authors: ['Ada Rowan'], startedAt: '2024-01-01', finishedAt: '2024-01-07' });
  await db.importBatches.update(first.batch.id, { importedAt: '2024-01-10T00:00:00Z' });
  const original = await db.events.toArray();
  await db.works.add({ ...first.work, id: 'second' });
  await db.editions.add({ ...first.edition, id: 'second', workId: 'second' });
  await db.importBatches.add({ ...batch('later', 2, 'paper', 2), editionId: 'second' });
  await db.events.bulkAdd(original.map((row) => ({ ...row, id: row.id + '-second', batchId: 'later', editionId: 'second' })));
  const preview = await previewDuplicateCleanup(db);
  expect(preview.events).toBe(2);
  await preview.apply();
  expect(await db.events.toArray()).toEqual(original);
  expect(await records()).toMatchObject([{ work: first.work, status: 'finished' }]);
  expect((await previewDuplicateCleanup(db)).batches).toBe(0);
});

it('hides a duplicate undated manual entry while preserving its batch and catalogue', async () => {
  const first = await addPaperBook(db, { title: 'Garden', authors: ['Ada Rowan'] });
  await db.importBatches.update(first.batch.id, { importedAt: '2024-01-10T00:00:00Z' });
  await db.works.add({ ...first.work, id: 'second' });
  await db.editions.add({ ...first.edition, id: 'second', workId: 'second' });
  await db.importBatches.add({ ...batch('later', 2, 'paper', 0), editionId: 'second' });
  const preview = await previewDuplicateCleanup(db);
  expect(preview.undated).toBe(1);
  await preview.apply();
  expect(await records()).toMatchObject([{ work: first.work }]);
  expect(await db.importBatches.get('later')).toMatchObject({ duplicatesRemoved: 1 });
  expect(await db.works.count()).toBe(2);
  expect((await previewDuplicateCleanup(db)).batches).toBe(0);
});

it('preserves reviewed evidence and skips ties in import order', async () => {
  await db.importBatches.bulkAdd([batch('first', 1), batch('second', 2), batch('a', 3), batch('b', 3)]);
  await db.events.bulkAdd([event('first', 'first', '2024-01-01'), event('second', 'second', '2024-01-01'),
    event('a', 'a', '2024-02-01'), event('b', 'b', '2024-02-01')]);
  await saveReadingReview(db, 'libby:second', 'finished', '2024-01-10', '2024-01-01');
  const initial = await exportBackup(db);
  const preview = await previewDuplicateCleanup(db);
  expect(preview).toMatchObject({ protectedCount: 2, batches: 0 });
  await preview.apply();
  expect((await exportBackup(db)).tables).toEqual(initial.tables);
});

it('keeps a shared Audible review while removing a later snapshot and cross-source duplicates', async () => {
  const original = { id: 'z', batchId: 'z', source: 'audible' as const, asin: 'A1', title: 'Garden', authors: ['Ada Rowan'], narrators: [], genres: [], durationMinutes: 90 };
  await db.importBatches.bulkAdd([{ ...batch('z', 1, 'audible', 0), itemCount: 1 },
    { ...batch('a', 2, 'audible', 0), itemCount: 1 }, batch('loan', 3)]);
  await db.libraryItems.bulkAdd([original, { ...original, id: 'a', batchId: 'a', durationMinutes: 120 }]);
  await db.events.add(event('loan', 'loan', '2024-01-01'));
  await saveReadingReview(db, 'audible:A1', 'finished', '2024-01-10', '2024-01-01');
  const reviews = await db.reads.toArray();
  const preview = await previewDuplicateCleanup(db);
  expect(preview).toMatchObject({ events: 1, libraryItems: 1, batches: 2 });
  await preview.apply();
  expect(await db.libraryItems.toArray()).toEqual([original]);
  expect(await db.reads.toArray()).toEqual(reviews);
  expect(await db.importBatches.get('a')).toMatchObject({ itemCount: 0, duplicatesRemoved: 1 });
  expect(await records()).toMatchObject([{ id: 'audible:A1', status: 'finished' }]);
});

it('keeps within-file Spotify replays and new plays but removes overlaps', async () => {
  const play = { ...event('p1', 'first', '2024-01-01', 'listened'), source: 'spotify' as const, value: 10 };
  await db.importBatches.bulkAdd([batch('first', 1, 'spotify', 2), batch('second', 2, 'spotify', 2)]);
  await db.events.bulkAdd([play, { ...play, id: 'p2' }, { ...play, id: 'p3', batchId: 'second' },
    { ...play, id: 'p4', batchId: 'second', timestamp: '2024-01-02T10:00:00.000Z' }]);
  const preview = await previewDuplicateCleanup(db);
  expect(preview.events).toBe(1);
  await preview.apply();
  expect(await db.events.orderBy('id').primaryKeys()).toEqual(['p1', 'p2', 'p4']);
  expect(await records()).toMatchObject([{ minutesListened: 30 }]);
});

it('preserves older event types and records with missing import provenance', async () => {
  const progress = event('progress', 'second', '2024-01-05', 'progress');
  const orphan = event('orphan', 'unknown', '2024-01-01');
  await db.importBatches.bulkAdd([batch('first', 1), batch('second', 2, 'libby', 2)]);
  await db.events.bulkAdd([event('first', 'first', '2024-01-01'), event('second', 'second', '2024-01-01'), progress, orphan]);
  const preview = await previewDuplicateCleanup(db);
  expect(preview.events).toBe(1);
  await preview.apply();
  expect(await db.events.get('progress')).toEqual(progress);
  expect(await db.events.get('orphan')).toEqual(orphan);
  expect(await db.importBatches.get('second')).toMatchObject({ eventCount: 1 });
});

it('rejects stale previews and rolls back all changes if a write fails', async () => {
  await db.importBatches.bulkAdd([batch('first', 1), batch('second', 2)]);
  await db.events.bulkAdd([event('first', 'first', '2024-01-01'), event('second', 'second', '2024-01-01')]);
  const stale = await previewDuplicateCleanup(db);
  await db.works.add({ id: 'new', title: 'New book', authors: [], genres: [] });
  await expect(stale.apply()).rejects.toThrow(/changed since the preview/);
  const initial = await exportBackup(db);
  const preview = await previewDuplicateCleanup(db);
  vi.spyOn(db.importBatches, 'bulkPut').mockRejectedValueOnce(new Error('Storage unavailable'));
  await expect(preview.apply()).rejects.toThrow(/Storage unavailable/);
  expect((await exportBackup(db)).tables).toEqual(initial.tables);
});
