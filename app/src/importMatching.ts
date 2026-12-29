import type { AudibleLibraryItem } from '@importers/types';
import { audibleBooks, audibleId } from './audible';
import type { ReadingEvent } from './db';
import { normaliseIsbn } from './isbn';
import { isLoanEvent, libbyLoans, loanKey } from './loans';
import type { ReadsData } from './reads';
import { isSpotifyPlay, spotifyBooks, spotifyPlayKey, spotifyRead } from './recap/spotify';

interface Occasion {
  title: string;
  authors: string[];
  isbn?: string;
  openLibraryWorkId?: string;
  sourceKey?: string;
  startedAt?: string;
  finishedAt?: string;
}

const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const titleKey = (title: string) => normalize(title.replace(/\((?:unabridged|abridged|audiobook|audio book)\)/gi, ''));
const day = (date?: string) => date && new Date(date).toISOString().slice(0, 10);

function sameOccasion(a: Occasion, b: Occasion) {
  if (a.startedAt && b.startedAt) return day(a.startedAt) === day(b.startedAt);
  if (a.finishedAt && b.finishedAt) return day(a.finishedAt) === day(b.finishedAt);
  // Undated library entries give us no evidence of a separate reread.
  return true;
}

/** Index identities once, so a large library import only compares dates within a matching book. */
function occasionIndex(data: ReadsData) {
  const byKey = new Map<string, Occasion[]>();
  function add(entry: Occasion, stored = false) {
    const isbn = entry.isbn && normaliseIsbn(entry.isbn);
    const title = titleKey(entry.title);
    const keys = [
      entry.sourceKey,
      entry.openLibraryWorkId && `work:${entry.openLibraryWorkId}`,
      isbn && `isbn:${isbn}`,
      title && `title:${title}`,
    ];
    const duplicate = keys.some((key) => key && byKey.get(key)?.some((other) =>
      sameOccasion(entry, other) && (!key.startsWith('title:') || authorsAgree(entry, other))));
    if (!stored && duplicate) return false;
    for (const key of keys) {
      if (!key) continue;
      const matches = byKey.get(key) ?? [];
      matches.push(entry);
      byKey.set(key, matches);
    }
    return true;
  }
  for (const entry of existingOccasions(data)) add(entry, true);
  return add;
}

function authorsAgree(a: Occasion, b: Occasion) {
  const authors = a.authors.map(normalize).filter(Boolean);
  const other = b.authors.map(normalize).filter(Boolean);
  return !authors.length || !other.length || authors.some((author) => other.includes(author));
}

const audibleOccasion = (item: AudibleLibraryItem): Occasion => ({
  title: item.title, authors: item.authors, sourceKey: audibleId(item.asin.toUpperCase()),
});

const loanOccasion = (loan: ReturnType<typeof libbyLoans>[number]): Occasion => ({
  title: loan.rawTitle, authors: loan.rawAuthor.split(','), isbn: loan.isbn,
  sourceKey: `libby:${loan.key}`, startedAt: loan.borrowedAt, finishedAt: loan.returnedAt,
});

/** Only active evidence counts. Undo can leave catalogue metadata behind. */
function existingOccasions(data: ReadsData): Occasion[] {
  const works = new Map(data.works.map((work) => [work.id, work]));
  const editions = new Map(data.editions.map((edition) => [edition.id, edition]));
  const reviews = new Map(data.reads.map((read) => [read.id, read]));
  const occasions: Occasion[] = [];
  for (const read of data.reads) {
    const work = works.get(read.workId);
    if (work) occasions.push({ ...work, startedAt: read.startedAt, finishedAt: read.finishedAt,
      isbn: editions.get(read.editionIds?.[0] ?? '')?.isbn });
  }
  const dated = new Set(data.events.filter((event) => event.source === 'paper').map((event) => event.editionId));
  for (const batch of data.batches) {
    if (batch.source !== 'paper' || batch.eventCount || batch.duplicatesRemoved || !batch.editionId || dated.has(batch.editionId)) continue;
    const edition = editions.get(batch.editionId);
    const work = edition && works.get(edition.workId);
    if (work) occasions.push({ ...work, isbn: edition.isbn });
  }
  const starts = new Map<string, Occasion>();
  const paper = data.events.filter((event) => event.source === 'paper' && event.editionId)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp) || Number(b.type === 'started') - Number(a.type === 'started'));
  for (const event of paper) {
    const edition = editions.get(event.editionId ?? '');
    const work = edition && works.get(edition.workId);
    const entry = { title: event.rawTitle, authors: event.rawAuthor.split(','), isbn: event.isbn,
      openLibraryWorkId: work?.openLibraryWorkId };
    if (event.type === 'started') {
      const start = { ...entry, startedAt: event.timestamp };
      starts.set(event.editionId!, start);
      occasions.push(start);
    } else if (event.type === 'finished') {
      const start = starts.get(event.editionId!);
      if (start) start.finishedAt = event.timestamp;
      else occasions.push({ ...entry, finishedAt: event.timestamp });
      starts.delete(event.editionId!);
    }
  }
  for (const loan of libbyLoans(data.events)) occasions.push(loanOccasion(loan));
  for (const book of spotifyBooks(data.events)) {
    const review = spotifyRead(data, book);
    occasions.push({ title: book.title, authors: [], sourceKey: book.id, startedAt: review?.startedAt ?? book.startedAt });
  }
  for (const item of audibleBooks(data.libraryItems ?? [], data.batches)) {
    const review = reviews.get(audibleId(item.asin));
    occasions.push({ ...audibleOccasion(item), startedAt: review?.startedAt, finishedAt: review?.finishedAt });
  }
  return occasions;
}

