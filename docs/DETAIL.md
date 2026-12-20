# JX3 data lookups (JX3API)

This DSH plugin lets a QQ bot (or any other DSH session) answer questions about the game JX3 by calling JX3API. It exposes three model-facing tools, keeps the 86-endpoint request catalog locally for Chinese keyword search, and stores the account's JX3API token in the DSH credential store.

Catalog source: `https://www.jx3api.com/openapi`, snapshot taken 2026-12-20. All 86 operations are read-only `GET`s: 20 are public and 66 expect the token in a request header named `token`. `/sound/converter` is disabled by default because it needs the caller's own Alibaba Cloud speech credentials.

## Tools

| Tool | Purpose |
| --- | --- |
| `jx3_search` | Local Chinese keyword search over the bundled catalog. Returns `path`, `title`, description, required fields, parameter types/bounds/enums and availability. It performs no network request. |
| `jx3_query` | Read-only GET query by endpoint path or unique Chinese title/alias. It validates parameters, obtains the token when needed, calls `baseUrl + path`, and returns a normalized JSON result. |
| `jx3_token` | `status` reports whether a token is configured and from where, without revealing it. `set` validates and writes the token to DSH credentials. `clear` removes the stored token; `JX3API_TOKEN` in the environment is left alone. |

Typical QQ flow: the user asks “How much is gold on 梦江南?”. The model calls `jx3_search({"query":"金价"})`, gets `/trade/demon`, then calls `jx3_query({"endpoint":"/trade/demon","params":{"server":"梦江南"}})`. The plugin reads the token from DSH credentials, sends it only in the request header, returns `detail` as `data`, and the model writes the reply. The plugin never sends QQ messages itself; dsh-im already runs incoming QQ messages through a normal DSH Agent session. Install and enable the bundle in the same profile that runs the bot. If a custom preset restricts tools, allow `jx3_search`, `jx3_query` and `jx3_token`.

The tool descriptions instruct the model to ask for a missing server or character name when there is no configured default, to summarize long results, not to invent empty data, and not to repeat tokens or tickets in replies.

## Configure the token

Resolution order:

1. The DSH credential record `jx3api/token`, whose payload has `kind: "grant"` and `payload.token`.
2. The `JX3API_TOKEN` environment variable of the DSH process.

A valid stored record wins over the environment. If a stored record exists but is malformed, the plugin reports `TOKEN_INVALID` rather than silently falling back to the environment. Public endpoints never read the token.

Recommended: in a trusted Web session, ask the assistant to call:

```json
{"action":"set","token":"<JX3API_TOKEN>"}
```

The same call can be made from a private QQ chat by the account owner. Avoid submitting tokens in group chats: a `set` call carries the token as a tool argument in session history. The tool result only reports status. Environment variable setup does not need a credential store, but requires restarting DSH to pick up a new value.

Token format: after trimming surrounding whitespace, 1–4096 visible ASCII characters with no internal whitespace or control characters. `status` returns `configured`, `source` (`credential` / `env` / `none`), `storageAvailable` and optional `invalid` messages. `clear` removes only the credential record; if a valid environment token remains, the result says so.

## Plugin configuration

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

| Key | Default | Notes |
| --- | --- | --- |
| `baseUrl` | `https://www.jx3api.com` | `http`/`https` URL with optional path prefix; no credentials, query or fragment. Change only for a self-hosted gateway or tests. |
| `timeoutMs` | `15000` | Integer 1000–90000. Covers the upstream request and body read. |
| `maxBytes` | `524288` | Integer 16384–2097152. Streamed response bodies over this limit are cancelled and reported as `RESPONSE_TOO_LARGE`. |
| `defaultServer` | empty | Filled into requests only for endpoints that declare a `server` parameter, when the caller omits it or sends an empty value. Maximum 64 characters. |
| `disabledEndpoints` | `['/sound/converter']` | Paths beginning with `/`; case-insensitive, trailing slashes ignored. Use `[]` to enable everything. |

Invalid configuration fails plugin startup with `CONFIG_INVALID`.

## Results and errors

Success: `{"ok":true,"endpoint":"/trade/demon","title":"金价行情","api_status":200,"http_status":200,"data":<detail>,"meta":{"time":...}}`. `data` is the upstream `detail` value unchanged. `meta` contains scalar top-level fields other than `status` and `detail` and is omitted when empty.

