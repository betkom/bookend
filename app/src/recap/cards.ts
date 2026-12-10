import { periodLabel, type RecapStats } from './data';
import paper from '../../../themes/paper/theme.json';
import midnight from '../../../themes/midnight/theme.json';
import ripple from '../../../themes/ripple/theme.json';
import rippleIcons from '../../../themes/ripple/icons.svg?raw';
import { summaryMetrics, type StatIcon } from './summary';

export type Theme = typeof paper & {
  backgroundStyle?: string;
  gradientTop?: string;
  gradientMiddle?: string;
  highlight?: string;
  headerInk?: string;
};
export const themes: Theme[] = [paper, midnight, ripple];
interface SmallMetric { id?: string; value: number; label: string; icon?: StatIcon }
export interface RecapCard { id: string; title: string; description: string; svg: string }
export const escapeXml = (value: string | number) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

const positive = (value: number) => Number.isFinite(value) && value > 0;

const number = (value: number) => value > 0 && value < 0.1 ? '<0.1' : new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value);

const bookCount = (count: number) => `${number(count)} ${count === 1 ? 'book' : 'books'}`;
const statSymbols = rippleIcons.replace(/<svg[^>]*>/, '').replace('</svg>', '');

/** Only usable, positive facts enter the story or its exported images. */
export function buildCards(stats: RecapStats, theme: Theme, covers: Record<string, string> = {}, showAbandoned = false, fontCss = ''): RecapCard[] {
  if (!positive(stats.total)) return [];
  const cards: RecapCard[] = [];
  const layered = theme.backgroundStyle === 'ripple';
  const text = (value: string | number, x: number, y: number, size = 36, color = theme.ink, display = false) =>
    `<text x="${x}" y="${y}" fill="${color}" font-family="Inter Variable, Arial, sans-serif" font-weight="${display ? 900 : 400}" font-style="${display ? 'italic' : 'normal'}" font-size="${size}">${escapeXml(value)}</text>`;

  const wrapRows = (value: string, max: number) => {
    const words = value.split(/\s+/); const rows: string[] = []; let row = '';
    for (const word of words) {
      const clipped = word.length > max ? `${word.slice(0, max - 1)}…` : word;
      if (row && (row + ' ' + clipped).length > max) { rows.push(row); row = clipped; } else row += (row ? ' ' : '') + clipped;
    }
    if (row) rows.push(row);
    return rows;
  };

  const lines = (value: string, y: number, size = 64, max = 25, x = 88, count = 3, display = false, color = theme.ink) => {
    const rows = wrapRows(value, max);
    return rows.slice(0, count).map((r, i) => text(i === count - 1 && rows.length > count ? r.slice(0, -1) + '…' : r, x, y + i * size * 1.18, size, color, display)).join('');
  };

  const rippleBackground = (id: string) => {
    const key = `ripple-${id}`;
    const top = theme.gradientTop ?? theme.accent;
    const middle = theme.gradientMiddle ?? theme.accent;
    const highlight = theme.highlight ?? theme.background;
    return `<defs>
      <linearGradient id="${key}-sky" x2="0.15" y2="1"><stop stop-color="${top}"/><stop offset=".46" stop-color="${middle}"/><stop offset=".67" stop-color="${theme.background}"/><stop offset="1" stop-color="${theme.background}"/></linearGradient>
      <radialGradient id="${key}-light" cx=".8" cy=".3" r=".8"><stop stop-color="${highlight}" stop-opacity=".45"/><stop offset="1" stop-color="${highlight}" stop-opacity="0"/></radialGradient>
      ${statSymbols}
    </defs>
    <rect width="1080" height="1920" fill="url(#${key}-sky)"/>
    <rect width="1080" height="1920" fill="url(#${key}-light)"/>
    <g fill="none" stroke="${highlight}" transform="rotate(-24 540 650)">
      <ellipse cx="540" cy="650" rx="250" ry="360" stroke-width="70" opacity=".12"/>
      <ellipse cx="540" cy="650" rx="410" ry="550" stroke-width="92" opacity=".1"/>
      <ellipse cx="540" cy="650" rx="610" ry="770" stroke-width="110" opacity=".08"/>
    </g>`;
  };

  const add = (id: string, title: string, headline: string, body: string, description: string) => {
    const backdrop = layered ? rippleBackground(id) + (id === 'summary' ? ''
      : `<rect x="56" y="624" width="968" height="1192" rx="48" fill="${theme.gradientTop ?? theme.ink}" opacity=".16"/><rect x="56" y="608" width="968" height="1192" rx="48" fill="${theme.surface}"/>`)
      : `${id === 'summary' ? `<defs>${statSymbols}</defs>` : ''}<rect width="1080" height="1920" fill="${theme.background}"/><rect x="32" y="32" width="1016" height="1856" rx="44" fill="${theme.surface}"/>`;
    const headerInk = layered ? theme.headerInk ?? theme.ink : theme.muted;
    cards.push({ id, title, description, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920"><style>${fontCss}</style>${backdrop}${text(periodLabel(stats.period), 88, 145, 34, headerInk)}${text('Bookend', 788, 145, 38, layered ? headerInk : theme.accent, true)}${lines(headline, 340, 88, 20, 88, 3, true, layered ? headerInk : theme.ink)}${body}</svg>` });
  };

  const hero = (value: string | number, label: string, y = 1000) => text(value, 76, y, String(value).length > 5 ? 180 : 280, theme.accent, true)
    + lines(label, y + 120, 46, 36, 88, 2);

  const smallMetrics = (metrics: SmallMetric[], y: number, tiled = layered) => {
    const known = metrics.filter((metric) => positive(metric.value));
    if (!tiled) return known.map((metric, i) => text(number(metric.value), 88 + i % 2 * 480, y + Math.floor(i / 2) * 250, 100, theme.accent, true)
      + lines(metric.label, y + 75 + Math.floor(i / 2) * 250, 32, 22, 88 + i % 2 * 480, 2)).join('');
    if (!known.length) return '';
    const rows = Math.ceil(known.length / 2), gap = 24;
    const height = Math.min(232, (720 - (rows - 1) * gap) / rows);
    const gridTop = Math.min(y - 100, 1800 - rows * height - (rows - 1) * gap);
    const dense = height < 200;
    return known.map((metric, i) => {
      // An odd final fact spans the row, so sparse recaps never leave an empty tile.
      const wide = known.length % 2 === 1 && i === known.length - 1;
      const x = 88 + i % 2 * 464, top = gridTop + Math.floor(i / 2) * (height + gap);
      const width = wide ? 904 : 440;
      const icon = metric.icon ?? 'book';
      const colors: Record<StatIcon, string> = { book: '#1767bc', time: '#087c9d', pages: '#b85b0c', authors: '#16815e', discoveries: '#ad5c08', genres: '#8251b5' };
      const value = number(metric.value);
      const offset = dense ? 100 : 124;
      const valueSize = Math.min(dense ? 58 : 72, Math.floor((width - offset - 28) / (value.length * .68)));
      const iconColor = layered ? colors[icon] : theme.accent;
      const fill = layered ? theme.surface : theme.background;
      const radius = dense ? 28 : 36;
      return `<g data-stat-tile="${icon}"${metric.id ? ` data-summary-stat="${metric.id}"` : ''}><rect x="${x}" y="${top + 8}" width="${width}" height="${height}" rx="${radius}" fill="${theme.accent}" opacity=".12"/><rect x="${x}" y="${top}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" stroke="${theme.line}" stroke-width="2"/>`
        + `<rect x="${x + 24}" y="${top + (dense ? 24 : 48)}" width="${dense ? 52 : 68}" height="${dense ? 52 : 68}" rx="${dense ? 16 : 20}" fill="${iconColor}" opacity=".12"/><use href="#ripple-icon-${icon}" x="${x + (dense ? 34 : 38)}" y="${top + (dense ? 34 : 62)}" width="${dense ? 32 : 40}" height="${dense ? 32 : 40}" color="${iconColor}"/>`
        + text(value, x + offset, top + (dense ? 67 : 108), valueSize, layered ? theme.ink : theme.accent, true)
        + lines(metric.label, top + (dense ? 112 : 162), 32, wide ? 40 : 18, x + offset, 2, false, theme.muted) + '</g>';
    }).join('');
  };

  const formatLabels = { paper: 'Paper', ebook: 'Ebook', audio: 'Audiobook' };
  const formats = Object.entries(stats.formats).filter(([, count]) => positive(count));
  if (formats.length) add('formats', 'Reading formats', formats.length === 1 ? 'Your reading format.' : 'Your reading formats.', formats.map(([format, count], i) => {
    const y = 760 + i * 310;
    return text(bookCount(count), 88, y, 110, theme.accent, true) + text(formatLabels[format as keyof typeof formatLabels], 88, y + 82, 44)
      + `<path d="M88 ${y + 120}h${Math.round(904 * count / stats.total)}" stroke="${theme.ink}" stroke-width="8" stroke-linecap="round"/>`;
  }).join(''), formats.map(([format, count]) => `${bookCount(count)} in ${formatLabels[format as keyof typeof formatLabels]}`).join('. '));

  const audioMinutes = stats.minutes + stats.runtimeMinutes;
  if (positive(audioMinutes)) {
    const hours = audioMinutes / 60;
    const label = stats.runtimeKnown ? 'audio hours · estimated' : 'hours listened';
    add('time', 'Listening time', 'Your listening time.', hero(number(hours), label), `${number(hours)} ${label}.`);
  }
  if (positive(stats.pages)) {
    const label = stats.estimatedPages ? 'pages read · estimated' : 'pages read';
    add('pages', 'Pages read', 'You read.', hero(number(stats.pages), label), `${number(stats.pages)} ${label}.`);
  }

  const genres = stats.genres.filter(([name, count]) => name.trim() && name.toLowerCase() !== 'uncategorised' && positive(count)).slice(0, 3);
  if (genres.length) add('genres', 'Top genres', 'Your top genres.', genres.map(([name, count], i) => {
    const y = 740 + i * 310;
    const size = i === 0 ? 74 : 52;
    const max = i === 0 ? 20 : 28;
    const rows = Math.min(wrapRows(name, max).length, 2);
    const countY = y + (rows - 1) * size * 1.18 + 64;
    return lines(name, y, size, max, 88, 2, i === 0) + text(bookCount(count), 88, countY, 38, theme.accent);
  }).join(''), genres.map(([name, count]) => `${name}: ${bookCount(count)}`).join('. '));
  const authors = stats.authors.filter(([name, count]) => name.trim() && positive(count)).slice(0, 3);
  if (authors.length) add('authors', 'Top authors', 'Your top authors.', authors.map(([name, count], i) => {
    const y = 740 + i * 310;
    const size = i === 0 ? 74 : 52;
    const max = i === 0 ? 20 : 28;
    const rows = Math.min(wrapRows(name, max).length, 2);
    const countY = y + (rows - 1) * size * 1.18 + 64;
    return lines(name, y, size, max, 88, 2, i === 0) + text(bookCount(count), 88, countY, 38, theme.accent);
  }).join(''), authors.map(([name, count]) => `${name}: ${bookCount(count)}`).join('. '));

  const discoveries = ([
    { value: stats.newAuthors.length, label: 'new authors', icon: 'discoveries' }, { value: stats.newGenres.length, label: 'new genres', icon: 'genres' },
    { value: stats.uniqueAuthors, label: 'unique authors', icon: 'authors' }, { value: stats.uniqueGenres, label: 'genres read', icon: 'genres' },
  ] satisfies SmallMetric[]).filter((metric) => positive(metric.value));
  if (discoveries.length) {
    const [lead, ...rest] = discoveries;
    add('discoveries', 'Discoveries', lead.label.startsWith('new ') ? 'New discoveries.' : 'Authors and genres.', hero(number(lead.value), lead.label, 920) + smallMetrics(rest, 1320), discoveries.map((metric) => `${number(metric.value)} ${metric.label}`).join('. '));
  }
  if (positive(stats.sources.libby)) add('library', 'Library books', 'From your library.', hero(stats.sources.libby, 'books finished through Libby'), `${bookCount(stats.sources.libby)} finished through Libby.`);

  if (stats.longest && positive(stats.longest.pages)) add('longest', 'Longest book', 'Your longest book.', hero(number(stats.longest.pages), 'pages', 900)
    + lines(stats.longest.title, 1350, 62, 28, 88, 3), `${stats.longest.title}: ${number(stats.longest.pages)} pages.`);
  if (stats.fastest && Number.isFinite(stats.fastest.days) && stats.fastest.days >= 0) {
    const days = stats.fastest.days;
    const value = days === 0 ? 'Same day' : days >= 1 ? number(days) : days * 24 >= 1 ? number(days * 24) : days * 1440 >= 1 ? number(days * 1440) : '<1';
    const unit = days >= 1 ? 'days' : days * 24 >= 1 ? 'hours' : 'minutes';
    add('fastest', 'Fastest finish', 'Your fastest finish.', hero(value, days === 0 ? '' : unit, 900) + lines(stats.fastest.title, 1350, 62, 28, 88, 3), days === 0 ? `${stats.fastest.title}: finished the same day.` : `${stats.fastest.title}: ${value} ${unit}.`);
  }
  if (stats.busiest && positive(stats.busiest[1])) {
    const monthName = (month: string) => new Date(month + '-01T00:00:00Z').toLocaleDateString('en', { month: 'long', timeZone: 'UTC' });
    const month = monthName(stats.busiest[0]);
    const months = stats.busiestMonths.filter(([, count]) => positive(count));
    const tied = months.length > 1 && months[1][1] === stats.busiest[1];
    const headline = `${month} was ${tied ? 'one of your busiest months.' : 'your busiest month.'}`;
    const quips = ['You were on a roll!', 'Your bookmark barely got a break.', 'One more chapter? Make it a book.', 'A good month to get lost in a book.'];
    // Stable for this period and winner, so the preview and shared image always agree.
    const quip = quips[(stats.period.year + Number(stats.busiest[0].slice(5, 7)) + stats.busiest[1]) % quips.length];
    const ranking = months.map(([key, count], i) => {
      const y = 1200 + i * 176;
      return `<g data-month-rank="${i + 1}"><rect x="88" y="${y}" width="904" height="148" rx="28" fill="${theme.background}"/>`
        + `<circle cx="152" cy="${y + 74}" r="36" fill="${theme.accent}" opacity=".12"/>`
        + `<g text-anchor="middle">${text(i + 1, 152, y + 88, 40, theme.accent, true)}</g>`
        + text(monthName(key), 220, y + 88, 44)
        + `<g text-anchor="end">${text(bookCount(count), 952, y + 88, 44, theme.accent, true)}</g></g>`;
    }).join('');
    const rankingLabel = months.length === 1 ? 'Your reading month' : `Your top ${months.length} months`;
    add('busiest', 'Busiest month', headline, lines(quip, 770, 66, 25, 88, 3, true)
      + text(`${bookCount(stats.busiest[1])} finished`, 88, 1040, 44, theme.accent)
      + text(rankingLabel, 88, 1140, 36, theme.muted) + ranking,
    `${headline} ${quip} ${bookCount(stats.busiest[1])} finished. ${rankingLabel}: ${months.map(([key, count]) => `${monthName(key)}, ${bookCount(count)}`).join('; ')}.`);
  }

  // Image-only, edge-to-edge artwork. Missing art stays in the totals, not as a text tile.
  const artwork = stats.finished.flatMap((entry) => {
    const cover = (entry.coverUrls ?? (entry.work.coverUrl ? [entry.work.coverUrl] : []))
      .map((url) => covers[url]).find((data) => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(data ?? ''));
    return cover ? [{ title: entry.work.title, cover }] : [];
  });
  const columns = 6, rows = 7, perPage = columns * rows;
  for (let page = 0; page < Math.ceil(artwork.length / perPage); page++) {
    const entries = artwork.slice(page * perPage, (page + 1) * perPage);
    const width = 1080 / columns, height = 1920 / rows;
    const wall = entries.map((entry, i) => `<image x="${i % columns * width}" y="${Math.floor(i / columns) * height}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" href="${entry.cover}"/>`).join('');
    cards.push({ id: `covers-${page + 1}`, title: 'Book cover collage', description: entries.map((entry) => entry.title).join('. '),
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920"><rect width="1080" height="1920" fill="${theme.surface}"/>${wall}</svg>` });
  }
  add('total', 'Books finished', 'You finished.', hero(stats.total, stats.total === 1 ? 'book' : 'books')
    + (showAbandoned && positive(stats.abandoned) ? text(`${stats.abandoned} abandoned`, 88, 1500, 36, theme.muted) : ''), `${bookCount(stats.total)} finished${showAbandoned && positive(stats.abandoned) ? `. ${stats.abandoned} abandoned` : ''}.`);

  const summary = summaryMetrics(stats, showAbandoned);
  const summaryHero = layered
    ? `<g text-anchor="middle">${text(number(stats.total), 540, 850, String(stats.total).length > 5 ? 180 : 280, theme.headerInk ?? theme.ink, true)}${text(stats.total === 1 ? 'book finished' : 'books finished', 540, 960, 46, theme.headerInk ?? theme.ink)}</g>`
    : hero(stats.total, stats.total === 1 ? 'book finished' : 'books finished', 850);
  add('summary', 'Recap summary', `${periodLabel(stats.period)} recap.`, summaryHero
    + smallMetrics(summary, 1280, true), [`${bookCount(stats.total)} finished`, ...summary.map((metric) => `${number(metric.value)} ${metric.label}`)].join('. '));
  return cards;
}
