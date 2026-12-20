# 剑网3数据查询（JX3API）

让 QQ 机器人和 DSH 里的其他会话直接查询剑网3游戏数据。插件把 JX3API 的请求能力封装成 3 个模型可调用的只读工具，并附带一份本地检索目录，模型不需要记住接口路径或参数拼写。

- 接口目录来源：`https://www.jx3api.com/openapi`（2026-12-20 抓取的 OpenAPI 快照）。
- 目录共 **86 个只读 GET 接口**：20 个公开接口、66 个需要 `token` 请求头的接口。
- 默认禁用 `/sound/converter`（语音合成，需要调用方自备阿里云语音密钥），其余 85 个可用。

## 1. 给 QQ 机器人的三个工具

| 工具 | 用途 | 何时调用 |
| --- | --- | --- |
| `jx3_search` | 在本地中文目录里检索接口，返回接口路径、说明、必填项、参数范围与可用状态 | 用户问游戏数据时先搜索，例如“今天日常”“金价”“查奇遇”“科举答案” |
| `jx3_query` | 按接口路径或唯一中文接口名发起只读 GET 查询，返回规范化 JSON | 在 `jx3_search` 之后调用，也可直接调用已知接口 |
| `jx3_token` | 查看令牌状态、保存令牌到 DSH 凭据存储、清除已保存令牌 | 账号本人配置或更换 JX3API 令牌时 |

工具说明里已经写了调用顺序、缺参数处理、错误恢复和回复风格。QQ 机器人收到“梦江南金价多少”时，正常的工具链是：

1. 模型调用 `jx3_search({"query":"金价"})`，得到 `/trade/demon` 与参数 `server`、`limit`。
2. 模型调用 `jx3_query({"endpoint":"/trade/demon","params":{"server":"梦江南"}})`。
3. 插件从 DSH 凭据读取令牌，以 `token` 请求头调用 JX3API，把 `detail` 作为 `data` 返回。
4. 模型用自己的口吻把报价汇总给用户。

插件不直接发送 QQ 消息。DSH 里 QQ 机器人（dsh-im）收到的消息会进入普通 Agent 会话，模型拿到工具结果后会正常回复，因此只要插件装在运行 QQ 机器人的同一个 DSH profile 并启用即可。若自定义预设/工具白名单限制了工具，需要放行 `jx3_search`、`jx3_query`、`jx3_token`。

## 2. QQ 对话示例

| 用户说 | 首选接口 | 是否需要令牌 |
| --- | --- | --- |
| “今天剑三日常是什么？” | `/active/calendar` | 否 |
| “唯满侠开服了吗？” | `/server/status/check`，参数 `server=唯满侠` | 否 |
| “梦江南金价多少？” | `/trade/demon`，参数 `server=梦江南` | 是 |
| “查一下梦江南的角色【角色名】” | `/role/detail`，参数 `name`、`server` | 是 |
| “梦江南最近有什么奇遇？” | `/event/recent`，参数 `server=梦江南` | 是 |
| “今年科举会试答案” | `/exam/search`，参数 `subject` 等 | 否 |
| “今天赤兔在哪？” | `/chitu/records` | 是 |
| “帮我算一下这件装备的属性” | `/calcd/attribute` 或 `/calcd/detail` | 是 |

说明：

- 用户没说是哪个区服、哪个角色时，模型会按工具说明先问清缺少的关键条件；如果插件配置了 `defaultServer`，声明了 `server` 参数的接口会自动补上默认区服。
- 模型应先 `jx3_search` 再 `jx3_query`，但短关键词如“金价”“开服”“日常”“奇遇”“科举”也可直接作为 `endpoint` 传入 `jx3_query`。
- 返回空列表时模型应回答“没查到”，不会编造价格或角色数据。
- 令牌、`ticket` 等敏感串不应由机器人复述到群里。配置令牌的说明见下一节。

## 3. 配置 JX3API 令牌

66 个令牌接口需要 JX3API 的令牌。插件按以下优先级取令牌：

1. DSH 凭据存储中的记录 `jx3api/token`（推荐）。
2. DSH 进程环境变量 `JX3API_TOKEN`。

两者同时存在时以 DSH 凭据为准；已保存的凭据存在但格式无效时，插件直接报告 `TOKEN_INVALID`，不会悄悄退回环境变量。公开接口不需要令牌，也不会读取令牌。

### 方式 A：保存到 DSH 凭据存储

在可信的 Web 会话里让助手调用：

