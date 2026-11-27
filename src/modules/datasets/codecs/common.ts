import { z } from 'zod';
import type { JsonValue } from '../../catalogs/types.js';
import type { JsonObject } from '../types.js';

export const finite = z.number().finite();
export const vector3 = z.tuple([finite, finite, finite]);

export function parseJson<T>(schema: z.ZodType<T>, body: Buffer | undefined, path: string): T {
  if (!body) throw new Error(`Missing dataset file ${path}`);
  const result = schema.safeParse(JSON.parse(body.toString('utf8')));
  if (!result.success) throw new Error(`Invalid dataset file ${path}: ${result.error.issues.slice(0, 3).map(issue => `${issue.path.join('.')} ${issue.message}`).join('; ')}`);
  return result.data;
}

export function jsonFile(path: string, value: unknown): { path: string; contentType: string; body: Buffer } {
  return { path, contentType: 'application/json; charset=utf-8', body: Buffer.from(JSON.stringify(value), 'utf8') };
}

/** Drop undefined values so stored properties hold only measured fields. */
export function compact(object: Record<string, JsonValue | undefined>): JsonObject {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(object)) if (value !== undefined) out[key] = value;
  return out;
}

export const num = (value: JsonValue | undefined): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
export const str = (value: JsonValue | undefined): string | undefined => (typeof value === 'string' ? value : undefined);
export const strings = (value: JsonValue | undefined): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);
export const round = (value: number, digits: number) => Number(value.toFixed(digits));
