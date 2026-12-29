import Papa from 'papaparse';
import { ImportError, type AudibleLibraryItem, type Importer } from '../types';

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
const str = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const names = (value: unknown) => [...new Set(str(value).split(',').map((name) => name.trim()).filter(Boolean))];
const date = (value: unknown) => {
  const text = str(value);
  return text && Number.isFinite(Date.parse(text)) ? text : undefined;
};
const number = (value: unknown) => {
  if (value == null || (typeof value === 'string' && !value.trim())) return undefined;
  return typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
};
const bool = (value: unknown) => {
  if (typeof value === 'boolean') return value;
  const text = str(value).toLowerCase();
  return text === 'true' ? true : text === 'false' ? false : undefined;
};
const cover = (value: unknown) => {
  try {
    const url = new URL(str(value));
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
};

export const audibleImporter: Importer = {
  source: 'audible',
  label: 'Audible',
  accept: ['.json', '.csv', '.tsv'],
  howToExport: 'Install audible-cli, run audible quickstart, choose your marketplace and external browser login, then run audible library export --format json --output audible-library.json. Import that library file here. Bookend never receives your login. Finished flags need your confirmation and a finish date.',
  parse(text, fileName) {
    const ext = fileName.toLowerCase().match(/\.(json|csv|tsv)$/)?.[1];
    if (!ext) throw new ImportError('Choose an audible-cli JSON, CSV or TSV library export.');
    const content = text.replace(/^\uFEFF/, '');
    const warnings: string[] = [];
    let rows: unknown;
    if (ext === 'json') {
      try { rows = JSON.parse(content); }
      catch { throw new ImportError(`${fileName} could not be parsed. Export your library again with audible-cli.`); }
    } else {
      const result = Papa.parse<Row>(content, { header: true, skipEmptyLines: 'greedy', delimiter: ext === 'tsv' ? '\t' : ',' });
      if (result.errors.some((error) => error.type === 'Quotes')) {
        throw new ImportError(`${fileName} has broken quoted fields. Export your library again with audible-cli.`);
      }
      if (!result.meta.fields?.includes('asin') || !result.meta.fields.includes('title')) {
        throw new ImportError(`${fileName} does not look like an audible-cli library export (expected asin and title).`);
      }
      for (const error of result.errors) warnings.push(`Row ${(error.row ?? 0) + 1}: inconsistent number of fields; check this row.`);
      rows = result.data;
    }
    if (!Array.isArray(rows) || (rows.length > 0 && !rows.some((row) => isRow(row) && 'asin' in row && 'title' in row))) {
      throw new ImportError(`${fileName} does not look like an audible-cli library export (expected asin and title).`);
    }
    const items = new Map<string, AudibleLibraryItem>();
    for (const [index, value] of rows.entries()) {
      const row = isRow(value) ? value : {};
      const asin = str(row.asin).toUpperCase(), title = str(row.title);
      if (!asin || !title) { warnings.push(`Row ${index + 1}: missing ASIN or title; skipped.`); continue; }
      if (items.has(asin)) {
        warnings.push(`Row ${index + 1}: repeated ASIN; kept the first row for this book.`);
        continue;
      }
      const runtime = number(row.runtime_length_min), progress = number(row.percent_complete);
      if (runtime !== undefined && (!Number.isFinite(runtime) || runtime <= 0)) warnings.push(`Row ${index + 1}: invalid runtime omitted.`);
      if (progress !== undefined && (!Number.isFinite(progress) || progress < 0 || progress > 100)) warnings.push(`Row ${index + 1}: invalid progress omitted.`);
      items.set(asin, {
        asin, title, subtitle: str(row.subtitle) || undefined,
        authors: names(row.authors), narrators: names(row.narrators), genres: names(row.genres),
        coverUrl: cover(row.cover_url),
        durationMinutes: runtime !== undefined && Number.isFinite(runtime) && runtime > 0 ? runtime : undefined,
        percentComplete: progress !== undefined && Number.isFinite(progress) && progress >= 0 && progress <= 100 ? progress : undefined,
        isFinished: bool(row.is_finished), dateAdded: date(row.date_added), purchaseDate: date(row.purchase_date),
        releaseDate: date(row.release_date), seriesTitle: str(row.series_title) || undefined, seriesSequence: str(row.series_sequence) || undefined,
      });
    }
    return { events: [], libraryItems: [...items.values()], warnings };
  },
};
