/**
 * check-structured-completion: T0 结构化输出地基的需求驱动测试(零 DB、零真实 LLM)。
 * 注入假 chatCompletion,覆盖:成功解析 / 首次不合规重试成功 / 连续失败抛错 / fenced JSON 剥离 / 重试次数可控。
 * 运行:cd backend && npm run test:structured-completion
 */
import assert from 'assert';
import { z } from 'zod';
import {
  structuredCompletion,
  StructuredCompletionError,
  ChatCompletionFn,
} from '../modules/research/application/structuredCompletion';

const schema = z.object({ task_type: z.enum(['competitive_research', 'voc_diagnosis']), goal: z.string().min(1) });

/** 造一个按序返回预设输出的假 chatCompletion,并记录被调用次数。 */
function fakeChat(outputs: string[]): ChatCompletionFn & { calls: number } {
  const fn: any = async () => {
    const out = outputs[Math.min(fn.calls, outputs.length - 1)];
    fn.calls += 1;
    return out;
  };
  fn.calls = 0;
  return fn;
}

function recordingChat(outputs: string[]) {
  const history: Parameters<ChatCompletionFn>[0][] = [];
  const base = fakeChat(outputs);
  const fn: ChatCompletionFn & { calls: number; history: Parameters<ChatCompletionFn>[0][] } = Object.assign(
    async (messages: Parameters<ChatCompletionFn>[0]) => {
      history.push(messages);
      return base(messages);
    },
    { calls: 0, history }
  );
  Object.defineProperty(fn, 'calls', { get: () => base.calls });
  return fn;
}

async function main() {
  // 1. Happy path:一次合规
  {
    const chat = fakeChat(['{"task_type":"competitive_research","goal":"对标直播竞品"}']);
    const out = await structuredCompletion(msgs(), schema, { chatCompletion: chat });
    assert.strictEqual(out.task_type, 'competitive_research');
    assert.strictEqual(out.goal, '对标直播竞品');
    assert.strictEqual(chat.calls, 1, 'happy path 只调用一次');
    console.log('  ok: happy path 单次成功');
  }

  // 2. 首次不合规(schema 不过),重试后成功
  {
    const chat = recordingChat([
      '{"task_type":"unknown_kind","goal":""}',
      '{"task_type":"voc_diagnosis","goal":"诊断用户之声"}',
    ]);
    const out = await structuredCompletion(msgs(), schema, { chatCompletion: chat, retries: 1 });
    assert.strictEqual(out.task_type, 'voc_diagnosis');
    assert.strictEqual(chat.calls, 2, '第一次失败第二次成功,共两次');
    assert.ok(
      chat.history[1].some((message) => message.role === 'system' && message.content.includes('校验问题')),
      '第二次调用应携带校验修正提示'
    );
    console.log('  ok: 首次不合规重试后成功');
  }

  // 3. 连续失败 → 抛 StructuredCompletionError,尝试次数 = retries+1
  {
    const chat = fakeChat(['not json at all', '{bad', '{"task_type":"x"}']);
    let thrown: unknown;
    try {
      await structuredCompletion(msgs(), schema, { chatCompletion: chat, retries: 2 });
    } catch (e) {
      thrown = e;
    }
    assert.ok(thrown instanceof StructuredCompletionError, '应抛 StructuredCompletionError');
    assert.strictEqual((thrown as StructuredCompletionError).attempts, 3, 'retries=2 → 共尝试 3 次');
    assert.strictEqual((thrown as StructuredCompletionError).category, 'schema');
    assert.strictEqual(chat.calls, 3, 'chatCompletion 被调用 3 次');
    console.log('  ok: 连续失败抛 StructuredCompletionError(attempts=3)');
  }

  // 6. provider 错误不把敏感原始消息拼进对外错误文本
  {
    const chat: ChatCompletionFn = async () => {
      throw new Error('provider secret token=do-not-leak');
    };
    let thrown: unknown;
    try {
      await structuredCompletion(msgs(), schema, { chatCompletion: chat, retries: 0 });
    } catch (e) {
      thrown = e;
    }
    assert.ok(thrown instanceof StructuredCompletionError);
    assert.strictEqual((thrown as StructuredCompletionError).category, 'provider');
    assert.ok(!(thrown as Error).message.includes('do-not-leak'));
    console.log('  ok: provider 错误对外脱敏');
  }

  // 4. fenced ```json``` 代码块可被剥离
  {
    const chat = fakeChat(['```json\n{"task_type":"competitive_research","goal":"带围栏"}\n```']);
    const out = await structuredCompletion(msgs(), schema, { chatCompletion: chat });
    assert.strictEqual(out.goal, '带围栏');
    console.log('  ok: fenced json 代码块剥离');
  }

  // 5. retries=0 时只尝试一次
  {
    const chat = fakeChat(['garbage']);
    let thrown: unknown;
    try {
      await structuredCompletion(msgs(), schema, { chatCompletion: chat, retries: 0 });
    } catch (e) {
      thrown = e;
    }
    assert.ok(thrown instanceof StructuredCompletionError);
    assert.strictEqual((thrown as StructuredCompletionError).attempts, 1, 'retries=0 → 只尝试 1 次');
    assert.strictEqual(chat.calls, 1);
    console.log('  ok: retries=0 只尝试一次');
  }

  console.log('\nstructuredCompletion: ALL CHECKS PASSED');
}

function msgs(): { role: 'user'; content: string }[] {
  return [{ role: 'user', content: 'stub' }];
}

main().catch((e) => {
  console.error('FAILED:', e instanceof Error ? e.message : e);
  process.exit(1);
});
