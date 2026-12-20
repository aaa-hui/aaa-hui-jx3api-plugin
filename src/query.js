export const DEFAULT_CONFIG = Object.freeze({
  baseUrl: 'https://www.jx3api.com',
  timeoutMs: 15000,
  maxBytes: 524288,
  defaultServer: '',
  disabledEndpoints: Object.freeze(['/sound/converter']),
});

const TOKEN_MIN = 1;
const TOKEN_MAX = 4096;
const TOKEN_ALLOWED = /^[\x21-\x7E]+$/;

export class AppError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
  toJSON() {
    return { code: this.code, message: this.message, ...(this.details !== undefined ? { details: this.details } : {}) };
  }
}

export function validTokenShape(token) {
  return typeof token === 'string' && token.length >= TOKEN_MIN && token.length <= TOKEN_MAX && TOKEN_ALLOWED.test(token);
}

function configError(message) {
  return new AppError('CONFIG_INVALID', `jx3api 插件配置无效：${message}`);
}

export function normalizeConfig(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw configError('配置必须是对象。');
  const baseInput = input.baseUrl ?? DEFAULT_CONFIG.baseUrl;
  if (typeof baseInput !== 'string' || !baseInput.trim()) throw configError('baseUrl 必须是非空 URL 字符串。');
  let parsed;
  try {
    parsed = new URL(baseInput.trim());
  } catch {
    throw configError('baseUrl 不是合法 URL。');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw configError('baseUrl 只支持 http/https。');
  if (parsed.username || parsed.password) throw configError('baseUrl 不得包含用户名或密码。');
  if (parsed.search || parsed.hash) throw configError('baseUrl 不得包含查询参数或片段。');
  const baseUrl = (parsed.origin + parsed.pathname).replace(/\/+$/, '');

  const timeoutMs = input.timeoutMs ?? DEFAULT_CONFIG.timeoutMs;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 90000) throw configError('timeoutMs 必须是 1000–90000 的整数。');
  const maxBytes = input.maxBytes ?? DEFAULT_CONFIG.maxBytes;
  if (!Number.isInteger(maxBytes) || maxBytes < 16384 || maxBytes > 2097152) throw configError('maxBytes 必须是 16384–2097152 的整数。');

  const rawServer = input.defaultServer ?? DEFAULT_CONFIG.defaultServer;
  if (typeof rawServer !== 'string') throw configError('defaultServer 必须是字符串。');
  const defaultServer = rawServer.trim();
  if (defaultServer.length > 64 || /[\u0000-\u001f\u007f]/.test(defaultServer)) throw configError('defaultServer 长度需在 0–64 之间且不得包含控制字符。');

  const rawDisabled = input.disabledEndpoints ?? DEFAULT_CONFIG.disabledEndpoints;
  if (!Array.isArray(rawDisabled)) throw configError('disabledEndpoints 必须是字符串数组。');
  const disabledEndpoints = [];
  for (const raw of rawDisabled) {
    if (typeof raw !== 'string' || !raw.trim().startsWith('/')) throw configError('disabledEndpoints 的每一项都必须是以 / 开头的接口路径。');
    const normalized = raw.trim().toLowerCase().replace(/\/+$/, '') || '/';
    if (!disabledEndpoints.includes(normalized)) disabledEndpoints.push(normalized);
  }

  return { baseUrl, timeoutMs, maxBytes, defaultServer, disabledEndpoints };
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function invalidParam(name, message) {
  return new AppError('INVALID_PARAM', `参数 ${name} ${message}`, { param: name });
}

function coerceParam(spec, raw, name) {
  let value = raw;
  if (spec.type === 'string') {
    if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
    else if (typeof value === 'boolean') value = value ? 'true' : 'false';
    else if (typeof value !== 'string') throw invalidParam(name, '必须是字符串。');
    if (value.trim() === '') throw invalidParam(name, '不能为空。');
    if (spec.minLength !== undefined && value.length < spec.minLength) throw invalidParam(name, `长度不得小于 ${spec.minLength}。`);
    if (spec.maxLength !== undefined && value.length > spec.maxLength) throw invalidParam(name, `长度不得超过 ${spec.maxLength}。`);
  } else if (spec.type === 'integer') {
    if (typeof value === 'string' && /^[+-]?\d+$/.test(value.trim())) value = Number(value.trim());
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw invalidParam(name, '必须是整数。');
    if (spec.min !== undefined && value < spec.min) throw invalidParam(name, `不得小于 ${spec.min}。`);
    if (spec.max !== undefined && value > spec.max) throw invalidParam(name, `不得大于 ${spec.max}。`);
  } else if (spec.type === 'number') {
    if (typeof value === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim())) value = Number(value.trim());
    if (typeof value !== 'number' || !Number.isFinite(value)) throw invalidParam(name, '必须是数字。');
    if (spec.min !== undefined && value < spec.min) throw invalidParam(name, `不得小于 ${spec.min}。`);
    if (spec.max !== undefined && value > spec.max) throw invalidParam(name, `不得大于 ${spec.max}。`);
  } else if (spec.type === 'boolean') {
    if (typeof value === 'string' && /^(true|false)$/i.test(value.trim())) value = value.trim().toLowerCase() === 'true';
    if (typeof value !== 'boolean') throw invalidParam(name, '必须是布尔值 true 或 false。');
  } else {
    throw invalidParam(name, '的参数类型不受支持。');
  }
  if (Array.isArray(spec.enum) && !spec.enum.some((allowed) => String(allowed) === String(value))) {
    throw invalidParam(name, `必须是以下值之一：${spec.enum.join('、')}。`);
  }
  return value;
}

