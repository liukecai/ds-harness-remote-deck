# Deck · 原创 Web 远程控制台

`@dsh-remote/deck` 是本仓库新增的一套**自带界面的浏览器控制端**：不打开 Harness 原生 Web UI，也不复用它的页面，而是从零实现的 React 控制台，直接以「Remote Client」身份走既有 v1 线协议（Control WebSocket → Noise IK → Relay/WebRTC），控制同账号下的 Harness Host。

> 上游仓库把「Remote Web 会话 UI」划在独立仓库，不在本仓库范围内。Deck 只存在于当前 fork 的 `apps/web`，作为对原有协议与 Client 栈的**浏览器端消费示例**，不修改 `packages/**` 与 `apps/server` 的任何线上契约。

## 形态

| 区域 | 桌面 | 手机 |
| --- | --- | --- |
| 导航 | 左侧 76px 图标栏 + 会话目录 | 底部 4 键导航 + 会话面板（保留底部导航） |
| 对话 | 居中可读列 + 连接脉冲条 + 输入区 | 单列 + 输入区固定底部 + 安全区适配 |
| 诊断 | 右侧可开合抽屉 | 浮层 |
| 主题 | 深色 / 浅色（跟随系统，可切换） | 同左 |

原创控制点：

- **主机雷达**：在线/离线、平台、版本、最近在线与待处理提示，一键接入。
- **连接脉冲条**：链路模式（LAN/P2P/TURN/Relay）、RPC 计数、加密算法、生成状态、会话/工作区计数，滚动不占位。
- **会话目录**：工作区分组、置顶、搜索、就地新建会话、运行/空闲状态。
- **对话控制**：流式增量、推理折叠、工具活动卡片、**单次允许/拒绝**审批、结构化问答、模型与推理强度切换、停止回合。
- **会话输入附件**：选择、拖拽或粘贴文件；图片（PNG/JPEG/WebP/GIF）在输入栏以缩略图预览并可点开大图，普通文件以文件名/大小标签上传；图片内联进 `session/prompt`，文件经官方 `fileUploads/upload` 暂存后只提交 opaque receipt。历史消息中的图片与文件同样恢复为缩略图/文件标签。
- **命令面板**：`⌘/Ctrl + K`，跳会话、新建会话、重新同步、诊断、主题、断开。
- **诊断抽屉**：链路链路链、能力清单、主机/设备指纹、字节计数、在线探测。
- **只读工作区文件**：`workspaceFiles/list|read` 允许清单内的目录浏览与文本预览。
- **可安装 PWA**：HTTPS 下可安装到手机主屏幕，以 `standalone` 独立窗口运行；Service Worker 预缓存版本化的应用外壳，支持离线启动、更新提示与一键刷新。缓存边界严格限定为静态外壳，`/api`、`/ws`、健康探针与所有非 GET 请求不经过缓存。
- **移动端**：底部导航、抽屉、安全区、44px 触达、无横向滚动。

## 架构

```text
apps/web
├─ server.mjs              # 同源边缘服务：静态 SPA + /api、/ws 反向代理（Node 内置模块）
├─ public/manifest.webmanifest # PWA 清单（standalone、图标、主题色）
├─ public/icons/*          # 192/512 普通与 maskable 图标、iOS 180px 图标
├─ pwa/service-worker.js   # Service Worker 模板：版本化外壳预缓存，API/WS 不缓存
├─ scripts/build-sw.mjs    # 构建后按产物哈希生成 dist/sw.js
├─ src/lib/pwa.ts          # 安装提示、Service Worker 更新、离线状态
├─ src/lib/api.ts          # 登录 / 设备注册 / Host 列表与详情 / token 刷新
├─ src/lib/identity.ts     # 浏览器设备身份（X25519）与本地凭据
├─ src/lib/secure-transport.ts # Noise IK + 分片/重组/乱序缓冲（移植自 Android/iOS 实现）
├─ src/lib/connection.ts   # AdaptiveTransport → SecureTransport → RemoteClientCore → HarnessAlphaClient
├─ src/lib/chat-reducer.ts # 原生事件 → 控制台消息模型（正文/推理/工具/审批/问答）
├─ src/lib/engine.ts       # 可订阅状态机：登录、主机、目录、会话、发送、审批、诊断
├─ src/views/*             # 登录、主机雷达、会话目录、对话、诊断、设置、命令面板、文件
└─ demo/host.mjs           # 演示用「模拟 Host」：真实协议 + 假数据，便于本地/公网验收
```

没有新增协议、没有绕过 E2E 加密：

