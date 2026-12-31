import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import { z } from 'zod';
import { DATASET_CODECS } from '../modules/datasets/codecs/index.js';
import { PrismaDatasetRepository, type DatasetProvenance } from '../modules/datasets/datasets.repository.js';
import { DATASET_KEYS, type DatasetKey } from '../modules/datasets/types.js';

/** Provider-level provenance per dataset (record-level sources stay in each record and the dataset meta). */
const PROVENANCE: Record<DatasetKey, DatasetProvenance> = {
  stars: { provider: 'HYG Database (David Nash, astronexus.com)', sourceUrl: 'https://www.astronexus.com/projects/hyg', license: 'CC BY-SA 4.0', attribution: 'HYG v4.1: Hipparcos, Yale Bright Star and Gliese catalogues, compiled by David Nash.', dataVersion: 'HYG v4.1' },
  exoplanets: { provider: 'NASA Exoplanet Archive (Caltech/IPAC)', sourceUrl: 'https://exoplanetarchive.ipac.caltech.edu/', license: null, attribution: 'This research has made use of the NASA Exoplanet Archive, which is operated by the California Institute of Technology, under contract with the National Aeronautics and Space Administration under the Exoplanet Exploration Program.', dataVersion: 'Planetary Systems Composite Parameters' },
  galaxies: { provider: 'VizieR (CDS) catalogues: Karachentsev+ 2013, Huchra+ 2012, Tully+ 2023; OpenNGC', sourceUrl: 'https://vizier.cds.unistra.fr/', license: null, attribution: 'UNGC (Karachentsev et al. 2013), 2MASS Redshift Survey (Huchra et al. 2012), Cosmicflows-4 (Tully et al. 2023), 2MASS XSC; names from OpenNGC (M. Verga, CC BY-SA 4.0).', dataVersion: null },
  nebulae: { provider: 'VizieR and SIMBAD (CDS); OpenNGC', sourceUrl: 'https://vizier.cds.unistra.fr/', license: null, attribution: 'Chornay & Walton 2021; Anderson et al. 2014 (WISE HII); Green 2025 (SNRs); SIMBAD literature distances; OpenNGC (M. Verga, CC BY-SA 4.0).', dataVersion: null },
  clusters: { provider: 'VizieR (CDS) catalogues: Hunt & Reffert 2023, Harris, Vasiliev & Baumgardt 2021', sourceUrl: 'https://vizier.cds.unistra.fr/', license: null, attribution: 'Hunt & Reffert 2023 (Gaia DR3 clusters); Harris globular cluster catalogue; Vasiliev & Baumgardt 2021 (Gaia EDR3 parallaxes); names from OpenNGC.', dataVersion: null },
};

/**
 * Import prepared catalogue files (the frontend's public/stars and public/deep) into PostgreSQL.
 * Each dataset is validated, converted to ICRS records and replaced atomically; with no client
 * (dry run) the files are only validated and round-tripped.
 */
export async function importDatasets(prisma: PrismaClient | null, keyArgument: string, directory: string, logger: Logger): Promise<void> {
  const keys = keyArgument === 'all' ? [...DATASET_KEYS] : [z.enum(DATASET_KEYS).parse(keyArgument)];
  const repository = prisma ? new PrismaDatasetRepository(prisma) : null;
  for (const key of keys) {
    const codec = DATASET_CODECS[key];
    const files = new Map(codec.files.map((path) => [path, readFileSync(resolve(directory, path))] as const));
    const bundle = codec.decode(files);
    // Encoding must succeed and preserve every record before anything is written.
    const roundTrip = codec.decode(new Map(codec.encode(bundle).map((file) => [file.path, file.body] as const)));
    if (roundTrip.records.length !== bundle.records.length) throw new Error(`Dataset ${key} does not round-trip`);
    if (!repository) {
      logger.info({ dataset: key, records: bundle.records.length }, 'Dataset validated (dry run)');
      continue;
    }
    const started = Date.now();
    const summary = await repository.replace(bundle, PROVENANCE[key]);
    logger.info({ dataset: key, records: summary.recordCount, version: summary.version, seconds: Math.round((Date.now() - started) / 1000) }, 'Dataset imported');
  }
}

export async function touchDataset(prisma: PrismaClient, keyArgument: string, logger: Logger): Promise<void> {
  const key = z.enum(DATASET_KEYS).parse(keyArgument);
  const version = await new PrismaDatasetRepository(prisma).touch(key);
  if (version === null) throw new Error(`Dataset ${key} has not been imported`);
  logger.info({ dataset: key, version }, 'Dataset version bumped; snapshots rebuild on next request');
}
