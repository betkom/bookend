export interface CollageCell { x: number; y: number; width: number; height: number }
export interface CollagePage { start: number; cells: CollageCell[] }

const WIDTH = 1080, HEIGHT = 1920;
const COVER_ASPECT = 2 / 3;
// About seven covers across keeps artwork readable at the exported resolution.
const PAGE_LIMIT = 56;

/** Fill the canvas with balanced strips, choosing the closest fit to portrait cover art. */
function pageCells(count: number): CollageCell[] {
  let best: { counts: number[]; horizontal: boolean; score: number } | undefined;
  for (const horizontal of [true, false]) {
    for (let strips = 1; strips <= count; strips++) {
      const counts = Array.from({ length: strips }, (_, i) => Math.floor(count / strips) + Number(i < count % strips));
      // Give strips with fewer covers more space, keeping every cell's aspect consistent.
      const weight = counts.reduce((sum, amount) => sum + 1 / amount, 0);
      const aspect = WIDTH / HEIGHT * (horizontal ? weight : 1 / weight);
      // Slightly favour similarly sized covers when two arrangements fit equally well.
      const score = Math.abs(Math.log(aspect / COVER_ASPECT)) + Math.log(counts[0] / counts[counts.length - 1]) * .03;
      if (!best || score < best.score) best = { counts, horizontal, score };
    }
  }
  if (!best) return [];
  const { counts, horizontal } = best;
  const totalWeight = counts.reduce((sum, amount) => sum + 1 / amount, 0);
  const cells: CollageCell[] = [];
  let usedWeight = 0, stripStart = 0;
  for (const [strip, amount] of counts.entries()) {
    usedWeight += 1 / amount;
    const stripExtent = horizontal ? HEIGHT : WIDTH;
    const stripEnd = strip === counts.length - 1 ? stripExtent : Math.round(stripExtent * usedWeight / totalWeight);
    const cellExtent = horizontal ? WIDTH : HEIGHT;
    for (let index = 0; index < amount; index++) {
      // Adjacent images share integer pixel boundaries, avoiding seams in PNG exports.
      const start = Math.round(index * cellExtent / amount), end = Math.round((index + 1) * cellExtent / amount);
      cells.push(horizontal
        ? { x: start, y: stripStart, width: end - start, height: stripEnd - stripStart }
        : { x: stripStart, y: start, width: stripEnd - stripStart, height: end - start });
    }
    stripStart = stripEnd;
  }
  return cells;
}

/** Balance large collections across pages rather than leaving a tiny final page. */
export function coverCollagePages(count: number): CollagePage[] {
  if (!Number.isSafeInteger(count) || count <= 0) return [];
  const pageCount = Math.ceil(count / PAGE_LIMIT);
  let start = 0;
  return Array.from({ length: pageCount }, (_, page) => {
    const size = Math.floor(count / pageCount) + Number(page < count % pageCount);
    const result = { start, cells: pageCells(size) };
    start += size;
    return result;
  });
}