- 登录后浏览器以 `role=client, platform=browser` 注册独立设备身份，私钥只存在本机 `localStorage`。
- 每个连接都执行 `Noise_IK_25519_ChaChaPoly_SHA256`，Host 静态公钥来自受 membership 保护的设备详情接口，绝不接受未钉住的身份。
- 业务只走 `harness.remote.call` / `harness.remote.stream.*` 与事件流，审批只允许 `allowed-once` / `rejected`。

## 本地运行

前置：Node ≥ 22、pnpm 9+。先准备一个自部署 Remote Server（见 `apps/server/README.zh.md`）。

```bash
# 1) 构建共享包（首次或改包后）
pnpm --filter './packages/**' -r build

# 2) 构建并启动自部署 Server（示例端口 8080）
pnpm --filter @dsh-remote/server build
DSH_SERVER_ACCOUNT=you@example.com \
DSH_SERVER_PASSWORD='至少12位密码' \
DSH_SERVER_PUBLIC_URL=http://127.0.0.1:8080 \
node apps/server/dist/main.js

# 3) 构建控制台并启动同源边缘服务（示例端口 8787）
pnpm --filter @dsh-remote/deck build
DECK_UPSTREAM_URL=http://127.0.0.1:8080 \
PORT=8787 HOST=0.0.0.0 \
node apps/web/server.mjs
```

打开 <http://127.0.0.1:8787>，用 Server 的账号密码登录。手机与电脑在同一局域网时可直接访问 `http://<电脑局域网 IP>:8787`（WebCrypto 非必需，HTTP 局域网可用）。

`server.mjs` 关键行为：

- 静态资源带 `Content-Length`，避免部分隧道对大文件分块传输的兼容问题；
- 把浏览器 `Origin` 重写为上游 Server origin，去掉 `sec-fetch-*`，使 Server 的 origin 校验与单源部署同时成立；
- `/ws/*` 原生 TCP 升级转发，Control WebSocket、Relay attach 与心跳原样透传；
- 不缓存、不落盘、不记录凭据；`/deck/health` 仅返回 `{status, upstream}`。

## 安装到手机桌面（PWA）

Deck 自带 Web App Manifest 与 Service Worker，构建后会生成版本化的 `dist/sw.js`。安装能力依赖**安全上下文**：`https://` 或 `http://localhost`。手机通过 `http://<局域网 IP>:8787` 访问时仍可在线使用全部功能，但浏览器不会注册 Service Worker，也不会显示安装入口。

### Android / Chrome / Edge

- 用 Chrome 打开 HTTPS 地址，地址栏出现安装图标，或在菜单选择「安装应用 / 添加到主屏幕」；
- 也可以在 Deck 的「设置 → 应用 → 安装到手机桌面」点击安装（浏览器触发 `beforeinstallprompt` 时）；
- 安装后从主屏幕启动，使用独立窗口与安全区适配。

### iOS / iPadOS

- 必须用 **Safari** 打开（iOS 上 Chrome/Edge 不能添加主屏幕应用）；
- 分享 → 添加到主屏幕；
- iOS 使用 `apple-touch-icon` 与不透明 `black` 状态栏，顶部栏、侧栏与会话目录在手机/平板宽度改为实心背景并移除毛玻璃；`viewport-fit=cover` 与 `env(safe-area-inset-*)` 已适配刘海、Dynamic Island 与 Home Indicator，侧边栏在手机/横屏/平板上都保留关闭与底部“返回对话”入口。

### 离线与更新

- Service Worker 预缓存当前构建的 `index.html`、哈希后的 JS/CSS、图标与 manifest；导航请求网络优先，3.5 秒超时或离线时回退到预缓存外壳。
- `/api`、`/ws`、健康探针（`/health`、`/healthz`、`/ready`）与所有非 GET 请求**完全绕过** Service Worker；凭据、Prompt、工具输出、终端输入不会进入 Cache Storage。
- 新构建会生成新的缓存版本。新 Service Worker 安装完成后，页面顶部出现「控制台有新版本」提示，点击「立即刷新」才切换；也可在设置中手动检查更新。
- 断网时只能打开静态外壳，无法建立 Noise/WebRTC 通道；恢复网络后需重新连接主机（不会重放 mutation）。
- `sw.js` 与 `manifest.webmanifest` 由 `server.mjs` 以 `Cache-Control: no-cache` 提供；带哈希的静态资源仍为长期缓存。

### 部署注意

- 路径前缀部署（`DECK_BASE=/deck/`）无需额外配置：manifest 的 `start_url`/`scope` 与 Service Worker 注册都使用相对 base，`/deck/sw.js` 的默认 scope 正好是 `/deck/`。
- 若反向代理自定义 CSP，需要允许 `worker-src 'self'` 与 `manifest-src 'self'`；`apps/web/deploy/caddy-deck.snippet` 已包含这两项。
- 图标源文件为 `public/icon.svg`，可用 `pnpm --filter @dsh-remote/deck pwa:icons`（需要 Python 3）重新生成 PNG；生成脚本只依赖标准库。

