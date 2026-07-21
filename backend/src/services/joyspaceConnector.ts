import { execFile } from 'child_process';
import { promisify } from 'util';
import { HttpError } from '../utils/httpError';

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT_MS = 45000;
const MAX_BUFFER = 8 * 1024 * 1024;

type CommandCheck = {
  command: string;
  available: boolean;
  path?: string;
  version?: string;
  error?: string;
};

export type JoyspaceSearchScope = 'auto' | 'related' | 'all' | 'team';

export type JoyspaceSearchRecord = {
  id: string;
  rank?: number | null;
  title: string;
  author?: string | null;
  erp?: string | null;
  url?: string | null;
  scope?: string | null;
  teamId?: string | null;
  preview?: string | null;
  updatedAt?: string | null;
  source: 'joyspace';
  raw: Record<string, unknown>;
};

export type JoyspaceSearchResult = {
  query: string;
  summary: string;
  source: 'joyspace';
  records: JoyspaceSearchRecord[];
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

function parseJsonOutput(stdout: string) {
  const text = stdout.trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const jsonLine = text.split('\n').find((line) => {
      const trimmed = line.trim();
      return trimmed.startsWith('{') || trimmed.startsWith('[');
    });
    if (!jsonLine) return null;
    return JSON.parse(jsonLine);
  }
}

function findArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];

  const obj = value as Record<string, unknown>;
  for (const key of ['records', 'items', 'results', 'data', 'list']) {
    const nested = obj[key];
    if (Array.isArray(nested)) return nested;
    const fromNested = findArray(nested);
    if (fromNested.length) return fromNested;
  }
  return [];
}

function firstString(obj: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

function firstNumber(obj: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = Number(obj[key]);
    if (Number.isFinite(value)) return value;
  }
  return null;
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

function getTextFailureMessage(text: string) {
  const source = text.trim();
  if (!source) return null;

  const code = source.match(/^\s*code:\s*([^\n]+)/m)?.[1]?.trim();
  const message = source.match(/^\s*message:\s*([^\n]+)/m)?.[1]?.trim();
  if (code || message) {
    return redactSensitiveText(`${code ? `${code}：` : ''}${message || source.slice(0, 300)}`);
  }

  return redactSensitiveText(source.slice(0, 500));
}

function normalizeJoyspaceRecord(item: unknown, index: number): JoyspaceSearchRecord {
  const raw = item && typeof item === 'object' ? item as Record<string, unknown> : { value: item };
  const url = firstString(raw, ['url', 'link', 'href']);
  const id = firstString(raw, ['id', 'doc_id', 'docId', 'documentId', 'document_id'])
    || url
    || `joyspace-doc-${index + 1}`;

  return {
    id,
    rank: firstNumber(raw, ['rank']),
    title: firstString(raw, ['title', 'name']) || `JoySpace 文档 ${index + 1}`,
    author: firstString(raw, ['author', 'creator', 'created_by']),
    erp: firstString(raw, ['erp']),
    url,
    scope: firstString(raw, ['scope']),
    teamId: firstString(raw, ['team_id', 'teamId']),
    preview: firstString(raw, ['preview', 'summary', 'content', 'text']),
    updatedAt: firstString(raw, ['updated_at', 'updatedAt', 'modified_at', 'modifiedAt']),
    source: 'joyspace',
    raw,
  };
}

function buildJoyspaceSearchArgs(input: {
  query: string;
  limit: number;
  scope: JoyspaceSearchScope;
  team?: string;
  filter?: string;
}) {
  const args = [
    'launch',
    'webcli',
    'joyspace',
    'search',
    input.query,
    '--limit',
    String(input.limit),
    '--scope',
    input.scope,
    '--window',
    'background',
    '-f',
    'json',
  ];

  if (input.scope === 'team' && input.team) {
    args.push('--team', input.team);
  }
  if (input.filter) {
    args.push('--filter', input.filter);
  }

  return args;
}

export async function getJoyspaceStatus() {
  const [o2, webcli] = await Promise.all([
    checkCommand('o2'),
    checkCommand('webcli', ['--help']),
  ]);

  const doctor = webcli.available
    ? await runCli('webcli', ['--json', 'doctor'], 15000)
    : null;
  const doctorOutput = doctor ? parseJsonOutput(doctor.stdout) : null;

  return {
    ready: Boolean(o2.available && webcli.available && doctor?.ok && (doctorOutput as any)?.extensionConnected !== false),
    o2Available: o2.available,
    webcliAvailable: webcli.available,
    browserBridgeConnected: Boolean((doctorOutput as any)?.extensionConnected),
    commands: { o2, webcli },
    checks: {
      webcliDoctor: doctor ? {
        ok: doctor.ok,
        output: doctorOutput || doctor.stdout.trim(),
        error: doctor.ok ? undefined : doctor.error || doctor.stderr,
      } : null,
    },
  };
}

export async function searchJoyspaceDocuments(input: {
  query: string;
  limit?: number;
  scope?: JoyspaceSearchScope;
  team?: string;
  filter?: string;
}): Promise<JoyspaceSearchResult> {
  const q = input.query.trim();
  if (!q) throw new HttpError(400, 'query is required');

  const limit = Math.min(Math.max(Math.trunc(input.limit || 10), 1), 30);
  const scope = input.scope || 'auto';
  const result = await runCli('o2', buildJoyspaceSearchArgs({
    query: q,
    limit,
    scope,
    team: input.team?.trim(),
    filter: input.filter?.trim(),
  }));

  if (!result.ok) {
    throw new HttpError(
      502,
      getTextFailureMessage(result.stdout)
        || getTextFailureMessage(result.stderr)
        || redactSensitiveText(result.error || 'JoySpace search failed')
    );
  }

  const raw = parseJsonOutput(result.stdout);
  if (!raw) {
    throw new HttpError(502, 'JoySpace search returned non-JSON output');
  }
  const cliFailure = getCliFailureMessage(raw, 'JoySpace search failed');
  if (cliFailure) {
    throw new HttpError(502, cliFailure);
  }

  const records = findArray(raw)
    .slice(0, limit)
    .map(normalizeJoyspaceRecord);

  return {
    query: q,
    source: 'joyspace',
    summary: records.length > 0
      ? `通过 JoySpace 文档搜索找到 ${records.length} 条结果。`
      : 'JoySpace 文档搜索未返回匹配结果。',
    records,
    raw,
  };
}
