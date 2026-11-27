import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { AppError } from '../../utils/errors.js';
import { codecForFile, DATASET_CODECS } from './codecs/index.js';
import type { DatasetRepository } from './datasets.repository.js';
import type { DatasetKey } from './types.js';

export interface DatasetFileSnapshot { path: string; contentType: string; body: Buffer; gzip: Buffer; etag: string; version: number }
interface Snapshot { version: number; builtAt: number; files: Map<string, DatasetFileSnapshot> }

export interface DatasetServiceOptions {
  /** Rebuild at least this often even without a version change (edits made outside the import). */
  maxAgeMs?: number;
  now?: () => number;
}

/**
 * Serves catalogue files rebuilt from the stored records in the frontend's compact formats.
 * Snapshots are cached per dataset version (bumped by every import or touch) and refreshed
 * after `maxAgeMs`; concurrent requests share one rebuild.
 */
export class DatasetService {
  private readonly snapshots = new Map<DatasetKey, Snapshot>();
  private readonly building = new Map<DatasetKey, Promise<Snapshot>>();
  private readonly maxAgeMs: number;
  private readonly now: () => number;

  constructor(private readonly repository: DatasetRepository, options: DatasetServiceOptions = {}) {
    this.maxAgeMs = options.maxAgeMs ?? 15 * 60_000;
    this.now = options.now ?? Date.now;
  }

  async list() {
    const summaries = await this.repository.summaries();
    return summaries.map((s) => ({
      key: s.key, title: s.title, version: s.version, recordCount: s.recordCount, importedAt: s.importedAt.toISOString(),
      files: DATASET_CODECS[s.key]?.files ?? [], provenance: s.meta,
    }));
  }

  async file(path: string): Promise<DatasetFileSnapshot> {
    const codec = codecForFile(path);
    if (!codec) throw new AppError(404, 'DATASET_FILE_NOT_FOUND', 'Unknown catalogue file');
    const version = await this.repository.version(codec.key);
    if (version === null) throw new AppError(404, 'DATASET_NOT_IMPORTED', 'This catalogue has not been imported into the database');
    const cached = this.snapshots.get(codec.key);
    const snapshot = cached && cached.version === version && this.now() - cached.builtAt < this.maxAgeMs ? cached : await this.build(codec.key, version);
    const file = snapshot.files.get(path);
    if (!file) throw new AppError(404, 'DATASET_FILE_NOT_FOUND', 'Unknown catalogue file');
    return file;
  }

  private build(key: DatasetKey, version: number): Promise<Snapshot> {
    const pending = this.building.get(key);
    if (pending) return pending;
    const task = (async () => {
      const bundle = await this.repository.load(key);
      if (!bundle) throw new AppError(404, 'DATASET_NOT_IMPORTED', 'This catalogue has not been imported into the database');
      const files = new Map<string, DatasetFileSnapshot>();
      for (const file of DATASET_CODECS[key].encode(bundle)) {
        const digest = createHash('sha256').update(file.body).digest('hex').slice(0, 16);
        files.set(file.path, { ...file, gzip: gzipSync(file.body, { level: 6 }), etag: `"${key}-v${version}-${digest}"`, version });
      }
      const snapshot = { version, builtAt: this.now(), files };
      this.snapshots.set(key, snapshot);
      return snapshot;
    })().finally(() => this.building.delete(key));
    this.building.set(key, task);
    return task;
  }
}
