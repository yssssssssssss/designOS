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

const competitorCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  platform: z.string().trim().min(1).max(120),
  category: optionalTextSchema(120),
  description: optionalTextSchema(5000),
  tags: tagsInputSchema,
  imageUrl: optionalTextSchema(2000),
  sourceUrl: optionalTextSchema(2000),
  url: optionalTextSchema(2000),
});

const competitorUpdateSchema = competitorCreateSchema.partial();

const uploadImage = createImageUpload('competitor', 5 * 1024 * 1024).single('image');

function handleImageUpload(req: Request, res: Response, next: NextFunction) {
  uploadImage(req, res, (err) => {
    if (err && handleUploadError(err, res)) return;
    next(err);
  });
}

function rejectInvalidImage(req: Request, res: Response) {
  if (!req.file || hasValidImageSignature(req.file)) return false;

  removeUploadedFile(req.file);
  res.status(400).json({ success: false, error: 'Invalid image file' });
  return true;
}

// 列表 + 搜索
router.get('/', async (req, res) => {
  try {
    const { q, platform, category, tag, page = '1', limit = '20' } = req.query;
    const whereClauses = [`c.status = 'active'`];
    const params: any[] = [];
    let idx = 1;

    if (q) {
      whereClauses.push(`(
        c.name ILIKE $${idx}
        OR c.description ILIKE $${idx}
        OR c.platform ILIKE $${idx}
        OR c.category ILIKE $${idx}
        OR EXISTS (
          SELECT 1 FROM unnest(c.tags) AS tag_value
          WHERE tag_value ILIKE $${idx}
        )
      )`);
      params.push(`%${q}%`);
      idx++;
    }
    if (platform) {
      whereClauses.push(`c.platform = $${idx}`);
      params.push(platform);
      idx++;
    }
    if (category) {
      whereClauses.push(`c.category = $${idx}`);
      params.push(category);
      idx++;
    }
    if (tag) {
      whereClauses.push(`$${idx} = ANY(c.tags)`);
      params.push(tag);
      idx++;
    }

    const rankedSql = `
      WITH ranked_competitors AS (
        SELECT
          c.*,
          u.display_name as created_by_name,
          ROW_NUMBER() OVER (
            PARTITION BY
              CASE
                WHEN c.external_source IS NOT NULL THEN CONCAT_WS(
                  '|',
                  LOWER(BTRIM(c.external_source)),
                  LOWER(BTRIM(c.platform)),
                  LOWER(BTRIM(COALESCE(c.category, ''))),
                  LOWER(BTRIM(COALESCE(c.metadata->>'keyword', '')))
                )
                ELSE c.id::text
              END
            ORDER BY
              COALESCE(c.source_updated_at, c.last_synced_at, c.updated_at, c.created_at) DESC NULLS LAST,
              c.created_at DESC,
              c.id DESC
          ) AS duplicate_rank
        FROM competitor_references c
        LEFT JOIN users u ON c.created_by = u.id
        WHERE ${whereClauses.join(' AND ')}
      )
    `;

    const countResult = await query(
      `${rankedSql} SELECT COUNT(*) FROM ranked_competitors WHERE duplicate_rank = 1`,
      params
    );
    const total = parseInt(countResult.rows[0].count, 10);

    const pageSize = parseInt(limit as string);
    const currentPage = parseInt(page as string);
    params.push(pageSize, (currentPage - 1) * pageSize);

    const result = await query(
      `${rankedSql}
       SELECT * FROM ranked_competitors
       WHERE duplicate_rank = 1
       ORDER BY COALESCE(source_updated_at, last_synced_at, updated_at, created_at) DESC NULLS LAST,
         created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      params
    );

    // 获取所有平台和分类用于筛选
    const platforms = await query(`SELECT DISTINCT platform FROM competitor_references WHERE status = 'active' ORDER BY platform`);
    const categories = await query(`SELECT DISTINCT category FROM competitor_references WHERE status = 'active' ORDER BY category`);
    const allTags = await query(`SELECT DISTINCT UNNEST(tags) as tag FROM competitor_references WHERE status = 'active' ORDER BY tag`);

    res.json({
      success: true,
      data: result.rows,
      meta: {
        total,
        page: currentPage,
        limit: pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
      filters: {
        platforms: platforms.rows.map((r: any) => r.platform),
        categories: categories.rows.map((r: any) => r.category).filter(Boolean),
        tags: allTags.rows.map((r: any) => r.tag),
      },
    });
  } catch (err) {
    console.error('List competitors error:', err);
    res.status(500).json({ success: false, error: 'Failed to list competitors' });
  }
});

// 详情
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await query(`
      SELECT c.*, u.display_name as created_by_name
      FROM competitor_references c
      LEFT JOIN users u ON c.created_by = u.id
      WHERE c.id = $1
    `, [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Not found' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Get competitor error:', err);
    res.status(500).json({ success: false, error: 'Failed to get competitor' });
  }
});

// 创建（支持文件上传 + URL）
router.post('/', requireRole('admin', 'design_leader', 'designer'), handleImageUpload, async (req, res) => {
  try {
    const parsed = validateInput(competitorCreateSchema.safeParse(req.body), res);
    if (!parsed) {
      removeUploadedFile(req.file);
      return;
    }
    if (rejectInvalidImage(req, res)) return;

    const { name, platform, category, description, tags, imageUrl, sourceUrl, url } = parsed;
    const user = req.user!;

    const image_url = req.file ? `/uploads/${req.file.filename}` : normalizeOptionalText(imageUrl);
    const tagArray = normalizeTags(tags);
    const metadata = { sourceUrl: normalizeOptionalText(sourceUrl || url) };

    const result = await query(
      `INSERT INTO competitor_references (name, platform, category, description, image_url, tags, metadata, created_by, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active') RETURNING *`,
      [name, platform, category || null, description || null, image_url, tagArray, metadata, user.userId]
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    removeUploadedFile(req.file);
    console.error('Create competitor error:', err);
    res.status(500).json({ success: false, error: 'Failed to create competitor' });
  }
});

// 更新
router.patch('/:id', requireRole('admin', 'design_leader', 'designer'), handleImageUpload, async (req, res) => {
  try {
    const { id } = req.params;
    const parsed = validateInput(competitorUpdateSchema.safeParse(req.body), res);
    if (!parsed) {
      removeUploadedFile(req.file);
      return;
    }
    if (rejectInvalidImage(req, res)) return;

    const { name, platform, category, description, tags, imageUrl } = parsed;
    const user = req.user!;

    const image_url = req.file ? `/uploads/${req.file.filename}` : (imageUrl !== undefined ? imageUrl : undefined);
    const tagArray = tags !== undefined ? normalizeTags(tags) : undefined;

    const sets: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (name !== undefined) { sets.push(`name = $${idx++}`); params.push(name); }
    if (platform !== undefined) { sets.push(`platform = $${idx++}`); params.push(platform); }
    if (category !== undefined) { sets.push(`category = $${idx++}`); params.push(category); }
    if (description !== undefined) { sets.push(`description = $${idx++}`); params.push(description); }
    if (image_url !== undefined) { sets.push(`image_url = $${idx++}`); params.push(image_url); }
    if (tagArray !== undefined) { sets.push(`tags = $${idx++}`); params.push(tagArray); }

    if (sets.length === 0) {
      return res.status(400).json({ success: false, error: 'No fields to update' });
    }

    params.push(id);
    const result = await query(
      `UPDATE competitor_references SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    removeUploadedFile(req.file);
    console.error('Update competitor error:', err);
    res.status(500).json({ success: false, error: 'Failed to update competitor' });
  }
});

// 删除（软删除）
router.delete('/:id', requireRole('admin', 'design_leader'), async (req, res) => {
  try {
    const { id } = req.params;
    await query(`UPDATE competitor_references SET status = 'archived' WHERE id = $1`, [id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Delete competitor error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete competitor' });
  }
});

export { router as competitorRouter };
