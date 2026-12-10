import { expect, it } from 'vitest';
import { coverCollagePages } from './collage';

it.each(Array.from({ length: 56 }, (_, i) => i + 1))('fills one canvas exactly with %i cover images', (count) => {
  const pages = coverCollagePages(count);
  expect(pages).toHaveLength(1);
  const cells = pages[0].cells;
  expect(cells).toHaveLength(count);
  expect(pages[0].start).toBe(0);
  expect(cells.reduce((area, cell) => area + cell.width * cell.height, 0)).toBe(1080 * 1920);
  for (const [index, cell] of cells.entries()) {
    expect(Object.values(cell).every(Number.isInteger)).toBe(true);
    expect(cell.width).toBeGreaterThan(0);
    expect(cell.height).toBeGreaterThan(0);
    expect(cell.x).toBeGreaterThanOrEqual(0);
    expect(cell.y).toBeGreaterThanOrEqual(0);
    expect(cell.x + cell.width).toBeLessThanOrEqual(1080);
    expect(cell.y + cell.height).toBeLessThanOrEqual(1920);
    for (const other of cells.slice(index + 1)) {
      const overlapWidth = Math.min(cell.x + cell.width, other.x + other.width) - Math.max(cell.x, other.x);
      const overlapHeight = Math.min(cell.y + cell.height, other.y + other.height) - Math.max(cell.y, other.y);
      expect(overlapWidth <= 0 || overlapHeight <= 0).toBe(true);
    }
  }
});

it('gives small collections larger covers and adapts the arrangement rather than leaving blank cells', () => {
  expect(coverCollagePages(1)[0].cells).toEqual([{ x: 0, y: 0, width: 1080, height: 1920 }]);
  const five = coverCollagePages(5)[0].cells;
  expect(five.every((cell) => cell.width >= 400)).toBe(true);
  expect(new Set(five.map((cell) => cell.width)).size).toBeGreaterThan(1);
  const thirteen = coverCollagePages(13)[0].cells;
  expect(new Set(thirteen.map((cell) => `${cell.width}x${cell.height}`)).size).toBeGreaterThan(1);
  const fortyThree = coverCollagePages(43);
  expect(fortyThree).toHaveLength(1);
  expect(fortyThree[0].cells.every((cell) => Math.abs(cell.width / cell.height - 2 / 3) < .05)).toBe(true);
});

it.each<[number, number[]]>([[57, [29, 28]], [85, [43, 42]], [113, [38, 38, 37]], [129, [43, 43, 43]]])(
  'balances %i covers across pages', (count, expected) => {
    const pages = coverCollagePages(count);
    expect(pages.map((page) => page.cells.length)).toEqual(expected);
    const covered = pages.flatMap((page) => page.cells.map((_, index) => page.start + index));
    expect(covered).toEqual(Array.from({ length: count }, (_, index) => index));
    for (const page of pages) expect(page.cells.reduce((area, cell) => area + cell.width * cell.height, 0)).toBe(1080 * 1920);
    expect(coverCollagePages(count)).toEqual(pages);
  },
);

it.each([0, -1, .5, NaN, Infinity])('omits invalid or empty cover counts: %s', (count) => {
  expect(coverCollagePages(count)).toEqual([]);
});