> 不提供 Web Push/后台通知：Deck 的 Host 事件依赖已建立的 E2EE 控制连接，离线推送不在当前协议范围内。

## 演示 Host（不需要真实 Harness）

`demo/host.mjs` 会以一个真实的 Host 身份注册到自部署 Server，保持在线并完成真实 Noise 握手，然后用**固定假数据**响应会话/目录/提示/审批，用于 UI 与协议验收：

```bash
DSH_SERVER_ACCOUNT=... DSH_SERVER_PASSWORD=... \
DECK_SERVER_URL=http://127.0.0.1:8080 \
node apps/web/demo/host.mjs
```

它明确只做演示：不会读写本机文件、不会调用模型、不会接触真实 Harness。生产使用请连接真实的 `ds-harness-remote` Host。

## 测试

```bash
pnpm --filter @dsh-remote/deck check   # tsc
pnpm --filter @dsh-remote/deck test    # Vitest：Noise IK 握手、能力探测、RPC、快照/流式、审批
pnpm --filter @dsh-remote/deck build   # Vite 生产构建 + 生成版本化 dist/sw.js
```

集成测试（`tests/client-stack.test.ts`）内置一个 in-process Host 对端：真实的 Noise responder、`SecureMessageCodec` 帧、`RemoteMessage` RPC/事件，验证浏览器端 `SecureTransport` 与 `RemoteClientCore`/`HarnessAlphaClient` 的组合，并断言固定身份不匹配时 fail-closed。

## 共享同源路径部署（`https://<server>/deck/`）

如果已有 Caddy/Nginx 在给 Remote Server 做同源反代（Server 的 `DSH_SERVER_PUBLIC_URL` 就是这个 HTTPS origin），最省事的方式是把 Deck 作为**路径前缀静态站点**挂上去：无需新端口、新进程、新证书，`/api` 与 `/ws` 直接复用现有反代。

```bash
# 1) 以 /deck/ 为 base 构建
DECK_BASE=/deck/ pnpm --filter @dsh-remote/deck build

# 2) 把 dist 放到反向代理可见的目录（示例：Caddy 容器的 /config/deck）
tar -C apps/web/dist -czf - . | ssh root@server 'tar -xzf - -C /srv/deck'

# 3) Caddy 站点内加片段（完整示例见 apps/web/deploy/caddy-deck.snippet）
#    dsh.example.com {
#        redir /deck /deck/ 308
#        handle_path /deck/* {
#            root * /srv/deck
#            try_files {path} /index.html
#            file_server
#        }
#        reverse_proxy dsh-remote-server:8080
#    }

# 4) 校验并热加载
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```

仓库还提供可复现脚本：

```bash
apps/web/deploy/deploy-static.sh root@server /srv/deck /deck/
```

要点：

- `DECK_BASE` 只影响静态资源前缀；登录、`/api/v1/*`、`/ws/v1/connect` 仍是站点根相对路径，因此与 Server 天然同源，Origin 校验无需任何改动。
- SPA 无需服务端路由，`try_files {path} /index.html` 兜底即可。
- 更新只替换 `assets/` 与 `index.html` 并保持文件名哈希，无需重启任何进程；回滚恢复上一版目录与 Caddyfile 备份即可。
- 若反向代理把 `Origin` 改写成别的值（某些隧道），Server 会返回 403；同源路径部署不会触发这一步。

## 浏览器设备身份的有效期与信任边界

**私钥本身没有过期时间。** 首次登录时在浏览器内生成一枚 X25519 身份密钥，之后：

| 材料 | 位置 | 生命周期 |
| --- | --- | --- |
| X25519 私钥 + 公钥 | `localStorage: deck.device.v1`（明文 base64url） | 一直有效，直到「清除设备身份」、清空浏览器存储，或该设备被 Server 撤销 |
| 设备 access token | 同上 | 1 小时，自动刷新 |
| 设备 refresh token | 同上 | 30 天，每次刷新轮换；过期后用账号重新登录会以**同一 deviceId + 公钥**重新注册，身份不轮换 |
| Web 登录会话 token | `sessionStorage: deck.session.v1` | 8 小时 |

- Server 禁止用不同 `identityKey` 替换同一 `deviceId`；因此浏览器身份是稳定的，撤销后才会换新身份。
- 注册请求只携带**公钥**；私钥只在本地参与 Noise IK 握手，从不上行（`tests/api.test.ts` 有回归断言）。
- 私钥单独泄露不足以冒充：还需要该设备的 token（同样在 localStorage）。但真实攻击通常两者一起拿走。

### 企业网络 TLS 劫持（统一域管理 / 公司 CA）会怎样？

