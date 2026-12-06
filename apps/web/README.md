# Deck · 原创 Web 远程控制台

`@dsh-remote/deck` 是本仓库新增的一套**自带界面的浏览器控制端**：不打开 Harness 原生 Web UI，也不复用它的页面，而是从零实现的 React 控制台，直接以「Remote Client」身份走既有 v1 线协议（Control WebSocket → Noise IK → Relay/WebRTC），控制同账号下的 Harness Host。

> 上游仓库把「Remote Web 会话 UI」划在独立仓库，不在本仓库范围内。Deck 只存在于当前 fork 的 `apps/web`，作为对原有协议与 Client 栈的**浏览器端消费示例**，不修改 `packages/**` 与 `apps/server` 的任何线上契约。

## 形态

| 区域 | 桌面 | 手机 |
| --- | --- | --- |
| 导航 | 左侧 76px 图标栏 + 会话目录 | 底部 4 键导航 + 全屏目录 |
| 对话 | 居中可读列 + 连接脉冲条 + 输入区 | 单列 + 输入区固定底部 + 安全区适配 |
| 诊断 | 右侧可开合抽屉 | 浮层 |
| 主题 | 深色 / 浅色（跟随系统，可切换） | 同左 |

原创控制点：

- **主机雷达**：在线/离线、平台、版本、最近在线与待处理提示，一键接入。
- **连接脉冲条**：链路模式（LAN/P2P/TURN/Relay）、RPC 计数、加密算法、生成状态、会话/工作区计数，滚动不占位。
- **会话目录**：工作区分组、置顶、搜索、就地新建会话、运行/空闲状态。
- **对话控制**：流式增量、推理折叠、工具活动卡片、**单次允许/拒绝**审批、结构化问答、模型与推理强度切换、停止回合。
- **命令面板**：`⌘/Ctrl + K`，跳会话、新建会话、重新同步、诊断、主题、断开。
- **诊断抽屉**：链路链路链、能力清单、主机/设备指纹、字节计数、在线探测。
- **只读工作区文件**：`workspaceFiles/list|read` 允许清单内的目录浏览与文本预览。
- **移动端**：底部导航、抽屉、安全区、44px 触达、无横向滚动。

## 架构

```text
apps/web
├─ server.mjs              # 同源边缘服务：静态 SPA + /api、/ws 反向代理（Node 内置模块）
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
pnpm --filter @dsh-remote/deck build   # Vite 生产构建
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
- 登录密码只发送到当前源站，不写日志、不进 URL。
- 审批严格单次；`allow_session` / `allow-always` 不在协议内，也不在 UI 内。
- 只读文件接口沿用 Host 的 allowlist 与工作区包含校验；不提供写文件、通用 shell 或远程桌面。
- 断线后不做 mutation 重放；重新同步只重建只读订阅。

## 已知限制

- 无账号体系：只支持自部署单账号 Server 的账号密码登录；多账号/管理后台属于独立仓库范围。
- 暂不支持图片/附件上传、终端面板、计划任务、ACP/CodeX 后端（协议已具备，UI 聚焦 Harness 主线）。
- 免费隧道（serveo / pinggy / trycloudflare）均可能插入一次性提示页或随机域名，仅用于验收演示。
