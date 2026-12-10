import type { Importer, SourceId } from './types';
import { libbyImporter } from './libby';
import { spotifyImporter } from './spotify';
import { audibleImporter } from './audible';

/** All file importers available in the app. Add new sources here. */
export const importers: Importer[] = [libbyImporter, spotifyImporter, audibleImporter];

export const importerFor = (source: SourceId) => importers.find((i) => i.source === source);

export * from './types';

