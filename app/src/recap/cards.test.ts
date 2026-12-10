import { describe, expect, it } from 'vitest';
import { buildCards, themes } from './cards';
import { buildRecap, type RecapEntry } from './data';
import { storyIndex, swipeStep } from './storyNavigation';

const read: RecapEntry = {
  id: 'r', workId: 'w', status: 'finished', formats: ['audio'], finishedAt: '2026-01-12',
  work: { id: 'w', title: 'A book', authors: [], genres: [] }, editions: [], sources: ['spotify'],
};
const sparse = () => buildRecap([read], { year: 2026 });

describe('adaptive recap stories', () => {
  it('keeps a sparse history useful without missing-data or zero metric cards', () => {
    const cards = buildCards(sparse(), themes[0], {}, true);
    expect(cards.map((card) => card.id)).toEqual(['formats', 'busiest', 'total', 'summary']);
    expect(cards.at(-1)?.description).toBe('1 book finished. 1 book started');
    expect(cards.map((card) => card.description).join(' ')).not.toMatch(/0 books|0 hours|0 pages|unknown|unavailable|uncategorised|abandoned/i);
    expect(cards.some((card) => card.id.startsWith('covers-'))).toBe(false);
  });

  it('produces no story for an empty period, including abandoned-only histories', () => {
    const stats = buildRecap([{ ...read, status: 'abandoned' }], { year: 2026 });
    expect(stats.abandoned).toBe(1);
    expect(buildCards(stats, themes[0], {}, true)).toEqual([]);
  });

  it('hides zero discoveries without hiding known authors or genres', () => {
    const authored = { ...read, work: { ...read.work, authors: ['An Author'], genres: ['Fantasy'] } };
    const stats = buildRecap([{ ...authored, id: 'prior', finishedAt: '2025-01-01' }, authored], { year: 2026 });
    const cards = buildCards(stats, themes[0]);
    expect(stats.newAuthors).toEqual([]);
    expect(stats.newGenres).toEqual([]);
    expect(cards.find((card) => card.id === 'discoveries')?.description).toBe('1 unique authors. 1 genres read');
    expect(cards.find((card) => card.id === 'summary')?.description).not.toMatch(/new authors|new genres/);
  });

  it('rejects zero, negative and nonfinite facts individually', () => {
    const stats = { ...sparse(), pages: 0, minutes: 0, runtimeMinutes: 0,
      formats: { paper: 0, ebook: -1, audio: 1 }, sources: { paper: 0, libby: 0, audible: 0, spotify: 1 },
      genres: [['Uncategorised', 1], ['Fantasy', 0], [' ', 2]] as [string, number][],
      authors: [['An author', 0], ['Another', NaN]] as [string, number][],
      longest: { title: 'No pages', pages: Infinity }, fastest: { title: 'Invalid interval', days: -1 }, busiest: ['2026-01', 0] as [string, number],
    };
    expect(buildCards(stats, themes[0]).map((card) => card.id)).toEqual(['formats', 'total', 'summary']);
    for (const total of [0, -1, NaN, Infinity]) expect(buildCards({ ...stats, total }, themes[0])).toEqual([]);
  });


  it('shows a same-day fastest finish without claiming zero reading time', () => {
    const stats = buildRecap([{ ...read, startedAt: read.finishedAt }], { year: 2026 });
    expect(stats.fastest).toEqual({ title: 'A book', days: 0 });
    for (const theme of themes) {
      const card = buildCards(stats, theme).find((card) => card.id === 'fastest');
      expect(card?.description).toBe('A book: finished the same day.');
      expect(card?.svg).toContain('Same day');
      expect(card?.svg).not.toMatch(/0 days|0 hours|0 minutes/);
    }
    for (const days of [-1, NaN, Infinity]) {
      expect(buildCards({ ...stats, fastest: { title: 'Invalid', days } }, themes[0]).some((card) => card.id === 'fastest')).toBe(false);
    }
  });

  it('preserves small positive listening values instead of rounding them to zero', () => {
    const cards = buildCards({ ...sparse(), minutes: 1 }, themes[0]);
    expect(cards.find((card) => card.id === 'time')?.description).toBe('<0.1 hours listened.');
    expect(cards.at(-1)?.description).toContain('<0.1 hours listened');
    expect(cards.find((card) => card.id === 'time')?.svg).toContain('&lt;0.1');
  });

  it('builds separate listening and page stories with a final shareable summary', () => {
    const stats = { ...sparse(), pages: 300, runtimeMinutes: 600, runtimeKnown: 1, uniqueAuthors: 3, uniqueGenres: 2,
      newAuthors: ['A', 'B'], newGenres: ['Fantasy'], abandoned: 2 };
    const cards = buildCards(stats, themes[0], {}, true);
    expect(cards.find((card) => card.id === 'time')?.description).toBe('10 audio hours · estimated.');
    expect(cards.find((card) => card.id === 'pages')?.description).toBe('300 pages read.');
    expect(cards.at(-2)?.id).toBe('total');
    expect(cards.at(-2)?.description).toContain('2 abandoned');
    expect(cards.at(-1)?.id).toBe('summary');
    expect(cards.at(-1)?.description.split('. ')).toHaveLength(9);
    expect(buildCards(stats, themes[0]).find((card) => card.id === 'total')?.description).not.toContain('abandoned');
  });
});

