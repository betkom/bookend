import { describe, expect, it } from 'vitest';
import { buildCards, themes } from './cards';
import { buildRecap, type RecapStats } from './data';
import { summaryMetrics } from './summary';

const base = (): RecapStats => ({ ...buildRecap([], { year: 2026 }), total: 48, started: 60, inProgress: 9, abandoned: 3,
  pages: 12345, minutes: 7200, uniqueAuthors: 16, uniqueGenres: 7, newAuthors: ['Mira', 'Cass', 'Ada', 'Nico'], newGenres: ['Fantasy', 'History'] });
const ids = (stats: RecapStats, showAbandoned = false) => summaryMetrics(stats, showAbandoned).map((metric) => metric.id);

it('shows eight available facts with distinct subjects before author and genre discoveries', () => {
  expect(ids(base())).toEqual(['started', 'hours', 'pages', 'unique-authors', 'unique-genres', 'in-progress', 'new-authors', 'new-genres']);
  expect(ids(base(), true)).toEqual(['started', 'hours', 'pages', 'unique-authors', 'unique-genres', 'in-progress', 'abandoned', 'new-authors']);
});

it('omits new-author and new-genre counts that repeat unique totals without deduplicating unrelated equal numbers', () => {
  const stats = { ...base(), uniqueAuthors: 4, uniqueGenres: 4, newAuthors: ['A', 'B', 'C', 'D'], newGenres: ['A', 'B', 'C', 'D'] };
  expect(ids(stats)).toEqual(['started', 'hours', 'pages', 'unique-authors', 'unique-genres', 'in-progress']);
  expect(summaryMetrics(stats).filter((metric) => metric.value === 4).map((metric) => metric.id)).toEqual(['unique-authors', 'unique-genres']);
});

it('keeps available genres and pages ahead of similar author statistics when metadata is sparse', () => {
  const stats = { ...base(), minutes: 0, runtimeMinutes: 0, inProgress: 0, uniqueGenres: 1, newGenres: ['Fantasy'] };
  expect(ids(stats)).toEqual(['started', 'pages', 'unique-authors', 'unique-genres', 'new-authors']);
  expect(summaryMetrics(stats).find((metric) => metric.id === 'unique-genres')?.label).toBe('unique genre');
});

it('preserves estimate labels, the abandoned setting, and positive facts only', () => {
  const stats = { ...base(), minutes: 1, runtimeMinutes: 60, runtimeKnown: 1, estimatedPages: 1 };
  expect(summaryMetrics(stats).find((metric) => metric.id === 'hours')?.label).toBe('audio hours · estimated');
  expect(summaryMetrics(stats).find((metric) => metric.id === 'pages')?.label).toBe('pages read · estimated');
  expect(ids(stats)).not.toContain('abandoned');
  expect(ids(stats, true)).toContain('abandoned');
  const missing = { ...stats, started: 0, pages: NaN, minutes: 0, runtimeMinutes: 0, uniqueAuthors: Infinity,
    uniqueGenres: -1, inProgress: 0, abandoned: 0, newAuthors: [], newGenres: [] };
  expect(summaryMetrics(missing, true)).toEqual([]);
});

describe('adaptive summary tile layout', () => {
  it.each(themes)('fits eight tiles and their text inside the $name summary', (theme) => {
    const summary = buildCards(base(), theme).at(-1)!;
    const tiles = [...summary.svg.matchAll(/<g data-stat-tile="[^"]+" data-summary-stat="([^"]+)">([\s\S]*?)<\/g>/g)];
    expect(tiles.map((match) => match[1])).toEqual(ids(base()));
    expect(summary.description).toContain('7 unique genres');
    for (const [, , body] of tiles) {
      const rectangles = [...body.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)];
      const [x, y, width, height] = rectangles[1].slice(1).map(Number);
      expect(x).toBeGreaterThanOrEqual(88);
      expect(x + width).toBeLessThanOrEqual(992);
      expect(y).toBeGreaterThanOrEqual(1030);
      expect(y + height + 8).toBeLessThanOrEqual(1856);
      expect(height).toBeLessThan(232);
      const text = [...body.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*font-size="([\d.]+)"/g)];
      for (const [, tx, ty, size] of text) {
        expect(Number(tx)).toBeGreaterThan(x);
        expect(Number(ty) - Number(size)).toBeGreaterThanOrEqual(y);
        expect(Number(ty) + Number(size) * .2).toBeLessThan(y + height);
      }
    }
    expect(summary.svg).not.toMatch(/NaN|Infinity/);
  });

  it('keeps sparse tiles large and spans an odd final card without empty placeholders', () => {
    const stats = { ...base(), pages: 0, minutes: 0, inProgress: 0, uniqueAuthors: 0, uniqueGenres: 0, newAuthors: [], newGenres: [] };
    for (const theme of themes) {
      const summary = buildCards(stats, theme).at(-1)!;
      expect(summary.svg.match(/data-summary-stat=/g)).toHaveLength(1);
      expect(summary.svg).toContain('width="904" height="232"');
      expect(summary.description).toBe('48 books finished. 60 books started');
    }
  });

  it('fits large numbers and keeps every selected metric on quarterly summaries', () => {
    const stats = { ...base(), period: { year: 2026, quarter: 1 }, pages: 12345678, estimatedPages: 1, runtimeKnown: 1 };
    for (const theme of themes) {
      const summary = buildCards(stats, theme).at(-1)!;
      expect(summary.svg).toContain('Q1 2026 recap.');
      expect(summary.svg).toContain('12,345,678');
      expect(summary.svg.match(/data-summary-stat=/g)).toHaveLength(8);
      expect(summary.svg).toContain('estimated');
    }
  });
});
