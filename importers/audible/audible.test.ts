import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ImportError } from '../types';
import { audibleImporter } from './index';

const fixture = readFileSync(new URL('../../fixtures/audible/synthetic-library.json', import.meta.url), 'utf8');

describe('audible-cli importer', () => {
  it('keeps library evidence and metadata without creating dated reading events', () => {
    const result = audibleImporter.parse(fixture, 'library.json');
    expect(result.events).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.libraryItems).toHaveLength(6);
    expect(result.libraryItems?.[0]).toMatchObject({ asin: 'B000TEST01', isFinished: true, durationMinutes: 420,
      percentComplete: 100, dateAdded: '2025-02-01', genres: ['Fantasy', 'Fiction'],
      seriesTitle: 'The Garden Stories', seriesSequence: '1', subtitle: 'A Tale of Lost Hours', releaseDate: '2024-06-01' });
    expect(result.libraryItems?.[1]).toMatchObject({ authors: ['Nico Reed', 'Ada Rowan'], narrators: ['L. Harbor', 'M. Vale'], percentComplete: 35.5 });
    expect(result.libraryItems?.[3]).toMatchObject({ durationMinutes: undefined, percentComplete: undefined, narrators: [], seriesTitle: undefined });
    expect(result.libraryItems?.[4]).toMatchObject({ isFinished: true, percentComplete: 0 });
    expect(result.libraryItems?.[5]).toMatchObject({ isFinished: false, percentComplete: 100 });
  });

  it('accepts quoted CSV and TSV, Python booleans and BOMs, and warns on bad rows', () => {
    const csv = '\uFEFFasin,title,authors,runtime_length_min,is_finished,percent_complete\r\nB1,"A Book, Revised",A Writer,240,True,100\r\nB2,Another,A Writer,no,False,120\r\n,Missing,A Writer,30,False,0';
    const result = audibleImporter.parse(csv, 'LIBRARY.CSV');
    expect(result.libraryItems?.[0]).toMatchObject({ title: 'A Book, Revised', isFinished: true });
    expect(result.libraryItems?.[1]).toMatchObject({ durationMinutes: undefined, percentComplete: undefined, isFinished: false });
    expect(result.warnings).toHaveLength(3);
    expect(audibleImporter.parse('asin\ttitle\tauthors\nB3\tThird\t"A Writer, B Writer"', 'library.tsv').libraryItems?.[0].authors).toEqual(['A Writer', 'B Writer']);
    expect(audibleImporter.parse(`\uFEFF${fixture}`, 'library.json').libraryItems).toHaveLength(6);
  });

  it('keeps valid rows when mixed with malformed entries and never coerces booleans into numbers', () => {
    const result = audibleImporter.parse(JSON.stringify([null, 7, [], { asin: 'B1', title: 'Valid', percent_complete: false, runtime_length_min: [] }]), 'library.json');
    expect(result.libraryItems).toHaveLength(1);
    expect(result.libraryItems?.[0]).toMatchObject({ durationMinutes: undefined, percentComplete: undefined });
    expect(result.warnings).toHaveLength(5);
  });

  it('treats blank CSV metadata as missing and preserves a reported zero progress', () => {
    const result = audibleImporter.parse('asin,title,runtime_length_min,percent_complete,is_finished\nB1,First, , ,\nB2,Second,,0,false', 'library.csv');
    expect(result.warnings).toEqual([]);
    expect(result.libraryItems?.[0]).toMatchObject({ durationMinutes: undefined, percentComplete: undefined, isFinished: undefined });
    expect(result.libraryItems?.[1].percentComplete).toBe(0);
  });

  it('deduplicates ASINs within a snapshot, keeping the last row', () => {
    const result = audibleImporter.parse('[{"asin":"B1","title":"First"},{"asin":"B1","title":"Revised"}]', 'library.json');
    expect(result.libraryItems?.map((item) => item.title)).toEqual(['Revised']);
    expect(result.warnings[0]).toMatch(/repeated ASIN/);
  });

  it.each(['{}', '[1,null]', '[{"title":"Other service"}]', '{broken'])('rejects unusable JSON: %s', (text) => {
    expect(() => audibleImporter.parse(text, 'library.json')).toThrow(ImportError);
  });

  it('rejects unrelated headers and broken CSV quoting, and reports inconsistent field counts', () => {
    expect(() => audibleImporter.parse('other,headers\n', 'library.csv')).toThrow(/expected asin and title/);
    expect(() => audibleImporter.parse('asin,title\nB1,"Unclosed', 'library.csv')).toThrow(/quoted/);
    expect(audibleImporter.parse('asin,title\nB1,Book,extra', 'library.csv').warnings).toHaveLength(1);
    expect(() => audibleImporter.parse(fixture, 'library.txt')).toThrow(/JSON, CSV or TSV/);
    expect(audibleImporter.parse('[]', 'library.json').libraryItems).toEqual([]);
    expect(audibleImporter.parse('asin,title\n', 'library.csv').libraryItems).toEqual([]);
  });

  it('omits unsafe covers, invalid dates and unrelated export fields', () => {
    const result = audibleImporter.parse(JSON.stringify([{ asin: 'B1', title: 'Book', cover_url: 'https://user:password@example.com/a.jpg',
      date_added: 'invalid', purchase_date: 'invalid', access_token: 'do-not-store', extended_product_description: '<p>Not needed</p>' }]), 'library.json');
    expect(result.libraryItems?.[0]).toMatchObject({ coverUrl: undefined, dateAdded: undefined, purchaseDate: undefined });
    expect(JSON.stringify(result)).not.toMatch(/access_token|password|extended_product_description/);
  });
});
