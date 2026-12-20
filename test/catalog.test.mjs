import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, loadCatalogData } from '../src/catalog.js';

const real = () => createCatalog(loadCatalogData(), { disabledEndpoints: ['/sound/converter'] });

test('catalog contains all 86 documented GET endpoints with normalized metadata', () => {
  const data = loadCatalogData();
  assert.equal(data.endpoints.length, 86);
  const catalog = createCatalog(data, {});
  for (const ep of catalog.endpoints) {
    assert.match(ep.path, /^\/[a-z0-9/_-]+$/);
    assert.equal(ep.path, ep.path.toLowerCase());
    assert.equal(typeof ep.title, 'string');
    assert.ok(ep.title.length > 0);
    assert.ok(Array.isArray(ep.params));
    assert.equal(ep.level === 0 ? ep.auth : 'token', ep.auth);
    for (const p of ep.params) {
      assert.ok(['string', 'integer', 'number', 'boolean'].includes(p.type), `${ep.path}.${p.name}`);
      assert.equal(typeof p.required, 'boolean');
      if (p.required) assert.ok(ep.required.includes(p.name));
    }
  }
  const publicCount = catalog.endpoints.filter((ep) => ep.auth === 'none').length;
  const tokenCount = catalog.endpoints.filter((ep) => ep.auth === 'token').length;
  assert.equal(publicCount, 20);
  assert.equal(tokenCount, 66);
});

test('natural Chinese keyword searches rank the intended endpoint first', () => {
  const catalog = real();
  const cases = [
    ['金价', '/trade/demon'],
    ['开服', '/server/status/check'],
    ['开服了吗', '/server/status/check'],
    ['今天日常', '/active/calendar'],
    ['日常', '/active/calendar'],
    ['科举', '/exam/search'],
    ['外观价格', '/trade/item/records'],
    ['副本掉落', '/raid/rewards'],
    ['角色装备', '/role/detail'],
    ['区服列表', '/server/search'],
    ['赤兔', '/chitu/records'],
  ];
  for (const [query, expected] of cases) {
    const result = catalog.search(query, 5);
    assert.ok(result.results.length > 0, query);
    assert.equal(result.results[0].path, expected, `${query} → ${result.results.map((r) => r.path).join(',')}`);
    if (result.results[1]) assert.ok(result.results[0].relevance >= result.results[1].relevance);
  }
  const jj = catalog.search('金价', 5);
  assert.equal(jj.total, 1, 'tag aliases must not leak “金价” onto unrelated trade endpoints');
});

test('search returns parameter metadata and respects the limit ceiling', () => {
  const catalog = real();
  const result = catalog.search('奇遇', 999);
  assert.equal(result.total, 5);
  assert.equal(result.results.length, 5);
  const broad = catalog.search('查询', 999);
  assert.ok(broad.total > 20);
  assert.equal(broad.results.length, 20);
  const recent = result.results.find((r) => r.path === '/event/recent');
  assert.equal(recent.auth, 'token');
  assert.equal(recent.available, true);
  assert.deepEqual(recent.required, ['server']);
  const server = recent.params.find((p) => p.name === 'server');
  assert.equal(server.required, true);
  assert.equal(server.type, 'string');
  const limit = recent.params.find((p) => p.name === 'limit');
  assert.equal(limit.min, 1);
  assert.equal(limit.max, 50);
  assert.equal(limit.default, 20);
  assert.equal(catalog.search('金价', 1).results.length, 1);

  const empty = catalog.search('   ', 8);
  assert.equal(empty.total, 0);
  assert.match(empty.hint, /金价/);
  const none = catalog.search('完全不存在的关键词xyz', 8);
  assert.equal(none.total, 0);
  assert.ok(none.hint.includes('没有找到'));
});

test('resolve accepts exact paths, case variants, path without slash, titles and unique aliases', () => {
  const catalog = real();
  assert.equal(catalog.resolve('/trade/demon').endpoint.title, '金价行情');
  assert.equal(catalog.resolve('/TRADE/DEMON/').endpoint.path, '/trade/demon');
  assert.equal(catalog.resolve('trade/demon').endpoint.path, '/trade/demon');
  assert.equal(catalog.resolve(' 金价行情 ').endpoint.path, '/trade/demon');
  assert.equal(catalog.resolve('开服').endpoint.path, '/server/status/check');
  assert.equal(catalog.resolve('金价').endpoint.path, '/trade/demon');
  assert.equal(catalog.resolve('日常').endpoint.path, '/active/calendar');
  assert.equal(catalog.resolve('/not-a-real-endpoint').ok, false);
});

test('unknown paths return suggestions; empty and ambiguous references are reported distinctly', () => {
  const catalog = real();
  const missing = catalog.resolve('/trade/demonz');
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'ENDPOINT_NOT_FOUND');
  assert.ok(Array.isArray(missing.candidates));

  const empty = catalog.resolve('  ');
  assert.equal(empty.code, 'ENDPOINT_REQUIRED');

  const raw = (path, title) => ({
    path, title, tag: '测试', description: '', level: 0, auth: 'none', required: [], params: [],
  });
  const synthetic = createCatalog({ endpoints: [raw('/a', '同名接口'), raw('/b', '同名接口')] }, {});
  const ambiguous = synthetic.resolve('同名接口');
  assert.equal(ambiguous.ok, false);
  assert.equal(ambiguous.code, 'ENDPOINT_AMBIGUOUS');
  assert.deepEqual(ambiguous.candidates.map((c) => c.path), ['/a', '/b']);
});

test('disabled endpoints are flagged unavailable while remaining resolvable for an explicit error', () => {
  const catalog = real();
  const sound = catalog.get('/sound/converter');
  assert.ok(sound);
  assert.equal(catalog.isDisabled(sound), true);
  const brief = catalog.brief(sound);
  assert.equal(brief.available, false);
  assert.match(brief.reason, /默认禁用/);
  const hit = catalog.search('语音合成', 20).results.find((r) => r.path === '/sound/converter');
  if (hit) assert.equal(hit.available, false);

  const enabledCatalog = createCatalog(loadCatalogData(), { disabledEndpoints: [] });
  assert.equal(enabledCatalog.isDisabled(enabledCatalog.get('/sound/converter')), false);
});
