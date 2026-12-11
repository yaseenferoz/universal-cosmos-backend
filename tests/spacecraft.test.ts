import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { errorHandler, notFound } from '../src/middleware/error-handler.js';
import { createLogger } from '../src/config/logger.js';
import { CelestrakProvider, type GpProvider, type OrbitMeanElementsMessage } from '../src/integrations/celestrak/provider.js';
import { createSpacecraftRouter } from '../src/modules/spacecraft/spacecraft.routes.js';
import { SpacecraftService } from '../src/modules/spacecraft/spacecraft.service.js';
import { AppError } from '../src/utils/errors.js';

// Synthetic fixture in CelesTrak's OMM JSON layout (values are illustrative, not real elements).
const OMM: OrbitMeanElementsMessage = {
  OBJECT_NAME: 'ISS (ZARYA)', OBJECT_ID: '1998-067A', EPOCH: '2026-01-02T03:04:05.678912',
  MEAN_MOTION: 15.5, ECCENTRICITY: 0.0005, INCLINATION: 51.64, RA_OF_ASC_NODE: 120, ARG_OF_PERICENTER: 90,
  MEAN_ANOMALY: 270, EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', NORAD_CAT_ID: 25544, ELEMENT_SET_NO: 999,
  REV_AT_EPOCH: 50000, BSTAR: 0.0001, MEAN_MOTION_DOT: 0.00002, MEAN_MOTION_DDOT: 0,
};
const HOUR = 3_600_000;
const jsonResponse = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

function app(service: SpacecraftService) {
  const server = express();
  server.use('/spacecraft', createSpacecraftRouter(service));
  server.use(notFound);
  server.use(errorHandler(createLogger('silent')));
  return server;
}

describe('CelesTrak GP provider', () => {
  it('requests one catalog number as OMM JSON from the allowlisted host and validates it', async () => {
    const fetch = vi.fn(async () => jsonResponse([OMM]));
    const provider = new CelestrakProvider({ fetch, now: () => new Date('2026-01-02T05:00:00Z') });
    const result = await provider.fetchGp(25544);
    const url = new URL(String((fetch.mock.calls[0] as unknown[])[0]));
    expect(url.origin + url.pathname).toBe('https://celestrak.org/NORAD/elements/gp.php');
    expect(Object.fromEntries(url.searchParams)).toEqual({ CATNR: '25544', FORMAT: 'json' });
    expect(result.omm.MEAN_MOTION).toBe(15.5);
    expect(result.retrievedAt.toISOString()).toBe('2026-01-02T05:00:00.000Z');
  });

  it('rejects other objects, extra rows and out-of-range elements', async () => {
    for (const body of [[{ ...OMM, NORAD_CAT_ID: 1 }], [OMM, OMM], [{ ...OMM, ECCENTRICITY: 1.2 }], [{ ...OMM, EPOCH: 'yesterday' }], []]) {
      const provider = new CelestrakProvider({ fetch: async () => jsonResponse(body) });
      await expect(provider.fetchGp(25544)).rejects.toMatchObject({ code: 'INVALID_PROVIDER_RESPONSE' });
    }
  });

  it('treats CelesTrak\'s plain-text "no data" reply as invalid', async () => {
    const provider = new CelestrakProvider({ fetch: async () => new Response('No GP data found', { status: 200 }) });
    await expect(provider.fetchGp(25544)).rejects.toMatchObject({ code: 'INVALID_PROVIDER_RESPONSE' });
  });
});

