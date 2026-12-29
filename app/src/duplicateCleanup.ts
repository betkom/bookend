import { audibleId } from './audible';
import type { BookendDB, ImportBatch, LibraryItem, ReadingEvent } from './db';
import { duplicateManualEntry, newImportEvidence } from './importMatching';
import { loadReadsData, type ReadsData } from './reads';

function byBatch<T extends { batchId: string }>(rows: T[]) {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const group = grouped.get(row.batchId) ?? [];
    group.push(row);
    grouped.set(row.batchId, group);
  }
  return grouped;
}

/** Replay the original imports, preserving the IDs used by reviews and undo. */
function planCleanup(data: ReadsData) {
  const events = byBatch(data.events);
  const items = byBatch(data.libraryItems ?? []);
  const batches = [...data.batches].sort((a, b) => Date.parse(a.importedAt) - Date.parse(b.importedAt));
  const dates = new Map<number, number>();
  for (const batch of batches) {
    const date = Date.parse(batch.importedAt);
    dates.set(date, (dates.get(date) ?? 0) + 1);
  }

  const reviewedEvents = new Set(data.reads.flatMap((read) => read.eventIds ?? []));
  const reviewedBatches = new Set(data.reads.map((read) => read.batchId));
  const reviews = new Map(data.reads.map((read) => [read.id, read]));
  const previous: ReadsData = { ...data, events: [], libraryItems: [], batches: [], reads: [] };
  const retainedAsins = new Set<string>();
  const removeEvents: string[] = [];
  const removeItems: string[] = [];
  const updates: ImportBatch[] = [];
  let undated = 0;
  let protectedCount = 0;

  for (const batch of batches) {
    const rows = events.get(batch.id) ?? [];
    const books = items.get(batch.id) ?? [];
    const date = Date.parse(batch.importedAt);
    const uncertainOrder = !Number.isFinite(date) || dates.get(date)! > 1;
    const manual = batch.source === 'paper';
    // A standalone date can complete an earlier entry. Keep its original provenance.
    const duplicateManual = manual && batch.editionId && !batch.duplicatesRemoved
      && duplicateManualEntry(previous, batch, rows);
    const accepted = manual
      ? { events: duplicateManual ? [] : rows, libraryItems: books }
      : newImportEvidence(previous, rows, books);
    const acceptedEvents = new Set(accepted.events.map((event) => event.id));
    const acceptedItems = new Set(accepted.libraryItems.map((item) => item.id));
    const rejectedEvents = rows.filter((event) => !acceptedEvents.has(event.id));
    const rejectedItems = books.filter((item) => !acceptedItems.has(item.id));
    const rejectedUndated = !!duplicateManual && !rows.length;
    const duplicates = rejectedEvents.length + rejectedItems.length + Number(rejectedUndated);

    // A review refers to exact evidence. Keep the whole affected batch if removing
    // any part would break that link. A repeated ASIN shares the original review.
    const protectedBatch = uncertainOrder || reviewedBatches.has(batch.id) || reviews.has(batch.id)
      || rejectedEvents.some((event) => event.source !== batch.source || event.source === 'paper' && event.type !== 'started' && event.type !== 'finished')
      || rejectedEvents.some((event) => reviewedEvents.has(event.id) || reviews.has(`libby:${event.id}`))
      || rejectedItems.some((item) => reviews.has(audibleId(item.asin)) && !retainedAsins.has(item.asin));
    let keptEvents: ReadingEvent[] = rows;
    let keptItems: LibraryItem[] = books;
    let keptBatch = batch;
    if (duplicates && protectedBatch) {
      protectedCount += duplicates;
    } else if (duplicates) {
      keptEvents = accepted.events;
      keptItems = accepted.libraryItems;
      for (const event of rejectedEvents) removeEvents.push(event.id);
      for (const item of rejectedItems) removeItems.push(item.id);
      if (rejectedUndated) undated++;
      keptBatch = { ...batch, eventCount: keptEvents.length,
        duplicatesRemoved: (batch.duplicatesRemoved ?? 0) + duplicates };
      if (batch.itemCount !== undefined) keptBatch.itemCount = keptItems.length;
      updates.push(keptBatch);
    }

    previous.events.push(...keptEvents);
    previous.libraryItems!.push(...keptItems);
    previous.batches.push(keptBatch);
    const ids = new Set(keptEvents.map((event) => event.id));
    for (const item of keptItems) retainedAsins.add(item.asin);
    for (const read of data.reads) {
      if (previous.reads.includes(read)) continue;
      if (read.batchId === batch.id || read.eventIds?.some((id) => ids.has(id))
        || keptItems.some((item) => read.id === audibleId(item.asin))) previous.reads.push(read);
    }
  }
  return { removeEvents, removeItems, updates, undated, protectedCount };
}

/** A preview is read-only. Its apply function is valid only for this exact database state. */
export async function previewDuplicateCleanup(db: BookendDB) {
  const data = await loadReadsData(db);
  const snapshot = JSON.stringify(data);
  const plan = planCleanup(data);
  return {
    events: plan.removeEvents.length,
    libraryItems: plan.removeItems.length,
    undated: plan.undated,
    batches: plan.updates.length,
    protectedCount: plan.protectedCount,
    async apply() {
      await db.transaction('rw', [db.events, db.libraryItems, db.importBatches, db.works, db.editions, db.reads], async () => {
        if (JSON.stringify(await loadReadsData(db)) !== snapshot) {
          throw new Error('Your data changed since the preview. Check for duplicates again.');
        }
        await db.events.bulkDelete(plan.removeEvents);
        await db.libraryItems.bulkDelete(plan.removeItems);
        await db.importBatches.bulkPut(plan.updates);
      });
    },
  };
}