```text
用 jx3_token 保存我的 JX3API 令牌：<你的 JX3API_TOKEN>
```

等价工具调用：

```json
{"action":"set","token":"<你的 JX3API_TOKEN>"}
```

也可以由账号本人在 QQ 私聊里发给机器人；不建议在群聊里发送令牌。保存成功后工具只返回 `configured: true` 和来源，不会在结果里回显令牌。

- 查看状态：`jx3_token({"action":"status"})`，返回 `configured`、`source`（`credential` / `env` / `none`）、`storageAvailable`，以及无效来源提示。
- 清除已保存令牌：`jx3_token({"action":"clear"})`。环境变量不受影响；若环境变量仍有效，状态会显示来源为 `env` 并提示它仍然生效。
- 令牌格式要求：去掉首尾空白后为 1–4096 个可见 ASCII 字符，中间不能有空格、换行或控制字符。

### 方式 B：环境变量

在启动 DSH 的环境里设置 `JX3API_TOKEN=<你的 JX3API_TOKEN>` 后重启 DSH。这种方式不需要凭据存储服务，但更换令牌需要重启进程。

> 令牌只在 `jx3_query` 调用令牌接口时放进请求头 `token`，不会出现在 URL、工具搜索结果或 `jx3_token` 的返回内容里。模型调用 `jx3_token(action="set")` 时，令牌会作为工具参数出现在会话记录里，因此请使用可信会话，并避免在群聊中提交。

## 4. 插件配置

配置文件在 profile 的 `cordis.patch.yml` 中，默认值如下：

```yaml
- insert:
    - id: jx3api
      name: '@local/dsh-plugin-jx3api'
      config:
        baseUrl: https://www.jx3api.com
        timeoutMs: 15000
        maxBytes: 524288
        defaultServer: ''
        disabledEndpoints:
          - /sound/converter
```

| 字段 | 默认值 | 约束与说明 |
| --- | --- | --- |
| `baseUrl` | `https://www.jx3api.com` | `http/https` 地址，可带路径前缀；不得含用户名密码、查询串或片段。仅自建网关或测试时修改 |
| `timeoutMs` | `15000` | 1000–90000 的整数；单次上游请求超时 |
| `maxBytes` | `524288` | 16384–2097152 的整数；单次响应体上限，超过即中止并报 `RESPONSE_TOO_LARGE` |
| `defaultServer` | 空 | 默认区服名，最长 64 字符；仅当接口声明了 `server` 参数且调用方未传时自动补入 |
| `disabledEndpoints` | `['/sound/converter']` | 以 `/` 开头的接口路径列表；匹配不区分大小写并忽略末尾斜杠；传 `[]` 可全部启用 |

修改配置后按 DSH 的插件重载方式生效；重新安装 bundle 或重启 DSH 也可以。插件在启动时校验配置，不合法会抛出 `CONFIG_INVALID`，不会带着半截配置注册工具。

## 5. 返回格式

成功：

```json
{
  "ok": true,
  "endpoint": "/active/calendar",
  "title": "活动日历",
  "api_status": 200,
  "http_status": 200,
  "data": {"date": "2026-12-20", "week": "日"},
  "meta": {"time": 1797216770}
}
```

- `data` 是 JX3API 响应里的 `detail` 原值，不裁剪字段。
- `meta` 收集除 `status`、`detail` 之外的标量顶层字段（如 `time`、`msg`），没有则为空并省略。
- 插件只接受包含 `status` 与 `detail` 两个字段的 JSON 对象作为上游信封；缺少字段、非 JSON、空响应都报 `UPSTREAM_INVALID_RESPONSE`。

失败（工具不会把异常抛给模型，而是返回 `ok:false`）：

```json
{
  "ok": false,
  "endpoint": "/trade/demon",
  "error": {
    "code": "RATE_LIMITED",
    "message": "请稍后",
    "details": {"endpoint": "/trade/demon", "http_status": 429, "api_status": 429},
    "hint": "请求过于频繁，请稍后重试。"
  }
}
```

### 错误码

