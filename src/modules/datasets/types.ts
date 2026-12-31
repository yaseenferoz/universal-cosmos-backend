import type { JsonValue } from '../catalogs/types.js';

export const DATASET_KEYS = ['stars', 'exoplanets', 'galaxies', 'nebulae', 'clusters'] as const;
export type DatasetKey = typeof DATASET_KEYS[number];
export type DatasetObjectType = 'STAR' | 'EXOPLANET' | 'GALAXY' | 'NEBULA' | 'CLUSTER';
export type JsonObject = { [key: string]: JsonValue };

/** ICRS position. Distance in parsecs; null when not measured (or for the Sun, the origin). */
export interface IcrsPosition { rightAscension: number; declination: number; distance: number | null }

/**
 * One catalogue entry as stored in PostgreSQL: identity, ICRS coordinates and its measured
 * properties (descriptive keys with units in the name, e.g. `radiusPc`, `absoluteMagnitudeV`).
 */
export interface DatasetRecord {
  /** Stable within the dataset (catalogue index or designation). */
  key: string;
  /** Position in the published catalogue order (snapshots keep it). */
  order: number;
  name: string;
  objectType: DatasetObjectType;
  parentKey: string | null;
  coordinates: IcrsPosition | null;
  spectralClass: string | null;
  properties: JsonObject;
}

export interface DatasetBundle {
  key: DatasetKey;
  title: string;
  /** Provenance: sources, retrieval dates, acknowledgements and catalogue-level notes. */
  meta: JsonObject;
  records: DatasetRecord[];
}

/** A file in the frontend's compact formats, rebuilt from stored records. */
export interface DatasetFile { path: string; contentType: string; body: Buffer }

export interface DatasetCodec {
  key: DatasetKey;
  title: string;
  /** Published paths, relative to the frontend's public directory (e.g. `deep/nebulae.json`). */
  files: readonly string[];
  decode(files: ReadonlyMap<string, Buffer>): DatasetBundle;
  encode(bundle: DatasetBundle): DatasetFile[];
}