describe('story navigation', () => {
  it('clamps navigation and survives a shrinking or empty sequence', () => {
    expect(storyIndex(0, 4, -1)).toBe(0);
    expect(storyIndex(3, 4, 1)).toBe(3);
    expect(storyIndex(1, 4, 1)).toBe(2);
    expect(storyIndex(12, 3)).toBe(2);
    expect(storyIndex(12, 0)).toBe(0);
  });
  it('accepts deliberate horizontal swipes without intercepting taps or vertical scrolling', () => {
    expect(swipeStep(-80, 10)).toBe(1);
    expect(swipeStep(80, -10)).toBe(-1);
    expect(swipeStep(20, 0)).toBe(0);
    expect(swipeStep(-60, 90)).toBe(0);
    expect(swipeStep(45, 40)).toBe(0);
  });
});

describe('Ripple recap theme', () => {
  const ripple = themes.find((theme) => theme.id === 'ripple')!;

  it('keeps the same facts and story order as the original themes, with self-contained layered artwork', () => {
    const stats = { ...sparse(), pages: 12345, minutes: 7200, uniqueAuthors: 24, uniqueGenres: 3,
      newAuthors: ['Mira', 'Cass'], newGenres: ['Fantasy'] };
    const cards = buildCards(stats, ripple);
    expect(cards.map(({ id, description }) => ({ id, description })))
      .toEqual(buildCards(stats, themes[0]).map(({ id, description }) => ({ id, description })));
    const summary = cards.at(-1)!;
    expect(summary.svg.match(/data-stat-tile=/g)).toHaveLength(7);
    expect(summary.svg).toContain('12,345');
    expect(summary.svg).toContain('ripple-icon-time');
    for (const card of cards) {
      expect(card.svg).toContain('<linearGradient');
      expect(card.svg).toContain('<radialGradient');
      expect(card.svg).toContain('width="1080" height="1920"');
      const definitions = [...card.svg.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
      const references = [...card.svg.matchAll(/(?:url\(#|href="#)([^)"]+)/g)].map((match) => match[1]);
      expect(new Set(definitions).size).toBe(definitions.length);
      expect(references.every((id) => definitions.includes(id))).toBe(true);
      expect(card.svg).not.toMatch(/NaN|Infinity|<script|foreignObject/);
    }
    expect(cards.find((card) => card.id === 'time')?.svg).not.toContain('data-stat-tile=');
  });

  it('omits empty facts and lets an odd final mini-card span the row', () => {
    const sparseCards = buildCards(sparse(), ripple);
    expect(sparseCards.at(-1)?.svg.match(/data-stat-tile=/g)).toHaveLength(1);
    expect(buildCards({ ...sparse(), total: 0 }, ripple)).toEqual([]);
    const cards = buildCards({ ...sparse(), pages: 320, uniqueAuthors: 2 }, ripple);
    const summary = cards.at(-1)!;
    expect(summary.svg.match(/data-stat-tile=/g)).toHaveLength(3);
    expect(summary.svg).toContain('width="904" height="232"');
    expect(summary.description).not.toMatch(/0 hours|new authors|new genres/);
  });

  it('keeps quarterly labels, long titles, escaped names and every available cover', () => {
    const title = 'An extraordinarily long book title about a library beyond the stars & the sea <volume one>';
    const cover = 'https://covers.openlibrary.org/b/id/42-M.jpg';
    const entries = Array.from({ length: 85 }, (_, i) => ({ ...read, id: `r${i}`, finishedAt: '2026-01-12', coverUrls: [cover],
      work: { ...read.work, title: `${title} ${i}`, authors: ['Mira & Cass'], genres: ['Fantasy'] } }));
    const stats = buildRecap(entries, { year: 2026, quarter: 1 });
    const cards = buildCards(stats, ripple, { [cover]: 'data:image/jpeg;base64,YQ==' });
    expect(cards.filter((card) => card.id.startsWith('covers-'))).toHaveLength(2);
    expect(cards.at(-1)?.svg).toContain('Q1 2026 recap.');
    expect(cards.find((card) => card.id === 'authors')?.svg).toContain('Mira &amp; Cass');
    expect(cards.filter((card) => card.id.startsWith('covers-')).flatMap((card) => card.description.split('. '))).toHaveLength(85);
    expect(cards.every((card) => !card.svg.includes('<volume one>'))).toBe(true);
    for (const theme of themes.slice(0, 2)) expect(buildCards(stats, theme).at(-1)?.svg).not.toContain('<linearGradient');
  });
});
