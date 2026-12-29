import type { BookendDB, ImportBatch, LibraryItem, Read } from './db';
import { isCoverUrl, missingCover } from './recap/coverUrls';
import { reviewDates } from './recap/reviewDates';

export const audibleId = (asin: string) => `audible:${asin}`;

/** Older backups can contain several snapshots. Keep the first imported evidence. */
export function audibleBooks(items: LibraryItem[], batches: Pick<ImportBatch, 'id' | 'importedAt'>[] = []): LibraryItem[] {
  const dates = new Map(batches.map((batch) => [batch.id, batch.importedAt]));
  const first = new Map<string, LibraryItem>();
  for (const item of items) {
    const previous = first.get(item.asin);
    if (!previous || (dates.get(item.batchId) ?? '') < (dates.get(previous.batchId) ?? '')) first.set(item.asin, item);
  }
  return [...first.values()];
}

export const audibleEvidenceLabel = (item: LibraryItem) => [
  item.isFinished === true ? 'Marked finished by Audible' : item.isFinished === false ? 'Not marked finished by Audible' : 'Audible finish status unknown',
  item.percentComplete !== undefined ? `${item.percentComplete}% reported` : undefined,
].filter(Boolean).join(' · ');

export async function confirmAudibleBook(db: BookendDB, asin: string, status: Read['status'], date: string, start: string): Promise<void> {
  const dates = reviewDates(status, date, start);
  await db.transaction('rw', [db.libraryItems, db.importBatches, db.reads, db.works, db.editions], async () => {
    if (!await db.libraryItems.where('[source+asin]').equals(['audible', asin]).first()) throw new Error('This Audible import was removed. Reload the page.');
    await prepareAudibleBooks(db);
    const id = audibleId(asin);
    const previous = await db.reads.get(id);
    await db.reads.put({ ...previous, id, workId: id, ...dates, formats: ['audio'], editionIds: [`${id}:audio`] });
  });
}

/** Prepare metadata immediately, without inventing dated reading/listening events. */
export async function prepareAudibleBooks(db: BookendDB, added?: LibraryItem[]): Promise<void> {
  await db.transaction('rw', [db.libraryItems, db.importBatches, db.works, db.editions], async () => {
    const items = added ?? audibleBooks(await db.libraryItems.toArray(), await db.importBatches.toArray());
    for (const item of items) {
      const id = audibleId(item.asin), editionId = `${id}:audio`;
      const work = await db.works.get(id);
      const coverUrl = isCoverUrl(item.coverUrl) && !missingCover(item.coverUrl, work?.missingCoverUrls) ? item.coverUrl : undefined;
      const updatedWork = { ...work, id,
        title: work?.metadataReviewedAt ? work.title : item.title,
        authors: work?.metadataReviewedAt ? work.authors : item.authors,
        genres: work?.metadataReviewedAt ? work.genres : item.genres,
        coverUrl: work?.metadataReviewedAt ? work.coverUrl ?? coverUrl : coverUrl ?? work?.coverUrl,
      };
      if (JSON.stringify(work) !== JSON.stringify(updatedWork)) await db.works.put(updatedWork);
      const edition = await db.editions.get(editionId);
      // Source runtime beats catalogue estimates. A manual runtime always wins.
      const useRuntime = edition?.durationSource !== 'manual' && (item.durationMinutes !== undefined || !edition || edition.durationSource === 'audible');
      const updatedEdition = { ...edition, id: editionId, workId: id, format: 'audio' as const, asin: item.asin, narrators: item.narrators,
        ...(useRuntime ? { durationMinutes: item.durationMinutes, durationSource: item.durationMinutes !== undefined ? 'audible' as const : undefined } : {}),
      };
      if (JSON.stringify(edition) !== JSON.stringify(updatedEdition)) await db.editions.put(updatedEdition);
    }
  });
}
