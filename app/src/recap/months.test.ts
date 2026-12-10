import { describe, expect, it } from 'vitest';
import { buildCards, themes } from './cards';
import { buildRecap, type RecapEntry } from './data';

const books = (month: string, count: number, status: RecapEntry['status'] = 'finished'): RecapEntry[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${month}-${status}-${i}`, workId: 'w', status,
    finishedAt: `${month}-15T12:00:00Z`, formats: ['paper'], sources: ['paper'], editions: [],
    work: { id: 'w', title: 'The Clock Garden', authors: [], genres: [] },
  }));

describe('busiest reading months', () => {
  it('ranks the top three months by confirmed finishes within the selected period', () => {
    const entries = [...books('2026-01', 3), ...books('2026-02', 4), ...books('2026-03', 5),
      ...books('2026-04', 2), ...books('2025-12', 9), ...books('2026-03', 10, 'abandoned'), ...books('2026-03', 7, 'not-read')];
    const stats = buildRecap(entries, { year: 2026 });
    expect(stats.busiest).toEqual(['2026-03', 5]);
    expect(stats.busiestMonths).toEqual([['2026-03', 5], ['2026-02', 4], ['2026-01', 3]]);
    expect(buildRecap(entries, { year: 2026, quarter: 2 }).busiestMonths).toEqual([['2026-04', 2]]);
    for (const theme of themes) {
      const card = buildCards(stats, theme).find((card) => card.id === 'busiest')!;
      expect(card.description).toMatch(/^March was your busiest month\./);
      expect(card.description).toContain('Your top 3 months: March, 5 books; February, 4 books; January, 3 books.');
      expect(card.svg.match(/data-month-rank=/g)).toHaveLength(3);
      expect(card.svg).not.toContain('April');
      expect(card.svg).toBe(buildCards(stats, theme).find((card) => card.id === 'busiest')?.svg);
    }
  });

  it('acknowledges tied winners and orders equal counts by calendar month', () => {
    const stats = buildRecap([...books('2026-02', 3), ...books('2026-01', 3), ...books('2026-05', 1)], { year: 2026 });
    expect(stats.busiestMonths).toEqual([['2026-01', 3], ['2026-02', 3], ['2026-05', 1]]);
    for (const theme of themes) {
      const card = buildCards(stats, theme).find((card) => card.id === 'busiest')!;
      expect(card.description).toContain('January was one of your busiest months.');
      expect(card.description).toContain('January, 3 books; February, 3 books; May, 1 book.');
    }
  });

  it('counts offset timestamps in UTC and uses the finished date rather than start date', () => {
    const [entry] = books('2026-01', 1);
    const stats = buildRecap([{ ...entry, startedAt: '2025-12-01', finishedAt: '2026-01-31T23:30:00-01:00' }], { year: 2026 });
    expect(stats.busiestMonths).toEqual([['2026-02', 1]]);
  });

  it('only shows available months and uses singular copy for a single book', () => {
    for (const count of [1, 2]) {
      const stats = buildRecap([...books('2026-09', 1), ...books('2026-10', count - 1)], { year: 2026 });
      for (const theme of themes) {
        const card = buildCards(stats, theme).find((card) => card.id === 'busiest')!;
        expect(card.svg.match(/data-month-rank=/g)).toHaveLength(count);
        expect(card.description).toContain('1 book finished.');
        expect(card.description).not.toMatch(/1 books|0 books|top 3 months/);
        expect(card.description).toContain(count === 1 ? 'Your reading month:' : 'Your top 2 months:');
      }
    }
    const stats = buildRecap(books('2026-03', 3, 'abandoned'), { year: 2026 });
    expect(stats.busiest).toBeUndefined();
    expect(stats.busiestMonths).toEqual([]);
    expect(buildCards(stats, themes[0])).toEqual([]);
  });
});
