import fs from 'fs/promises';
import path from 'path';
import { JWTPayload } from '../types';
import { HttpError } from '../utils/httpError';

const SKILLS_DIR = process.env.DESIGNOS_SKILLS_DIR
  ? path.resolve(process.env.DESIGNOS_SKILLS_DIR)
  : path.resolve(__dirname, '../../..', 'designos-skills');

const MAX_SKILL_BYTES = 100 * 1024;

export type MarkdownSkill = {
  command: string;
  name: string;
  title: string;
  description: string;
  usage: string;
  placeholder: string;
  aliases: string[];
  tags: string[];
  requiresInput: boolean;
  confirmationRequired: false;
  scope: 'private';
  kind: 'markdown_skill';
  enabled: boolean;
  sourcePath: string;
  content?: string;
};

function canManageSkills(role?: string) {
  return role === 'admin' || role === 'design_leader' || role === 'designer';
}

function toSlug(value: string) {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return slug || `skill-${Date.now()}`;
}

function stripExtension(fileName: string) {
  return path.basename(fileName).replace(/\.(md|markdown)$/i, '');
}

function parseListValue(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed
      .slice(1, -1)
      .split(',')
      .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
  }
  return trimmed.split(',').map((item) => item.trim()).filter(Boolean);
}

function parseFrontmatter(raw: string) {
  const normalized = raw.replace(/^\uFEFF/, '');
  if (!normalized.startsWith('---\n') && !normalized.startsWith('---\r\n')) {
    return { data: {} as Record<string, string | string[]>, body: normalized };
  }

  const endMatch = normalized.match(/\r?\n---\r?\n/);
  if (!endMatch || endMatch.index === undefined) {
    return { data: {} as Record<string, string | string[]>, body: normalized };
  }

  const frontmatter = normalized.slice(normalized.indexOf('\n') + 1, endMatch.index);
  const body = normalized.slice(endMatch.index + endMatch[0].length);
  const data: Record<string, string | string[]> = {};

  for (const line of frontmatter.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf(':');
    if (separator <= 0) continue;

    const key = trimmed.slice(0, separator).trim();
    const rawValue = trimmed.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '');
    data[key] = key === 'aliases' || key === 'trigger' || key === 'triggers' || key === 'tags'
      ? parseListValue(rawValue)
      : rawValue;
  }

  return { data, body };
}

function serializeFrontmatterValue(value: string | string[]) {
  if (Array.isArray(value)) return value.join(', ');
  return value;
}

function writeFrontmatter(data: Record<string, string | string[]>, body: string) {
  const lines = Object.entries(data).map(([key, value]) => `${key}: ${serializeFrontmatterValue(value)}`);
  return ['---', ...lines, '---', '', body.replace(/^\s+/, '')].join('\n');
}

function firstString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function stringList(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
}

function isEnabled(value: unknown) {
  if (value === undefined) return true;
  return String(value).trim().toLowerCase() !== 'false';
}

async function findSkillFiles(dir: string) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err: any) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }

  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);

    if (entry.isFile() && /\.(md|markdown)$/i.test(entry.name)) {
      files.push(fullPath);
      continue;
    }

    if (entry.isDirectory()) {
      const skillPath = path.join(fullPath, 'SKILL.md');
      try {
        await fs.access(skillPath);
        files.push(skillPath);
      } catch {
        // Ignore folders that are not skill folders.
      }
    }
  }

  return files.sort((a, b) => a.localeCompare(b));
}

