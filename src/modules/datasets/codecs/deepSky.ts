import { z } from 'zod';
import type { JsonValue } from '../../catalogs/types.js';
import { directionToDisplay, directionToIcrs, displayToIcrs, icrsToDisplay, type Vector3 } from '../frames.js';
import type { DatasetBundle, DatasetCodec, DatasetRecord, JsonObject } from '../types.js';
import { compact, jsonFile, num, parseJson, round, str, strings, vector3 } from './common.js';

const RECORD = 26, NO_TYPE = -128;
const vec = (value: JsonValue | undefined): Vector3 | undefined =>
  Array.isArray(value) && value.length === 3 && value.every((c) => typeof c === 'number') ? (value as Vector3) : undefined;
const position = (record: DatasetRecord, digits: number) =>
  (record.coordinates ? icrsToDisplay(record.coordinates) : [0, 0, 0]).map((c) => round(c, digits));
const sorted = (bundle: DatasetBundle) => [...bundle.records].sort((a, b) => a.order - b.order);

const galaxyMeta = z.object({ count: z.number().int(), recordBytes: z.literal(RECORD), methods: z.array(z.string()), names: z.array(z.array(z.string())) }).passthrough();

/**
 * Galaxies (UNGC Local Volume + 2MASS Redshift Survey, Cosmicflows-4 distances), as prepared by
 * the frontend's scripts/prepare-deep-sky.py. Stored per galaxy: ICRS position and distance (pc),
 * optical radius (pc), estimated absolute V magnitude, disk normal (ICRS unit vector; one of two
 * possible orientations), intrinsic axis ratio, T-type, flags, distance method and error.
 */
export const galaxiesCodec: DatasetCodec = {
  key: 'galaxies',
  title: 'Galaxies (UNGC, 2MRS, Cosmicflows-4)',
  files: ['deep/galaxies.bin', 'deep/galaxies.json'],
  decode(files) {
    const bin = files.get('deep/galaxies.bin');
    const { names, methods, count, recordBytes: _bytes, ...meta } = parseJson(galaxyMeta, files.get('deep/galaxies.json'), 'deep/galaxies.json');
    if (!bin || bin.length !== count * RECORD || names.length !== count) throw new Error('Truncated deep/galaxies.bin');
    const records: DatasetRecord[] = [];
    for (let i = 0; i < count; i++) {
      const o = i * RECORD;
      const normal: Vector3 = [bin.readInt8(o + 18), bin.readInt8(o + 19), bin.readInt8(o + 20)];
      const length = Math.hypot(...normal) || 1;
      const t = bin.readInt8(o + 22), error = bin.readUInt8(o + 25);
      records.push({
        key: String(i), order: i, name: names[i]?.[0] ?? `Galaxy ${i}`, objectType: 'GALAXY', parentKey: null, spectralClass: null,
        coordinates: displayToIcrs([bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)]),
        properties: {
          radiusPc: bin.readFloatLE(o + 12), absoluteMagnitudeV: bin.readInt16LE(o + 16) / 100,
          diskNormalIcrs: directionToIcrs(normal.map((c) => c / length) as Vector3).map((c) => round(c, 5)),
          intrinsicAxisRatio: round(bin.readUInt8(o + 21) / 255, 4), tType: t === NO_TYPE ? null : t, flags: bin.readUInt8(o + 23),
          distanceMethod: methods[bin.readUInt8(o + 24)] ?? 'Unknown', distanceErrorPercent: error === 255 ? null : error, names: names[i] ?? [],
        },
      });
    }
    return { key: 'galaxies', title: this.title, meta: meta as JsonObject, records };
  },
  encode(bundle: DatasetBundle) {
    const records = sorted(bundle);
    const bin = Buffer.alloc(records.length * RECORD);
    const methods: string[] = [];
    records.forEach((g, i) => {
      const o = i * RECORD, q = g.properties;
      const [x, y, z] = g.coordinates ? icrsToDisplay(g.coordinates) : [0, 0, 0];
      bin.writeFloatLE(x, o); bin.writeFloatLE(y, o + 4); bin.writeFloatLE(z, o + 8);
      bin.writeFloatLE(num(q.radiusPc) ?? 0, o + 12);
      bin.writeInt16LE(Math.max(-32000, Math.min(32000, Math.round((num(q.absoluteMagnitudeV) ?? 0) * 100))), o + 16);
      const normal = directionToDisplay(vec(q.diskNormalIcrs) ?? [0, 0, 1]);
      normal.forEach((c, k) => bin.writeInt8(Math.max(-127, Math.min(127, Math.round(c * 127))), o + 18 + k));
      bin.writeUInt8(Math.round((num(q.intrinsicAxisRatio) ?? 1) * 255), o + 21);
      bin.writeInt8(num(q.tType) ?? NO_TYPE, o + 22);
      bin.writeUInt8(num(q.flags) ?? 0, o + 23);
      const method = str(q.distanceMethod) ?? 'Unknown';
      if (!methods.includes(method)) methods.push(method);
      bin.writeUInt8(methods.indexOf(method), o + 24);
      bin.writeUInt8(num(q.distanceErrorPercent) ?? 255, o + 25);
    });
    return [
      { path: 'deep/galaxies.bin', contentType: 'application/octet-stream', body: bin },
      jsonFile('deep/galaxies.json', { ...bundle.meta, count: records.length, recordBytes: RECORD, methods, names: records.map((g) => strings(g.properties.names)) }),
    ];
  },
};

