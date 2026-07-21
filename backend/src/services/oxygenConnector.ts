import { execFile } from 'child_process';
import { promisify } from 'util';
import { HttpError } from '../utils/httpError';

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT_MS = 30000;
const MAX_BUFFER = 8 * 1024 * 1024;
const DEFAULT_METASEARCH_ENDPOINT = 'https://agentkits-a2a-gateway.jd.com/agents/sku-search';

type CommandCheck = {
  command: string;
  available: boolean;
  path?: string;
  version?: string;
  error?: string;
};

export type OxygenProductRecord = {
  id: string;
  title: string;
  url?: string | null;
  imageUrl?: string | null;
  price?: string | number | null;
  shopName?: string | null;
  brand?: string | null;
  category?: string | null;
  isSelf?: boolean | null;
  source: 'oxygen_metasearch';
  raw: Record<string, unknown>;
};

export type OxygenSearchResult = {
  query: string;
  summary: string;
  source: 'oxygen_metasearch';
  records: OxygenProductRecord[];
  raw: unknown;
};

export type OxygenKnowledgeResult = {
  query: string;
  summary: string;
  source: 'oxygen_kb';
  records: Array<Record<string, unknown>>;
  raw: unknown;
};

export type OxygenCommentResult = {
  query: string;
  summary: string;
  source: 'oxygen_comment';
  records: Array<Record<string, unknown>>;
  raw: unknown;
};

function errorMessage(err: unknown) {
  if (err instanceof Error) return err.message;
  return String(err || 'Unknown error');
}

async function runCli(command: string, args: string[], timeoutMs = DEFAULT_TIMEOUT_MS) {
  try {
    const result = await execFileAsync(command, args, {
      timeout: timeoutMs,
      maxBuffer: MAX_BUFFER,
      env: process.env,
    });
    return {
      ok: true,
      stdout: result.stdout || '',
      stderr: result.stderr || '',
    };
  } catch (err: any) {
    return {
      ok: false,
      stdout: err?.stdout || '',
      stderr: err?.stderr || '',
      error: errorMessage(err),
    };
  }
}

async function commandExists(command: string) {
  const which = await runCli('which', [command], 5000);
  return which.ok;
}

async function checkCommand(command: string, args: string[] = ['--help']): Promise<CommandCheck> {
  const which = await runCli('which', [command], 5000);
  if (!which.ok) {
    return {
      command,
      available: false,
      error: which.error || which.stderr || `${command} not found`,
    };
  }

  const probe = await runCli(command, args, 10000);
  return {
    command,
    available: probe.ok,
    path: which.stdout.trim() || undefined,
    version: probe.stdout.trim().split('\n')[0] || undefined,
    error: probe.ok ? undefined : probe.error || probe.stderr,
  };
}

function firstString(obj: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

function findArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];

  const obj = value as Record<string, unknown>;
  const candidateKeys = ['records', 'items', 'products', 'results', 'data', 'list'];
  for (const key of candidateKeys) {
    const nested = obj[key];
    if (Array.isArray(nested)) return nested;
    const fromNested = findArray(nested);
    if (fromNested.length) return fromNested;
  }
  return [];
}

function normalizeProductRecord(item: unknown, index: number): OxygenProductRecord {
  const raw = item && typeof item === 'object' ? item as Record<string, unknown> : { value: item };
  const id = firstString(raw, ['skuId', 'sku_id', 'wareId', 'ware_id', 'spuId', 'spu_id', 'id', 'itemId', 'item_id'])
    || `oxygen-product-${index + 1}`;
  const title = firstString(raw, ['title', 'name', 'skuName', 'sku_name', 'wareName', 'ware_name', 'productName', 'product_name'])
    || `商品 ${index + 1}`;

  return {
    id,
    title,
    url: firstString(raw, ['url', 'detailUrl', 'detail_url', 'itemUrl', 'item_url']),
    imageUrl: firstString(raw, ['imageUrl', 'image_url', 'imgUrl', 'img_url', 'image', 'picUrl', 'pic_url']),
    price: firstString(raw, ['price', 'jdPrice', 'jd_price', 'salePrice', 'sale_price']),
    shopName: firstString(raw, ['shopName', 'shop_name', 'shop', 'vendorName', 'vendor_name']),
    brand: firstString(raw, ['brand', 'brandName', 'brand_name']),
    category: firstString(raw, ['category', 'categoryName', 'category_name', 'cidName', 'cid_name']),
    isSelf: typeof raw.is_self === 'boolean' ? raw.is_self : null,
    source: 'oxygen_metasearch',
    raw,
  };
}

