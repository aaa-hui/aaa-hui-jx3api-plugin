import test from 'node:test';
import assert from 'node:assert/strict';
import { createTokenManager } from '../src/tokens.js';

const TOKEN = 'jx3_credential_TOKEN_456';
const KEY = 'jx3api/token';

function memoryCredentials(initial = {}) {
  const records = new Map(Object.entries(initial));
  const calls = { read: [], modify: [], delete: [] };
  return {
    records, calls,
    async readRecord(key) { calls.read.push(key); return records.get(key); },
    async modifyRecord(key, updater) {
      calls.modify.push({ key, updaterType: typeof updater });
      const next = await updater(records.get(key));
      records.set(key, next);
      return next;
    },
    async deleteRecord(key) { calls.delete.push(key); records.delete(key); },
  };
}

async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    return true;
  });
}

test('set validates and trims the token, writes a grant record and never returns it', async () => {
  const creds = memoryCredentials();
  const manager = createTokenManager({ credentials: () => creds, env: () => '' });
  const result = await manager.set(`  ${TOKEN}\n`);
  assert.equal(creds.records.get(KEY).kind, 'grant');
  assert.deepEqual(creds.records.get(KEY).payload, { token: TOKEN });
  assert.deepEqual(creds.calls.modify.map((x) => x.key), [KEY]);
  assert.equal(creds.calls.modify[0].updaterType, 'function');
  assert.equal(result.ok, true);
  assert.equal(result.configured, true);
  assert.equal(result.source, 'credential');
  assert.equal(result.storageAvailable, true);
  assert.match(result.message, /已保存/);
  assert.equal(JSON.stringify(result).includes(TOKEN), false);
  assert.equal(Object.hasOwn(result, 'token'), false);

  const status = await manager.status();
  assert.equal(status.configuration, undefined);
  assert.equal(JSON.stringify(status).includes(TOKEN), false);
  assert.equal(await manager.getToken(), TOKEN);
});

test('environment fallback applies only when no stored record exists', async () => {
  const manager = createTokenManager({ credentials: () => undefined, env: () => '  env_TOKEN_789  ' });
  assert.equal(await manager.getToken(), 'env_TOKEN_789');
  const status = await manager.status();
  assert.equal(status.configured, true);
  assert.equal(status.source, 'env');
  assert.equal(status.storageAvailable, false);
  assert.equal(JSON.stringify(status).includes('env_TOKEN_789'), false);
  await expectCode(manager.set('abc'), 'CREDENTIAL_STORE_UNAVAILABLE');
  await expectCode(manager.clear(), 'CREDENTIAL_STORE_UNAVAILABLE');

  const none = createTokenManager({ credentials: () => undefined, env: () => '   ' });
  assert.equal(await none.getToken(), '');
  const empty = await none.status();
  assert.equal(empty.configured, false);
  assert.equal(empty.source, 'none');
  assert.deepEqual(empty.invalid, undefined);
});

test('invalid stored records take precedence and are reported consistently', async () => {
  const creds = memoryCredentials({ [KEY]: { kind: 'grant', payload: { token: 'bad token with spaces' } } });
  const manager = createTokenManager({ credentials: creds, env: () => 'env_VALID_TOKEN' });
  await expectCode(manager.getToken(), 'TOKEN_INVALID');
  const status = await manager.status();
  assert.equal(status.configured, false);
  assert.equal(status.source, 'none');
  assert.ok(status.invalid.some((m) => m.includes('重新设置')));

  for (const record of [null, {}, { payload: {} }, { payload: { token: 42 } }]) {
    if (record === null) { creds.records.delete(KEY); continue; }
    creds.records.set(KEY, record);
    const manager2 = createTokenManager({ credentials: creds, env: () => 'env_VALID_TOKEN' });
    await expectCode(manager2.getToken(), 'TOKEN_INVALID');
    assert.equal((await manager2.status()).configured, false);
  }

  const envOnly = createTokenManager({ credentials: () => undefined, env: () => 'bad env token' });
  await expectCode(envOnly.getToken(), 'TOKEN_INVALID');
  const envStatus = await envOnly.status();
  assert.equal(envStatus.configured, false);
  assert.equal(envStatus.source, 'none');
  assert.ok(envStatus.invalid.some((m) => m.includes('JX3API_TOKEN')));
});

