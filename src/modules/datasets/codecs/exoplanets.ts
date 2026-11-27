import { z } from 'zod';
import type { JsonValue } from '../../catalogs/types.js';
import { displayToIcrs, icrsToDisplay } from '../frames.js';
import type { DatasetBundle, DatasetCodec, DatasetRecord, JsonObject } from '../types.js';
import { compact, jsonFile, num, parseJson, round, str, strings, vector3 } from './common.js';

const FILE = 'stars/exoplanets.json';
const MASS_KIND: Record<string, string> = { s: 'minimum', r: 'relation', u: 'unknown' };
const MASS_CODE: Record<string, string> = { minimum: 's', relation: 'r', unknown: 'u' };

const planet = z.object({
  name: z.string().optional(), n: z.string().optional(), p: z.number().optional(), a: z.number().optional(), aCalc: z.number().optional(),
  e: z.number().optional(), i: z.number().optional(), w: z.number().optional(), tc: z.number().optional(), tp: z.number().optional(),
  r: z.number().optional(), rCalc: z.number().optional(), m: z.number().optional(), mk: z.string().optional(), teq: z.number().optional(),
  teqCalc: z.number().optional(), s: z.number().optional(), method: z.number().int().optional(), year: z.number().int().optional(),
  fac: z.number().int().optional(), tr: z.number().optional(), controversial: z.number().optional(),
});
const system = z.object({
  host: z.string().min(1), star: z.number().int().nonnegative().optional(), pos: vector3.optional(), mv: z.number().optional(),
  mvFrom: z.string().optional(), alsoHosts: z.array(z.string()).optional(), teff: z.number().optional(), teffEst: z.number().optional(),
  rad: z.number().optional(), mass: z.number().optional(), lum: z.number().optional(), spt: z.string().optional(),
  dist: z.number().optional(), stars: z.number().optional(), planets: z.array(planet).min(1),
});
const file = z.object({ meta: z.record(z.string(), z.unknown()).and(z.object({ methods: z.array(z.string()), facilities: z.array(z.string()) })), systems: z.array(system) });

const flag = (value: number | undefined) => (value === 1 ? true : undefined);

/**
 * Confirmed planets (NASA Exoplanet Archive, Planetary Systems Composite Parameters) grouped
 * by host, as prepared by the frontend's scripts/prepare-exoplanets.py. Hosts are STAR records
 * (with the HYG index when matched, otherwise their own ICRS position), planets EXOPLANET
 * records whose parent is the host. Units: days, au, degrees, BJD, Earth radii/masses, K.
 */
