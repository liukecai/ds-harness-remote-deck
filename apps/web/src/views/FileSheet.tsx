import { useEffect, useState } from 'react'
import { useDeck, useEngine } from '../store'
import { Button, EmptyState, Overlay, Spinner } from '../ui/primitives'
import { IconChevron, IconFile, IconFolder } from '../ui/icons'
import { errorText } from '../lib/engine'

/** Read-only workspace file browser backed by the Host allowlist RPCs. */
export function FileSheet() {
  const state = useDeck()
  const engine = useEngine()
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{ path: string; text: string } | undefined>()
  const [error, setError] = useState<string | undefined>()

  useEffect(() => {
    if (!state.filesOpen) return
    setPath('')
    setPreview(undefined)
    setError(undefined)
    void open('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.filesOpen, state.activeSessionId])

  const open = async (next: string) => {
    setBusy(true)
    setError(undefined)
    try {
      await engine.loadFiles(next)
      setPath(next)
      setPreview(undefined)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  const read = async (filePath: string) => {
    setBusy(true)
    setError(undefined)
    try {
      const text = await engine.readFile(filePath)
      setPreview({ path: filePath, text })
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  const parent = path.split('/').filter(Boolean).slice(0, -1).join('/')
  const crumbs = path.split('/').filter(Boolean)

  return (
    <Overlay open={state.filesOpen} onClose={() => engine.openFiles(false)} title="工作区文件 · 只读" width="lg">
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => void open('')}>根目录</button>
        {crumbs.map((crumb, index) => (
          <button key={`${crumb}-${index}`} type="button" className="btn btn--ghost btn--sm" onClick={() => void open(crumbs.slice(0, index + 1).join('/'))}>
            {crumb}
          </button>
        ))}
        <div className="grow" />
        {path !== '' && <Button variant="ghost" size="sm" onClick={() => void open(parent)}>上一级</Button>}
      </div>

      {busy && <div className="row" style={{ padding: 8 }}><Spinner size={15} /><span className="muted small">读取中…</span></div>}
      {error !== undefined && <div className="login__error">{error}</div>}

      {preview !== undefined
        ? (
            <div className="col" style={{ gap: 8 }}>
              <div className="row">
                <span className="mono small truncate">{preview.path}</span>
                <div className="grow" />
                <Button variant="ghost" size="sm" onClick={() => setPreview(undefined)}>返回列表</Button>
              </div>
              <pre className="file-preview">{preview.text}</pre>
            </div>
          )
        : (
            <div className="col" style={{ gap: 2 }}>
              {(state.files?.entries ?? []).map(entry => (
                <button
                  key={entry.path}
                  type="button"
                  className="file-row"
                  onClick={() => entry.type === 'directory' ? void open(entry.path) : void read(entry.path)}
                >
                  {entry.type === 'directory' ? <IconFolder size={15} /> : <IconFile size={15} />}
                  <span className="truncate">{entry.name}</span>
                  {entry.type === 'directory' && <IconChevron size={12} />}
                  {entry.size !== undefined && <span className="file-row__size">{entry.size} B</span>}
                </button>
              ))}
              {(state.files?.entries ?? []).length === 0 && !busy && (
                <EmptyState title="目录为空或不可读" detail="文件接口只转发会话工作区内的只读路径。" />
              )}
            </div>
          )}
    </Overlay>
  )
}
