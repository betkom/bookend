import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BookendDB } from './db';
import { addPaperBook, addPaperDate, findDuplicateBatch, importFile, undoBatch } from './importService';
import { exportBackup, restoreBackup } from './backup';
import { libbyImporter } from '@importers/libby';
import { spotifyImporter } from '@importers/spotify';
import { audibleImporter } from '@importers/audible';
import { libbyLoans } from './loans';
import { loadReadsData, readingRecords } from './reads';
import { saveReadingReview } from './readReview';

const csv = readFileSync(fileURLToPath(new URL('../../fixtures/libby/synthetic-timeline.csv', import.meta.url)), 'utf8');

let db: BookendDB;
beforeEach(() => {
  db = new BookendDB(`test-${Math.random()}`);
});
afterEach(async () => {
  await db.delete();
});

describe('importFile / undoBatch', () => {
  it('keeps the first Libby loan and its review across retries and changed exports', async () => {
    const { batch } = await importFile(db, libbyImporter, csv, 'first.csv');
    const original = await db.events.toArray();
    const open = readingRecords(await loadReadsData(db)).find((record) => record.loan)!;
    await saveReadingReview(db, open.id, 'finished', '2024-02-12', '2024-02-01');
    const review = await db.reads.toArray();
    const changed = csv.replace('February 01, 2024 10:00', 'February 01, 2024 14:00')
      .replace('January 29, 2024 10:00', 'January 30, 2024 10:00').replace('Example House', 'Other House');
    for (const text of [csv, changed]) {
      const retry = await importFile(db, libbyImporter, text, 'retry.csv');
      expect(retry.batch.eventCount).toBe(0);
      expect(retry.warnings.join(' ')).toContain('duplicate');
    }
    expect(await db.events.toArray()).toEqual(original);
    expect(await db.reads.toArray()).toEqual(review);
    expect(await db.importBatches.toArray()).toEqual([batch]);
  });

  it('groups Libby events by borrow day and keeps rereads within and across files', async () => {
    const [header, ...rows] = csv.trim().split('\n');
    const borrow = rows.at(-1)!;
    const returned = borrow.replace('Borrowed', 'Returned').replace('February 01', 'February 10');
    const timeline = [header, borrow, borrow.replace('10:00', '11:00'), returned, returned,
      borrow.replace('February 01', 'March 01')].join('\n');
    const first = await importFile(db, libbyImporter, timeline, 'timeline.csv');
    expect(first.batch.eventCount).toBe(3);
    const later = await importFile(db, libbyImporter, [header, borrow.replace('February 01', 'April 01')].join('\n'), 'later.csv');
    expect(later.batch.eventCount).toBe(1);
    const loans = libbyLoans(await db.events.toArray());
    expect(loans.map((loan) => loan.borrowedAt?.slice(0, 10))).toEqual(['2024-02-01', '2024-03-01', '2024-04-01']);
    expect(loans[0].returnedAt).toBe('2024-02-10T10:00:00.000Z');
  });

  it('adds a later return to an existing open loan without repeating the borrow', async () => {
    const [header, ...rows] = csv.trim().split('\n');
    const borrow = rows.at(-1)!;
    await importFile(db, libbyImporter, [header, borrow].join('\n'), 'first.csv');
    const returned = borrow.replace('Borrowed', 'Returned').replace('February 01', 'February 10');
    const { batch } = await importFile(db, libbyImporter, [header, borrow, returned].join('\n'), 'next.csv');
    expect(batch.eventCount).toBe(1);
    expect(libbyLoans(await db.events.toArray())).toMatchObject([{ status: 'finished' }]);
  });

  it('matches a manual start to a Libby borrow in UTC and retains different dates and authors', async () => {
    const first = await addPaperBook(db, { title: 'No ISBN Book', authors: ['Some Author'], startedAt: '2024-01-31T20:00:00-05:00', pages: 123 });
    const [header, ...rows] = csv.trim().split('\n');
    const borrow = rows.at(-1)!;
    const timeline = [header, borrow, borrow.replace('February 01', 'March 01'), borrow.replace('Some Author', 'Another Author')].join('\n');
    const { batch } = await importFile(db, libbyImporter, timeline, 'mixed.csv');
    expect(batch.eventCount).toBe(2);
    expect(await db.editions.get(first.edition.id)).toEqual(first.edition);
    expect(readingRecords(await loadReadsData(db))).toHaveLength(3);
    await undoBatch(db, batch.id);
    expect(readingRecords(await loadReadsData(db))).toMatchObject([{ work: first.work, startedAt: '2024-02-01T01:00:00.000Z' }]);
  });

  it('skips a manual duplicate of a borrowed book but accepts a later reread', async () => {
    await importFile(db, libbyImporter, csv, 'timeline.csv');
    const input = { title: 'No ISBN Book', authors: ['Some Author'], startedAt: '2024-02-01' };
    await expect(addPaperBook(db, input)).rejects.toThrow(/already in your library/);
    expect(await db.works.count()).toBe(0);
    await addPaperBook(db, { ...input, startedAt: '2025-02-01' });
    expect(await db.works.count()).toBe(1);
  });

  it('keeps the original across undated Audible and dated Libby imports in either order', async () => {
    const book = JSON.stringify([{ asin: 'A1', title: 'No ISBN Book', authors: 'Some Author' }]);
    const first = await importFile(db, audibleImporter, book, 'library.json');
    const second = await importFile(db, libbyImporter, csv, 'timeline.csv');
    expect(second.batch.eventCount).toBe(5);
    await undoBatch(db, first.batch.id);
    expect((await importFile(db, libbyImporter, csv, 'timeline.csv')).batch.eventCount).toBe(1);
    expect((await importFile(db, audibleImporter, book, 'library.json')).batch.itemCount).toBe(0);
    expect(await db.libraryItems.count()).toBe(0);
  });

  it('uses the reviewed Audible start to distinguish a later Libby reread', async () => {
    const book = JSON.stringify([{ asin: 'A1', title: 'No ISBN Book', authors: 'Some Author' }]);
    await importFile(db, audibleImporter, book, 'library.json');
    await saveReadingReview(db, 'audible:A1', 'finished', '2024-02-10', '2024-02-01');
    const [header, ...rows] = csv.trim().split('\n');
    const borrow = rows.at(-1)!;
    const { batch } = await importFile(db, libbyImporter, [header, borrow, borrow.replace('February 01', 'March 01')].join('\n'), 'timeline.csv');
    expect(batch.eventCount).toBe(1);
    expect((await db.events.toArray())[0].timestamp).toBe('2024-03-01T10:00:00.000Z');
    expect(readingRecords(await loadReadsData(db))).toHaveLength(2);
  });

  it('matches Spotify listening to a Libby borrow on the same day even without an author', async () => {
    await importFile(db, libbyImporter, csv, 'timeline.csv');
    const play = { ts: '2024-02-01T12:00:00Z', ms_played: 60000, audiobook_title: 'No ISBN Book', audiobook_uri: 'spotify:show:1' };
    const { batch } = await importFile(db, spotifyImporter, JSON.stringify([play, { ...play, ts: '2024-03-01T12:00:00Z', audiobook_uri: 'spotify:show:2' }]), 'history.json');
    expect(batch.eventCount).toBe(1);
    expect((await db.events.where('source').equals('spotify').first())?.sourceItemId).toBe('spotify:show:2');
  });

  it('skips Spotify overlaps across exports while retaining new plays and same-file replays', async () => {
    const play = { ts: '2026-03-01T10:00:00Z', ms_played: 60000, audiobook_title: 'A book', audiobook_uri: 'spotify:show:1' };
    await importFile(db, spotifyImporter, JSON.stringify([play, play]), 'first.json');
    const later = { ...play, ts: '2026-03-02T10:00:00Z' };
    const { batch } = await importFile(db, spotifyImporter, JSON.stringify([play, later]), 'overlap.json');
    expect(batch.eventCount).toBe(1);
    expect(await db.events.count()).toBe(3);
    expect(readingRecords(await loadReadsData(db))).toMatchObject([{ minutesListened: 3 }]);
  });

  it('stores Spotify sessions as an undoable batch without confirming books or keeping private playback context', async () => {
    const text = readFileSync(fileURLToPath(new URL('../../fixtures/spotify/synthetic-extended-streaming.json', import.meta.url)), 'utf8');
    await addPaperBook(db, { title: 'A paper book', authors: [], finishedAt: '2026-03-01' });
    const { batch } = await importFile(db, spotifyImporter, text, 'spotify.json');
    const events = await db.events.where('batchId').equals(batch.id).toArray();
    expect(batch).toMatchObject({ source: 'spotify', eventCount: 4 });
    expect(events.every((event) => event.type === 'listened' && event.editionId === null)).toBe(true);
    expect(events.reduce((sum, event) => sum + event.value!, 0)).toBe(56);
    expect(JSON.stringify(events)).not.toContain('ip_addr');
    expect(await db.reads.count()).toBe(0);
    expect(await findDuplicateBatch(db, text)).toMatchObject({ id: batch.id });
    await undoBatch(db, batch.id);
    expect(await db.events.count()).toBe(1); // The unrelated paper entry survives.
    expect(await db.importBatches.count()).toBe(1);
  });

  it('stores events under one batch and undoes cleanly', async () => {
    const { batch } = await importFile(db, libbyImporter, csv, 'timeline.csv');
    expect(batch.eventCount).toBe(6);
    expect(await db.events.where('batchId').equals(batch.id).count()).toBe(6);
    expect(await findDuplicateBatch(db, csv)).toMatchObject({ id: batch.id });

    await undoBatch(db, batch.id);
    expect(await db.events.count()).toBe(0);
    expect(await db.importBatches.count()).toBe(0);
  });
});

