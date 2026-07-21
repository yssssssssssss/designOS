import fs from 'fs';
import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { authenticateToken, requireRole } from '../middleware/auth';
import { aiService } from '../services/ai';
import { JWTPayload } from '../types';
import { query } from '../utils/db';
import { createTextUpload, handleUploadError, removeUploadedFile } from '../utils/upload';
import { optionalTextSchema, uuidSchema, validateInput } from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const MAX_DEFINITION_FILE_SIZE = 1024 * 1024;
const MAX_DEFINITION_CONTENT_LENGTH = 1024 * 1024;

const uploadDefinitionFile = createTextUpload('requirement-definition', MAX_DEFINITION_FILE_SIZE).single('file');

const checklistItemSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(1000),
  example: z.string().trim().max(1000).default(''),
  required: z.preprocess((value) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  }, z.boolean()),
});

const checklistItemsSchema = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') return value;

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}, z.array(checklistItemSchema).max(50).optional());

const listDefinitionsQuerySchema = z.object({
  q: optionalTextSchema(200),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const createDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: optionalTextSchema(5000),
  content: optionalTextSchema(MAX_DEFINITION_CONTENT_LENGTH),
  checklistItems: checklistItemsSchema,
  checklist_items: checklistItemsSchema,
});

const updateDefinitionSchema = createDefinitionSchema.partial();

function handleDefinitionUpload(req: Request, res: Response, next: NextFunction) {
  uploadDefinitionFile(req, res, (err) => {
    if (err && handleUploadError(err, res)) return;
    next(err);
  });
}

function readUploadedText(file?: Express.Multer.File) {
  if (!file) return '';
  return fs.readFileSync(file.path, 'utf8').trim();
}

function rejectInvalidContent(content: string, res: Response) {
  if (!content) {
    res.status(400).json({ success: false, error: 'Requirement definition content is required' });
    return true;
  }

  if (content.length > MAX_DEFINITION_CONTENT_LENGTH || content.includes('\0')) {
    res.status(400).json({ success: false, error: 'Requirement definition content is invalid or too large' });
    return true;
  }

  return false;
}

function getChecklistItems(input: {
  checklistItems?: z.infer<typeof checklistItemSchema>[];
  checklist_items?: z.infer<typeof checklistItemSchema>[];
}, content: string) {
  const explicitItems = input.checklistItems || input.checklist_items;
  if (explicitItems !== undefined) return explicitItems;
  return aiService.parseChecklistMarkdown(content);
}

function canWriteDefinition(definition: { created_by?: string | null }, user: JWTPayload) {
  return user.role === 'admin' || user.role === 'design_leader' || definition.created_by === user.userId;
}

async function getDefinitionForWrite(id: string, user: JWTPayload) {
  const result = await query('SELECT id, created_by FROM requirement_definitions WHERE id = $1 AND status = $2', [id, 'active']);
  const definition = result.rows[0];
  if (!definition) {
    return { status: 404, error: 'Requirement definition not found' };
  }
  if (!canWriteDefinition(definition, user)) {
    return { status: 403, error: 'Not authorized' };
  }
  return { definition };
}

