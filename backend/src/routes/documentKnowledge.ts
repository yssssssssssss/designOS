import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken, requireRole } from '../middleware/auth';
import {
  debugSearchDocumentChunks,
  indexMarkdownCollection,
  listDocumentCollections,
  searchDocumentChunks,
} from '../services/documentKnowledgeService';
import { optionalTextSchema, optionalUuidSchema, validateInput } from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const indexCollectionSchema = z.object({
  name: z.string().trim().min(1).max(200),
  rootPath: z.string().trim().min(1).max(2000),
  projectId: optionalUuidSchema,
  sourceType: z.string().trim().min(1).max(40).default('markdown_wiki'),
  metadata: z.record(z.unknown()).default({}),
  excludePaths: z.array(z.string().trim().min(1).max(500)).max(100).default([]),
});

const searchSchema = z.object({
  q: optionalTextSchema(500),
  collectionId: optionalUuidSchema,
  projectId: optionalUuidSchema,
  limit: z.coerce.number().int().min(1).max(12).default(6),
});

router.get('/collections', async (_req, res) => {
  try {
    const collections = await listDocumentCollections();
    res.json({ success: true, data: collections });
  } catch (err) {
    console.error('List document collections error:', err);
    res.status(500).json({ success: false, error: 'Failed to list document collections' });
  }
});

router.post('/collections/index', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const parsed = validateInput(indexCollectionSchema.safeParse(req.body), res);
    if (!parsed) return;

    const result = await indexMarkdownCollection({
      ...parsed,
      createdBy: req.user!.userId,
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    console.error('Index document collection error:', err);
    res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to index document collection',
    });
  }
});

router.get('/search', async (req, res) => {
  try {
    const parsed = validateInput(searchSchema.safeParse(req.query), res);
    if (!parsed) return;

    const chunks = await searchDocumentChunks({
      text: parsed.q,
      collectionId: parsed.collectionId,
      projectId: parsed.projectId,
      limit: parsed.limit,
    });
    res.json({ success: true, data: chunks });
  } catch (err) {
    console.error('Search document knowledge error:', err);
    res.status(500).json({ success: false, error: 'Failed to search document knowledge' });
  }
});

router.get('/debug-search', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const parsed = validateInput(searchSchema.safeParse(req.query), res);
    if (!parsed) return;

    const result = await debugSearchDocumentChunks({
      text: parsed.q,
      collectionId: parsed.collectionId,
      projectId: parsed.projectId,
      limit: parsed.limit,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Debug search document knowledge error:', err);
    res.status(500).json({ success: false, error: 'Failed to debug search document knowledge' });
  }
});

export { router as documentKnowledgeRouter };
