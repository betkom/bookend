import { expect, it } from 'vitest';
import { buildCards, themes } from './cards';
import { buildRecap, type RecapEntry } from './data';

const image = 'data:image/jpeg;base64,YQ==';
const entries = (count: number): RecapEntry[] => Array.from({ length: count }, (_, i) => ({
  id: `read-${i}`, workId: `work-${i}`, status: 'finished', formats: ['paper'], sources: ['paper'],
  finishedAt: '2026-04-01', coverUrls: [`cover-${i}`], editions: [],
  work: { id: `work-${i}`, title: `Book <${i}> & title`, authors: [], genres: [] },
}));
const artwork = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`cover-${i}`, image]));

it('renders a full-bleed, image-only grid for every theme without headings, labels, gaps or rounded cells', () => {
  const stats = buildRecap(entries(42), { year: 2026 });
  for (const theme of themes) {
    const card = buildCards(stats, theme, artwork(42)).find((card) => card.id === 'covers-1')!;
    expect(card.svg.match(/<image /g)).toHaveLength(42);
    expect(card.svg).not.toMatch(/<text|<style|<defs|rx=|Bookend|Book &lt;|The books you finished/);
    const cells = [...card.svg.matchAll(/<image x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)]
      .map((match) => match.slice(1).map(Number));
    expect(cells[0].slice(0, 2)).toEqual([0, 0]);
    expect(cells.every((cell) => cell.every(Number.isInteger))).toBe(true);
    expect(cells.reduce((area, [, , width, height]) => area + width * height, 0)).toBe(1080 * 1920);
    expect(cells.at(-1)![0] + cells.at(-1)![2]).toBe(1080);
    expect(cells.at(-1)![1] + cells.at(-1)![3]).toBe(1920);
    expect(card.svg).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(card.description).toContain('Book <0> & title');
  }
});

it('balances all available covers across full pages without repeating or omitting any', () => {
  const cards = buildCards(buildRecap(entries(85), { year: 2026 }), themes[0], artwork(85));
  const pages = cards.filter((card) => card.id.startsWith('covers-'));
  expect(pages.map((card) => card.svg.match(/<image /g)?.length)).toEqual([43, 42]);
  expect(pages.flatMap((card) => card.description.split('. '))).toHaveLength(85);
  expect(pages.at(-1)?.svg).toContain('<image x="0" y="0"');
  expect(cards.at(-1)?.id).toBe('summary');
});

it('omits missing or invalid artwork without dropping finished books from the totals', () => {
  const stats = buildRecap(entries(4), { year: 2026 });
  const covers = { 'cover-0': image, 'cover-1': 'https://example.com/remote.jpg', 'cover-2': 'data:image/svg+xml,<svg onload="bad"/>' };
  const cards = buildCards(stats, themes[0], covers);
  const collage = cards.find((card) => card.id === 'covers-1')!;
  expect(collage.svg.match(/<image /g)).toHaveLength(1);
  expect(collage.svg).toContain('<image x="0" y="0" width="1080" height="1920"');
  expect(collage.svg).not.toMatch(/onload|example.com|Book/);
  expect(stats.total).toBe(4);
  expect(cards.at(-1)?.description).toContain('4 books finished');
  expect(buildCards(stats, themes[0]).some((card) => card.id.startsWith('covers-'))).toBe(false);
});

it('keeps repeated reads, uses the first usable cover and supports saved work artwork', () => {
  const reads = entries(3);
  reads[0].coverUrls = ['missing', 'cover-0'];
  reads[1].coverUrls = ['cover-0'];
  reads[2].coverUrls = undefined;
  reads[2].work.coverUrl = 'cover-2';
  const cards = buildCards(buildRecap(reads, { year: 2026 }), themes[0], artwork(3));
  const collage = cards.find((card) => card.id === 'covers-1')!;
  expect(collage.svg.match(/<image /g)).toHaveLength(3);
  expect(collage.description.split('. ')).toHaveLength(3);
});