Failure: `{"ok":false,"endpoint":"...","error":{"code":"...","message":"...","details":{...},"hint":"..."}}`. Ambiguous or unknown endpoint errors also include a top-level `candidates` array. The tool catches all errors and returns this shape instead of throwing.

| Code | Meaning |
| --- | --- |
| `ENDPOINT_REQUIRED`, `ENDPOINT_NOT_FOUND`, `ENDPOINT_AMBIGUOUS`, `ENDPOINT_DISABLED` | Missing, unknown, non-unique or disabled endpoint reference |
| `INVALID_PARAMS_OBJECT`, `UNKNOWN_PARAM`, `MISSING_PARAM`, `INVALID_PARAM` | `params` is not an object, an undeclared key was sent, a required key is missing, or a type/range/enum failed. Sending `token` inside `params` is rejected. |
| `TOKEN_MISSING`, `TOKEN_INVALID` | Token endpoint called without a token, or the token shape/upstream rejected it |
| `CREDENTIAL_STORE_UNAVAILABLE`, `CREDENTIAL_STORE_ERROR` | No usable credential service, or credential read/write/read-back failed |
| `FETCH_UNAVAILABLE` | Runtime has no usable `fetch` |
| `UPSTREAM_REDIRECT` | Upstream returned 3xx; redirects are not followed so a token cannot be forwarded elsewhere |
| `UPSTREAM_INVALID_RESPONSE`, `RESPONSE_TOO_LARGE` | Non-JSON/empty response or missing `status`/`detail`; body exceeded `maxBytes` |
| `TIMEOUT`, `CANCELLED`, `NETWORK_ERROR` | Timeout, host cancellation, or transport failure |
| `INVALID_PARAMS` (400), `UNAUTHORIZED` (401 on public), `PERMISSION_DENIED` (403), `RATE_LIMITED` (429), `UPSTREAM_ERROR` (5xx), `API_ERROR` | Upstream or business status mapped to a stable code |
| `INVALID_TOKEN`, `INVALID_ACTION`, `INTERNAL_ERROR` | `jx3_token` argument errors, or an unexpected internal error with a bounded message |

The plugin only speaks to the upstream envelope `{status, detail}`. It sets `Accept: application/json`, a fixed user agent and, for token endpoints, the `token` header. It uses `redirect: "manual"`, does not retry, does not cache and does not log requests. Error messages are bounded and any occurrence of the request token or upstream token text is redacted.

## Catalog coverage

40 groups: Activity calendar (2) · Arena (3) · Faction auction (1) · Guild war records (1) · Gear stats (3) · Character cards (5) · Chitu (2) · Fun choices (3) · Adventures (5) · Imperial exam (1) · Fireworks (1) · Food and medicine (1) · Fraud lookup (1) · Home flowers (1) · Dungeon direction (1) · Mentorship (1) · Hundred-battle records (2) · News and announcements (2) · Dungeon drops (2) · Ranch (2) · Rankings (9) · Team recruitment (1) · Drop statistics (1) · Achievement distribution (1) · Character detail (1) · Faction sand table (1) · Quotes (4) · Schools and talents (5) · Server status (3) · Pet camping (1) · Haste and skill changes (2) · Speech synthesis, disabled (1) · Dilu auction (1) · Baidu Tieba (3) · Trade and prices (6) · Trial grounds (3) · Voice channels (1) · Weibo (1) · Wicked events (1).

Full endpoint paths, Chinese titles, token requirements and examples are in the Chinese detail document (`docs/DETAIL.zh.md`) and in `data/endpoints.json`. Use `jx3_search` for parameter details. If JX3API adds endpoints or changes parameters, regenerate the bundled catalog from a fresh OpenAPI document.

## Verification and boundaries

- 2026-12-20: 32 unit tests pass (catalog ranking/resolution, config and parameter validation, request construction, header-only token placement, success/error envelope mapping, redirect and size limits, timeout/cancel, redaction, credential lifecycle, all three tool handlers).
- 2026-12-20: live public queries against `https://www.jx3api.com` succeeded for `/active/calendar`, `/server/status/check` and `/server/search`. Token-protected endpoints require a real JX3API token for live end-to-end verification; their request and error handling are covered with mocks.
- Read-only GET only. No game writes, posting, account/password storage, caching, automatic retries or speech-key handling are included. `/sound/converter` remains disabled unless an administrator explicitly enables it and manages the third-party speech credentials separately.
