# dsh-codex-quota

在 DSH 对话页顶栏显示本机 Codex CLI 登录对应的 ChatGPT Plus / Pro 剩余额度：5 小时窗口和每周窗口各显示剩余百分比，点击徽标可打开详情、查看重置时间和手动刷新。

## 安装

要求 DSH `>= 0.3.0-rc.4`。纯 JavaScript，无构建步骤，无第三方运行时依赖。

```sh
dsh plugin --profile web add github:mullller/dsh-codex-quota
```

桌面端也可以在 **插件 → 添加插件** 中填入 GitHub 地址，或选择本地仓库目录安装。安装后打开任意会话，即可在顶栏右侧看到 `Codex 剩余 5h xx% · 每周 xx%` 徽标。

## 工作方式

- 宿主侧注册两个仅本机回环可访问的接口：
  - `GET /api/dsh-codex-quota/overview`：读取缓存，过期则查询
  - `POST /api/dsh-codex-quota/refresh`：忽略缓存重新查询
- 登录来源是 Codex CLI 自己的 `~/.codex/auth.json`（遵循 `CODEX_HOME`）。插件不会写入该文件，也不会刷新或轮换令牌。
- 查询 `https://chatgpt.com/backend-api/wham/usage`（只读），只把套餐名、窗口百分比、重置时间和更新时间返回给浏览器，不返回令牌、邮箱或账号 ID。
- 页面可见时每 60 秒自动刷新一次，点击刷新会立即查询。每次查询前都会核对本机登录信息，切换账号或更换令牌后不会沿用之前的缓存。
- 同一登录下遇到临时网络错误或限流时，保留上次成功的数据和原更新时间，并提示数据可能已过期。无法联系本机宿主时隐藏旧数据。

## 已知限制

- 只识别 ChatGPT 订阅型 Codex 登录（Plus / Pro），不适用于 API key 或中转站。
- access token 过期时徽标显示“Codex 登录已过期”，请先在终端运行 `codex login`（或运行一次 Codex 让其自动刷新令牌），再点刷新。
- 上游返回 403 时提示访问受限，请检查账号访问权限或稍后重试。
- 当前只支持本机回环访问 Web GUI；通过 Remote 配对从其他设备访问时不会展示额度数据。
- 是否可用取决于 ChatGPT 的用量接口格式；接口变更时插件会提示数据无法解析。

## 开发与测试

```sh
node --check index.js
node --check client.js
node --test test/parse.test.mjs
```

## 许可证

MIT
