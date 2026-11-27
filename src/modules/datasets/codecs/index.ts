import type { DatasetCodec, DatasetKey } from '../types.js';
import { clustersCodec, galaxiesCodec, nebulaeCodec } from './deepSky.js';
import { exoplanetsCodec } from './exoplanets.js';
import { starsCodec } from './stars.js';

export const DATASET_CODECS: Readonly<Record<DatasetKey, DatasetCodec>> = {
  stars: starsCodec,
  exoplanets: exoplanetsCodec,
  galaxies: galaxiesCodec,
  nebulae: nebulaeCodec,
  clusters: clustersCodec,
};

/** Codec that publishes a given file path (e.g. `deep/nebulae.json`), or undefined. */
export function codecForFile(path: string): DatasetCodec | undefined {
  return Object.values(DATASET_CODECS).find((codec) => codec.files.includes(path));
}