export const exoplanetsCodec: DatasetCodec = {
  key: 'exoplanets',
  title: 'Confirmed exoplanet systems (NASA Exoplanet Archive)',
  files: [FILE],
  decode(files) {
    const { meta, systems } = parseJson(file, files.get(FILE), FILE);
    const { methods, facilities, ...rest } = meta as { methods: string[]; facilities: string[] } & Record<string, unknown>;
    const records: DatasetRecord[] = [];
    let order = 0;
    systems.forEach((s) => {
      const hostKey = `host:${s.host}`;
      records.push({
        key: hostKey, order: order++, name: s.host, objectType: 'STAR', parentKey: null,
        coordinates: s.pos ? displayToIcrs(s.pos) : null, spectralClass: s.spt ?? null,
        properties: compact({
          hygIndex: s.star, absoluteMagnitudeV: s.mv, absoluteMagnitudeFrom: s.mvFrom, otherHostNames: s.alsoHosts,
          effectiveTemperatureK: s.teff, estimatedTemperatureK: s.teffEst, radiusSolar: s.rad, massSolar: s.mass,
          logLuminositySolar: s.lum, distancePc: s.dist, starsInSystem: s.stars,
        }),
      });
      for (const p of s.planets) {
        const name = p.name ?? `${s.host} ${p.n ?? ''}`.trim();
        records.push({
          key: `planet:${name}`, order: order++, name, objectType: 'EXOPLANET', parentKey: hostKey, coordinates: null, spectralClass: null,
          properties: compact({
            periodDays: p.p, semiMajorAxisAu: p.a, semiMajorAxisCalculated: flag(p.aCalc), eccentricity: p.e, inclinationDeg: p.i,
            periastronArgumentDeg: p.w, conjunctionBjd: p.tc, periastronBjd: p.tp, radiusEarth: p.r, radiusCalculated: flag(p.rCalc),
            massEarth: p.m, massKind: p.mk ? MASS_KIND[p.mk] ?? 'unknown' : undefined, equilibriumTemperatureK: p.teq,
            equilibriumCalculated: flag(p.teqCalc), insolationEarth: p.s,
            discoveryMethod: p.method !== undefined ? methods[p.method] : undefined, discoveryYear: p.year,
            discoveryFacility: p.fac !== undefined ? facilities[p.fac] : undefined, transiting: flag(p.tr), controversial: flag(p.controversial),
          }),
        });
      }
    });
    return { key: 'exoplanets', title: this.title, meta: rest as JsonObject, records };
  },
  encode(bundle: DatasetBundle) {
    const records = [...bundle.records].sort((a, b) => a.order - b.order);
    const methods: string[] = [], facilities: string[] = [];
    const index = (table: string[], value: JsonValue | undefined) => {
      const text = str(value);
      if (text === undefined) return undefined;
      if (!table.includes(text)) table.push(text);
      return table.indexOf(text);
    };
    const planets = new Map<string, JsonObject[]>();
    for (const r of records) {
      if (r.objectType !== 'EXOPLANET' || !r.parentKey) continue;
      const host = r.parentKey.slice('host:'.length);
      const q = r.properties;
      const letter = r.name.startsWith(`${host} `) ? r.name.slice(host.length + 1) : undefined;
      const entry = compact({
        n: letter, name: letter === undefined ? r.name : undefined, p: num(q.periodDays), a: num(q.semiMajorAxisAu),
        aCalc: q.semiMajorAxisCalculated === true ? 1 : undefined, e: num(q.eccentricity), i: num(q.inclinationDeg),
        w: num(q.periastronArgumentDeg), tc: num(q.conjunctionBjd), tp: num(q.periastronBjd), r: num(q.radiusEarth),
        rCalc: q.radiusCalculated === true ? 1 : undefined, m: num(q.massEarth), mk: str(q.massKind) ? MASS_CODE[str(q.massKind)!] : undefined,
        teq: num(q.equilibriumTemperatureK), teqCalc: q.equilibriumCalculated === true ? 1 : undefined, s: num(q.insolationEarth),
        method: index(methods, q.discoveryMethod), year: num(q.discoveryYear), fac: index(facilities, q.discoveryFacility),
        tr: q.transiting === true ? 1 : undefined, controversial: q.controversial === true ? 1 : undefined,
      });
      planets.set(r.parentKey, [...(planets.get(r.parentKey) ?? []), entry]);
    }
    const systems = records.filter((r) => r.objectType === 'STAR' && planets.has(r.key)).map((r) => {
      const q = r.properties;
      const pos = r.coordinates ? icrsToDisplay(r.coordinates).map((c) => round(c, 5)) : undefined;
      return compact({
        host: r.name, star: num(q.hygIndex), pos: num(q.hygIndex) === undefined ? pos : undefined, mv: num(q.absoluteMagnitudeV),
        mvFrom: str(q.absoluteMagnitudeFrom), alsoHosts: strings(q.otherHostNames).length ? strings(q.otherHostNames) : undefined,
        teff: num(q.effectiveTemperatureK), teffEst: num(q.estimatedTemperatureK), rad: num(q.radiusSolar), mass: num(q.massSolar),
        lum: num(q.logLuminositySolar), spt: r.spectralClass ?? undefined, dist: num(q.distancePc), stars: num(q.starsInSystem),
        planets: planets.get(r.key) ?? [],
      });
    });
    return [jsonFile(FILE, { meta: { ...bundle.meta, methods, facilities }, systems })];
  },
};
