import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, loadCatalogData } from '../src/catalog.js';
import { normalizeConfig } from '../src/query.js';
import { createTokenManager } from '../src/tokens.js';
import { createToolSpecs } from '../src/tools.js';

const catalog = createCatalog(loadCatalogData(), { disabledEndpoints: ['/sound/converter'] });
const config = normalizeConfig({ baseUrl: 'https://jx3.example.test' });
const TOKEN = 'jx3_tools_TOKEN_321';

function fixture(overrides = {}) {
  const records = new Map();
  const credentials = {
    async readRecord(key) { return records.get(key); },
    async modifyRecord(key, updater) { const next = await updater(records.get(key)); records.set(key, next); return next; },
    async deleteRecord(key) { records.delete(key); },
  };
  const tokens = overrides.tokens ?? createTokenManager({ credentials, env: () => '' });
  let fetchCalls = 0;
  const fetchImpl = overrides.fetchImpl ?? (async (url) => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ status: 200, detail: [{ url, ok: true }] }), { status: 200 });
  });
  const specs = createToolSpecs({ catalog, config, tokens, fetchImpl });
  return { specs, byName:Object.fromEntries(specs.map((spec) => [spec.name, spec])), tokens, records, fetchCalls:() => fetchCalls };
}

test('tool specifications are complete, JSON-schema-friendly and use the three public tool names', () => {
  const { specs, byName } = fixture();
  assert.deepEqual(specs.map((s) => s.name), ['jx3_search', 'jx3_query', 'jx3_token']);
  for (const spec of specs) {
    assert.ok(spec.description.length > 100);
    assert.equal(spec.output.schema.type, 'json');
    assert.equal(typeof spec.output.render, 'function');
    assert.equal(typeof spec.execute, 'function');
    assert.equal(spec.parameters && typeof spec.parameters, 'object');
    const rendered = spec.output.render({}, { ok: true, demo: '中文' });
    assert.deepEqual(rendered, [{ type: 'text', text: '{"ok":true,"demo":"中文"}' }]);
  }
  const search = byName.jx3_search;
  assert.equal(search.parameters.query.type, 'string');
  assert.equal(search.parameters.query.required, true);
  assert.equal(search.parameters.limit.type, 'integer');
  assert.equal(search.parameters.limit.default, 8);
  const query = byName.jx3_query;
  assert.equal(query.parameters.endpoint.required, true);
  assert.equal(query.parameters.params.type, 'object');
  assert.equal(query.parameters.params.additionalProperties, true);
  assert.deepEqual(query.parameters.params.default, {});
  const token = byName.jx3_token;
  assert.deepEqual(token.parameters.action.enum, ['status', 'set', 'clear']);
  assert.equal(token.parameters.action.required, true);
  assert.equal(token.parameters.token.required, undefined);
  assert.match(token.description, /不要.*复述|不要在回复中复述/);
  assert.match(query.description, /jx3_search/);
});

test('jx3_search is local-only, clamps limits and reports input problems in its result shape', async () => {
  const { byName, fetchCalls } = fixture();
  const search = byName.jx3_search;
  const defaulted = await search.execute({ query: '金价' });
  assert.equal(defaulted.results[0].path, '/trade/demon');
  assert.equal(defaulted.total, 1);
  assert.equal(fetchCalls(), 0);

  const broad = await search.execute({ query: '查询', limit: 999 });
  assert.ok(broad.total > 20);
  assert.equal(broad.results.length, 20);
  assert.equal((await search.execute({ query: '查询', limit: 1 })).results.length, 1);
  assert.equal((await search.execute({ query: '查询', limit: -5 })).results.length, 1);
  assert.equal((await search.execute({ query: '查询' })).results.length, 8);
  assert.equal((await search.execute({ query: '查询', limit: 'abc' })).results.length, 8);
  assert.equal((await search.execute({ query: '奇遇' })).results.length, 5);
  assert.equal((await search.execute({})).total, 0);
  assert.match((await search.execute({})).hint, /请输入/);
  assert.equal((await search.execute({ query: 'no_such_thing_zzz' })).ok, undefined);
});

test('jx3_query passes normalized parameters to fetch and returns data without token leakage', async () => {
  let captured;
  const { byName } = fixture({
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({ status: 200, detail: { rows: [{ price: 123 }] }, time: 42 }), { status: 200 });
    },
    tokens: { getToken: async () => TOKEN },
  });
  const value = await byName.jx3_query.execute({ endpoint: '/trade/demon', params: { limit: '3', server: '梦江南' } }, { signal: new AbortController().signal });
  assert.equal(value.ok, true);
  assert.equal(value.endpoint, '/trade/demon');
  assert.deepEqual(value.data, { rows: [{ price: 123 }] });
  assert.deepEqual(value.meta, { time: 42 });
  assert.equal(new URL(captured.url).searchParams.get('limit'), '3');
  assert.equal(new URL(captured.url).searchParams.get('server'), '梦江南');
  assert.equal(captured.init.headers.token, TOKEN);
  assert.equal(captured.url.includes(TOKEN), false);
  const rendered = JSON.stringify(byName.jx3_query.output.render({}, value));
  assert.equal(rendered.includes(TOKEN), false);
});