function parseJsonOutput(stdout: string) {
  const text = stdout.trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const jsonLine = text.split('\n').find((line) => line.trim().startsWith('{') || line.trim().startsWith('['));
    if (!jsonLine) return null;
    return JSON.parse(jsonLine);
  }
}

function redactSensitiveText(text: string) {
  return text
    .replace(/access_token:[^，\s)]+/gi, 'access_token:<redacted>')
    .replace(/([?&](?:access_)?token=)[^&\s]+/gi, '$1<redacted>')
    .replace(/((?:access_)?token["']?\s*[:=]\s*["']?)[^"',\s}]+/gi, '$1<redacted>');
}

function getCliFailureMessage(raw: unknown, fallback: string) {
  if (!raw || typeof raw !== 'object') return null;

  const obj = raw as Record<string, unknown>;
  if (obj.ok !== false) return null;

  const error = obj.error && typeof obj.error === 'object'
    ? obj.error as Record<string, unknown>
    : {};
  const code = typeof error.code === 'string' && error.code.trim()
    ? `${error.code.trim()}：`
    : '';
  const message = typeof error.message === 'string' && error.message.trim()
    ? error.message.trim()
    : fallback;

  return redactSensitiveText(`${code}${message}`);
}

async function runMetasearch(query: string) {
  const endpoint = process.env.OXYGEN_METASEARCH_ENDPOINT || DEFAULT_METASEARCH_ENDPOINT;

  if (await commandExists('o2')) {
    return runCli('o2', [
      'launch',
      'metasearch',
      'search',
      query,
      '--endpoint',
      endpoint,
      '--output',
      'json',
    ], 45000);
  }

  return runCli('oxygen-metasearch', [
    '--json',
    'search',
    '--output',
    'json',
    '--endpoint',
    endpoint,
    query,
  ], 45000);
}

export async function getOxygenStatus() {
  const [metasearch, kb, comment, oxygenCli, o2] = await Promise.all([
    checkCommand('oxygen-metasearch'),
    checkCommand('o2-kb'),
    checkCommand('oxygen-comment'),
    checkCommand('oxygen-cli'),
    checkCommand('o2'),
  ]);

  const doctor = metasearch.available
    ? await runCli('oxygen-metasearch', ['--json', 'doctor'], 15000)
    : null;
  const smoke = metasearch.available
    ? await runCli('oxygen-metasearch', ['--json', 'smoke'], 15000)
    : null;

  return {
    ready: Boolean(metasearch.available && doctor?.ok),
    o2Available: o2.available || oxygenCli.available,
    oxygenCliAvailable: oxygenCli.available,
    metasearchAvailable: metasearch.available,
    knowledgeBaseAvailable: kb.available,
    commentAvailable: comment.available,
    installedConnectors: [
      metasearch.available ? 'oxygen-metasearch' : null,
      kb.available ? 'o2-kb' : null,
      comment.available ? 'oxygen-comment' : null,
    ].filter(Boolean),
    commands: {
      metasearch,
      kb,
      comment,
      oxygenCli,
      o2,
    },
    checks: {
      metasearchDoctor: doctor ? {
        ok: doctor.ok,
        output: parseJsonOutput(doctor.stdout) || doctor.stdout.trim(),
        error: doctor.ok ? undefined : doctor.error || doctor.stderr,
      } : null,
      metasearchSmoke: smoke ? {
        ok: smoke.ok,
        output: parseJsonOutput(smoke.stdout) || smoke.stdout.trim(),
        error: smoke.ok ? undefined : smoke.error || smoke.stderr,
      } : null,
    },
  };
}

