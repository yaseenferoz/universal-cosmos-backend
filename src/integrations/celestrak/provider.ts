import { z } from 'zod';
import { requestJson } from '../http.js';
import { AppError } from '../../utils/errors.js';

/**
 * CelesTrak general perturbations (GP) data: the U.S. Space Force 18th/19th Space Defense
 * Squadron's public mean elements, redistributed by CelesTrak (T.S. Kelso) as CCSDS Orbit
 * Mean-Elements Messages. https://celestrak.org/NORAD/documentation/gp-data-formats.php
 *
 * These are SGP4 mean elements in the TEME frame with UTC epochs. They are only meaningful
 * when propagated with SGP4; they are not osculating Keplerian elements.
 */
const ENDPOINT = 'https://celestrak.org/NORAD/elements/gp.php';
/** CelesTrak updates GP data a few times a day and asks clients not to re-download unchanged data. */
export const CELESTRAK_MIN_REFRESH_MS = 2 * 3_600_000;

/** CelesTrak's OMM JSON (it omits CENTER_NAME, REF_FRAME, TIME_SYSTEM and MEAN_ELEMENT_THEORY: EARTH, TEME, UTC, SGP4). */
export const ommSchema = z.object({
  OBJECT_NAME: z.string().trim().min(1).max(100),
  OBJECT_ID: z.string().trim().min(1).max(20),
  EPOCH: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/),
  MEAN_MOTION: z.number().positive().max(20),
  ECCENTRICITY: z.number().min(0).lt(1),
  INCLINATION: z.number().min(0).max(180),
  RA_OF_ASC_NODE: z.number().min(0).max(360),
  ARG_OF_PERICENTER: z.number().min(0).max(360),
  MEAN_ANOMALY: z.number().min(0).max(360),
  EPHEMERIS_TYPE: z.literal(0),
  CLASSIFICATION_TYPE: z.literal('U'),
  NORAD_CAT_ID: z.number().int().positive(),
  ELEMENT_SET_NO: z.number().int().min(0),
  REV_AT_EPOCH: z.number().int().min(0),
  BSTAR: z.number().finite(),
  MEAN_MOTION_DOT: z.number().finite(),
  MEAN_MOTION_DDOT: z.number().finite(),
});
export type OrbitMeanElementsMessage = z.infer<typeof ommSchema>;

export interface GpElements { omm: OrbitMeanElementsMessage; sourceUrl: string; retrievedAt: Date }
export interface GpProvider { fetchGp(noradCatalogId: number): Promise<GpElements> }

export interface CelestrakOptions { fetch?: typeof fetch; timeoutMs?: number; now?: () => Date }

export class CelestrakProvider implements GpProvider {
  constructor(private readonly options: CelestrakOptions = {}) {}

  async fetchGp(noradCatalogId: number): Promise<GpElements> {
    if (!Number.isInteger(noradCatalogId) || noradCatalogId < 1 || noradCatalogId > 999_999_999) {
      throw new AppError(400, 'INVALID_CATALOG_NUMBER', 'Invalid NORAD catalog number');
    }
    const url = new URL(ENDPOINT);
    url.searchParams.set('CATNR', String(noradCatalogId));
    url.searchParams.set('FORMAT', 'json');
    const body = await requestJson(url, {
      ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
      timeoutMs: this.options.timeoutMs ?? 10_000,
      maxBytes: 64_000,
      allowedHosts: ['celestrak.org'],
    });
    const parsed = z.array(ommSchema).length(1).safeParse(body);
    if (!parsed.success || parsed.data[0]!.NORAD_CAT_ID !== noradCatalogId) {
      throw new AppError(502, 'INVALID_PROVIDER_RESPONSE', 'CelesTrak returned unexpected orbital elements');
    }
    return { omm: parsed.data[0]!, sourceUrl: url.toString(), retrievedAt: this.options.now?.() ?? new Date() };
  }
}
