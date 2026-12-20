import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, loadCatalogData } from '../src/catalog.js';
import {
  AppError, normalizeConfig, validateParams, buildRequest, executeQuery, toErrorValue, validTokenShape,
} from '../src/query.js';

const TOKEN = 'jx3_secret_TOKEN_123';
const catalog = createCatalog(loadCatalogData(), { disabledEndpoints: ['/sound/converter'] });
const config = () => normalizeConfig({ baseUrl: 'https://jx3.example.test', timeoutMs: 1500, maxBytes: 16384 });

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AppError, `expected AppError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

test('normalizeConfig applies defaults and rejects malformed settings', () => {
  assert.deepEqual(normalizeConfig({}), {
    baseUrl: 'https://www.jx3api.com', timeoutMs: 15000, maxBytes: 524288, defaultServer: '', disabledEndpoints: ['/sound/converter'],
  });
  const custom = normalizeConfig({
    baseUrl: 'https://gateway.example.test/jx3///', timeoutMs: 1000, maxBytes: 16384,
    defaultServer: ' 梦江南 ', disabledEndpoints: ['/sound/converter', '/sound/converter/', '/Custom/Path/'],
  });
  assert.equal(custom.baseUrl, 'https://gateway.example.test/jx3');
  assert.equal(custom.defaultServer, '梦江南');
  assert.deepEqual(custom.disabledEndpoints, ['/sound/converter', '/custom/path']);
  assert.deepEqual(normalizeConfig({ disabledEndpoints: [] }).disabledEndpoints, []);
  assert.deepEqual(normalizeConfig({ defaultServer: '   ' }).defaultServer, '');

  const invalid = [
    null, [], 'x',
    { baseUrl: '' }, { baseUrl: 'not a url' }, { baseUrl: 'ftp://example.test' },
    { baseUrl: 'https://u:p@example.test' }, { baseUrl: 'https://example.test/?a=1' }, { baseUrl: 'https://example.test/#x' },
    { timeoutMs: 999 }, { timeoutMs: 90001 }, { timeoutMs: 1500.5 }, { timeoutMs: '15000' },
    { maxBytes: 16383 }, { maxBytes: 2097153 }, { maxBytes: 1.5 },
    { defaultServer: 1 }, { defaultServer: 'a'.repeat(65) }, { defaultServer: 'bad\u0000name' },
    { disabledEndpoints: '/x' }, { disabledEndpoints: [42] }, { disabledEndpoints: ['no-slash'] },
  ];
  for (const input of invalid) {
    assert.throws(() => normalizeConfig(input), (error) => error instanceof AppError && error.code === 'CONFIG_INVALID', JSON.stringify(input));
  }
});

test('parameter validation enforces types, bounds, required fields, enums and unknown names', () => {
  assert.deepEqual(validateParams(catalog.get('/trade/demon'), { limit: '5', server: ' 梦江南 ' }), { limit: 5, server: ' 梦江南 ' });
  assert.deepEqual(validateParams(catalog.get('/trade/demon'), {}), {});
  assert.deepEqual(validateParams(catalog.get('/trade/demon'), { server: '' }, { defaultServer: '乾坤一掷' }), { server: '乾坤一掷' });
  assert.deepEqual(validateParams(catalog.get('/trade/demon'), { server: '梦江南' }, { defaultServer: '乾坤一掷' }), { server: '梦江南' });

  assert.throws(() => validateParams(catalog.get('/role/detail'), {}), (e) => e.code === 'MISSING_PARAM' && e.details.param === 'name');
  assert.throws(() => validateParams(catalog.get('/role/detail'), { name: '   ', server: '梦江南' }), (e) => e.code === 'MISSING_PARAM' && e.details.param === 'name');
  assert.throws(() => validateParams(catalog.get('/trade/demon'), { nope: 1 }), (e) => e.code === 'UNKNOWN_PARAM' && e.details.param === 'nope');
  assert.throws(() => validateParams(catalog.get('/role/detail'), { name: 'x', server: 'y', token: TOKEN }), (e) => e.code === 'INVALID_PARAM' && e.details.param === 'token');
  assert.throws(() => validateParams(catalog.get('/trade/demon'), { server: ['梦江南'] }), (e) => e.code === 'INVALID_PARAM' && e.details.param === 'server');
  assert.throws(() => validateParams(catalog.get('/trade/demon'), { limit: 0 }), (e) => e.code === 'INVALID_PARAM' && e.details.param === 'limit');
  assert.throws(() => validateParams(catalog.get('/trade/demon'), { limit: 101 }), (e) => e.code === 'INVALID_PARAM');
  assert.throws(() => validateParams(catalog.get('/trade/demon'), { limit: 1.5 }), (e) => e.code === 'INVALID_PARAM');
  assert.throws(() => validateParams(catalog.get('/trade/demon'), { limit: 'abc' }), (e) => e.code === 'INVALID_PARAM');
  assert.throws(() => validateParams(catalog.get('/active/calendar'), { mode: 'week' }), (e) => e.code === 'INVALID_PARAM' && /day/.test(e.message));
  assert.throws(() => validateParams(catalog.get('/active/calendar'), { num: 16 }), (e) => e.code === 'INVALID_PARAM');
  assert.throws(() => validateParams(catalog.get('/active/calendar'), []), (e) => e.code === 'INVALID_PARAMS_OBJECT');
  assert.throws(() => validateParams(catalog.get('/active/calendar'), 'x'), (e) => e.code === 'INVALID_PARAMS_OBJECT');
  assert.throws(() => validateParams(catalog.get('/trade/demon'), Object.create({ server: '梦江南' })), (e) => e.code === 'INVALID_PARAMS_OBJECT');
});

test('parameter coercion also covers numbers, booleans and string lengths', () => {
  const synthetic = createCatalog({ endpoints: [{
    path: '/synthetic/types', title: '类型测试', tag: '测试', description: '', level: 0, auth: 'none', required: [],
    params: [
      { name: 'count', type: 'integer', required: false, min: -2, max: 10, desc: '' },
      { name: 'ratio', type: 'number', required: false, min: 0, max: 1, desc: '' },
      { name: 'flag', type: 'boolean', required: false, desc: '' },
      { name: 'label', type: 'string', required: false, minLength: 2, maxLength: 4, desc: '' },
      { name: 'kind', type: 'string', required: false, enum: ['a', 'b'], desc: '' },
    ],
  }] }, {});
  const ep = synthetic.get('/synthetic/types');
  assert.deepEqual(validateParams(ep, { count: '-2', ratio: '.5', flag: 'TRUE', label: 123, kind: 'b' }), { count: -2, ratio: 0.5, flag: true, label: '123', kind: 'b' });
  assert.deepEqual(validateParams(ep, { count: 10, ratio: '1', flag: false }), { count: 10, ratio: 1, flag: false });
  for (const bad of [{ count: -3 }, { count: 11 }, { count: 2.2 }, { ratio: 1.1 }, { ratio: 'x' }, { flag: 'yes' }, { flag: 1 }, { label: 'a' }, { label: 'abcde' }, { kind: 'c' }]) {
    assert.throws(() => validateParams(ep, bad), (e) => e.code === 'INVALID_PARAM', JSON.stringify(bad));
  }
});

test('buildRequest puts the token only in the header and never in the URL', () => {
  const endpoint = catalog.get('/role/detail');
  const request = buildRequest(config(), endpoint, { name: '某角色', server: '梦江南' }, TOKEN);
  const url = new URL(request.url);
  assert.equal(url.origin, 'https://jx3.example.test');
  assert.equal(url.pathname, '/role/detail');
  assert.equal(url.searchParams.get('name'), '某角色');
  assert.equal(url.searchParams.get('server'), '梦江南');
  assert.equal(url.searchParams.has('token'), false);
  assert.equal(request.method, 'GET');
  assert.equal(request.headers.token, TOKEN);
  assert.equal(Object.keys(request.headers).some((k) => k.toLowerCase() === 'authorization'), false);
  assert.equal(request.url.includes(TOKEN), false);
  assert.throws(() => buildRequest(config(), endpoint, {}, 'bad token'), (e) => e.code === 'TOKEN_INVALID');
  assert.equal(validTokenShape(TOKEN), true);
  assert.equal(validTokenShape(''), false);
  assert.equal(validTokenShape('a b'), false);
  assert.equal(validTokenShape('abc\n'), false);
  assert.equal(validTokenShape('a'.repeat(4097)), false);
  assert.equal(validTokenShape('令牌'), false);
});

test('token endpoints use the resolved token; public endpoints never request one', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({ status: 200, detail: [{ id: 1 }], time: 1797216770, msg: 'ok' });
  };
  const result = await executeQuery({
    catalog, config: normalizeConfig({ baseUrl: 'https://jx3.example.test/gateway/', defaultServer: '乾坤一掷' }),
    endpointRef: '金价', params: { limit: '5' }, getToken: async () => TOKEN, fetchImpl,
  });
  assert.equal(captured.url, 'https://jx3.example.test/gateway/trade/demon?limit=5&server=%E4%B9%BE%E5%9D%A4%E4%B8%80%E6%8E%B7');
  assert.equal(captured.init.method, 'GET');
  assert.equal(captured.init.headers.token, TOKEN);
  assert.equal(captured.init.redirect, 'manual');
  assert.ok(captured.init.signal instanceof AbortSignal);
  assert.deepEqual(result, {
    ok: true, endpoint: '/trade/demon', title: '金价行情', api_status: 200, http_status: 200,
    data: [{ id: 1 }], meta: { time: 1797216770, msg: 'ok' },
  });

  let tokenCalled = false;
  let publicInit;
  const publicResult = await executeQuery({
    catalog, config: config(), endpointRef: '/active/calendar', params: { mode: 'list', num: '2' },
    getToken: async () => { tokenCalled = true; return TOKEN; },
    fetchImpl: async (_url, init) => { publicInit = init; return jsonResponse({ status: 200, detail: { days: [] } }); },
  });
  assert.equal(tokenCalled, false);
  assert.equal(Object.hasOwn(publicInit.headers, 'token'), false);
  assert.equal(publicResult.ok, true);
  assert.deepEqual(publicResult.data, { days: [] });
  assert.equal(Object.hasOwn(publicResult, 'meta'), false);
});

test('default server fills only when the endpoint declares server and no value was supplied', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(new URL(url));
    return jsonResponse({ status: 200, detail: [] });
  };
  const cfg = normalizeConfig({ baseUrl: 'https://jx3.example.test', defaultServer: '梦江南' });
  await executeQuery({ catalog, config: cfg, endpointRef: '/server/status/check', params: {}, fetchImpl });
  await executeQuery({ catalog, config: cfg, endpointRef: '/server/status/check', params: { server: '唯满侠' }, fetchImpl });
  await executeQuery({ catalog, config: cfg, endpointRef: '/exam/search', params: { subject: '会试' }, fetchImpl });
  assert.equal(seen[0].searchParams.get('server'), '梦江南');
  assert.equal(seen[1].searchParams.get('server'), '唯满侠');
  assert.equal(seen[2].searchParams.has('server'), false);
  await assert.rejects(executeQuery({ catalog, config: cfg, endpointRef: '/role/detail', params: {}, fetchImpl }), (e) => e.code === 'MISSING_PARAM' && e.details.param === 'name');
  assert.equal(seen.length, 3);
});

test('endpoint resolution, disabled endpoints and argument errors fail before any network call', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return jsonResponse({ status: 200, detail: [] }); };
  const base = { catalog, config: config(), fetchImpl, getToken: async () => TOKEN };
  await expectCode(executeQuery({ ...base, endpointRef: '/missing/endpoint', params: {} }), 'ENDPOINT_NOT_FOUND');
  await expectCode(executeQuery({ ...base, endpointRef: '/sound/converter', params: {} }), 'ENDPOINT_DISABLED');
  await expectCode(executeQuery({ ...base, endpointRef: '/role/detail', params: { name: 'x', server: 'y', token: TOKEN } }), 'INVALID_PARAM');
  await expectCode(executeQuery({ ...base, endpointRef: '/active/calendar', params: { unknown: 'x' } }), 'UNKNOWN_PARAM');
  await expectCode(executeQuery({ ...base, endpointRef: '/active/calendar', params: 'x' }), 'INVALID_PARAMS_OBJECT');
  await expectCode(executeQuery({ ...base, endpointRef: '/trade/demon', params: {}, getToken: async () => '' }), 'TOKEN_MISSING');
  await expectCode(executeQuery({ ...base, endpointRef: '/trade/demon', params: {}, getToken: async () => 'bad token' }), 'TOKEN_INVALID');
  await expectCode(executeQuery({ ...base, endpointRef: '/trade/demon', params: {}, getToken: async () => { throw new AppError('TOKEN_INVALID', '已保存凭据无效'); } }), 'TOKEN_INVALID');
  assert.equal(calls, 0);
});

test('HTTP and business errors are mapped to stable codes and hints', async () => {
  const cases = [
    [{ status: 400, detail: '参数不对' }, 400, 'INVALID_PARAMS', /修正参数/],
    [{ status: 401, detail: `令牌 ${TOKEN} 无效` }, 401, 'TOKEN_INVALID', /重新保存/],
    [{ status: 403, detail: '等级不足' }, 403, 'PERMISSION_DENIED', /L1/],
    [{ status: 429, detail: '太快了' }, 429, 'RATE_LIMITED', /稍后重试/],
    [{ status: 500, detail: '服务器错误' }, 500, 'UPSTREAM_ERROR', undefined],
    [{ status: 403, detail: '业务拒绝' }, 200, 'PERMISSION_DENIED', /L1/],
    [{ status: 400, detail: '业务参数错误' }, 200, 'INVALID_PARAMS', /修正参数/],
    [{ status: 401, detail: '业务令牌错误' }, 200, 'TOKEN_INVALID', /重新保存/],
  ];
  for (const [body, httpStatus, code, hintPattern] of cases) {
    let caught;
    try {
      await executeQuery({
        catalog, config: config(), endpointRef: '/trade/demon', params: {},
        getToken: async () => TOKEN,
        fetchImpl: async () => jsonResponse(body, httpStatus),
      });
    } catch (error) { caught = error; }
    assert.ok(caught instanceof AppError, JSON.stringify(body));
    assert.equal(caught.code, code);
    assert.ok(!caught.message.includes(TOKEN));
    if (typeof body.detail === 'string' && body.detail.includes(TOKEN)) assert.match(caught.message, /\[REDACTED\]/);
    const value = toErrorValue(caught, '/trade/demon');
    assert.equal(value.ok, false);
    assert.equal(value.endpoint, '/trade/demon');
    assert.equal(value.error.code, code);
    if (hintPattern) assert.match(value.error.hint, hintPattern); else assert.equal(value.error.hint, undefined);
    assert.ok(!JSON.stringify(value).includes(TOKEN));
  }
});

test('non-JSON, empty and structurally invalid envelopes are rejected without leaking tokens', async () => {
  const cases = [
    [new Response(`<html>gateway said ${TOKEN} exploded</html>`, { status: 200 }), 'UPSTREAM_INVALID_RESPONSE', /exploded/],
    [new Response('', { status: 200 }), 'UPSTREAM_INVALID_RESPONSE', /空响应/],
    [jsonResponse({ status: 200 }), 'UPSTREAM_INVALID_RESPONSE', /status\/detail/],
    [jsonResponse({ detail: 'missing status' }), 'UPSTREAM_INVALID_RESPONSE', /status\/detail/],
    [jsonResponse([1, 2, 3]), 'UPSTREAM_INVALID_RESPONSE', /status\/detail/],
  ];
  for (const [response, code, pattern] of cases) {
    let caught;
    try {
      await executeQuery({
        catalog, config: config(), endpointRef: '/trade/demon', params: {}, getToken: async () => TOKEN,
        fetchImpl: async () => response,
      });
    } catch (error) { caught = error; }
    assert.ok(caught instanceof AppError);
    assert.equal(caught.code, code);
    assert.match(caught.message, pattern);
    assert.ok(!caught.message.includes(TOKEN));
    assert.ok(!caught.message.includes(TOKEN.replace('_', '&#95;')));
  }
});

test('redirects are stopped, response size is capped, and network errors are normalized', async () => {
  await expectCode(executeQuery({
    catalog, config: config(), endpointRef: '/trade/demon', params: {}, getToken: async () => TOKEN,
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/steal' } }),
  }), 'UPSTREAM_REDIRECT');

  await expectCode(executeQuery({
    catalog, config: config(), endpointRef: '/trade/demon', params: {}, getToken: async () => TOKEN,
    fetchImpl: async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(16385)); controller.close(); },
    }), { status: 200 }),
  }), 'RESPONSE_TOO_LARGE');

  const exact = await executeQuery({
    catalog, config: config(), endpointRef: '/active/calendar', params: {},
    fetchImpl: async () => {
      const overhead = new TextEncoder().encode(JSON.stringify({ status: 200, detail: { pad: '' } })).byteLength;
      const body = JSON.stringify({ status: 200, detail: { pad: 'x'.repeat(16384 - overhead) } });
      const bytes = new TextEncoder().encode(body);
      assert.equal(bytes.byteLength, 16384);
      return new Response(bytes, { status: 200 });
    },
  });
  assert.ok(JSON.stringify(exact).length > 16000);
  assert.equal(exact.ok, true);

  let networkError;
  try {
    await executeQuery({
      catalog, config: config(), endpointRef: '/trade/demon', params: {}, getToken: async () => TOKEN,
      fetchImpl: async () => { throw new TypeError('fetch failed', { cause: new Error(`dial failed with ${TOKEN}`) }); },
    });
  } catch (error) { networkError = error; }
  assert.ok(networkError instanceof AppError);
  assert.equal(networkError.code, 'NETWORK_ERROR');
  assert.match(networkError.message, /\[REDACTED\]/);
  assert.ok(!networkError.message.includes(TOKEN));

  await expectCode(executeQuery({
    catalog, config: config(), endpointRef: '/active/calendar', params: {}, fetchImpl: null,
  }), 'FETCH_UNAVAILABLE');
});

test('timeouts and caller cancellation terminate requests with distinct errors', async () => {
  const hangingFetch = async (_url, { signal }) => new Promise((_resolve, reject) => {
    const fail = () => reject(new DOMException('aborted', 'AbortError'));
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail, { once: true });
  });
  const started = Date.now();
  await expectCode(executeQuery({
    catalog, config: config(), endpointRef: '/active/calendar', params: {}, fetchImpl: hangingFetch,
  }), 'TIMEOUT');
  assert.ok(Date.now() - started >= 900);

  const controller = new AbortController();
  let fetchStarted = false;
  const pending = executeQuery({
    catalog, config: config(), endpointRef: '/active/calendar', params: {}, fetchImpl: hangingFetch, signal: controller.signal,
  });
  queueMicrotask(() => { fetchStarted = true; controller.abort(); });
  await expectCode(pending, 'CANCELLED');
  assert.equal(fetchStarted, true);

  controller.abort();
  await expectCode(executeQuery({
    catalog, config: config(), endpointRef: '/active/calendar', params: {}, fetchImpl: hangingFetch, signal: controller.signal,
  }), 'CANCELLED');
});

test('toErrorValue hides unexpected error stacks behind a bounded internal error value', () => {
  assert.deepEqual(toErrorValue(new Error('boom')), {
    ok: false, error: { code: 'INTERNAL_ERROR', message: 'jx3api 插件内部错误：boom' },
  });
  const withEndpoint = toErrorValue(new Error('boom'), '/trade/demon');
  assert.equal(withEndpoint.endpoint, '/trade/demon');
  assert.equal(withEndpoint.error.code, 'INTERNAL_ERROR');
});