Noise IK 端到端加密保护的是 **Relay Server 与被动网络路径**：Server 与 TLS 代理解密后看到的只是乱码密文，主机内容不会因这条路泄露。

但 Web 控制台的信任根是 TLS 与浏览器本身。如果公司代理用受信任的公司 CA 终止了 TLS、且设备/浏览器受统一管理，等价于**端点被接管**：

1. **可读**：登录密码、Web token、设备 access/refresh token 都只在 TLS 内，代理可记录。
2. **可写**：可篡改同源下发的 SPA 的 JS/HTML，从而读取 `localStorage` 中的私钥与 token，或直接代你操作。
3. **可冒充**：拿到 Web token 后可在账号内注册新的 client/host 设备；拿到设备 token + 私钥可冒充这台浏览器设备。

此时说「私钥不会在协议层上行」仍然成立，但对一个能改写前端或读取 profile 的对手没有意义。**E2EE 不能覆盖被攻陷的客户端**，浏览器也无法做证书固定。

实践建议：

- 用不受公司策略管理的浏览器 profile / 独立设备访问；确认证书颁发者不是公司 CA（锁形图标 → 证书 → 颁发者），若已拦截就不要在该网络登录高权限账号。
- 改用不受代理的可信网络（手机热点 / 家宽 / 自建 VPN），或使用原生客户端（私钥在系统安全存储中，至少不会被网页脚本直接读走）。
- 使用后到「设置 → 清除设备身份」，并在另一台可信设备上撤销该浏览器设备；怀疑密码曾经走劫持链路时立即改密码。
- Host 侧保持严格审批、收紧终端/loopback 授权，降低账号被冒用后的影响面。

Deck 的纵深防御：注册仅发公钥（回归测试）、CSP 头限制注入脚本与外连、Host 输出经 React 文本渲染不执行 HTML、token 轮换与过期恢复、设备可撤销。

## 公网部署

控制台与 Server 必须**同源**（Server 会校验 `Origin`，且 SPA 使用相对路径 `/api`、`/ws`）。推荐三种方式：

1. **反向代理同源**（最稳）：Caddy/Nginx 监听 `https://deck.example.com`，`/` 指向 `server.mjs:8787`，`/api` 与 `/ws` 由 `server.mjs` 转发到 Server；把 `DSH_SERVER_PUBLIC_URL` 配置为该 HTTPS origin。
2. **Cloudflare 命名隧道**：`cloudflared tunnel route dns <tunnel> deck.example.com`，隧道指向 `http://127.0.0.1:8787`；免费 quick tunnel 也可用但地址不固定。
3. **Tailscale Funnel**：tailnet 管理后台开启 HTTPS 后执行 `tailscale funnel 8787`，得到稳定的 `https://<host>.<tailnet>.ts.net`。

`apps/web/Dockerfile` 提供多阶段构建，只把构建产物与 `server.mjs` 放进运行镜像：

```bash
docker build -f apps/web/Dockerfile -t dsh-deck .
docker run --rm -p 8787:8787 -e DECK_UPSTREAM_URL=http://server:8080 dsh-deck
```

## 安全边界

- 设备私钥与 device token 存于浏览器 `localStorage`（与手机端 secure storage 同级职责）。公网部署务必终结 TLS，且不要把它挂在不受信任的第三方源上。
- PWA 的 Service Worker 只缓存静态外壳；`/api`、`/ws`、健康探针与非 GET 请求不经过缓存，Cache Storage 中不出现凭据、Prompt、工具输出或终端输入。
- 登录密码只发送到当前源站，不写日志、不进 URL。
- 审批严格单次；`allow_session` / `allow-always` 不在协议内，也不在 UI 内。
- 只读文件接口沿用 Host 的 allowlist 与工作区包含校验；不提供写文件、通用 shell 或远程桌面。
- 断线后不做 mutation 重放；重新同步只重建只读订阅。

## 已知限制

- 无账号体系：只支持自部署单账号 Server 的账号密码登录；多账号/管理后台属于独立仓库范围。
- 暂不支持终端面板、计划任务、ACP/CodeX 后端（协议已具备，UI 聚焦 Harness 主线）。
- 附件大小与数量以 Host 的 `imageLimits` 与官方文件服务为准；浏览器本地另有 8 MiB/图片、32 MiB/消息图片和 64 MiB/文件的内存保护上限。连接断开或 Host 拒绝上传时不会自动重试，需要重新添加附件。
- 免费隧道（serveo / pinggy / trycloudflare）均可能插入一次性提示页或随机域名，仅用于验收演示。
- 手机通过局域网 HTTP 访问时无法安装 PWA、无法注册 Service Worker；离线启动与安装需要 HTTPS。iOS 仅 Safari 支持「添加到主屏幕」，且不提供 Web Push 后台通知。