| 错误码 | 触发条件 |
| --- | --- |
| `ENDPOINT_REQUIRED` | `endpoint` 为空 |
| `ENDPOINT_NOT_FOUND` / `ENDPOINT_AMBIGUOUS` | 目录无此接口 / 中文名对应多个接口；结果带 `candidates` |
| `ENDPOINT_DISABLED` | 接口在 `disabledEndpoints` 中，默认即 `/sound/converter` |
| `INVALID_PARAMS_OBJECT` | `params` 不是键值对对象 |
| `UNKNOWN_PARAM` | 传了接口未声明的参数（`details.param` 指出参数名） |
| `MISSING_PARAM` / `INVALID_PARAM` | 缺必填项 / 类型、范围或枚举不符合 OpenAPI |
| `INVALID_PARAM`（`param=token`） | 试图把 `token` 当普通参数传入；令牌只走凭据 |
| `TOKEN_MISSING` / `TOKEN_INVALID` | 令牌接口未配置令牌 / 令牌格式无效或上游判定无效 |
| `CREDENTIAL_STORE_UNAVAILABLE` / `CREDENTIAL_STORE_ERROR` | 没有可写凭据服务 / 凭据读写或回读失败 |
| `FETCH_UNAVAILABLE` | 运行环境没有可用的 `fetch` |
| `UPSTREAM_REDIRECT` | 上游返回 3xx；插件不跟随重定向，避免令牌被转发到其他地址 |
| `UPSTREAM_INVALID_RESPONSE` | 非 JSON、空响应或缺少 `status`/`detail` |
| `RESPONSE_TOO_LARGE` | 响应体超过 `maxBytes` |
| `TIMEOUT` / `CANCELLED` | 超过 `timeoutMs` / 宿主取消了工具调用 |
| `NETWORK_ERROR` | 连接失败、DNS 失败等网络异常（消息截断并脱敏） |
| `INVALID_PARAMS`（HTTP/业务 400） | 上游认为参数不对；按 `hint` 修正参数 |
| `UNAUTHORIZED` | 公开接口返回 401 |
| `PERMISSION_DENIED` | HTTP/业务 403；提示检查令牌等级（`hint` 带接口所需等级） |
| `RATE_LIMITED` / `UPSTREAM_ERROR` / `API_ERROR` | 429 / 5xx / 其他非成功状态 |
| `INVALID_TOKEN` / `INVALID_ACTION` | `jx3_token` 的令牌不合法或动作不是 `status`/`set`/`clear` |
| `INTERNAL_ERROR` | 未预期异常；只返回截断后的简短消息，不含堆栈 |

## 6. 接口目录（86 个）

`★` 表示需要令牌。括号内是 `jx3_query` 的 `endpoint` 路径。所有接口均为只读 GET，参数详情用 `jx3_search` 查询。