describe('spacecraft elements service', () => {
  const fixture = (retrievedAt: Date) => ({ omm: OMM, sourceUrl: 'https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=json', retrievedAt });

  it('returns elements with units, a UTC epoch and provenance', async () => {
    const service = new SpacecraftService({ fetchGp: async () => fixture(new Date('2026-01-02T05:00:00Z')) });
    const dto = await service.elements('iss');
    expect(dto.epoch).toBe('2026-01-02T03:04:05.678Z');
    expect(dto.noradCatalogId).toBe(25544);
    expect(dto.meanElements.meanMotion).toEqual({ value: 15.5, unit: 'rev/day' });
    expect(dto.meanElements.inclination).toEqual({ value: 51.64, unit: 'deg' });
    expect(dto.meanElements.referenceFrame).toBe('TEME');
    expect(dto.omm.EPOCH).toBe(OMM.EPOCH);
    expect(dto.stale).toBe(false);
    expect(dto.source).toMatchObject({ provider: 'CelesTrak', retrievedAt: '2026-01-02T05:00:00.000Z' });
  });

  it('caches for at least two hours and shares one in-flight request', async () => {
    let now = 0;
    const provider: GpProvider = { fetchGp: vi.fn(async () => fixture(new Date(now))) };
    const service = new SpacecraftService(provider, { ttlMs: 60_000, now: () => now });
    await Promise.all([service.elements('iss'), service.elements('iss'), service.elements('iss')]);
    expect(provider.fetchGp).toHaveBeenCalledTimes(1);
    now = 1.9 * HOUR;
    await service.elements('iss');
    expect(provider.fetchGp).toHaveBeenCalledTimes(1);
    now = 2.1 * HOUR;
    await service.elements('iss');
    expect(provider.fetchGp).toHaveBeenCalledTimes(2);
  });

  it('serves the last elements as stale during an outage, and backs off before retrying', async () => {
    let now = 0;
    let fail = false;
    const provider: GpProvider = { fetchGp: vi.fn(async () => {
      if (fail) throw new AppError(504, 'PROVIDER_TIMEOUT', 'timed out');
      return fixture(new Date(now));
    }) };
    const service = new SpacecraftService(provider, { now: () => now });
    await service.elements('iss');
    fail = true;
    now = 3 * HOUR;
    expect((await service.elements('iss')).stale).toBe(true);
    now += 5 * 60_000;
    expect((await service.elements('iss')).stale).toBe(true);
    expect(provider.fetchGp).toHaveBeenCalledTimes(2); // second call is inside the retry back-off
    now = 4 * 86_400_000;
    await expect(service.elements('iss')).rejects.toMatchObject({ code: 'PROVIDER_TIMEOUT' });
  });

  it('reports unavailability when nothing has ever been fetched', async () => {
    const service = new SpacecraftService({ fetchGp: async () => { throw new AppError(502, 'PROVIDER_UNAVAILABLE', 'down'); } });
    await expect(service.elements('iss')).rejects.toMatchObject({ status: 502 });
    await expect(service.elements('iss')).rejects.toMatchObject({ code: 'ELEMENTS_UNAVAILABLE', status: 503 });
  });
});

describe('GET /spacecraft/:id/elements', () => {
  it('returns the success envelope with cache headers', async () => {
    const service = new SpacecraftService({ fetchGp: async () => ({ omm: OMM, sourceUrl: 'https://celestrak.org/x', retrievedAt: new Date() }) });
    const res = await request(app(service)).get('/spacecraft/iss/elements');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=600');
    expect(res.body).toMatchObject({ success: true, data: { spacecraft: 'iss', noradCatalogId: 25544 }, meta: { source: 'CelesTrak' } });
  });

  it('serves Hubble and Tiangong by their NORAD catalogue numbers', async () => {
    const fetchGp = vi.fn(async (id: number) => ({ omm: { ...OMM, NORAD_CAT_ID: id }, sourceUrl: 'https://celestrak.org/x', retrievedAt: new Date() }));
    const service = new SpacecraftService({ fetchGp });
    expect((await request(app(service)).get('/spacecraft/hubble/elements')).body.data.noradCatalogId).toBe(20580);
    expect((await request(app(service)).get('/spacecraft/tiangong/elements')).body.data.noradCatalogId).toBe(48274);
    expect(fetchGp.mock.calls.map(([id]) => id)).toEqual([20580, 48274]);
  });

  it('returns 404 for spacecraft without published elements', async () => {
    const service = new SpacecraftService({ fetchGp: vi.fn() });
    const res = await request(app(service)).get('/spacecraft/voyager-1/elements');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('SPACECRAFT_NOT_FOUND');
  });
});
