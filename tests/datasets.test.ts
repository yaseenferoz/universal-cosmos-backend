import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { errorHandler, notFound } from '../src/middleware/error-handler.js';
import { createLogger } from '../src/config/logger.js';
import { clustersCodec, nebulaeCodec } from '../src/modules/datasets/codecs/deepSky.js';
import { exoplanetsCodec } from '../src/modules/datasets/codecs/exoplanets.js';
import { starsCodec } from '../src/modules/datasets/codecs/stars.js';
import { datasetObjectId, type DatasetRepository } from '../src/modules/datasets/datasets.repository.js';
import { createDatasetRouter } from '../src/modules/datasets/datasets.routes.js';
import { DatasetService } from '../src/modules/datasets/datasets.service.js';
import { displayToIcrs, icrsToDisplay } from '../src/modules/datasets/frames.js';
import type { DatasetBundle } from '../src/modules/datasets/types.js';

// Synthetic fixtures (not real catalogue data).
const nebulaFile = { meta: { retrieved: 'test', sources: ['fixture'] }, nebulae: [
  { names: ['Test Nebula', 'NGC 0'], kind: 'emission', p: [100, 20, -300], r: 2.5, q: 0.8, axis: [0.6, 0.8, 0], d: 316.8, lo: 300, hi: 330, method: 'Parallax', ref: '2020A&A...633A..51Z', src: ['OpenNGC'], angle: 50 },
] };
const bundle = (version = 1): DatasetBundle => ({ ...nebulaeCodec.decode(new Map([['deep/nebulae.json', Buffer.from(JSON.stringify(nebulaFile))]])), meta: { version } });

function repository(versionRef: { value: number | null }): DatasetRepository {
  return {
    replace: vi.fn(), summaries: vi.fn().mockResolvedValue([]), touch: vi.fn(),
    version: vi.fn(async () => versionRef.value),
    load: vi.fn(async () => bundle()),
  };
}

function app(service: DatasetService) {
  const server = express();
  server.use('/datasets', createDatasetRouter(service));
  server.use(notFound);
  server.use(errorHandler(createLogger('silent')));
  return server;
}

describe('catalogue frames', () => {
  it('converts display axes to ICRS and back', () => {
    const position: [number, number, number] = [12.5, -3.25, 400];
    const icrs = displayToIcrs(position)!;
    expect(icrs.distance).toBeCloseTo(Math.hypot(...position), 9);
    icrsToDisplay(icrs).forEach((c, i) => expect(c).toBeCloseTo(position[i]!, 9));
    // The ecliptic north pole (display +Y) is at RA 18 h, Dec +66.56°.
    const pole = displayToIcrs([0, 1, 0])!;
    expect(pole.rightAscension).toBeCloseTo(270, 6);
    expect(pole.declination).toBeCloseTo(66.5607, 3);
    expect(displayToIcrs([0, 0, 0])).toBeNull();
  });
});

