# 剑网3数据查询 · DSH 插件（JX3API）

把 [JX3API](https://www.jx3api.com/) 的剑网3数据查询能力接进 DSH，让 QQ 机器人和 Web 会话能直接回答“今天日常是什么”“梦江南金价多少”“唯满侠开服了吗”“查一下这个角色的装备”等问题。

> 本仓库不包含任何人的 API Key。JX3API 令牌由每位使用者在自己的 DSH 中配置；插件不调用 DSH 的模型接口，也不使用仓库作者的任何账号或额度。

- 3 个模型工具：`jx3_search`（本地中文检索）、`jx3_query`（只读查询）、`jx3_token`（令牌管理）。
- 内置 86 个只读 GET 接口目录：20 个公开接口 + 66 个令牌接口，参数规则来自官方 OpenAPI。
- 默认禁用 `/sound/converter`（语音合成需要自备阿里云语音密钥），其余 85 个接口可用。
- 令牌存入使用者本地的 DSH 凭据存储，支持 `JX3API_TOKEN` 环境变量回退；令牌只放请求头，不进 URL、不进工具结果。
- 不缓存、不自动重试、不跟随重定向、不发送 QQ 消息；QQ 机器人由 dsh-im 正常驱动模型调用这些工具后回复。

完整说明：[中文详情](docs/DETAIL.zh.md) · [English detail](docs/DETAIL.md)

## 隐私与令牌

- 源码、数据、文档和测试里都没有真实密钥、Cookie 或账号密码；测试里出现的 `jx3_*_TOKEN_*` 都是假值。
- 公开接口（活动日历、大区状态、服务器搜索、科举、新闻、语音频道、部分趣味接口等）无需令牌。
- 金价、角色详情、奇遇、副本掉落、名剑战绩等接口需要 **使用者自己的 JX3API 令牌**，请在 [JX3API](https://www.jx3api.com/) 按官方说明获取。使用者之间的令牌互不共享。
- 令牌只会在调用需要鉴权的接口时，放进发往所配置 `baseUrl`（默认 `https://www.jx3api.com`）的请求头 `token`；不会拼进 URL，不会出现在搜索结果里。
- 注意：调用 `jx3_token(action="set")` 保存令牌时，令牌会作为工具参数出现在那次会话的工具调用记录里。请在你信任的 Web 会话或 QQ 私聊里操作，避免在群聊里提交令牌。
- 插件不包含遥测或统计代码，不会把你的令牌、会话内容或查询结果发往 JX3API 以外的地址。

## 安装

在 DSH（开发与验证环境：0.3.0-rc.4）的插件管理中安装并启用。本包是 host-only 插件：无外部 npm 依赖、无构建步骤、无安装脚本；运行依赖 `@deepseek-ai/dsh-tools` 与 `@deepseek-ai/schemastery` 由 DSH 自带解析。

推荐使用插件管理界面（**插件管理 → 添加插件**），以下任一方式均可：

- 粘贴 GitHub 仓库地址：`https://github.com/aaa-hui/aaa-hui-jx3api-plugin`
- 或粘贴 Git 安装标识：`github:aaa-hui/aaa-hui-jx3api-plugin`
- 或下载本仓库后选择本机目录（目录中需包含 `package.json`）或压缩包。

习惯命令行的话，在带有 DSH CLI 的环境执行：

```bash
dsh plugin add github:aaa-hui/aaa-hui-jx3api-plugin
```

需要指定 profile 时按 DSH 的 CLI 约定使用 `dsh plugin --profile <profile> add github:aaa-hui/aaa-hui-jx3api-plugin`。安装完成后在插件管理中确认已启用。

安装后确认插件详情显示：

- 标题：剑网3数据查询（JX3API）
- 工具：`jx3_search`、`jx3_query`、`jx3_token`
- 默认配置：`baseUrl=https://www.jx3api.com`、`timeoutMs=15000`、`maxBytes=524288`、`defaultServer=''`、`disabledEndpoints=['/sound/converter']`

QQ 机器人使用同一个 DSH profile 时会话即可看到这三个工具；若机器人所在预设禁用了工具调用或工具白名单未包含它们，需要在对应设置中放行 `jx3_search`、`jx3_query`、`jx3_token`。

## 配置令牌

公开接口无需令牌；金价、角色详情、奇遇、副本掉落、名剑战绩等接口需要 JX3API 令牌。每个使用者只配置自己的令牌。

推荐在可信的 Web 会话里让助手调用：

```json
{"action":"set","token":"<你的 JX3API_TOKEN>"}
```

工具返回只包含 `configured: true` 与来源 `credential`，不回显令牌。查看状态用 `{"action":"status"}`，清除已保存令牌用 `{"action":"clear"}`。

也可以在启动 DSH 的环境里设置 `JX3API_TOKEN` 环境变量后重启 DSH；DSH 凭据与环境变量同时存在时，以 DSH 凭据为准。若已保存的凭据记录损坏，插件会报告 `TOKEN_INVALID`，不会静默回退到环境变量。详见[中文详情](docs/DETAIL.zh.md)的“配置 JX3API 令牌”。

## QQ 使用示例

| 用户说 | 模型实际查询 |
| --- | --- |
| 今天剑三日常是什么 | `jx3_query` → `/active/calendar` |
| 唯满侠开服了吗 | `jx3_query` → `/server/status/check`，`server=唯满侠` |
| 梦江南金价多少 | `jx3_query` → `/trade/demon`，`server=梦江南`（需令牌） |
| 查一下梦江南的角色【角色名】 | `jx3_query` → `/role/detail`，`name`、`server`（需令牌） |
| 梦江南最近有什么奇遇 | `jx3_query` → `/event/recent`，`server=梦江南`（需令牌） |
| 帮我算一下这件装备的属性 | `jx3_search` 找到 `/calcd/attribute` 或 `/calcd/detail`，再 `jx3_query`（需令牌） |

模型先 `jx3_search` 找到接口与参数说明，再 `jx3_query` 查询；缺区服或角色名且没有 `defaultServer` 时先问清那一项；结果为空就回答没查到，不编造数据。

## 插件配置项

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `baseUrl` | `https://www.jx3api.com` | JX3API 地址，可带路径前缀；仅自建网关/测试时修改 |
| `timeoutMs` | `15000` | 1000–90000 毫秒，上游请求与读体的超时上限 |
| `maxBytes` | `524288` | 16384–2097152 字节，响应体上限，超过报 `RESPONSE_TOO_LARGE` |
| `defaultServer` | `''` | 默认区服；只对声明了 `server` 参数的接口自动补入 |
| `disabledEndpoints` | `['/sound/converter']` | 禁用的接口路径；传 `[]` 全部启用 |

`cordis.patch.yml` 中已写全默认值。修改配置后用 DSH 的插件重载或重启使配置生效。

## 目录结构

```text
aaa-hui-jx3api-plugin/
├─ index.js                 # DSH 入口：Config、apply、注册工具、清理
├─ cordis.patch.yml         # bundle patch：插入 id=jx3api 的插件与默认配置
├─ package.json             # dsh.bundle.patch、exports、files、仓库元信息
├─ src/
│  ├─ catalog.js            # 目录加载、中文分词打分、路径/标题/别名解析、禁用判断
│  ├─ query.js              # 配置与参数校验、请求构造、超时/取消/大小限制、错误映射与脱敏
│  ├─ tokens.js             # DSH credentials 读写与环境变量回退
│  └─ tools.js              # 三个工具的纯定义（可脱离 DSH 单测）
├─ data/endpoints.json      # 从官方 OpenAPI 生成并人工校对的接口目录
├─ locale/{zh,en}.json      # 插件市场标题、简介、详情入口
├─ docs/                    # 中文/英文详情页
├─ icon.svg                 # 36×36 原创图标：青蓝环形箭头 + 金色剑
└─ test/                    # node:test 单测（不参与运行时）
```

## 开发与测试

要求 Node.js 22+（使用内置 `fetch`、`node:test`、ESM）。在仓库目录执行：

```powershell
node --test test/catalog.test.mjs test/query.test.mjs test/tokens.test.mjs test/tools.test.mjs
```

或 `npm test`。测试不访问外网，全部使用本地样本与 mock fetch：

- `test/catalog.test.mjs`：86 个接口元数据、中文检索排序、路径/标题/别名解析、歧义、禁用状态。
- `test/query.test.mjs`：配置边界、参数类型/范围/枚举、请求构造、令牌只在请求头、成功/错误信封、脱敏、重定向、响应大小、超时、取消。
- `test/tokens.test.mjs`：凭据保存/回读/清除、环境变量回退、损坏记录优先、存储失败脱敏、动态获取 credentials 服务。
- `test/tools.test.mjs`：三个工具的参数定义与处理函数、错误转换为 `ok:false`、搜索结果与令牌不回显。

## 更新接口目录

目录来自 `https://www.jx3api.com/openapi`。上游增删接口或修改参数时，按最新官方 OpenAPI 重新生成并人工校对 `data/endpoints.json`，同时核对 `src/catalog.js` 的 `ALIASES`（中文短关键词映射）与 `test/catalog.test.mjs` 的数量/排序断言。运行时不会联网更新目录。

## 已知边界

- 只读查询：插件没有写操作，也不保存游戏账号或密码。
- 不缓存、不自动重试；429/5xx/超时会把错误交给模型提示稍后重试。
- 响应信封固定为 `{status, detail}`；上游改信封会得到 `UPSTREAM_INVALID_RESPONSE`。
- 令牌为 1–4096 个可见 ASCII 字符，不含内部空白；若上游更换令牌格式需同步调整 `validTokenShape`。
- `/sound/converter` 需要阿里云语音服务密钥，默认禁用；启用与密钥管理由使用者/管理员自行负责。
- 无真实令牌时，令牌保护接口的线上行为只由单测与 mock 覆盖；公开接口已用官方地址实测。

## License

MIT。见 [LICENSE](LICENSE)。