export function validateParams(endpoint, input, options = {}) {
  if (input !== undefined && input !== null && !isPlainObject(input)) {
    throw new AppError('INVALID_PARAMS_OBJECT', 'params 必须是键值对对象，例如 {"server":"梦江南"}。');
  }
  const supplied = input ?? {};
  const known = new Map(endpoint.params.map((p) => [p.name, p]));
  if (Object.prototype.hasOwnProperty.call(supplied, 'token')) {
    throw new AppError('INVALID_PARAM', 'token 由插件从凭据读取，不能作为 params 传入，也不会写进 URL。', { param: 'token' });
  }
  for (const key of Object.keys(supplied)) {
    if (!known.has(key)) {
      const names = endpoint.params.map((p) => p.name);
      throw new AppError('UNKNOWN_PARAM', `接口 ${endpoint.path} 没有参数 ${key}。可用参数：${names.length ? names.join('、') : '无（该接口不接受参数）'}。`, { param: key });
    }
  }
  const out = {};
  const defaultServer = options.defaultServer ?? '';
  for (const spec of endpoint.params) {
    const name = spec.name;
    let value = supplied[name];
    const absent = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
    if (absent) {
      if (name === 'server' && defaultServer) value = defaultServer;
      else if (spec.required) throw new AppError('MISSING_PARAM', `缺少必填参数 ${name}${spec.desc ? `（${spec.desc}）` : ''}。`, { param: name });
      else continue;
    }
    out[name] = coerceParam(spec, value, name);
  }
  return out;
}

export function buildRequest(config, endpoint, params, token) {
  const url = new URL(config.baseUrl + endpoint.path);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value));
  }
  const headers = { Accept: 'application/json', 'User-Agent': 'dsh-jx3api/1.0.0' };
  if (endpoint.auth === 'token') {
    if (!validTokenShape(token)) throw new AppError('TOKEN_INVALID', 'JX3API 令牌缺失或格式无效，请在 QQ 私聊或 Web 会话中重新调用 jx3_token(action="set")。');
    headers.token = token;
  }
  return { url: url.href, method: 'GET', headers };
}

function redact(text, token) {
  let value = String(text ?? '');
  if (token) value = value.split(token).join('[REDACTED]');
  return value;
}

function snippet(text, token) {
  return redact(text, token).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
}

async function readLimitedText(response, maxBytes) {
  if (!response.body) return { text: await response.text(), bytes: -1 };
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* stream already closed */ }
      throw new AppError('RESPONSE_TOO_LARGE', `JX3API 响应超过 ${maxBytes} 字节上限，请使用更精确的参数缩小查询范围，或由管理员调大 maxBytes。`);
    }
    chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
  }
  return { text: Buffer.concat(chunks, total).toString('utf8'), bytes: total };
}

function apiErrorCode(status, endpoint) {
  if (status === 400) return 'INVALID_PARAMS';
  if (status === 401) return endpoint.auth === 'token' ? 'TOKEN_INVALID' : 'UNAUTHORIZED';
  if (status === 403) return 'PERMISSION_DENIED';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'UPSTREAM_ERROR';
  return 'API_ERROR';
}

function errorHint(code, endpoint) {
  switch (code) {
    case 'TOKEN_INVALID': return '请检查 JX3API 令牌是否正确、是否已过期；可由账号本人在 QQ 私聊或 Web 会话里用 jx3_token(action="set") 重新保存。';
    case 'PERMISSION_DENIED': return `当前令牌的权限或等级不足。接口 ${endpoint.path} 标注需要等级 L${endpoint.level}；请到 JX3API 控制台确认令牌权限。`;
    case 'RATE_LIMITED': return '请求过于频繁，请稍后重试。';
    case 'INVALID_PARAMS': return '请根据工具返回的接口参数说明修正参数后重试。';
    default: return undefined;
  }
}

