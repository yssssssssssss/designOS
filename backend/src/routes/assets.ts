import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { query } from '../utils/db';
import { authenticateToken, requireRole } from '../middleware/auth';
import { normalizeOptionalText, normalizeTags } from '../services/requirementWorkflow';
import { optionalTextSchema, tagsInputSchema, validateInput } from '../utils/validation';
import {
  createImageUpload,
  handleUploadError,
  hasValidImageSignature,
  removeUploadedFile,
} from '../utils/upload';

const router = Router();
router.use(authenticateToken);

const assetCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.string().trim().min(1).max(80),
  tags: tagsInputSchema,
  fileUrl: optionalTextSchema(2000),
  url: optionalTextSchema(2000),
  description: optionalTextSchema(5000),
  author: optionalTextSchema(200),
  version: optionalTextSchema(80),
});

const assetUpdateSchema = assetCreateSchema.partial().extend({
  imageUrl: optionalTextSchema(2000),
});

const uploadThumbnail = createImageUpload('asset', 10 * 1024 * 1024).single('thumbnail');

function handleThumbnailUpload(req: Request, res: Response, next: NextFunction) {
  uploadThumbnail(req, res, (err) => {
    if (err && handleUploadError(err, res)) return;
    next(err);
  });
}

function rejectInvalidThumbnail(req: Request, res: Response) {
  if (!req.file || hasValidImageSignature(req.file)) return false;

  removeUploadedFile(req.file);
  res.status(400).json({ success: false, error: 'Invalid image file' });
  return true;
}

// 列表 + 搜索
router.get('/', async (req, res) => {
  try {
    const { q, type, tag, page = '1', limit = '20' } = req.query;
    let sql = `
      SELECT a.*, u.display_name as created_by_name
      FROM design_assets a
      LEFT JOIN users u ON a.created_by = u.id
      WHERE a.status = 'active'
    `;
    const params: any[] = [];
    let idx = 1;

    if (q) {
      sql += ` AND (
        a.name ILIKE $${idx}
        OR a.type ILIKE $${idx}
        OR a.metadata->>'description' ILIKE $${idx}
        OR EXISTS (
          SELECT 1 FROM unnest(a.tags) AS tag_value
          WHERE tag_value ILIKE $${idx}
        )
      )`;
      params.push(`%${q}%`);
      idx++;
    }
    if (type) {
      sql += ` AND a.type = $${idx}`;
      params.push(type);
      idx++;
    }
    if (tag) {
      sql += ` AND $${idx} = ANY(a.tags)`;
      params.push(tag);
      idx++;
    }

    const countResult = await query(sql.replace('SELECT a.*, u.display_name as created_by_name', 'SELECT COUNT(*)'), params);
    const total = parseInt(countResult.rows[0].count, 10);

    sql += ` ORDER BY a.created_at DESC LIMIT $${idx} OFFSET $${idx + 1}`;
    params.push(parseInt(limit as string), (parseInt(page as string) - 1) * parseInt(limit as string));

    const result = await query(sql, params);

    const types = await query(`SELECT DISTINCT type FROM design_assets WHERE status = 'active' ORDER BY type`);
    const allTags = await query(`SELECT DISTINCT UNNEST(tags) as tag FROM design_assets WHERE status = 'active' ORDER BY tag`);

    res.json({
      success: true,
      data: result.rows,
      meta: {
        total,
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        totalPages: Math.ceil(total / parseInt(limit as string)),
      },
      filters: {
        types: types.rows.map((r: any) => r.type),
        tags: allTags.rows.map((r: any) => r.tag),
      },
    });
  } catch (err) {
    console.error('List assets error:', err);
    res.status(500).json({ success: false, error: 'Failed to list assets' });
  }
});

// 详情
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await query(`
      SELECT a.*, u.display_name as created_by_name
      FROM design_assets a
      LEFT JOIN users u ON a.created_by = u.id
      WHERE a.id = $1
    `, [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Not found' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Get asset error:', err);
    res.status(500).json({ success: false, error: 'Failed to get asset' });
  }
});

// 创建
router.post('/', requireRole('admin', 'design_leader', 'designer'), handleThumbnailUpload, async (req, res) => {
  try {
    const parsed = validateInput(assetCreateSchema.safeParse(req.body), res);
    if (!parsed) {
      removeUploadedFile(req.file);
      return;
    }
    if (rejectInvalidThumbnail(req, res)) return;

    const { name, type, tags, fileUrl, url, description, author, version } = parsed;
    const user = req.user!;

    const finalFileUrl = normalizeOptionalText(fileUrl || url);
    const thumbnail_url = req.file ? `/uploads/${req.file.filename}` : finalFileUrl;
    const tagArray = normalizeTags(tags);
    const metadata: any = {};
    if (description) metadata.description = description;
    if (author) metadata.author = author;
    if (version) metadata.version = version;

    const result = await query(
      `INSERT INTO design_assets (name, type, file_url, thumbnail_url, tags, metadata, created_by, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'active') RETURNING *`,
      [name, type, finalFileUrl || thumbnail_url, thumbnail_url, tagArray, metadata, user.userId]
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    removeUploadedFile(req.file);
    console.error('Create asset error:', err);
    res.status(500).json({ success: false, error: 'Failed to create asset' });
  }
});

// 更新
router.patch('/:id', requireRole('admin', 'design_leader', 'designer'), handleThumbnailUpload, async (req, res) => {
  try {
    const { id } = req.params;
    const parsed = validateInput(assetUpdateSchema.safeParse(req.body), res);
    if (!parsed) {
      removeUploadedFile(req.file);
      return;
    }
    if (rejectInvalidThumbnail(req, res)) return;

    const { name, type, tags, fileUrl, imageUrl, description, author, version } = parsed;

    const thumbnail_url = req.file ? `/uploads/${req.file.filename}` : (imageUrl !== undefined ? imageUrl : undefined);
    const tagArray = tags !== undefined ? normalizeTags(tags) : undefined;

    const sets: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (name !== undefined) { sets.push(`name = $${idx++}`); params.push(name); }
    if (type !== undefined) { sets.push(`type = $${idx++}`); params.push(type); }
    if (fileUrl !== undefined) { sets.push(`file_url = $${idx++}`); params.push(fileUrl); }
    if (thumbnail_url !== undefined) { sets.push(`thumbnail_url = $${idx++}`); params.push(thumbnail_url); }
    if (tagArray !== undefined) { sets.push(`tags = $${idx++}`); params.push(tagArray); }

    // metadata 字段更新
    if (description !== undefined || author !== undefined || version !== undefined) {
      sets.push(`metadata = COALESCE(metadata, '{}') || $${idx++}`);
      const metaPatch: any = {};
      if (description !== undefined) metaPatch.description = description;
      if (author !== undefined) metaPatch.author = author;
      if (version !== undefined) metaPatch.version = version;
      params.push(JSON.stringify(metaPatch));
    }

    if (sets.length === 0) {
      return res.status(400).json({ success: false, error: 'No fields to update' });
    }

    params.push(id);
    const result = await query(
      `UPDATE design_assets SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    removeUploadedFile(req.file);
    console.error('Update asset error:', err);
    res.status(500).json({ success: false, error: 'Failed to update asset' });
  }
});

// 删除（软删除）
router.delete('/:id', requireRole('admin', 'design_leader'), async (req, res) => {
  try {
    const { id } = req.params;
    await query(`UPDATE design_assets SET status = 'archived' WHERE id = $1`, [id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete asset error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete asset' });
  }
});

export { router as assetRouter };