const nebulaFile = z.object({
  meta: z.record(z.string(), z.unknown()),
  nebulae: z.array(z.object({
    names: z.array(z.string()).min(1), kind: z.string(), p: vector3, r: z.number(), q: z.number(), axis: vector3, d: z.number(),
    lo: z.number().nullable().optional(), hi: z.number().nullable().optional(), method: z.string(), ref: z.string(),
    src: z.array(z.string()), angle: z.number(), filled: z.boolean().optional(),
  })),
});

/** Nebulae with published distances (Chornay & Walton 2021, WISE HII, Green 2025 SNRs, SIMBAD, OpenNGC). */
export const nebulaeCodec: DatasetCodec = {
  key: 'nebulae',
  title: 'Nebulae with published distances',
  files: ['deep/nebulae.json'],
  decode(files) {
    const { meta, nebulae } = parseJson(nebulaFile, files.get('deep/nebulae.json'), 'deep/nebulae.json');
    const records = nebulae.map((n, i): DatasetRecord => ({
      key: String(i), order: i, name: n.names[0]!, objectType: 'NEBULA', parentKey: null, spectralClass: null, coordinates: displayToIcrs(n.p),
      properties: compact({
        kind: n.kind, radiusPc: n.r, axisRatio: n.q, outlineMajorAxisIcrs: directionToIcrs(n.axis).map((c) => round(c, 5)), distancePc: n.d,
        distanceLowPc: n.lo ?? undefined, distanceHighPc: n.hi ?? undefined, distanceMethod: n.method, distanceReference: n.ref,
        catalogues: n.src, angularDiameterArcmin: n.angle, filledRemnant: n.filled, names: n.names,
      }),
    }));
    return { key: 'nebulae', title: this.title, meta: meta as JsonObject, records };
  },
  encode(bundle) {
    const nebulae = sorted(bundle).map((n) => {
      const q = n.properties;
      return compact({
        names: strings(q.names), kind: str(q.kind), p: position(n, 3), r: num(q.radiusPc), q: num(q.axisRatio),
        axis: directionToDisplay(vec(q.outlineMajorAxisIcrs) ?? [1, 0, 0]).map((c) => round(c, 4)), d: num(q.distancePc),
        lo: num(q.distanceLowPc) ?? null, hi: num(q.distanceHighPc) ?? null, method: str(q.distanceMethod), ref: str(q.distanceReference),
        src: strings(q.catalogues), angle: num(q.angularDiameterArcmin), filled: q.filledRemnant === true ? true : undefined,
      });
    });
    return [jsonFile('deep/nebulae.json', { meta: bundle.meta, nebulae })];
  },
};

const clusterFile = z.object({
  meta: z.record(z.string(), z.unknown()),
  clusters: z.array(z.object({
    names: z.array(z.string()).min(1), kind: z.enum(['open', 'globular']), p: vector3, d: z.number(), lo: z.number().nullable().optional(),
    hi: z.number().nullable().optional(), method: z.string(), ref: z.string(), r50: z.number(), rc: z.number().nullable().optional(),
    rt: z.number().nullable().optional(), n: z.number().optional(), age: z.number(), av: z.number().nullable().optional(),
    mv: z.number().optional(), bv: z.number().nullable().optional(), feh: z.number().nullable().optional(),
  })),
});

/** Star clusters (Hunt & Reffert 2023 open clusters; Harris globulars with Vasiliev & Baumgardt 2021 parallaxes). */
export const clustersCodec: DatasetCodec = {
  key: 'clusters',
  title: 'Star clusters (Hunt & Reffert 2023, Harris)',
  files: ['deep/clusters.json'],
  decode(files) {
    const { meta, clusters } = parseJson(clusterFile, files.get('deep/clusters.json'), 'deep/clusters.json');
    const records = clusters.map((c, i): DatasetRecord => ({
      key: String(i), order: i, name: c.names[0]!, objectType: 'CLUSTER', parentKey: null, spectralClass: null, coordinates: displayToIcrs(c.p),
      properties: compact({
        kind: c.kind, distancePc: c.d, distanceLowPc: c.lo ?? undefined, distanceHighPc: c.hi ?? undefined, distanceMethod: c.method,
        distanceReference: c.ref, halfRadiusPc: c.r50, coreRadiusPc: c.rc ?? undefined, tidalRadiusPc: c.rt ?? undefined, members: c.n,
        logAgeYr: c.age, extinctionV: c.av ?? undefined, absoluteMagnitudeV: c.mv, colorIndexBV: c.bv ?? undefined,
        metallicityFeH: c.feh ?? undefined, names: c.names,
      }),
    }));
    return { key: 'clusters', title: this.title, meta: meta as JsonObject, records };
  },
  encode(bundle) {
    const clusters = sorted(bundle).map((c) => {
      const q = c.properties;
      return compact({
        names: strings(q.names), kind: str(q.kind), p: position(c, 3), d: num(q.distancePc), lo: num(q.distanceLowPc) ?? null,
        hi: num(q.distanceHighPc) ?? null, method: str(q.distanceMethod), ref: str(q.distanceReference), r50: num(q.halfRadiusPc),
        rc: num(q.coreRadiusPc) ?? null, rt: num(q.tidalRadiusPc) ?? null, n: num(q.members), age: num(q.logAgeYr), av: num(q.extinctionV) ?? null,
        mv: num(q.absoluteMagnitudeV), bv: num(q.colorIndexBV) ?? null, feh: num(q.metallicityFeH) ?? null,
      });
    });
    return [jsonFile('deep/clusters.json', { meta: bundle.meta, clusters })];
  },
};