describe('addPaperBook', () => {
  it('preserves the original edition and dates on a same-day duplicate', async () => {
    const input = { title: 'A book', authors: ['A writer'], startedAt: '2026-01-01', pages: 123 };
    const first = await addPaperBook(db, input);
    await expect(addPaperBook(db, { ...input, pages: 999, finishedAt: '2026-02-01' })).rejects.toThrow(/already in your library/);
    expect(await db.editions.toArray()).toEqual([first.edition]);
    expect(await db.events.count()).toBe(1);
    expect(await db.importBatches.count()).toBe(1);
    await expect(addPaperDate(db, first.edition.id, 'started', '2026-01-01')).rejects.toThrow(/already recorded/);
    expect(await db.events.count()).toBe(1);
  });

  it('creates work, edition and dated events; reuses the work on a second add', async () => {
    const input = {
      title: 'Middlemarch',
      authors: ['George Eliot'],
      openLibraryWorkId: 'OL1W',
      isbn: '9780141439549',
      pages: 880,
      startedAt: '2026-01-02',
      finishedAt: '2026-02-20',
    };
    const first = await addPaperBook(db, input);
    const events = await db.events.where('batchId').equals(first.batch.id).toArray();
    expect(events.map((e) => e.type).sort()).toEqual(['finished', 'started']);
    expect(events.every((e) => e.editionId === first.edition.id && e.source === 'paper')).toBe(true);

    // A re-read of the same edition reuses Work and Edition.
    const second = await addPaperBook(db, { ...input, startedAt: undefined, finishedAt: '2026-10-01' });
    expect(second.work.id).toBe(first.work.id);
    expect(second.edition.id).toBe(first.edition.id);
    expect(await db.works.count()).toBe(1);

    await addPaperDate(db, first.edition.id, 'finished', '2026-11-01');
    expect(await db.events.where('type').equals('finished').count()).toBe(3);
  });
});

describe('backup', () => {
  it('round-trips all tables', async () => {
    await importFile(db, libbyImporter, csv, 'timeline.csv');
    await addPaperBook(db, { title: 'X', authors: [], finishedAt: '2026-03-01' });
    const backup = await exportBackup(db);

    const other = new BookendDB(`restore-${Math.random()}`);
    await restoreBackup(other, JSON.stringify(backup));
    expect(await other.events.count()).toBe(7);
    expect(await other.works.count()).toBe(1);
    expect(await other.importBatches.count()).toBe(2);
    await other.delete();
  });

  it('rejects non-backup files', async () => {
    await expect(restoreBackup(db, '{"hello":1}')).rejects.toThrow(/not a Bookend backup/);
  });
});

