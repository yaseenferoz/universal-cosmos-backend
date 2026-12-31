import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../utils/errors.js';
import { success } from '../../utils/response.js';
import type { DatasetService } from './datasets.service.js';

const segment = z.string().regex(/^[a-z0-9][a-z0-9.-]{0,63}$/);

/**
 * GET /datasets: catalogue versions and provenance.
 * GET /datasets/files/:group/:file: a catalogue file rebuilt from the database, in the
 * frontend's compact format (binary or JSON, not the API envelope), with ETag revalidation.
 */
export function createDatasetRouter(service: DatasetService) {
  const router = Router();
  router.get('/', async (_req, res) => {
    res.json(success(await service.list()));
  });
  router.get('/files/:group/:file', async (req, res) => {
    const group = segment.safeParse(req.params.group), name = segment.safeParse(req.params.file);
    if (!group.success || !name.success) throw new AppError(400, 'INVALID_DATASET_FILE', 'Invalid catalogue file path');
    const file = await service.file(`${group.data}/${name.data}`);
    res.setHeader('ETag', file.etag);
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('X-Dataset-Version', String(file.version));
    if (req.headers['if-none-match'] === file.etag) {
      res.status(304).end();
      return;
    }
    res.type(file.contentType);
    if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
      res.setHeader('Content-Encoding', 'gzip');
      res.send(file.gzip);
    } else res.send(file.body);
  });
  return router;
}
