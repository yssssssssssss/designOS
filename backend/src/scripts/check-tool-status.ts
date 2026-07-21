import assert from 'assert';
import childProcess from 'child_process';

type ExecFileCallback = (error: Error | null, stdout: string, stderr: string) => void;

const execFileCalls: Array<{ command: string; args: string[] }> = [];
const originalExecFile = childProcess.execFile;

(childProcess as any).execFile = (
  command: string,
  args: string[] | ExecFileCallback,
  options: unknown,
  callback?: ExecFileCallback
) => {
  const normalizedArgs = Array.isArray(args) ? args : [];
  const done = typeof callback === 'function'
    ? callback
    : typeof options === 'function'
      ? options as ExecFileCallback
      : args as ExecFileCallback;

  execFileCalls.push({ command, args: normalizedArgs });

  process.nextTick(() => {
    if (command === 'which') {
      const target = normalizedArgs[0];
      if (target === 'webcli' || target === 'o2') {
        done(null, `/usr/local/bin/${target}\n`, '');
        return;
      }
      done(new Error(`${target} not found`), '', `${target} not found`);
      return;
    }

    if (command === 'webcli' && normalizedArgs.includes('doctor')) {
      done(null, JSON.stringify({ extensionConnected: true }), '');
      return;
    }

    if (command === 'webcli' || command === 'o2') {
      done(null, `${command} help\n`, '');
      return;
    }

    done(new Error(`${command} blocked in smoke test`), '', `${command} blocked`);
  });

  return {} as childProcess.ChildProcess;
};

async function main() {
  const [{ app }, { pool }] = await Promise.all([
    import('../app'),
    import('../utils/db'),
  ]);
  const request = (await import('supertest')).default;
  const api = request.agent(app);

  const login = await api
    .post('/api/auth/login')
    .send({ username: 'admin', password: '1111' });

  assert.equal(login.status, 200);
  assert.equal(login.body.success, true);
  const token = login.body.data.token as string;

  execFileCalls.length = 0;
  const defaultStatus = await api
    .get('/api/tools/status')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(defaultStatus.status, 200);
  assert.equal(defaultStatus.body.success, true);
  assert.equal(
    execFileCalls.some((call) => call.command === 'webcli'),
    false,
    'default tool status must not execute webcli'
  );
  const defaultJoyspace = defaultStatus.body.data.tools.find((tool: any) => tool.command === '$joyspace.search');
  assert.equal(defaultJoyspace.status, 'degraded');
  assert.equal(defaultStatus.body.data.dependencies.joyspace, undefined);

  execFileCalls.length = 0;
  const falseStatus = await api
    .get('/api/tools/status')
    .query({ checkJoyspace: 'false' })
    .set('Authorization', `Bearer ${token}`);

  assert.equal(falseStatus.status, 200);
  assert.equal(falseStatus.body.success, true);
  assert.equal(
    execFileCalls.some((call) => call.command === 'webcli'),
    false,
    'checkJoyspace=false must not execute webcli'
  );

  execFileCalls.length = 0;
  const explicitStatus = await api
    .get('/api/tools/status')
    .query({ checkJoyspace: 'true' })
    .set('Authorization', `Bearer ${token}`);

  assert.equal(explicitStatus.status, 200);
  assert.equal(explicitStatus.body.success, true);
  assert.equal(
    execFileCalls.some((call) => call.command === 'webcli' && call.args.includes('doctor')),
    true,
    'checkJoyspace=true should execute webcli doctor'
  );
  assert.equal(explicitStatus.body.data.dependencies.joyspace.ready, true);
  const explicitJoyspace = explicitStatus.body.data.tools.find((tool: any) => tool.command === '$joyspace.search');
  assert.equal(explicitJoyspace.status, 'ready');

  (childProcess as any).execFile = originalExecFile;
  await pool.end();
  console.log('Tool status lazy JoySpace check passed');
}

main().catch(async (err) => {
  (childProcess as any).execFile = originalExecFile;
  const { pool } = await import('../utils/db');
  console.error(err);
  await pool.end();
  process.exit(1);
});