export async function executeQuery({
  catalog,
  config,
  endpointRef,
  params = {},
  getToken = async () => '',
  fetchImpl = globalThis.fetch,
  signal = undefined,
}) {
  const resolved = catalog.resolve(endpointRef);
  if (!resolved.ok) {
    throw new AppError(resolved.code, resolved.message, resolved.candidates ? { candidates: resolved.candidates } : undefined);
  }
  const endpoint = resolved.endpoint;
  if (catalog.isDisabled(endpoint)) {
    throw new AppError('ENDPOINT_DISABLED', `${catalog.brief(endpoint).reason} 接口：${endpoint.path}`, { endpoint: endpoint.path });
  }
  if (typeof fetchImpl !== 'function') throw new AppError('FETCH_UNAVAILABLE', '当前运行环境没有可用的 fetch。');
  const cleanParams = validateParams(endpoint, params, { defaultServer: config.defaultServer });
  let token = '';
  if (endpoint.auth === 'token') {
    token = await getToken();
    if (!token) {
      throw new AppError('TOKEN_MISSING', '该接口需要 JX3API 令牌。请账号本人在 QQ 私聊或 Web 会话中让助手调用 jx3_token(action="set") 保存令牌，或在 DSH 进程环境中设置 JX3API_TOKEN 后重启。', { endpoint: endpoint.path });
    }
    if (!validTokenShape(token)) {
      throw new AppError('TOKEN_INVALID', '已保存的 JX3API 令牌格式无效，请重新设置 jx3_token。', { endpoint: endpoint.path });
    }
  }
  const request = buildRequest(config, endpoint, cleanParams, token);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, config.timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  let response;
  let rawText;
  try {
    response = await fetchImpl(request.url, {
      method: 'GET',
      headers: request.headers,
      redirect: 'manual',
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      try { await response.body?.cancel(); } catch { /* ignore */ }
      throw new AppError('UPSTREAM_REDIRECT', `JX3API 返回了重定向（HTTP ${response.status}），已停止请求，避免将令牌转发到其他地址。`);
    }
    rawText = await readLimitedText(response, config.maxBytes).then((r) => r.text);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (signal?.aborted) throw new AppError('CANCELLED', '查询已取消。');
    if (timedOut) throw new AppError('TIMEOUT', `请求 JX3API 超时（${config.timeoutMs} ms），请稍后重试或缩小查询范围。`);
    const cause = error?.cause;
    const detail = cause?.code || cause?.message || error?.message || '未知网络错误';
    throw new AppError('NETWORK_ERROR', `连接 JX3API 失败：${redact(detail, token).slice(0, 200)}`);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    throw new AppError('UPSTREAM_INVALID_RESPONSE', `JX3API 返回了非 JSON 响应（HTTP ${response.status}）：${snippet(rawText, token) || '空响应'}`);
  }
  if (!isPlainObject(body) || !Object.prototype.hasOwnProperty.call(body, 'status') || !Object.prototype.hasOwnProperty.call(body, 'detail')) {
    throw new AppError('UPSTREAM_INVALID_RESPONSE', `JX3API 响应缺少 status/detail 字段（HTTP ${response.status}）。`);
  }
  const apiStatus = Number(body.status);
  if (response.ok && apiStatus === 200) {
    const meta = {};
    for (const [key, value] of Object.entries(body)) {
      if (key !== 'status' && key !== 'detail' && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null)) meta[key] = value;
    }
    return {
      ok: true,
      endpoint: endpoint.path,
      title: endpoint.title,
      api_status: 200,
      http_status: response.status,
      data: body.detail,
      ...(Object.keys(meta).length ? { meta } : {}),
    };
  }
  const effectiveStatus = Number.isFinite(apiStatus) ? apiStatus : response.status;
  const code = response.ok ? apiErrorCode(effectiveStatus, endpoint) : apiErrorCode(response.status === 200 ? apiStatus : response.status, endpoint);
  const upstreamMessage = typeof body.detail === 'string' && body.detail.trim()
    ? body.detail.trim().slice(0, 500)
    : `HTTP ${response.status}${Number.isFinite(apiStatus) ? `，业务状态 ${apiStatus}` : ''}`;
  const message = redact(upstreamMessage, token);
  throw new AppError(code, message, {
    endpoint: endpoint.path,
    http_status: response.status,
    api_status: Number.isFinite(apiStatus) ? apiStatus : undefined,
    ...(errorHint(code, endpoint) ? { hint: errorHint(code, endpoint) } : {}),
  });
}

export function toErrorValue(error, endpointRef = undefined) {
  if (error instanceof AppError) {
    const details = error.details ?? {};
    const errorValue = error.toJSON();
    if (details.hint && !errorValue.hint) errorValue.hint = details.hint;
    const out = { ok: false, ...(endpointRef ? { endpoint: String(endpointRef) } : {}), error: errorValue };
    if (details.candidates) out.candidates = details.candidates;
    return out;
  }
  return {
    ok: false,
    ...(endpointRef ? { endpoint: String(endpointRef) } : {}),
    error: { code: 'INTERNAL_ERROR', message: `jx3api 插件内部错误：${String(error?.message || error).slice(0, 300)}` },
  };
}
