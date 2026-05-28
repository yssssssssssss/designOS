import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { z } from 'zod';
import { query } from '../utils/db';
import { authenticateToken, requireRole } from '../middleware/auth';
import { v4 as uuidv4 } from 'uuid';
import { normalizeOptionalText, normalizeTags } from '../services/requirementWorkflow';
import { optionalTextSchema, tagsInputSchema, validateInput } from '../utils/validation';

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

// Multer 配置：上传竞品截图
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, path.resolve(__dirname, '../../uploads')),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `competitor-${uuidv4()}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// 列表 + 搜索
router.get('/', async (req, res) => {
  try {
    const { q, platform, category, tag, page = '1', limit = '20' } = req.query;
    let sql = `
      SELECT c.*, u.display_name as created_by_name
      FROM competitor_references c
      LEFT JOIN users u ON c.created_by = u.id
      WHERE c.status = 'active'
    `;
    const params: any[] = [];
    let idx = 1;

    if (q) {
      sql += ` AND (c.name ILIKE $${idx} OR c.description ILIKE $${idx} OR c.platform ILIKE $${idx})`;
      params.push(`%${q}%`);
      idx++;
    }
    if (platform) {
      sql += ` AND c.platform = $${idx}`;
      params.push(platform);
      idx++;
    }
    if (category) {
      sql += ` AND c.category = $${idx}`;
      params.push(category);
      idx++;
    }
    if (tag) {
      sql += ` AND $${idx} = ANY(c.tags)`;
      params.push(tag);
      idx++;
    }

    const countResult = await query(sql.replace('SELECT c.*, u.display_name as created_by_name', 'SELECT COUNT(*)'), params);
    const total = parseInt(countResult.rows[0].count, 10);

    sql += ` ORDER BY c.created_at DESC LIMIT $${idx} OFFSET $${idx + 1}`;
    params.push(parseInt(limit as string), (parseInt(page as string) - 1) * parseInt(limit as string));

    const result = await query(sql, params);

    // 获取所有平台和分类用于筛选
    const platforms = await query(`SELECT DISTINCT platform FROM competitor_references WHERE status = 'active' ORDER BY platform`);
    const categories = await query(`SELECT DISTINCT category FROM competitor_references WHERE status = 'active' ORDER BY category`);
    const allTags = await query(`SELECT DISTINCT UNNEST(tags) as tag FROM competitor_references WHERE status = 'active' ORDER BY tag`);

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
router.post('/', requireRole('admin', 'design_leader', 'designer'), upload.single('image'), async (req, res) => {
  try {
    const parsed = validateInput(competitorCreateSchema.safeParse(req.body), res);
    if (!parsed) return;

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
    console.error('Create competitor error:', err);
    res.status(500).json({ success: false, error: 'Failed to create competitor' });
  }
});

// 更新
router.patch('/:id', requireRole('admin', 'design_leader', 'designer'), upload.single('image'), async (req, res) => {
  try {
    const { id } = req.params;
    const parsed = validateInput(competitorUpdateSchema.safeParse(req.body), res);
    if (!parsed) return;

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