| 分组 | 接口 |
| --- | --- |
| 活动日历 | 活动日历 `/active/calendar` · 地图活动 `/active/celebs` |
| 名剑相关 | 名剑排行★ `/arena/awesome` · 名剑战绩★ `/arena/recent` · 名剑统计★ `/arena/schools` |
| 阵营竞拍 | 阵营拍卖★ `/auction/records` |
| 帮战记录 | 帮战记录 `/battle/records` |
| 角色属性 | 装备属性★ `/calcd/attribute` · 装备详情★ `/calcd/detail` · 装备历史★ `/calcd/records` |
| 角色名片 | 名片详情★ `/card/detail` · 随机名片★ `/card/random` · 名片记录★ `/card/record` · 名片历史★ `/card/records` · 推栏名片★ `/tuilan/card/detail` |
| 赤兔查询 | 今日赤兔★ `/chitu/records` · 本周赤兔★ `/chitu/week/records` |
| 趣味选择 | 答案之书 `/choice/answer` · 喝什么 `/choice/drink` · 吃什么 `/choice/food` |
| 角色奇遇 | 奇遇汇总★ `/event/collect` · 近期奇遇★ `/event/recent` · 奇遇记录★ `/event/records` · 奇遇统计★ `/event/statistics` · 奇遇攻略★ `/event/strategy` |
| 科举搜索 | 科举答案 `/exam/search` |
| 烟花事件 | 烟花记录★ `/firework/records` |
| 小吃小药 | 小吃小药 `/food/list` |
| 骗子查询 | 骗子查询★ `/fraud/detail` |
| 家园相关 | 家园鲜花 `/home/flower` |
| 秘境方位 | 秘境方位★ `/mech/decrypt` |
| 师徒相关 | 师徒列表★ `/mentor/search` |
| 百战记录 | 百战首领★ `/monster/forward` · 角色百战★ `/monster/records` |
| 新闻公告 | 维护公告 `/news/announce` · 新闻资讯 `/news/records` |
| 秘境掉落 | 副本掉落★ `/raid/rewards` · 模拟黑本★ `/raid/simulate` |
| 马场查询 | 马场预告★ `/ranch/chat` · 马场事件★ `/ranch/records` |
| 排行榜单 | 绝境战场★ `/rank/battle` · 据点贡献★ `/rank/castle` · 武林争霸★ `/rank/contest` · 帮会排行★ `/rank/guild` · 江湖排行★ `/rank/jianghu` · 跨服名剑★ `/rank/ladder` · 个人排行★ `/rank/records` · 试炼之地★ `/rank/trials` · 决斗挑战★ `/rank/wanted` |
| 团队招募 | 团队招募★ `/recruit/search` |
| 掉落统计 | 掉落统计★ `/reward/statistics` |
| 资历分布 | 资历分布★ `/role/achievement` |
| 角色信息 | 角色详情★ `/role/detail` |
| 阵营沙盘 | 沙盘据点★ `/sand/records` |
| 骚话语录 | 舔狗日志 `/saohua/content` · 分类语录★ `/saohua/context` · 随机骚话 `/saohua/random` · 渣男语录 `/saohua/zhanan` |
| 心法配装 | 阵法列表★ `/school/matrix` · 配装搜索★ `/school/search` · 资历榜单★ `/school/seniority` · 技能列表★ `/school/skills` · 奇穴列表★ `/school/talent` |
| 大区状态 | 服务器搜索 `/server/search` · 大区状态 `/server/status/check` · 版本号 `/server/version/check` |
| 蹲宠查询 | 蹲宠查询★ `/share/stay` |
| 急速计算 | 急速计算★ `/skill/calculate` · 技改记录 `/skill/rework` |
| 语音合成 | 语音合成（默认禁用） `/sound/converter` |
| 的卢拍卖 | 的卢拍卖★ `/steed/records` |
| 百度贴吧 | 外观记录★ `/tieba/item/records` · 贴吧物价★ `/tieba/item/sales` · 随机帖子★ `/tieba/random` |
| 物价交易 | 金价行情★ `/trade/demon` · 外观价格★ `/trade/item/records` · 外观搜索★ `/trade/item/search` · 配方成本★ `/trade/manufacture` · 物品价格★ `/trade/records` · 编号搜索★ `/trade/wanbaolou` |
| 试炼之地 | 秒伤计算★ `/trial/bosses` · 赛季列表★ `/trial/seasons` · 试炼翻牌★ `/trial/simulate` |
| 语音频道 | 统战语音 `/voice/channels` |
| 新浪微博 | 微博动态★ `/weibo/records` |
| 诛恶事件 | 诛恶事件★ `/wicked/records` |

## 7. 实现与边界

- **只读**：插件只发 GET，不提供任何写操作、发帖、发消息或修改游戏数据的能力。
- **目录快照**：目录随插件打包，不依赖运行时访问官网；JX3API 新增或改参数后，需要用新的 OpenAPI 重新生成 `data/endpoints.json`。
- **参数按快照校验**：未知参数会被拒绝；必填项、枚举、数值范围均来自快照。若上游临时放宽/新增参数，可能需要更新快照。
- **不跟随重定向**：收到 3xx 直接报错，避免带着令牌被转发。
- **不自动重试**：429、5xx、超时都把错误交回模型，由模型提示稍后再试，避免放大上游压力。
- **不缓存**：每次 `jx3_query` 都实时请求上游，同一问题重复问会重复消耗接口额度。
- **不内置账号密码登录**：JX3API 只使用令牌，不代管任何游戏账号。
- **语音合成默认禁用**：`/sound/converter` 需要阿里云语音服务的 access/appkey/secret，不应通过普通查询参数让模型反复携带；如确有需要，由管理员从 `disabledEndpoints` 移除并自行管理这些密钥。
- **快照标题照录**：如 `/tieba/item/records` 的上游标题为“外观记录”，检索仍以路径和描述为准。

## 8. 验证记录

- 2026-12-20：插件单测 32 项全部通过，覆盖目录检索/排序/解析、配置校验、参数校验、请求构造、令牌只放请求头、响应信封、HTTP/业务错误映射、重定向拦截、响应大小上限、超时与取消、脱敏、凭据保存与清除、三个工具的处理函数。
- 2026-12-20：对官方 `https://www.jx3api.com` 实测了公开接口 `/active/calendar`、`/server/status/check`、`/server/search`，均返回 `status: 200` 的预期信封；本地冒烟验证了“开服”“金价”等中文检索与缺令牌时的 `TOKEN_MISSING` 错误。
- 令牌保护的接口在有真实 JX3API 令牌时才能做端到端实测；没有令牌时由单测覆盖请求头、错误映射和脱敏逻辑。
