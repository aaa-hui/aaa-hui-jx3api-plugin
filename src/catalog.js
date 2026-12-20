import { readFileSync } from 'node:fs';

export const DEFAULT_DISABLED = Object.freeze(['/sound/converter']);

const ALIASES = {
  '/server/status/check': ['开服', '开服查询', '开服了吗', '服务器状态', '区服状态', '在线状态'],
  '/server/search': ['区服', '区服列表', '服务器列表', '找服务器', '服务器搜索'],
  '/server/version/check': ['版本', '客户端版本', '版本号', '更新版本'],
  '/active/calendar': ['日常', '日常任务', '活动', '活动日历', '游戏日历'],
  '/active/celebs': ['地图活动', '楚天社', '云从社', '披风会', '穹野卫'],
  '/trade/demon': ['金价', '金币价格', '金币行情', '金价行情', '金价走势', '万宝楼金价'],
  '/trade/records': ['交易记录', '物价', '物价记录', '成交记录', '历史价格', '物品价格'],
  '/trade/item/search': ['外观', '外观搜索', '衣服', '时装', '商品搜索', '查外观'],
  '/trade/item/records': ['外观价格', '外观记录', '外观历史价格'],
  '/trade/manufacture': ['配方', '配方成本', '制作成本', '制造费用'],
  '/trade/wanbaolou': ['万宝楼', '编号搜索', '公示编号'],
  '/role/detail': ['角色装备', '角色属性', '人物属性', '角色面板', '装备查询', '角色详情'],
  '/calcd/attribute': ['配装', '属性计算', '配装器', '属性收益', '装备属性'],
  '/calcd/detail': ['装备详情', '单件装备', '装备属性详情'],
  '/event/recent': ['奇遇', '最近奇遇', '近期奇遇', '触发奇遇', '角色奇遇'],
  '/event/strategy': ['奇遇攻略', '触发方式', '宠物奇遇攻略'],
  '/raid/rewards': ['副本掉落', '掉落查询', '秘境掉落', 'boss掉落', '副本掉落查询'],
  '/recruit/search': ['招募', '组队招募', '团队招募', '找团', '招募列表'],
  '/arena/awesome': ['名剑排行', '竞技场排名', 'JJC排行', '名剑大会排行'],
  '/arena/recent': ['名剑战绩', '竞技场战绩', 'JJC战绩', '名剑大会战绩'],
  '/exam/search': ['科举', '科举答案', '科举搜索', '会试', '乡试'],
  '/food/list': ['小吃', '小药', '小吃小药', '食物列表', '药品列表'],
  '/skill/calculate': ['急速', '急速计算', '加速等级', '技能急速'],
  '/school/talent': ['奇穴', '奇穴列表', '流派奇穴'],
  '/school/skills': ['技能', '技能列表', '门派技能'],
  '/rank/jianghu': ['江湖排行', '江湖资历', '资历排行'],
  '/reward/statistics': ['掉落统计', '掉落概率', '特殊掉落统计'],
  '/share/stay': ['蹲宠', '蹲宠查询', '宠物刷新'],
  '/home/flower': ['家园', '家园鲜花', '送花', '收花'],
  '/news/announce': ['公告', '维护公告', '更新公告', '停机公告'],
  '/news/records': ['新闻', '新闻资讯', '官网新闻', '资讯'],
  '/sand/records': ['沙盘', '沙盘据点', '阵营沙盘', '据点', '沙盘查询'],
  '/battle/records': ['帮战', '帮战记录', '帮会联赛'],
  '/fraud/detail': ['骗子', '骗子查询', '避雷', '黑名单'],
  '/mentor/search': ['师徒', '师徒列表', '收徒', '拜师'],
  '/mech/decrypt': ['秘境方位', '副本方位', '解密'],
  '/chitu/records': ['赤兔', '赤兔马', '今日赤兔'],
  '/chitu/week/records': ['本周赤兔', '赤兔周报'],
  '/ranch/chat': ['马场', '马场预告', '抓马预告'],
  '/ranch/records': ['马场事件', '抓马记录', '马场记录'],
  '/tieba/random': ['贴吧', '随机帖子', '剑网3贴吧'],
  '/weibo/records': ['微博', '动态', '官微'],
  '/voice/channels': ['统战', '统战语音', '语音频道', 'YY频道'],
  '/wicked/records': ['诛恶', '诛恶事件', '诛恶记录'],
  '/monster/forward': ['百战', '百战首领', '百战异闻录'],
  '/skill/rework': ['技改', '技改记录', '技能改动'],
  '/trial/bosses': ['秒伤', '秒伤计算', '木桩', '试炼之地'],
};

