import { CELESTRAK_MIN_REFRESH_MS, type GpElements, type GpProvider, type OrbitMeanElementsMessage } from '../../integrations/celestrak/provider.js';
import { AppError } from '../../utils/errors.js';

/** Spacecraft with public GP elements, by API id. */
export const SPACECRAFT = {
  iss: { noradCatalogId: 25544, name: 'International Space Station' },
  hubble: { noradCatalogId: 20580, name: 'Hubble Space Telescope' },
  // Tracked by its core module; Wentian and Mengtian are docked to it.
  tiangong: { noradCatalogId: 48274, name: 'Tiangong space station (Tianhe core module)' },
} as const;
export type SpacecraftId = keyof typeof SPACECRAFT;

const measure = (value: number, unit: string, note?: string) => (note ? { value, unit, note } : { value, unit });

/** Public DTO: SGP4 mean elements with units and provenance, plus the OMM itself for SGP4 libraries. */
export function elementsDto(id: SpacecraftId, elements: GpElements, stale: boolean) {
  const omm = elements.omm;
  return {
    spacecraft: id,
    name: SPACECRAFT[id].name,
    objectName: omm.OBJECT_NAME,
    noradCatalogId: omm.NORAD_CAT_ID,
    internationalDesignator: omm.OBJECT_ID,
    // CelesTrak epochs are UTC without a zone designator.
    epoch: new Date(`${omm.EPOCH}Z`).toISOString(),
    elementSetNumber: omm.ELEMENT_SET_NO,
    revolutionAtEpoch: omm.REV_AT_EPOCH,
    meanElements: {
      theory: 'SGP4', referenceFrame: 'TEME', centre: 'EARTH', timeSystem: 'UTC',
      meanMotion: measure(omm.MEAN_MOTION, 'rev/day'),
      eccentricity: measure(omm.ECCENTRICITY, '1'),
      inclination: measure(omm.INCLINATION, 'deg'),
      rightAscensionOfAscendingNode: measure(omm.RA_OF_ASC_NODE, 'deg'),
      argumentOfPericenter: measure(omm.ARG_OF_PERICENTER, 'deg'),
      meanAnomaly: measure(omm.MEAN_ANOMALY, 'deg'),
      bstar: measure(omm.BSTAR, '1/earth_radii', 'SGP4 drag term'),
      meanMotionDot: measure(omm.MEAN_MOTION_DOT, 'rev/day^2', 'first time derivative of mean motion divided by 2 (TLE convention)'),
      meanMotionDdot: measure(omm.MEAN_MOTION_DDOT, 'rev/day^3', 'second time derivative of mean motion divided by 6 (TLE convention)'),
    },
    /** The CCSDS Orbit Mean-Elements Message as published, for SGP4 implementations. */
    omm: omm satisfies OrbitMeanElementsMessage,
    stale,
    source: {
      provider: 'CelesTrak',
      originator: 'U.S. Space Force (18th/19th Space Defense Squadron) public GP data, distributed by CelesTrak',
      url: elements.sourceUrl,
      documentation: 'https://celestrak.org/NORAD/documentation/gp-data-formats.php',
      retrievedAt: elements.retrievedAt.toISOString(),
      usage: 'Mean elements for SGP4 propagation only (TEME frame); accuracy degrades with time from the epoch.',
    },
  };
}
export type SpacecraftElementsDto = ReturnType<typeof elementsDto>;

export interface SpacecraftServiceOptions {
  /** Refresh after this long (never below CelesTrak's two-hour courtesy interval). */
  ttlMs?: number;
  /** Keep serving the last elements this long while the provider is failing. */
  maxStaleMs?: number;
  /** After a failed refresh, wait this long before contacting the provider again. */
  retryAfterMs?: number;
  now?: () => number;
}

interface Entry { elements: GpElements; fetchedAt: number }

/** Caches GP elements per spacecraft; one upstream request at a time; stale copies on outage. */
export class SpacecraftService {
  private readonly entries = new Map<SpacecraftId, Entry>();
  private readonly pending = new Map<SpacecraftId, Promise<Entry>>();
  private readonly failedAt = new Map<SpacecraftId, number>();
  private readonly ttlMs: number;
  private readonly maxStaleMs: number;
  private readonly retryAfterMs: number;
  private readonly now: () => number;

  constructor(private readonly provider: GpProvider, options: SpacecraftServiceOptions = {}) {
    this.ttlMs = Math.max(CELESTRAK_MIN_REFRESH_MS, options.ttlMs ?? CELESTRAK_MIN_REFRESH_MS);
    this.maxStaleMs = options.maxStaleMs ?? 3 * 86_400_000;
    this.retryAfterMs = options.retryAfterMs ?? 10 * 60_000;
    this.now = options.now ?? Date.now;
  }

  async elements(id: SpacecraftId): Promise<SpacecraftElementsDto> {
    const now = this.now();
    const cached = this.entries.get(id);
    if (cached && now - cached.fetchedAt < this.ttlMs) return elementsDto(id, cached.elements, false);
    const coolingDown = now - (this.failedAt.get(id) ?? -Infinity) < this.retryAfterMs;
    if (!coolingDown) {
      try {
        const entry = await this.refresh(id);
        return elementsDto(id, entry.elements, false);
      } catch (error) {
        this.failedAt.set(id, this.now());
        if (!this.usable(cached)) throw error;
      }
    }
    if (this.usable(cached)) return elementsDto(id, cached!.elements, true);
    throw new AppError(503, 'ELEMENTS_UNAVAILABLE', 'Orbital elements are temporarily unavailable');
  }

  private usable(entry: Entry | undefined): boolean {
    return !!entry && this.now() - entry.fetchedAt < this.maxStaleMs;
  }

  private refresh(id: SpacecraftId): Promise<Entry> {
    let request = this.pending.get(id);
    if (!request) {
      request = this.provider.fetchGp(SPACECRAFT[id].noradCatalogId)
        .then((elements) => {
          const entry = { elements, fetchedAt: this.now() };
          this.entries.set(id, entry);
          this.failedAt.delete(id);
          return entry;
        })
        .finally(() => this.pending.delete(id));
      this.pending.set(id, request);
    }
    return request;
  }
}
