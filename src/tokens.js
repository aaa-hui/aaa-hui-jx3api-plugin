import { AppError, validTokenShape } from './query.js';

const ENV_NAME = 'JX3API_TOKEN';

function payloadToken(record) {
  if (!record || typeof record !== 'object') return '';
  const token = record.payload && typeof record.payload === 'object' ? record.payload.token : undefined;
  return typeof token === 'string' ? token : '';
}

export function createTokenManager({ credentials = undefined, key = 'jx3api/token', env = () => process.env[ENV_NAME] } = {}) {
  function store() {
    try {
      const value = typeof credentials === 'function' ? credentials() : credentials;
      return value && typeof value.readRecord === 'function' && typeof value.modifyRecord === 'function' ? value : undefined;
    } catch {
      return undefined;
    }
  }
  const storeAvailable = () => !!store();

  async function readStored() {
    const credentialsStore = store();
    if (!credentialsStore) return { exists: false, token: '', valid: false };
    let record;
    try {
      record = await credentialsStore.readRecord(key);
    } catch (error) {
      throw new AppError('CREDENTIAL_STORE_ERROR', `读取 DSH 凭据存储失败：${String(error?.message || error).slice(0, 160)}`);
    }
    if (!record) return { exists: false, token: '', valid: false };
    const token = payloadToken(record);
    return { exists: true, token, valid: validTokenShape(token) };
  }

  function envToken() {
    const raw = env();
    return typeof raw === 'string' ? raw.trim() : '';
  }

  async function status(extra = {}) {
    const stored = await readStored();
    const envValue = envToken();
    const envValid = validTokenShape(envValue);
    let source = 'none';
    let configured = false;
    if (stored.valid) { source = 'credential'; configured = true; }
    // A present-but-broken stored record takes precedence over the environment
    // in getToken(); status must report the same effective source.
    else if (!stored.exists && envValid) { source = 'env'; configured = true; }
    const invalid = [];
    if (stored.exists && !stored.valid) invalid.push('stored');
    if (envValue && !envValid) invalid.push('env');
    return {
      ok: true,
      configured,
      source,
      storageAvailable: storeAvailable() && typeof store().deleteRecord === 'function',
      ...(invalid.length ? { invalid: invalid.map((s) => s === 'env' ? `环境变量 ${ENV_NAME} 的格式无效` : '已保存令牌的格式无效，请重新设置') } : {}),
      ...extra,
    };
  }

  async function getToken() {
    const stored = await readStored();
    if (stored.exists) {
      if (!stored.valid) throw new AppError('TOKEN_INVALID', '已保存的 JX3API 令牌格式无效，请在 QQ 私聊或 Web 会话中重新调用 jx3_token(action="set")。');
      return stored.token;
    }
    const envValue = envToken();
    if (envValue) {
      if (!validTokenShape(envValue)) throw new AppError('TOKEN_INVALID', `环境变量 ${ENV_NAME} 的格式无效，请检查是否误复制了换行或空格。`);
      return envValue;
    }
    return '';
  }

  async function set(rawToken) {
    const credentialsStore = store();
    if (!credentialsStore) {
      throw new AppError('CREDENTIAL_STORE_UNAVAILABLE', '当前会话没有提供 DSH 凭据存储服务。请在能够访问 credentials 服务的 profile 中启用本插件，或在启动 DSH 前设置环境变量 JX3API_TOKEN。');
    }
    if (typeof rawToken !== 'string') throw new AppError('INVALID_TOKEN', 'token 必须是字符串。');
    const candidate = rawToken.trim();
    if (!validTokenShape(candidate)) {
      throw new AppError('INVALID_TOKEN', 'JX3API 令牌格式无效：需为 1–4096 个可见 ASCII 字符，且中间不含空白或控制字符。请检查是否复制完整。');
    }
    try {
      await credentialsStore.modifyRecord(key, async () => ({ kind: 'grant', payload: { token: candidate } }));
      const check = await readStored();
      if (!check.valid || check.token !== candidate) throw new Error('写入后的凭据回读不一致');
    } catch (error) {
      if (error instanceof AppError) throw error;
      const detail = String(error?.message || error).split(candidate).join('[REDACTED]').slice(0, 160);
      throw new AppError('CREDENTIAL_STORE_ERROR', `保存 DSH 凭据失败：${detail}`);
    }
    return status({ message: 'JX3API 令牌已保存到 DSH 凭据存储；本次工具结果不回显令牌值。' });
  }

  async function clear() {
    const credentialsStore = store();
    if (!credentialsStore || typeof credentialsStore.deleteRecord !== 'function') {
      throw new AppError('CREDENTIAL_STORE_UNAVAILABLE', '当前会话没有提供可写的 DSH 凭据存储服务。');
    }
    try {
      await credentialsStore.deleteRecord(key);
    } catch (error) {
      throw new AppError('CREDENTIAL_STORE_ERROR', `清除 DSH 凭据失败：${String(error?.message || error).slice(0, 160)}`);
    }
    const envValue = envToken();
    const message = envValue
      ? `已清除凭据存储中保存的令牌；环境变量 ${ENV_NAME} 仍然生效，如需彻底停用请从 DSH 进程环境中移除它。`
      : '已清除凭据存储中保存的 JX3API 令牌。';
    return status({ message });
  }

  return { getToken, status, set, clear, key, envName: ENV_NAME };
}
