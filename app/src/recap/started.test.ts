import 'fake-indexeddb/auto';
import { afterEach, expect, it } from 'vitest';
import { BookendDB } from '../db';
import { addPaperBook, importFile } from '../importService';
import { audibleImporter } from '../../../importers/audible';
import { readingRecords, loadReadsData } from '../reads';
import { saveReadingReview } from '../readReview';
import { buildRecap, recapEntries, type RecapEntry } from './data';
import { buildCards, themes } from './cards';

const entry = (id: string, status: RecapEntry['status'], startedAt?: string, finishedAt?: string): RecapEntry => ({
  id, status, startedAt, finishedAt, workId: 'w', formats: ['paper'], sources: ['paper'], editions: [],
  work: { id: 'w', title: 'The Clock Garden', authors: [], genres: [] },
});
const databases: BookendDB[] = [];
afterEach(async () => { for (const db of databases.splice(0)) await db.delete(); });

it('counts in-progress, finished and abandoned reads in the period while excluding did-not-read entries', () => {
  const entries = [entry('done', 'finished', '2025-12-01', '2026-02-01'), entry('abandoned', 'abandoned', '2026-01-01', '2026-02-02'),
    entry('progress', 'in-progress', '2026-03-01'), entry('excluded', 'not-read', '2026-01-01', '2026-02-01'),
    entry('undated', 'in-progress'), entry('older', 'in-progress', '2025-01-01'), entry('other-period', 'finished', '2026-01-01', '2027-01-01')];
  const stats = buildRecap(entries, { year: 2026 });
  expect(stats).toMatchObject({ total: 1, abandoned: 1, inProgress: 1, started: 3 });
  expect(buildRecap(entries, { year: 2026, quarter: 2 }).started).toBe(0);
  for (const theme of themes) {
    const summary = buildCards(stats, theme).at(-1)!;
    expect(summary.description).toBe('1 book finished. 3 books started. 1 book in progress');
    expect(summary.svg).toContain('books started');
    expect(buildCards(stats, theme, {}, false).at(-1)?.description).toContain('3 books started');
  }
});

it('deduplicates inferred activity and gives the saved review precedence, preserving separate rereads', () => {
  const entries = [entry('same', 'finished', '2026-01-01', '2026-02-01'), entry('reread', 'finished', '2026-03-01', '2026-03-02'),
    entry('excluded', 'not-read'), entry('progress', 'in-progress', '2026-04-01')];
  const activity = ['same', 'excluded', 'progress', 'progress', 'inferred'].map((id) => ({ id, status: 'in-progress' as const, startedAt: '2026-04-01' }));
  expect(buildRecap(entries, { year: 2026 }, activity)).toMatchObject({ total: 2, inProgress: 2, started: 4 });
});

it('uses UTC start dates for in-progress quarter boundaries', () => {
  const progress = entry('progress', 'in-progress', '2026-03-31T23:30:00-01:00');
  expect(buildRecap([progress], { year: 2026, quarter: 1 }).started).toBe(0);
  expect(buildRecap([progress], { year: 2026, quarter: 2 })).toMatchObject({ inProgress: 1, started: 1 });
});

it('includes unreviewed manual and Spotify starts without counting a purchase or a loan as reading', async () => {
  const db = new BookendDB(`started-test-${crypto.randomUUID()}`); databases.push(db);
  await addPaperBook(db, { title: 'Finished book', authors: [], finishedAt: '2026-01-10' });
  await addPaperBook(db, { title: 'Started book', authors: [], startedAt: '2026-02-01' });
  await addPaperBook(db, { title: 'Not started', authors: [] });
  await importFile(db, audibleImporter, JSON.stringify([{ asin: 'B1', title: 'Undated Audible progress', percent_complete: 50, purchase_date: '2026-01-01' }]), 'library.json');
  await db.events.bulkAdd([
    { id: 'spotify-play', batchId: 'spotify', source: 'spotify', type: 'listened', timestamp: '2026-03-01T12:00:00Z', rawTitle: 'A listening book', rawAuthor: '', sourceItemId: 'show:1', format: 'audio', value: 20 },
    { id: 'libby-loan', batchId: 'libby', source: 'libby', type: 'borrowed', timestamp: '2026-03-01T12:00:00Z', rawTitle: 'A borrowed book', rawAuthor: '', sourceItemId: 'loan:1', format: 'ebook' },
  ]);
  const stats = async () => {
    const data = await loadReadsData(db);
    const activity = readingRecords(data).filter((record) => record.status === 'in-progress')
      .map((record) => ({ id: record.id, status: 'in-progress' as const, startedAt: record.startedAt }));
    return buildRecap(recapEntries(data), { year: 2026 }, activity);
  };
  expect(await stats()).toMatchObject({ total: 1, inProgress: 2, started: 3 });
  await saveReadingReview(db, 'audible:B1', 'in-progress', '', '2026-04-01');
  expect(await stats()).toMatchObject({ total: 1, inProgress: 3, started: 4 });
});
