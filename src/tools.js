import { AppError, executeQuery, toErrorValue } from './query.js';

function render(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value) }];
}

const jsonOutput = Object.freeze({ schema: { type: 'json' }, render });

function errorValue(error, endpointRef = undefined) {
  return toErrorValue(error, endpointRef);
}

/**
 * Build the three model-facing tool specifications as plain objects.
 * The host entry wraps each specification with defineTool().
 */
export function createToolSpecs({ catalog, config, tokens, fetchImpl = globalThis.fetch }) {
  const searchSpec = {
    name: 'jx3_search',
    description: [
      '在剑网3 JX3API 接口目录中按中文关键词检索可查询的数据接口。',
      '当用户询问剑网3/剑三的游戏数据——例如开服了吗、今天日常、金价行情、外观价格、角色装备、奇遇、副本掉落、科举答案、名剑战绩、招募、沙盘、帮战、赤兔、家园、配装属性等——先调用本工具找到接口路径，再调用 jx3_query 查询。',
      '本工具只读本地目录，不访问外网、不消耗令牌。返回每项包含 path、title、description、required、params、available 等；优先选择 title 或 relevance 高的接口，并按 params 描述补齐参数。',
      'limit 可填 1–20，默认 8。',
    ].join(''),
    parameters: {
      query: { type: 'string', required: true, description: '想查的内容，使用简短中文关键词，例如“金价”“开服”“日常”“奇遇”“科举”“副本掉落”“名剑”。' },
      limit: { type: 'integer', default: 8, description: '最多返回的候选接口数量，范围 1–20，默认 8。' },
    },
    output: jsonOutput,
    async execute(args) {
      try {
        const requested = args.limit === undefined || args.limit === null ? 8 : Number(args.limit);
        const limit = Number.isFinite(requested) ? Math.max(1, Math.min(20, Math.trunc(requested))) : 8;
        return catalog.search(args.query, limit);
      } catch (error) {
        return errorValue(error);
      }
    },
  };

  const querySpec = {
    name: 'jx3_query',
    description: [
      '以只读 GET 调用 JX3API 的剑网3游戏数据接口，返回规范化 JSON。通常先调用 jx3_search 找到接口，再用本工具查询。',
      'endpoint 填接口目录中的 path（如 /trade/demon、/active/calendar、/server/status/check），也可填唯一的中文接口名（如“金价行情”）。',
      'params 只填该接口声明的查询参数，例如 {"server":"梦江南"}、{"name":"某角色","server":"梦江南"}；不要传令牌，插件会按接口要求自动从 DSH 凭据（或 JX3API_TOKEN 环境变量）把令牌放进请求头。服务器名、角色名、区服、日期、门派、心法、副本名等以用户原话为准；不确定区服/角色时可用目录中的区服查询接口辅助确认。',
      '返回 ok=true 时，data 是 JX3API 的 detail 数据；返回 ok=false 时，按 error.code、error.message、error.hint 和 candidates 调整：TOKEN_MISSING/TOKEN_INVALID 时提示账号本人在 QQ 私聊或 Web 会话中让助手调用 jx3_token(action="set") 配置令牌；MISSING_PARAM/INVALID_PARAM/UNKNOWN_PARAM 时修正参数；ENDPOINT_* 时根据候选重选；ENDPOINT_DISABLED 时说明该接口被禁用。',
      '回复用户时：用简洁自然的中文汇总关键数据，保留区服、角色、时间、价格等关键条件，条数很多时先给摘要再给重点；结果为空就说没查到，不编造数据。如果缺少用户的区服、角色名等关键信息且没有默认值，先问清缺少的那一项。不要向用户复述接口返回的令牌、ticket 等敏感串；不要把内部报错堆栈原样发给用户。',
    ].join(''),
    parameters: {
      endpoint: { type: 'string', required: true, description: '接口路径（如 /trade/demon）或唯一中文接口名（如 金价行情）。' },
      params: { type: 'object', additionalProperties: true, default: {}, description: '该接口声明的查询参数键值对，例如 {"server":"梦江南"}；不要包含 token。' },
    },
    output: jsonOutput,
    async execute(args, exec) {
      try {
        return await executeQuery({
          catalog,
          config,
          endpointRef: args.endpoint,
          params: args.params ?? {},
          getToken: tokens.getToken,
          fetchImpl,
          signal: exec?.signal,
        });
      } catch (error) {
        return errorValue(error, args.endpoint);
      }
    },
  };

  const tokenSpec = {
    name: 'jx3_token',
    description: [
      '查看、保存或清除 JX3API 令牌（只影响本插件的 jx3_query 查询）。',
      'action="status"：只读查看是否已配置令牌、来源是 DSH 凭据还是环境变量，不返回令牌内容。action="set"：必须同时提供 token，把令牌写入 DSH 凭据存储；成功后只返回状态，不回显令牌。action="clear"：清除 DSH 凭据存储中保存的令牌，环境变量 JX3API_TOKEN 不受影响。',
      '令牌是账号敏感凭据：只在账号本人明确提供令牌时才调用 set；在 QQ 群聊中提醒对方改用 QQ 私聊或 Web 会话提交，不要在群聊回复中复述、猜测或展示 token。',
    ].join(''),
    parameters: {
      action: { type: 'string', enum: ['status', 'set', 'clear'], required: true, description: '要执行的动作：status 查看状态，set 保存令牌，clear 清除已保存的令牌。' },
      token: { type: 'string', description: '仅 action="set" 时提供：用户的 JX3API 令牌。不要把令牌写进 params 或普通查询。' },
    },
    output: jsonOutput,
    async execute(args) {
      try {
        switch (args.action) {
          case 'status':
            return await tokens.status();
          case 'set':
            if (typeof args.token !== 'string' || !args.token.trim()) {
              throw new AppError('INVALID_TOKEN', 'action="set" 需要同时提供 token。');
            }
            return await tokens.set(args.token);
          case 'clear':
            return await tokens.clear();
          default:
            throw new AppError('INVALID_ACTION', 'action 只接受 status、set 或 clear。');
        }
      } catch (error) {
        return errorValue(error);
      }
    },
  };

  return [searchSpec, querySpec, tokenSpec];
}
