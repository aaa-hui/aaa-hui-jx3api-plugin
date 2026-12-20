import { defineTool } from '@deepseek-ai/dsh-tools';
import Schema from '@deepseek-ai/schemastery';
import { createCatalog, loadCatalogData } from './src/catalog.js';
import { normalizeConfig, DEFAULT_CONFIG } from './src/query.js';
import { createTokenManager } from './src/tokens.js';
import { createToolSpecs } from './src/tools.js';

export const name = 'jx3api';
export const inject = ['tools'];
export const TOOL_NAMES = Object.freeze(['jx3_search', 'jx3_query', 'jx3_token']);

export const Config = Schema.object({
  baseUrl: Schema.string()
    .default(DEFAULT_CONFIG.baseUrl)
    .description('JX3API 服务地址。默认使用官方 https://www.jx3api.com；仅在自建网关或测试时修改。'),
  timeoutMs: Schema.number()
    .default(15000)
    .description('单次向上游发起请求的超时（毫秒），可填 1000–90000，默认 15000。'),
  maxBytes: Schema.number()
    .default(524288)
    .description('单次响应体大小上限（字节），可填 16384–2097152，默认 512 KiB。'),
  defaultServer: Schema.string()
    .default('')
    .description('默认区服名（可留空）。接口声明了 server 参数且调用方未提供时自动补入，例如 梦江南。'),
  disabledEndpoints: Schema.array(Schema.string())
    .default(['/sound/converter'])
    .description('禁用的接口路径列表。默认禁用 /sound/converter：该接口需调用方自备阿里云语音密钥。'),
});

/**
 * Define the three model-facing tools and hand them to the DSH ToolsService.
 * Token access is resolved lazily on every call so credential updates made at
 * runtime take effect without reloading the plugin.
 */
export function createTools({ catalog, config, tokens, fetchImpl = globalThis.fetch }) {
  return createToolSpecs({ catalog, config, tokens, fetchImpl }).map((spec) => defineTool(spec));
}

export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig ?? {});
  const catalog = createCatalog(loadCatalogData(), { disabledEndpoints: config.disabledEndpoints });
  const credentials = () => {
    try {
      return ctx.get('credentials');
    } catch {
      return undefined;
    }
  };
  const tokens = createTokenManager({ credentials, key: 'jx3api/token' });
  const tools = createTools({ catalog, config, tokens });
  const disposers = tools.map((tool) => ctx.effect(() => ctx.tools.register(tool)));
  return () => {
    for (const dispose of disposers.reverse()) {
      try { dispose(); } catch { /* the owning plugin fiber may already be disposing */ }
    }
  };
}
