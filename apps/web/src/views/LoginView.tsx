import { useState, type FormEvent } from 'react'
import { useDeck, useEngine } from '../store'
import { Button, Field, TextInput } from '../ui/primitives'
import { IconBolt, IconChat, IconChip, IconLock, IconLogo, IconRadar } from '../ui/icons'
import { Mycelium } from '../ui/Mycelium'

export function LoginView() {
  const engine = useEngine()
  const state = useDeck()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(state.fatalError)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      await engine.login(email, password)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '登录失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <aside className="login__aside">
        <div className="login__brand">
          <IconLogo size={30} />
          <strong>Deck</strong>
        </div>
        <div className="login__hero">
          <div className="chip chip--accent" style={{ alignSelf: 'flex-start' }}>
            <IconLock size={12} /> Noise IK · 端到端加密
          </div>
          <h1>把远端 <em>Harness</em><br />拉到手边的控制台</h1>
          <p>
            一块为远程 Harness 设计的原创控制面板：主机雷达、工作区与会话、流式对话、
            审批与问答，手机和桌面共用同一套操作逻辑。
          </p>
          <div className="login__features">
            <div className="login__feature"><IconBolt size={15} /><span>LAN → P2P → TURN → Relay 自动择优，断线可重新同步</span></div>
            <div className="login__feature"><IconChat size={15} /><span>流式输出、工具活动、单次审批与结构化问答</span></div>
            <div className="login__feature"><IconChip size={15} /><span>浏览器内生成独立设备身份，凭据不出本机</span></div>
            <div className="login__feature"><IconRadar size={15} /><span>命令面板、状态脉冲与连接诊断，为长期值守而做</span></div>
          </div>
          <Mycelium />
        </div>
        <div className="login__signature">Deck · original web console for DeepSeek Harness Remote</div>
      </aside>

      <section className="login__form-side">
        <form className="login__card" onSubmit={event => { void submit(event) }}>
          <div className="col" style={{ gap: 6 }}>
            <h2>登录你的 Remote Server</h2>
            <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12.5, lineHeight: 1.6 }}>
              Deck 运行在当前部署的源站上。使用自部署 Server 的账号密码登录，
              浏览器会以「客户端设备」身份加入你的账号。
            </p>
          </div>
          <div className="login__server">
            <IconLinkDot />
            <span className="truncate">{window.location.origin}</span>
            <span className="chip chip--cool" style={{ marginLeft: 'auto' }}>browser</span>
          </div>
          <div className="login__form">
            <Field label="账号">
              <TextInput
                type="text"
                value={email}
                onChange={event => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="username"
                autoCapitalize="off"
                autoFocus
              />
            </Field>
            <Field label="密码">
              <TextInput
                type="password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                placeholder="至少 12 位"
                autoComplete="current-password"
              />
            </Field>
            {error !== undefined && <div className="login__error">{error}</div>}
            <Button type="submit" variant="primary" size="lg" disabled={busy || email.trim() === '' || password === ''} className="btn--block">
              {busy ? '正在验证…' : '进入控制台'}
            </Button>
          </div>
          <div className="login__secure">
            <IconLock size={13} />
            <span>密码只发送到当前源站；设备私钥仅保存在本浏览器。</span>
          </div>
        </form>
      </section>
    </div>
  )
}

function IconLinkDot() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    </svg>
  )
}