describe('catalogue codecs', () => {
  it('store nebulae as ICRS records with descriptive measurements and rebuild the file', () => {
    const decoded = bundle();
    const nebula = decoded.records[0]!;
    expect(nebula).toMatchObject({ key: '0', name: 'Test Nebula', objectType: 'NEBULA' });
    expect(nebula.properties).toMatchObject({ kind: 'emission', distancePc: 316.8, distanceMethod: 'Parallax', distanceLowPc: 300 });
    const rebuilt = JSON.parse(nebulaeCodec.encode(decoded)[0]!.body.toString('utf8'));
    expect(rebuilt.nebulae[0].p).toEqual([100, 20, -300]);
    expect(rebuilt.nebulae[0].axis.map((c: number) => Math.round(c * 1000) / 1000)).toEqual([0.6, 0.8, 0]);
    expect(rebuilt.nebulae[0]).toMatchObject({ names: ['Test Nebula', 'NGC 0'], d: 316.8, ref: '2020A&A...633A..51Z' });
  });

  it('keeps exoplanets under their host and rebuilds index tables', () => {
    const file = { meta: { methods: ['Transit'], facilities: ['Kepler'] }, systems: [
      { host: 'Test-1', pos: [1, 2, 3], mv: 5, teff: 5000, stars: 1, planets: [{ n: 'b', p: 3.5, r: 1.1, method: 0, fac: 0, tr: 1 }, { name: 'Other b', m: 300, mk: 's', method: 0, fac: 0 }] },
    ] };
    const decoded = exoplanetsCodec.decode(new Map([['stars/exoplanets.json', Buffer.from(JSON.stringify(file))]]));
    expect(decoded.records.map((r) => [r.key, r.parentKey])).toEqual([['host:Test-1', null], ['planet:Test-1 b', 'host:Test-1'], ['planet:Other b', 'host:Test-1']]);
    expect(decoded.records[1]!.properties).toMatchObject({ periodDays: 3.5, discoveryMethod: 'Transit', transiting: true });
    expect(decoded.records[2]!.properties.massKind).toBe('minimum');
    const rebuilt = JSON.parse(exoplanetsCodec.encode(decoded)[0]!.body.toString('utf8'));
    expect(rebuilt.meta.methods).toEqual(['Transit']);
    expect(rebuilt.systems[0].planets).toEqual([{ n: 'b', p: 3.5, r: 1.1, method: 0, year: undefined, fac: 0, tr: 1 }, { name: 'Other b', m: 300, mk: 's', method: 0, fac: 0 }].map((p) => JSON.parse(JSON.stringify(p))));
  });

  it('round-trips the binary star records exactly', () => {
    const records = [{ key: '0', order: 0, name: 'Sun', objectType: 'STAR' as const, parentKey: null, coordinates: null, spectralClass: 'G2V', properties: { absoluteMagnitudeV: 4.85, colorIndexBV: 0.656, hipparcos: null } },
      { key: '1', order: 1, name: 'HIP 1', objectType: 'STAR' as const, parentKey: null, coordinates: { rightAscension: 10, declination: -20, distance: 50 }, spectralClass: null, properties: { absoluteMagnitudeV: 1.5, colorIndexBV: null, hipparcos: 1 } }];
    const files = new Map(starsCodec.encode({ key: 'stars', title: 'Stars', meta: { attribution: 'fixture' }, records }).map((f) => [f.path, f.body] as const));
    const back = starsCodec.decode(files);
    expect(back.records[0]).toMatchObject({ name: 'Sun', coordinates: null, spectralClass: 'G2V' });
    expect(back.records[1]!.coordinates!.declination).toBeCloseTo(-20, 5);
    expect(back.records[1]!.properties).toMatchObject({ absoluteMagnitudeV: 1.5, colorIndexBV: null, hipparcos: 1 });
  });

  it('reject malformed files', () => {
    expect(() => clustersCodec.decode(new Map([['deep/clusters.json', Buffer.from('{"meta":{},"clusters":[{"names":[]}]}')]]))).toThrow(/Invalid dataset file/);
    expect(() => starsCodec.decode(new Map([['stars/hyg-v41.bin', Buffer.from('nope')]]))).toThrow();
  });

  it('give records stable UUIDs across imports', () => {
    expect(datasetObjectId('nebulae', '0')).toBe(datasetObjectId('nebulae', '0'));
    expect(datasetObjectId('nebulae', '0')).not.toBe(datasetObjectId('clusters', '0'));
    expect(datasetObjectId('stars', '42')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('dataset files API', () => {
  it('serves rebuilt files with ETags, gzip and 304 revalidation, and rebuilds after a version bump', async () => {
    const version = { value: 1 as number | null };
    const repo = repository(version);
    const server = app(new DatasetService(repo));
    const first = await request(server).get('/datasets/files/deep/nebulae.json').set('Accept-Encoding', 'identity');
    expect(first.status).toBe(200);
    expect(first.headers['x-dataset-version']).toBe('1');
    expect(JSON.parse(first.text).nebulae[0].names[0]).toBe('Test Nebula');
    const etag = first.headers.etag!;
    expect((await request(server).get('/datasets/files/deep/nebulae.json').set('If-None-Match', etag)).status).toBe(304);
    const zipped = await request(server).get('/datasets/files/deep/nebulae.json').set('Accept-Encoding', 'gzip').buffer(true).parse((res, done) => {
      const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(zipped.headers['content-encoding']).toBe('gzip');
    expect(repo.load).toHaveBeenCalledTimes(1);
    version.value = 2;
    const second = await request(server).get('/datasets/files/deep/nebulae.json');
    expect(second.headers['x-dataset-version']).toBe('2');
    expect(second.headers.etag).not.toBe(etag);
    expect(repo.load).toHaveBeenCalledTimes(2);
    // The client decompresses transparently.
    expect(JSON.parse((zipped.body as Buffer).toString('utf8')).nebulae).toHaveLength(1);
  });

  it('rejects unknown files and catalogues that were never imported', async () => {
    const server = app(new DatasetService(repository({ value: null })));
    expect((await request(server).get('/datasets/files/deep/nebulae.json')).body.error.code).toBe('DATASET_NOT_IMPORTED');
    expect((await request(server).get('/datasets/files/deep/secrets.json')).status).toBe(404);
    expect((await request(server).get('/datasets/files/..%2F..%2Fenv/x')).status).toBe(400);
  });
});