test('set rejects malformed tokens without touching credential storage', async () => {
  const creds = memoryCredentials();
  const manager = createTokenManager({ credentials: creds, env: () => '' });
  for (const bad of [undefined, null, 42, '', '   ', 'two words', 'line\nbreak', '令牌', 'a'.repeat(4097)]) {
    await expectCode(manager.set(bad), 'INVALID_TOKEN');
  }
  assert.equal(creds.calls.modify.length, 0);
  assert.equal(creds.calls.read.length, 0);
  const longest = 'a'.repeat(4096);
  await manager.set(longest);
  assert.equal(await manager.getToken(), longest);
});

test('clear removes only the stored record and reports environment fallback', async () => {
  const creds = memoryCredentials({ [KEY]: { kind: 'grant', payload: { token: TOKEN } } });
  const manager = createTokenManager({ credentials: creds, env: () => 'env_TOKEN_789' });
  const result = await manager.clear();
  assert.equal(creds.records.has(KEY), false);
  assert.deepEqual(creds.calls.delete, [KEY]);
  assert.equal(result.ok, true);
  assert.equal(result.configured, true);
  assert.equal(result.source, 'env');
  assert.match(result.message, /环境变量 JX3API_TOKEN 仍然生效/);
  assert.equal(JSON.stringify(result).includes('env_TOKEN_789'), false);

  const creds2 = memoryCredentials({ [KEY]: { kind: 'grant', payload: { token: TOKEN } } });
  const manager2 = createTokenManager({ credentials: creds2, env: () => '' });
  const cleared = await manager2.clear();
  assert.equal(cleared.configured, false);
  assert.equal(cleared.source, 'none');
  assert.match(cleared.message, /已清除/);
});

test('credential service failures become stable errors and never echo the token', async () => {
  const throwingRead = { async readRecord() { throw new Error('disk offline'); }, async modifyRecord() {}, async deleteRecord() {} };
  const reader = createTokenManager({ credentials: throwingRead, env: () => '' });
  await expectCode(reader.status(), 'CREDENTIAL_STORE_ERROR');
  await expectCode(reader.getToken(), 'CREDENTIAL_STORE_ERROR');

  const throwingWrite = {
    async readRecord() { return undefined; },
    async modifyRecord() { throw new Error(`store rejected payload ${TOKEN}`); },
    async deleteRecord() { throw new Error('delete failed'); },
  };
  const writer = createTokenManager({ credentials: throwingWrite, env: () => '' });
  let caught;
  try { await writer.set(TOKEN); } catch (error) { caught = error; }
  assert.equal(caught.code, 'CREDENTIAL_STORE_ERROR');
  assert.ok(!caught.message.includes(TOKEN));
  assert.match(caught.message, /\[REDACTED\]/);
  await expectCode(writer.clear(), 'CREDENTIAL_STORE_ERROR');

  const lyingStore = {
    async readRecord() { return undefined; },
    async modifyRecord() { return { kind: 'grant', payload: { token: 'someone-else' } }; },
    async deleteRecord() {},
  };
  const mismatch = createTokenManager({ credentials: lyingStore, env: () => '' });
  await expectCode(mismatch.set(TOKEN), 'CREDENTIAL_STORE_ERROR');

  const noDelete = { async readRecord() { return undefined; }, async modifyRecord() {} };
  const limited = createTokenManager({ credentials: noDelete, env: () => '' });
  assert.equal((await limited.status()).storageAvailable, false);
  await expectCode(limited.clear(), 'CREDENTIAL_STORE_UNAVAILABLE');
});

test('credential service is resolved lazily on every call', async () => {
  let current;
  const manager = createTokenManager({ credentials: () => current, env: () => '' });
  assert.equal((await manager.status()).storageAvailable, false);
  assert.equal(await manager.getToken(), '');
  current = memoryCredentials();
  const saved = await manager.set(TOKEN);
  assert.equal(saved.configured, true);
  assert.equal(await manager.getToken(), TOKEN);
  current = memoryCredentials();
  assert.equal(await manager.getToken(), '');
  assert.equal(manager.key, KEY);
  assert.equal(manager.envName, 'JX3API_TOKEN');
});