function normalizeText(value) {
  return String(value ?? '').toLowerCase().replace(/[\s\u3000]+/g, '');
}

function tokenize(query) {
  return String(query ?? '').toLowerCase().split(/[\s,，。.!！?？、;；:：\/|]+/u).map((s) => s.trim()).filter(Boolean);
}

function hintFor(path) {
  if (path === '/sound/converter') return '默认禁用：该接口需要发起者自备阿里云语音服务密钥（access/appkey/secret），可在插件配置中移除禁用后使用。';
  return '该接口已在插件配置 disabledEndpoints 中禁用。';
}

export function createCatalog(data, options = {}) {
  const disabled = new Set();
  for (const path of [...(options.disabledEndpoints ?? [])]) {
    if (typeof path === 'string' && path.trim()) disabled.add(path.trim().replace(/\/+$/, '').toLowerCase());
  }
  const endpoints = (data?.endpoints ?? []).map((raw) => {
    const path = String(raw.path).toLowerCase();
    // Only per-endpoint aliases participate here. Tag names stay searchable via
    // _search.tag; copying a tag synonym onto every endpoint in that tag made
    // short queries such as "开服" and "金价" ambiguous and diluted rankings.
    const aliases = [...new Set(ALIASES[path] ?? [])];
    return Object.freeze({
      ...raw,
      path,
      aliases: Object.freeze(aliases),
      _search: {
        path: normalizeText(path),
        title: normalizeText(raw.title),
        tag: normalizeText(raw.tag),
        desc: normalizeText(raw.description),
        aliases: aliases.map(normalizeText),
        params: raw.params.map((p) => normalizeText(`${p.name}${p.desc ?? ''}`)),
      },
    });
  });
  const byPath = new Map(endpoints.map((ep) => [ep.path, ep]));
  const byTitle = new Map();
  for (const ep of endpoints) {
    const key = normalizeText(ep.title);
    if (!byTitle.has(key)) byTitle.set(key, []);
    byTitle.get(key).push(ep);
  }

  function isDisabled(ep) {
    return disabled.has(ep.path.toLowerCase());
  }

  function brief(ep) {
    const disabledNow = isDisabled(ep);
    const out = { path: ep.path, title: ep.title, tag: ep.tag, level: ep.level, auth: ep.auth, available: !disabledNow };
    if (disabledNow) out.reason = hintFor(ep.path);
    return out;
  }

  function detail(ep) {
    const out = {
      ...brief(ep),
      description: ep.description,
      required: ep.required,
      params: ep.params.map((p) => ({
        name: p.name,
        type: p.type,
        required: p.required,
        ...(p.enum ? { enum: p.enum } : {}),
        ...(p.default !== undefined ? { default: p.default } : {}),
        ...(p.min !== undefined ? { min: p.min } : {}),
        ...(p.max !== undefined ? { max: p.max } : {}),
        ...(p.minLength !== undefined ? { minLength: p.minLength } : {}),
        ...(p.maxLength !== undefined ? { maxLength: p.maxLength } : {}),
        desc: p.desc,
      })),
    };
    return out;
  }

  function scoreToken(ep, token) {
    const s = ep._search;
    const t = normalizeText(token);
    if (!t) return 0;
    if (s.path === t || s.title === t) return 100;
    if (s.aliases.includes(t)) return 96;
    if (s.path.includes(t)) return 84;
    if (s.title.includes(t)) return 82;
    if (t.length >= 2 && s.title.includes(t)) return 80;
    let best = 0;
    for (const alias of s.aliases) {
      if (alias.includes(t) && t.length >= 2) best = Math.max(best, 72);
      if (t.includes(alias) && alias.length >= 2) best = Math.max(best, 68 + Math.min(alias.length, 8));
    }
    if (s.tag.includes(t) || (t.length >= 2 && t.includes(s.tag))) best = Math.max(best, 58);
    if (s.desc.includes(t)) best = Math.max(best, 34);
    for (const p of s.params) if (p.includes(t)) best = Math.max(best, 22);
    return best;
  }

  function search(query, limit = 8) {
    const qRaw = String(query ?? '').trim();
    const q = normalizeText(qRaw);
    const max = Math.max(1, Math.min(20, Number.isInteger(limit) ? limit : 8));
    if (!q) return { query: qRaw, total: 0, results: [], hint: '请输入想查询的内容，例如：金价、开服、日常、奇遇、科举。' };
    const tokens = tokenize(qRaw);
    const scored = [];
    for (const ep of endpoints) {
      const tokenScores = tokens.map((token) => scoreToken(ep, token));
      const matched = tokenScores.filter((n) => n > 0).length;
      if (!matched) continue;
      let score = tokenScores.reduce((a, b) => a + b, 0) / tokens.length * (0.55 + 0.45 * matched / tokens.length);
      const s = ep._search;
      if (s.title === q || s.aliases.includes(q) || s.path === q) score += 60;
      else if (s.title.includes(q) || s.path.includes(q) || s.aliases.some((a) => a.includes(q) && q.length >= 2)) score += 30;
      scored.push({ ep, score: Math.round(score * 100) / 100 });
    }
    scored.sort((a, b) => b.score - a.score || a.ep.level - b.ep.level || a.ep.path.localeCompare(b.ep.path));
    return {
      query: qRaw,
      total: scored.length,
      results: scored.slice(0, max).map(({ ep, score }) => ({ ...detail(ep), relevance: score })),
      ...(scored.length === 0 ? { hint: '没有找到对应接口。请换用更简短的关键词（如“金价”“开服”“日常”“奇遇”“科举”“副本掉落”）重试，或查看 README 的接口清单。' } : {}),
    };
  }

  function resolve(ref) {
    const raw = String(ref ?? '').trim();
    if (!raw) return { ok: false, code: 'ENDPOINT_REQUIRED', message: 'endpoint 必填：传接口路径（如 /trade/demon）或接口中文名（如 金价行情）。' };
    const lower = raw.toLowerCase();
    const direct = lower.startsWith('/') ? lower.replace(/\/+$/, '') || '/' : null;
    if (direct && byPath.has(direct)) return { ok: true, endpoint: byPath.get(direct) };
    if (/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)+$/i.test(raw)) {
      const candidate = byPath.get('/' + lower.replace(/\/+$/, ''));
      if (candidate) return { ok: true, endpoint: candidate };
    }
    const key = normalizeText(raw);
    const titleHits = byTitle.get(key) ?? [];
    if (titleHits.length === 1) return { ok: true, endpoint: titleHits[0] };
    if (titleHits.length > 1) return { ok: false, code: 'ENDPOINT_AMBIGUOUS', message: `“${raw}”对应多个接口，请改用具体路径。`, candidates: titleHits.map(brief) };
    const aliasHits = endpoints.filter((ep) => ep._search.aliases.includes(key));
    if (aliasHits.length === 1) return { ok: true, endpoint: aliasHits[0] };
    if (aliasHits.length > 1) return { ok: false, code: 'ENDPOINT_AMBIGUOUS', message: `“${raw}”对应多个接口，请改用具体路径。`, candidates: aliasHits.map(brief) };
    const suggestions = search(raw.replace(/^\//, ' ').replace(/[/_-]+/g, ' '), 5).results.map(({ path, title, tag }) => ({ path, title, tag }));
    return { ok: false, code: 'ENDPOINT_NOT_FOUND', message: `目录中没有接口“${raw}”。请从候选中选一个 path，或先调用 jx3_search。`, candidates: suggestions };
  }

  return {
    endpoints,
    count: endpoints.length,
    get(path) { return byPath.get(String(path).toLowerCase()) ?? null; },
    isDisabled,
    resolve,
    search,
    detail,
    brief,
  };
}

let cachedData;
export function loadCatalogData() {
  if (!cachedData) cachedData = JSON.parse(readFileSync(new URL('../data/endpoints.json', import.meta.url), 'utf8'));
  return cachedData;
}
