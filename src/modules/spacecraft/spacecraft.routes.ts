import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../utils/errors.js';
import { success } from '../../utils/response.js';
import { SPACECRAFT, type SpacecraftId, type SpacecraftService } from './spacecraft.service.js';

const idSchema = z.enum(Object.keys(SPACECRAFT) as [SpacecraftId, ...SpacecraftId[]]);

/** GET /spacecraft/:id/elements: current public SGP4 mean elements with provenance. */
export function createSpacecraftRouter(service: SpacecraftService) {
  const router = Router();
  router.get('/:id/elements', async (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw new AppError(404, 'SPACECRAFT_NOT_FOUND', 'No orbital elements are published for this spacecraft');
    const elements = await service.elements(id.data);
    // Elements change a few times a day; let browsers and the CDN reuse them briefly.
    res.setHeader('Cache-Control', elements.stale ? 'public, max-age=60' : 'public, max-age=600');
    res.json(success(elements, { source: elements.source.provider }));
  });
  return router;
}