// List active requirement definitions. Requesters need this before submitting PRDs.
router.get('/', async (req, res) => {
  try {
    const parsed = validateInput(listDefinitionsQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const { q, page, limit } = parsed;
    const params: any[] = ['active'];
    let whereSql = 'WHERE rd.status = $1';
    let idx = 2;

    if (q) {
      whereSql += ` AND (rd.name ILIKE $${idx} OR rd.description ILIKE $${idx} OR rd.content ILIKE $${idx})`;
      params.push(`%${q}%`);
      idx++;
    }

    const countResult = await query(
      `SELECT COUNT(*)::int AS total FROM requirement_definitions rd ${whereSql}`,
      params
    );
    const total = countResult.rows[0]?.total || 0;
    const listParams = [...params, limit, (page - 1) * limit];

    const result = await query(`
      SELECT rd.id, rd.name, rd.description, rd.checklist_items, rd.source_file_url,
        rd.source_file_name, rd.version, rd.status, rd.created_by, rd.created_at, rd.updated_at,
        LEFT(rd.content, 240) AS content_preview,
        u.display_name AS created_by_name
      FROM requirement_definitions rd
      LEFT JOIN users u ON rd.created_by = u.id
      ${whereSql}
      ORDER BY rd.updated_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
    `, listParams);

    res.json({
      success: true,
      data: result.rows,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    console.error('List requirement definitions error:', err);
    res.status(500).json({ success: false, error: 'Failed to list requirement definitions' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const id = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!id) return;

    const result = await query(`
      SELECT rd.*, u.display_name AS created_by_name
      FROM requirement_definitions rd
      LEFT JOIN users u ON rd.created_by = u.id
      WHERE rd.id = $1 AND rd.status = 'active'
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement definition not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Get requirement definition error:', err);
    res.status(500).json({ success: false, error: 'Failed to get requirement definition' });
  }
});

router.post('/', requireRole('admin', 'design_leader', 'designer'), handleDefinitionUpload, async (req, res) => {
  try {
    const parsed = validateInput(createDefinitionSchema.safeParse(req.body), res);
    if (!parsed) {
      removeUploadedFile(req.file);
      return;
    }

    const uploadedContent = readUploadedText(req.file);
    const content = parsed.content || uploadedContent;
    if (rejectInvalidContent(content, res)) {
      removeUploadedFile(req.file);
      return;
    }

    const checklistItems = getChecklistItems(parsed, content);
    const sourceFileUrl = req.file ? `/uploads/${req.file.filename}` : null;
    const sourceFileName = req.file?.originalname || null;

    const result = await query(
      `INSERT INTO requirement_definitions
        (name, description, content, checklist_items, source_file_url, source_file_name, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        parsed.name,
        parsed.description || null,
        content,
        JSON.stringify(checklistItems),
        sourceFileUrl,
        sourceFileName,
        req.user!.userId,
      ]
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    removeUploadedFile(req.file);
    console.error('Create requirement definition error:', err);
    res.status(500).json({ success: false, error: 'Failed to create requirement definition' });
  }
});

router.patch('/:id', requireRole('admin', 'design_leader', 'designer'), handleDefinitionUpload, async (req, res) => {
  try {
    const id = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!id) {
      removeUploadedFile(req.file);
      return;
    }

    const writable = await getDefinitionForWrite(id, req.user!);
    if (!('definition' in writable)) {
      removeUploadedFile(req.file);
      return res.status(writable.status).json({ success: false, error: writable.error });
    }

    const parsed = validateInput(updateDefinitionSchema.safeParse(req.body), res);
    if (!parsed) {
      removeUploadedFile(req.file);
      return;
    }

    const uploadedContent = readUploadedText(req.file);
    const nextContent = parsed.content !== undefined ? parsed.content : uploadedContent;

    const sets: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (parsed.name !== undefined) { sets.push(`name = $${idx++}`); params.push(parsed.name); }
    if (parsed.description !== undefined) { sets.push(`description = $${idx++}`); params.push(parsed.description || null); }

    if (nextContent) {
      if (rejectInvalidContent(nextContent, res)) {
        removeUploadedFile(req.file);
        return;
      }
      sets.push(`content = $${idx++}`);
      params.push(nextContent);
      sets.push(`checklist_items = $${idx++}`);
      params.push(JSON.stringify(getChecklistItems(parsed, nextContent)));
    }

    if (req.file) {
      sets.push(`source_file_url = $${idx++}`);
      params.push(`/uploads/${req.file.filename}`);
      sets.push(`source_file_name = $${idx++}`);
      params.push(req.file.originalname);
    }

    if (sets.length === 0) {
      removeUploadedFile(req.file);
      return res.status(400).json({ success: false, error: 'No fields to update' });
    }

    sets.push('version = version + 1');
    params.push(id);

    const result = await query(
      `UPDATE requirement_definitions
       SET ${sets.join(', ')}
       WHERE id = $${idx} AND status = 'active'
       RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement definition not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    removeUploadedFile(req.file);
    console.error('Update requirement definition error:', err);
    res.status(500).json({ success: false, error: 'Failed to update requirement definition' });
  }
});

router.delete('/:id', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const id = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!id) return;

    const writable = await getDefinitionForWrite(id, req.user!);
    if (!('definition' in writable)) {
      return res.status(writable.status).json({ success: false, error: writable.error });
    }

    const result = await query(
      `UPDATE requirement_definitions
       SET status = 'archived', version = version + 1
       WHERE id = $1 AND status = 'active'
       RETURNING id, name, status, version`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement definition not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Archive requirement definition error:', err);
    res.status(500).json({ success: false, error: 'Failed to archive requirement definition' });
  }
});

export { router as requirementDefinitionRouter };
