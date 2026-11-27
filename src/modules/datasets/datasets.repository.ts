import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { JsonValue } from '../catalogs/types.js';
import type { DatasetBundle, DatasetKey, DatasetObjectType, DatasetRecord, JsonObject } from './types.js';

export interface DatasetSummary { key: DatasetKey; title: string; version: number; recordCount: number; importedAt: Date; meta: JsonObject }

export interface DatasetRepository {
  /** Replace the dataset's records atomically and bump its version. */
  replace(bundle: DatasetBundle, provenance: DatasetProvenance): Promise<DatasetSummary>;
  load(key: DatasetKey): Promise<DatasetBundle | null>;
  summaries(): Promise<DatasetSummary[]>;
  version(key: DatasetKey): Promise<number | null>;
  /** Bump the version after records were edited in place, so snapshots rebuild. */
  touch(key: DatasetKey): Promise<number | null>;
}

export interface DatasetProvenance { provider: string; sourceUrl: string; license: string | null; attribution: string; dataVersion: string | null }

const CHUNK = 2000;
export const datasetCatalog = (key: DatasetKey) => `dataset:${key}`;

/** Deterministic UUID (name-based, SHA-1, RFC 4122 v5 layout) so re-imports keep object ids. */
export function datasetObjectId(key: DatasetKey, recordKey: string): string {
  const hash = createHash('sha1').update(`universal-cosmos:${key}:${recordKey}`).digest();
  hash[6] = (hash[6]! & 0x0f) | 0x50;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function slug(key: DatasetKey, record: DatasetRecord): string {
  const prefix = record.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 180) || 'object';
  return `${prefix}-${createHash('sha256').update(`${key}:${record.key}`).digest('hex').slice(0, 16)}`;
}

interface Row {
  key: string; name: string; objectType: DatasetObjectType; parentKey: string | null;
  rightAscension: number | null; declination: number | null; distance: number | null;
  spectralClass: string | null; propertiesJson: JsonObject | null;
}

export class PrismaDatasetRepository implements DatasetRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async replace(bundle: DatasetBundle, provenance: DatasetProvenance): Promise<DatasetSummary> {
    const catalog = datasetCatalog(bundle.key);
    const coordinateSource = `${bundle.title} (dataset ${bundle.key})`;
    return this.prisma.$transaction(async (tx) => {
      await tx.celestialObject.deleteMany({ where: { sourceCatalog: catalog } });
      const source = await tx.scientificSource.upsert({
        where: { name: bundle.title },
        create: { name: bundle.title, ...provenance },
        update: provenance,
      });
      const id = (recordKey: string) => datasetObjectId(bundle.key, recordKey);
      // Parents first, so foreign keys hold within each insert.
      const ordered = [...bundle.records].sort((a, b) => Number(a.parentKey !== null) - Number(b.parentKey !== null) || a.order - b.order);
      for (let start = 0; start < ordered.length; start += CHUNK) {
        const chunk = ordered.slice(start, start + CHUNK);
        await tx.celestialObject.createMany({
          data: chunk.map((r) => ({
            id: id(r.key), name: r.name.slice(0, 255), slug: slug(bundle.key, r), objectType: r.objectType,
            parentObjectId: r.parentKey ? id(r.parentKey) : null, sourceCatalog: catalog, sourceCatalogId: r.key,
          })),
        });
        await tx.coordinates.createMany({
          data: chunk.filter((r) => r.coordinates).map((r) => ({
            objectId: id(r.key), rightAscension: r.coordinates!.rightAscension, declination: r.coordinates!.declination,
            distance: r.coordinates!.distance, coordinateFrame: 'ICRS (J2000 equinox)', epoch: null, epochFormat: 'catalogue epoch',
            source: coordinateSource,
          })),
        });
        await tx.physicalProperties.createMany({
          data: chunk.map((r) => ({
            objectId: id(r.key), spectralClass: r.spectralClass?.slice(0, 100) ?? null, source: coordinateSource,
            propertiesJson: { ...r.properties, catalogueOrder: r.order } as Prisma.InputJsonValue,
          })),
        });
        await tx.objectSourceReference.createMany({
          data: chunk.map((r) => ({ objectId: id(r.key), scientificSourceId: source.id, externalIdentifier: r.key.slice(0, 255) })),
        });
      }
      const dataset = await tx.catalogueDataset.upsert({
        where: { key: bundle.key },
        create: { key: bundle.key, title: bundle.title, version: 1, recordCount: bundle.records.length, meta: bundle.meta as Prisma.InputJsonValue },
        update: { title: bundle.title, version: { increment: 1 }, recordCount: bundle.records.length, meta: bundle.meta as Prisma.InputJsonValue, importedAt: new Date() },
      });
      return { ...dataset, key: bundle.key, meta: dataset.meta as JsonObject };
    }, { timeout: 900_000, maxWait: 10_000 });
  }

  async load(key: DatasetKey): Promise<DatasetBundle | null> {
    const dataset = await this.prisma.catalogueDataset.findUnique({ where: { key } });
    if (!dataset) return null;
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT o."sourceCatalogId" AS "key", o."name", o."objectType"::text AS "objectType", parent."sourceCatalogId" AS "parentKey",
             c."rightAscension", c."declination", c."distance", p."spectralClass", p."propertiesJson"
      FROM "CelestialObject" o
      LEFT JOIN "CelestialObject" parent ON parent."id" = o."parentObjectId"
      LEFT JOIN "Coordinates" c ON c."objectId" = o."id"
      LEFT JOIN "PhysicalProperties" p ON p."objectId" = o."id"
      WHERE o."sourceCatalog" = ${datasetCatalog(key)}`;
    const records = rows.map((row): DatasetRecord => {
      const { catalogueOrder, ...properties } = (row.propertiesJson ?? {}) as JsonObject & { catalogueOrder?: JsonValue };
      return {
        key: row.key, name: row.name, objectType: row.objectType, parentKey: row.parentKey, spectralClass: row.spectralClass,
        order: typeof catalogueOrder === 'number' ? catalogueOrder : Number.MAX_SAFE_INTEGER,
        coordinates: row.rightAscension !== null && row.declination !== null
          ? { rightAscension: row.rightAscension, declination: row.declination, distance: row.distance } : null,
        properties,
      };
    });
    return { key, title: dataset.title, meta: dataset.meta as JsonObject, records };
  }

  async summaries(): Promise<DatasetSummary[]> {
    const rows = await this.prisma.catalogueDataset.findMany({ orderBy: { key: 'asc' } });
    return rows.map((row) => ({ ...row, key: row.key as DatasetKey, meta: row.meta as JsonObject }));
  }

  async version(key: DatasetKey): Promise<number | null> {
    return (await this.prisma.catalogueDataset.findUnique({ where: { key }, select: { version: true } }))?.version ?? null;
  }

  async touch(key: DatasetKey): Promise<number | null> {
    const updated = await this.prisma.catalogueDataset.updateMany({ where: { key }, data: { version: { increment: 1 } } });
    return updated.count ? this.version(key) : null;
  }
}
