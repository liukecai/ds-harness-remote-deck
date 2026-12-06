import { useDeck, useEngine } from '../store'

export function Toasts() {
  const state = useDeck()
  const engine = useEngine()
  if (state.notices.length === 0) return null
  return (
    <div className="toasts" role="status" aria-live="polite">
      {state.notices.map(notice => (
        <div key={notice.id} className={`toast toast--${notice.tone}`}>
          <div className="toast__body">
            <div className="toast__title">{notice.title}</div>
            {notice.detail !== undefined && <div className="toast__detail">{notice.detail}</div>}
          </div>
          <button className="icon-btn" type="button" aria-label="关闭提示" onClick={() => engine.dismissNotice(notice.id)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  )
}