test('jx3_query catches query and auth failures as structured ok=false values', async () => {
  let calls = 0;
  const { byName } = fixture({
    fetchImpl: async () => { calls += 1; return new Response('{}', { status: 200 }); },
    tokens: { getToken: async () => '' },
  });
  const query = byName.jx3_query;
  const missing = await query.execute({ endpoint: '/trade/demon' });
  assert.deepEqual(missing, {
    ok: false, endpoint: '/trade/demon',
    error: { code: 'TOKEN_MISSING', message: missing.error.message, details: { endpoint: '/trade/demon' } },
  });
  assert.match(missing.error.message, /jx3_token/);

  const unknown = await query.execute({ endpoint: '/no/such/thing', params: {} });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, 'ENDPOINT_NOT_FOUND');
  assert.ok(Array.isArray(unknown.candidates));

  const disabled = await query.execute({ endpoint: '/sound/converter' });
  assert.equal(disabled.error.code, 'ENDPOINT_DISABLED');

  const unknownParam = await query.execute({ endpoint: '/active/calendar', params: { bogus: 1 } });
  assert.equal(unknownParam.error.code, 'UNKNOWN_PARAM');
  assert.equal(unknownParam.error.details.param, 'bogus');

  const missingEndpoint = await query.execute({});
  assert.equal(missingEndpoint.error.code, 'ENDPOINT_REQUIRED');
  assert.equal(calls, 0);
});

test('jx3_query maps HTTP errors, cancellation and missing fetch into tool values', async () => {
  const errorSpecs = fixture({
    fetchImpl: async () => new Response(JSON.stringify({ status: 429, detail: '请稍后' }), { status: 429 }),
    tokens: { getToken: async () => TOKEN },
  }).byName.jx3_query;
  const limited = await errorSpecs.execute({ endpoint: '/trade/demon', params: {} });
  assert.equal(limited.ok, false);
  assert.equal(limited.error.code, 'RATE_LIMITED');
  assert.match(limited.error.hint, /稍后/);

  const controller = new AbortController();
  controller.abort();
  const hanging = async (_url, { signal }) => new Promise((_resolve, reject) => {
    const fail = () => reject(new DOMException('aborted', 'AbortError'));
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail, { once: true });
  });
  const cancelledSpec = fixture({ fetchImpl: hanging, tokens: { getToken: async () => TOKEN } }).byName.jx3_query;
  const cancelled = await cancelledSpec.execute({ endpoint: '/trade/demon', params: {} }, { signal: controller.signal });
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.error.code, 'CANCELLED');

  const noFetch = createToolSpecs({
    catalog, config, tokens: { getToken: async () => '' }, fetchImpl: null,
  }).find((s) => s.name === 'jx3_query');
  const unavailable = await noFetch.execute({ endpoint: '/active/calendar' });
  assert.equal(unavailable.error.code, 'FETCH_UNAVAILABLE');
});

test('jx3_token handles status, set and clear without echoing the secret', async () => {
  const { byName, records } = fixture();
  const token = byName.jx3_token;
  const initial = await token.execute({ action: 'status' });
  assert.deepEqual(initial, { ok: true, configured: false, source: 'none', storageAvailable: true });

  const saved = await token.execute({ action: 'set', token: ` ${TOKEN} ` });
  assert.equal(saved.ok, true);
  assert.equal(saved.configured, true);
  assert.equal(saved.source, 'credential');
  assert.equal(JSON.stringify(saved).includes(TOKEN), false);
  assert.equal(records.get('jx3api/token').payload.token, TOKEN);

  const status = await token.execute({ action: 'status' });
  assert.equal(status.configured, true);
  assert.equal(JSON.stringify(status).includes(TOKEN), false);

  const invalid = await token.execute({ action: 'set', token: 'bad token' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, 'INVALID_TOKEN');

  const missing = await token.execute({ action: 'set' });
  assert.equal(missing.error.code, 'INVALID_TOKEN');

  const badAction = await token.execute({ action: 'delete' });
  assert.equal(badAction.error.code, 'INVALID_ACTION');

  const cleared = await token.execute({ action: 'clear' });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.configured, false);
  assert.equal(records.has('jx3api/token'), false);
  assert.equal(JSON.stringify(cleared).includes(TOKEN), false);
});

test('jx3_token reports credential-store errors as structured values', async () => {
  const failing = createTokenManager({
    credentials: { async readRecord() { throw new Error('offline'); }, async modifyRecord() {}, async deleteRecord() {} },
    env: () => '',
  });
  const token = fixture({ tokens: failing }).byName.jx3_token;
  const result = await token.execute({ action: 'status' });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'CREDENTIAL_STORE_ERROR');
  assert.match(result.error.message, /offline/);
});
