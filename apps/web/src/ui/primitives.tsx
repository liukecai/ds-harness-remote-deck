import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft'

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: 'sm' | 'md' | 'lg'
  icon?: ReactNode
}) {
  return (
    <button
      type="button"
      className={`btn btn--${variant} btn--${size} ${className}`.trim()}
      {...props}
    >
      {icon !== undefined && <span className="btn__icon">{icon}</span>}
      {children !== undefined && <span className="btn__label">{children}</span>}
    </button>
  )
}

export function IconButton({
  label,
  children,
  className = '',
  active = false,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`icon-btn ${active ? 'icon-btn--active' : ''} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  )
}

export function Chip({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode
  tone?: 'neutral' | 'accent' | 'warn' | 'danger' | 'ok' | 'cool'
  className?: string
}) {
  return <span className={`chip chip--${tone} ${className}`.trim()}>{children}</span>
}

export function StatusDot({ tone = 'ok', pulse = false }: { tone?: 'ok' | 'warn' | 'danger' | 'idle' | 'accent'; pulse?: boolean }) {
  return <span className={`status-dot status-dot--${tone} ${pulse ? 'status-dot--pulse' : ''}`.trim()} aria-hidden />
}

export function Spinner({ size = 16, label }: { size?: number; label?: string }) {
  return (
    <span className="spinner" style={{ width: size, height: size }} role={label === undefined ? undefined : 'status'} aria-label={label}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden>
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.4" opacity="0.2" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </span>
  )
}

export function Overlay({
  open,
  onClose,
  children,
  variant = 'sheet',
  title,
  width = 'md',
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
  variant?: 'sheet' | 'center'
  title?: ReactNode
  width?: 'sm' | 'md' | 'lg'
}) {
  if (!open) return null
  return (
    <div className={`overlay overlay--${variant}`} role="presentation" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <div className={`overlay__panel overlay__panel--${width}`} role="dialog" aria-modal="true">
        {title !== undefined && (
          <header className="overlay__head">
            <div className="overlay__title">{title}</div>
            <IconClose onClick={onClose} />
          </header>
        )}
        <div className="overlay__body">{children}</div>
      </div>
    </div>
  )
}

function IconClose({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="icon-btn" aria-label="关闭" title="关闭" onClick={onClick}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <path d="m6 6 12 12M18 6 6 18" />
      </svg>
    </button>
  )
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
      {error !== undefined
        ? <span className="field__error">{error}</span>
        : hint !== undefined ? <span className="field__hint">{hint}</span> : null}
    </label>
  )
}

export function TextInput({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`input ${className}`.trim()} {...props} />
}

export function EmptyState({
  icon,
  title,
  detail,
  action,
}: {
  icon?: ReactNode
  title: string
  detail?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="empty">
      {icon !== undefined && <div className="empty__icon">{icon}</div>}
      <div className="empty__title">{title}</div>
      {detail !== undefined && <div className="empty__detail">{detail}</div>}
      {action !== undefined && <div className="empty__action">{action}</div>}
    </div>
  )
}

export function SectionLabel({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="section-label">
      <span>{children}</span>
      {aside !== undefined && <span className="section-label__aside">{aside}</span>}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}