export async function searchOxygenProducts(input: {
  query: string;
  limit?: number;
}): Promise<OxygenSearchResult> {
  const q = input.query.trim();
  if (!q) throw new HttpError(400, 'query is required');

  const result = await runMetasearch(q);
  if (!result.ok) {
    throw new HttpError(502, result.error || result.stderr || 'oxygen-metasearch failed');
  }

  const raw = parseJsonOutput(result.stdout);
  if (!raw) {
    throw new HttpError(502, 'oxygen-metasearch returned non-JSON output');
  }
  const cliFailure = getCliFailureMessage(raw, 'oxygen-metasearch failed');
  if (cliFailure) {
    throw new HttpError(502, cliFailure);
  }

  const records = findArray(raw)
    .slice(0, input.limit || 10)
    .map(normalizeProductRecord);

  return {
    query: q,
    source: 'oxygen_metasearch',
    summary: records.length > 0
      ? `通过 Oxygen 商品搜索找到 ${records.length} 条结果。`
      : 'Oxygen 商品搜索未返回匹配结果。',
    records,
    raw,
  };
}

export async function searchOxygenKnowledge(input: {
  query: string;
  limit?: number;
}): Promise<OxygenKnowledgeResult> {
  const q = input.query.trim();
  if (!q) throw new HttpError(400, 'query is required');

  const result = await runCli('o2-kb', ['recall', 'list', '--json', q], 45000);
  if (!result.ok) {
    throw new HttpError(502, result.error || result.stderr || 'o2-kb recall failed');
  }

  const raw = parseJsonOutput(result.stdout);
  if (!raw) {
    throw new HttpError(502, 'o2-kb returned non-JSON output');
  }
  const cliFailure = getCliFailureMessage(raw, 'o2-kb recall failed');
  if (cliFailure) {
    throw new HttpError(502, cliFailure);
  }

  const records = findArray(raw)
    .slice(0, input.limit || 10)
    .map((item) => item && typeof item === 'object' ? item as Record<string, unknown> : { value: item });

  return {
    query: q,
    source: 'oxygen_kb',
    summary: records.length > 0
      ? `通过 Oxygen 知识库检索找到 ${records.length} 条资料。`
      : 'Oxygen 知识库检索未返回匹配资料。',
    records,
    raw,
  };
}

function buildCommentArgs(input: { query: string; pageSize?: number }) {
  const q = input.query.trim();
  const args = ['comment', 'list', '--json', '--page-size', String(input.pageSize || 20)];

  if (/^[0-9,\s]+$/.test(q)) {
    args.push('--sku-ids', q.replace(/\s+/g, ''));
    return args;
  }

  args.push('--sku-name', q);
  return args;
}

export async function searchOxygenComments(input: {
  query: string;
  limit?: number;
}): Promise<OxygenCommentResult> {
  const q = input.query.trim();
  if (!q) throw new HttpError(400, 'query is required');

  const result = await runCli('oxygen-comment', buildCommentArgs({ query: q, pageSize: input.limit || 20 }), 45000);
  if (!result.ok) {
    throw new HttpError(502, result.error || result.stderr || 'oxygen-comment failed');
  }

  const raw = parseJsonOutput(result.stdout);
  if (!raw) {
    throw new HttpError(502, 'oxygen-comment returned non-JSON output');
  }
  const cliFailure = getCliFailureMessage(raw, 'oxygen-comment failed');
  if (cliFailure) {
    throw new HttpError(502, cliFailure);
  }

  const records = findArray(raw)
    .slice(0, input.limit || 20)
    .map((item) => item && typeof item === 'object' ? item as Record<string, unknown> : { value: item });

  return {
    query: q,
    source: 'oxygen_comment',
    summary: records.length > 0
      ? `通过 Oxygen 评论查询找到 ${records.length} 条用户反馈。`
      : 'Oxygen 评论查询未返回匹配反馈。',
    records,
    raw,
  };
}
