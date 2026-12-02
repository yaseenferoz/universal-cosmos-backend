import { Router } from 'express';
import type { ObjectService } from './modules/objects/objects.service.js';
import type { AssetService } from './modules/assets/assets.service.js';
import { createObjectRouter } from './modules/objects/objects.routes.js';
import { createRouter as planets } from './modules/planets/planets.routes.js';
import { createRouter as moons } from './modules/moons/moons.routes.js';
import { createRouter as stars } from './modules/stars/stars.routes.js';
import { createRouter as galaxies } from './modules/galaxies/galaxies.routes.js';
import { createRouter as nebulae } from './modules/nebulae/nebulae.routes.js';
import { createRouter as exoplanets } from './modules/exoplanets/exoplanets.routes.js';
import { createSolarSystemRouter } from './modules/solar-system/solar-system.routes.js';
import { createSearchRouter } from './modules/search/search.routes.js';
import { createAssetRouter } from './modules/assets/assets.routes.js';
import { createEphemerisRouter } from './modules/ephemeris/ephemeris.routes.js';
import type { EphemerisService } from './modules/ephemeris/ephemeris.service.js';
import { createDatasetRouter } from './modules/datasets/datasets.routes.js';
import type { DatasetService } from './modules/datasets/datasets.service.js';
import { createSpacecraftRouter } from './modules/spacecraft/spacecraft.routes.js';
import type { SpacecraftService } from './modules/spacecraft/spacecraft.service.js';
import { createTypedObjectRouter } from './modules/objects/objects.routes.js';

export interface ApiServices { objects: ObjectService; assets: AssetService; ephemeris?: EphemerisService; datasets?: DatasetService; spacecraft?: SpacecraftService }
export function createApiRouter(services: ApiServices) {
  const router = Router();
  router.use('/objects', createObjectRouter(services.objects));
  router.use('/planets', planets(services.objects));
  router.use('/moons', moons(services.objects));
  router.use('/stars', stars(services.objects));
  router.use('/galaxies', galaxies(services.objects));
  router.use('/nebulae', nebulae(services.objects));
  router.use('/exoplanets', exoplanets(services.objects));
  router.use('/clusters', createTypedObjectRouter(services.objects, 'CLUSTER'));
  router.use('/systems', createSolarSystemRouter(services.objects));
  router.use('/search', createSearchRouter(services.objects));
  router.use('/assets', createAssetRouter(services.assets));
  if (services.ephemeris) router.use('/ephemeris', createEphemerisRouter(services.ephemeris));
  if (services.datasets) router.use('/datasets', createDatasetRouter(services.datasets));
  if (services.spacecraft) router.use('/spacecraft', createSpacecraftRouter(services.spacecraft));
  return router;
}