async function readSkillFile(filePath: string, includeContent: boolean): Promise<MarkdownSkill | null> {
  const stat = await fs.stat(filePath);
  if (stat.size > MAX_SKILL_BYTES) return null;

  const raw = await fs.readFile(filePath, 'utf8');
  const { data, body } = parseFrontmatter(raw);
  const baseName = path.basename(filePath).toLowerCase() === 'skill.md'
    ? path.basename(path.dirname(filePath))
    : stripExtension(filePath);
  const name = toSlug(firstString(data.name) || baseName);
  const title = firstString(data.title) || firstString(data.display_name) || firstString(data.name) || baseName;
  const description = firstString(data.description) || body.split(/\r?\n/).find((line) => line.trim())?.trim() || 'Markdown 指令型 Skill';
  const aliases = Array.from(new Set([
    ...stringList(data.aliases),
    ...stringList(data.trigger),
    ...stringList(data.triggers),
  ]));
  const tags = Array.from(new Set([
    ...stringList(data.tags),
    ...stringList(data.trigger),
    ...stringList(data.triggers),
  ]));

  return {
    command: `$${name}`,
    name,
    title,
    description,
    usage: `$${name} 说明你的具体任务`,
    placeholder: `输入要交给「${title}」处理的内容`,
    aliases: aliases.map((alias) => alias.startsWith('$') ? alias : `$${toSlug(alias)}`),
    tags,
    requiresInput: true,
    confirmationRequired: false,
    scope: 'private',
    kind: 'markdown_skill',
    enabled: isEnabled(data.enabled),
    sourcePath: path.relative(SKILLS_DIR, filePath),
    ...(includeContent ? { content: body.trim() || raw.trim() } : {}),
  };
}

export async function listMarkdownSkills(input: { includeDisabled?: boolean } = {}) {
  const files = await findSkillFiles(SKILLS_DIR);
  const skills = await Promise.all(files.map((file) => readSkillFile(file, false)));
  return skills.filter((skill): skill is MarkdownSkill => Boolean(skill && (input.includeDisabled || skill.enabled)));
}

async function getMarkdownSkillWithPath(nameOrCommand: string, includeDisabled = false) {
  const normalized = toSlug(nameOrCommand.replace(/^\$/, ''));
  const files = await findSkillFiles(SKILLS_DIR);

  for (const file of files) {
    const skill = await readSkillFile(file, true);
    if (!skill || (!includeDisabled && !skill.enabled)) continue;
    const names = [skill.name, skill.command, ...skill.aliases].map((item) => toSlug(item.replace(/^\$/, '')));
    if (names.includes(normalized)) return { skill, filePath: file };
  }

  throw new HttpError(404, 'Skill not found');
}

export async function getMarkdownSkill(nameOrCommand: string, input: { includeDisabled?: boolean } = {}) {
  const found = await getMarkdownSkillWithPath(nameOrCommand, Boolean(input.includeDisabled));
  return found.skill;
}

export async function saveUploadedMarkdownSkill(input: {
  fileName: string;
  content: string;
}, user: JWTPayload) {
  if (!canManageSkills(user.role)) {
    throw new HttpError(403, 'Insufficient permissions');
  }

  const bytes = Buffer.byteLength(input.content, 'utf8');
  if (bytes <= 0) throw new HttpError(400, 'Skill file is empty');
  if (bytes > MAX_SKILL_BYTES) throw new HttpError(400, 'Skill file is too large');

  const { data } = parseFrontmatter(input.content);
  const name = toSlug(firstString(data.name) || stripExtension(input.fileName));
  await fs.mkdir(SKILLS_DIR, { recursive: true });

  const filePath = path.join(SKILLS_DIR, `${name}.md`);
  await fs.writeFile(filePath, input.content, 'utf8');

  const saved = await readSkillFile(filePath, true);
  if (!saved) throw new HttpError(400, 'Invalid skill file');
  return saved;
}

export async function setMarkdownSkillEnabled(nameOrCommand: string, enabled: boolean, user: JWTPayload) {
  if (!canManageSkills(user.role)) {
    throw new HttpError(403, 'Insufficient permissions');
  }

  const { filePath } = await getMarkdownSkillWithPath(nameOrCommand, true);
  const raw = await fs.readFile(filePath, 'utf8');
  const { data, body } = parseFrontmatter(raw);
  const nextData = { ...data, enabled: String(enabled) };
  await fs.writeFile(filePath, writeFrontmatter(nextData, body), 'utf8');

  const updated = await readSkillFile(filePath, true);
  if (!updated) throw new HttpError(400, 'Invalid skill file');
  return updated;
}

export async function deleteMarkdownSkill(nameOrCommand: string, user: JWTPayload) {
  if (!canManageSkills(user.role)) {
    throw new HttpError(403, 'Insufficient permissions');
  }

  const { skill, filePath } = await getMarkdownSkillWithPath(nameOrCommand, true);
  await fs.unlink(filePath);
  return skill;
}
