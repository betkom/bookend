import type { RecapStats } from './data';

export type StatIcon = 'book' | 'time' | 'pages' | 'authors' | 'discoveries' | 'genres';
export interface SummaryMetric {
  id: string;
  value: number;
  label: string;
  icon: StatIcon;
}

const positive = (value: number) => Number.isFinite(value) && value > 0;

/** Give distinct subjects room before adding another view of the same subject. */
export function summaryMetrics(stats: RecapStats, showAbandoned = false): SummaryMetric[] {
  const primary: SummaryMetric[] = [
    { id: 'started', value: stats.started, label: stats.started === 1 ? 'book started' : 'books started', icon: 'book' },
    { id: 'hours', value: (stats.minutes + stats.runtimeMinutes) / 60, label: stats.runtimeKnown ? 'audio hours · estimated' : 'hours listened', icon: 'time' },
    { id: 'pages', value: stats.pages, label: stats.estimatedPages ? 'pages read · estimated' : 'pages read', icon: 'pages' },
    { id: 'unique-authors', value: stats.uniqueAuthors, label: stats.uniqueAuthors === 1 ? 'unique author' : 'unique authors', icon: 'authors' },
    { id: 'unique-genres', value: stats.uniqueGenres, label: stats.uniqueGenres === 1 ? 'unique genre' : 'unique genres', icon: 'genres' },
  ];
  const additional: SummaryMetric[] = [
    { id: 'in-progress', value: stats.inProgress, label: stats.inProgress === 1 ? 'book in progress' : 'books in progress', icon: 'book' },
    ...(showAbandoned ? [{ id: 'abandoned', value: stats.abandoned, label: stats.abandoned === 1 ? 'book abandoned' : 'books abandoned', icon: 'book' as const }] : []),
  ];
  // When every author/genre is new, repeating the unique total adds little information.
  if (stats.newAuthors.length < stats.uniqueAuthors) additional.push({ id: 'new-authors', value: stats.newAuthors.length,
    label: stats.newAuthors.length === 1 ? 'new author' : 'new authors', icon: 'discoveries' });
  if (stats.newGenres.length < stats.uniqueGenres) additional.push({ id: 'new-genres', value: stats.newGenres.length,
    label: stats.newGenres.length === 1 ? 'new genre' : 'new genres', icon: 'genres' });
  return [...primary, ...additional].filter((metric) => positive(metric.value)).slice(0, 8);
}
