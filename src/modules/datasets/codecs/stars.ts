import { z } from 'zod';
import { displayToIcrs, icrsToDisplay } from '../frames.js';
import type { DatasetBundle, DatasetCodec, DatasetRecord, JsonObject } from '../types.js';
import { compact, jsonFile, num, parseJson } from './common.js';

const BIN = 'stars/hyg-v41.bin', NAMES = 'stars/hyg-v41-names.json', SPECT = 'stars/hyg-v41-spect.txt';
const HEADER = 16, RECORD = 20, NO_COLOR = 32767;

const nameFields = z.object({
  proper: z.string(), bayer: z.string(), flam: z.string(), con: z.string(), gl: z.string(), hd: z.string(), var: z.string(),
  host: z.string(), primary: z.number().int(),
}).partial();
const namesFile = z.object({ names: z.record(z.string(), nameFields) }).passthrough();
type Names = z.infer<typeof nameFields>;

function displayName(index: number, names: Names | undefined, hip: number): string {
  if (index === 0) return 'Sun';
  if (names?.proper) return names.proper;
  const designation = names?.bayer ?? names?.flam;
  if (designation && names?.con) return `${designation} ${names.con}`;
  if (names?.gl) return names.gl;
  if (names?.hd) return `HD ${names.hd}`;
  return hip > 0 ? `HIP ${hip}` : `HYG ${index}`;
}

/**
 * HYG v4.1 (Hipparcos, Yale Bright Star and Gliese; D. Nash, CC BY-SA 4.0), as prepared by the
 * frontend's scripts/prepare-stars.py. Stored per star: ICRS RA/Dec and parallax distance,
 * absolute V magnitude, B−V, Hipparcos number, designations and spectral type.
 */
export const starsCodec: DatasetCodec = {
  key: 'stars',
  title: 'Stars (HYG v4.1)',
  files: [BIN, NAMES, SPECT],
  decode(files) {
    const bin = files.get(BIN);
    if (!bin || bin.length < HEADER || bin.toString('latin1', 0, 4) !== 'UCST') throw new Error(`Invalid dataset file ${BIN}`);
    const version = bin.readUInt32LE(4), count = bin.readUInt32LE(8), record = bin.readUInt32LE(12);
    if (version !== 1 || record !== RECORD || bin.length !== HEADER + count * RECORD) throw new Error(`Unsupported or truncated ${BIN}`);
    const { names, ...meta } = parseJson(namesFile, files.get(NAMES), NAMES);
    const spectra = (files.get(SPECT)?.toString('utf8') ?? '').split(/\r?\n/);
    const records: DatasetRecord[] = [];
    for (let i = 0; i < count; i++) {
      const o = HEADER + i * RECORD;
      const position: [number, number, number] = [bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)];
      const color = bin.readInt16LE(o + 14), hip = bin.readInt32LE(o + 16);
      const starNames = names[String(i)];
      records.push({
        key: String(i), order: i, name: displayName(i, starNames, hip), objectType: 'STAR', parentKey: null,
        coordinates: displayToIcrs(position), spectralClass: spectra[i]?.trim() || null,
        properties: compact({
          absoluteMagnitudeV: bin.readInt16LE(o + 12) / 100,
          colorIndexBV: color === NO_COLOR ? null : color / 1000,
          hipparcos: hip > 0 ? hip : null,
          designations: starNames ? (starNames as JsonObject) : undefined,
        }),
      });
    }
    return { key: 'stars', title: this.title, meta: meta as JsonObject, records };
  },
  encode(bundle: DatasetBundle) {
    const records = [...bundle.records].sort((a, b) => a.order - b.order);
    const bin = Buffer.alloc(HEADER + records.length * RECORD);
    bin.write('UCST', 0, 'latin1');
    bin.writeUInt32LE(1, 4);
    bin.writeUInt32LE(records.length, 8);
    bin.writeUInt32LE(RECORD, 12);
    const names: Record<string, JsonObject> = {};
    const spectra: string[] = [];
    records.forEach((star, i) => {
      const o = HEADER + i * RECORD;
      const [x, y, z] = star.coordinates ? icrsToDisplay(star.coordinates) : [0, 0, 0];
      bin.writeFloatLE(x, o);
      bin.writeFloatLE(y, o + 4);
      bin.writeFloatLE(z, o + 8);
      bin.writeInt16LE(Math.round((num(star.properties.absoluteMagnitudeV) ?? 0) * 100), o + 12);
      const color = num(star.properties.colorIndexBV);
      bin.writeInt16LE(color === undefined ? NO_COLOR : Math.round(color * 1000), o + 14);
      bin.writeInt32LE(num(star.properties.hipparcos) ?? 0, o + 16);
      const designations = star.properties.designations;
      if (designations && typeof designations === 'object' && !Array.isArray(designations)) names[String(i)] = designations;
      spectra.push(star.spectralClass ?? '');
    });
    while (spectra.length > 0 && spectra[spectra.length - 1] === '') spectra.pop();
    return [
      { path: BIN, contentType: 'application/octet-stream', body: bin },
      jsonFile(NAMES, { ...bundle.meta, count: records.length, names }),
      { path: SPECT, contentType: 'text/plain; charset=utf-8', body: Buffer.from(spectra.join('\n'), 'utf8') },
    ];
  },
};