export function matchesExistingRead(data: ReadsData, candidate: Occasion) {
  return !occasionIndex(data)(candidate);
}

/** A manual entry can have both start and finish events, or only a catalogue link. */
export function duplicateManualEntry(previous: ReadsData, batch: ReadsData['batches'][number], events: ReadingEvent[]) {
  const entries = existingOccasions({ ...previous, reads: [], batches: [batch], events, libraryItems: [] });
  return entries.length === 1 && matchesExistingRead(previous, entries[0]);
}

export function newImportEvidence<T extends AudibleLibraryItem>(data: ReadsData, rows: ReadingEvent[], items: T[]) {
  const accept = occasionIndex(data);

  const libraryItems = items.filter((item) => accept(audibleOccasion(item)));
  // Preserve older event types outside the current timeline and listening importers.
  const events = rows.filter((event) => !isSpotifyPlay(event) && !isLoanEvent(event));
  const storedBooks = new Map(spotifyBooks(data.events).map((book) => [book.id, book]));
  for (const book of spotifyBooks(rows)) {
    const previous = storedBooks.get(book.id);
    if (!previous && !accept({ title: book.title, authors: [], sourceKey: book.id, startedAt: book.startedAt })) continue;
    // A URI can span files. Keep new plays and the original multiplicity within a file.
    const plays = new Map<string, number>();
    for (const event of previous?.events ?? []) {
      const key = spotifyPlayKey(event);
      plays.set(key, (plays.get(key) ?? 0) + 1);
    }
    for (const event of book.events) {
      const key = spotifyPlayKey(event);
      const count = plays.get(key) ?? 0;
      if (count) plays.set(key, count - 1);
      else events.push(event);
    }
  }

  const seen = new Set(data.events.filter(isLoanEvent).map(libbyEventKey));
  // A changed export of a closed loan must not leave a second, unmatched return.
  const closed = new Set(libbyLoans(data.events).filter((loan) => loan.borrowedAt && loan.returnedAt)
    .map((loan) => JSON.stringify([loan.key, day(loan.borrowedAt)])));
  const repeated = new Set<string>();
  for (const loan of libbyLoans(rows)) {
    if (loan.borrowedAt && closed.has(JSON.stringify([loan.key, day(loan.borrowedAt)]))) {
      for (const id of loan.eventIds) repeated.add(id);
    }
  }
  const fresh = rows.filter((event) => {
    if (!isLoanEvent(event) || repeated.has(event.id)) return false;
    const key = libbyEventKey(event);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const freshIds = new Set(fresh.map((event) => event.id));
  const accepted = new Set<string>();
  // Rebuild loan windows with existing evidence so a later return can close an open loan.
  for (const loan of libbyLoans([...data.events, ...fresh])) {
    if (!loan.eventIds.some((id) => freshIds.has(id))) continue;
    if (loan.eventIds.every((id) => freshIds.has(id)) && !accept(loanOccasion(loan))) continue;
    for (const id of loan.eventIds) accepted.add(id);
  }
  events.push(...fresh.filter((event) => accepted.has(event.id)));
  return { events, libraryItems };
}

function libbyEventKey(event: ReadingEvent) {
  const timestamp = event.type === 'borrowed' ? day(event.timestamp) : event.timestamp;
  return JSON.stringify([loanKey(event), event.type, timestamp]);
}
