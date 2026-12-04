import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { PayStatus } from '../lib/types'

export function Modal({ title, onClose, children, footer, size }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'sm' }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={'modal ' + (size ?? '')}>
        <div className="modal-h"><span>{title}</span><button onClick={onClose} aria-label="닫기">×</button></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  )
}

type ToastT = { msg: string; err?: boolean } | null
const ToastCtx = createContext<(msg: string, err?: boolean) => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<ToastT>(null)
  const show = useCallback((msg: string, err?: boolean) => {
    setT({ msg, err })
    window.setTimeout(() => setT((cur) => (cur?.msg === msg ? null : cur)), err ? 5000 : 2500)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && <div className={'toast ' + (t.err ? 'err' : '')} onClick={() => setT(null)}>{t.msg}</div>}
    </ToastCtx.Provider>
  )
}

export function PayBadge({ s }: { s: PayStatus | string }) {
  const cls = s === '결제완료' ? 'ok' : s === '미결제' ? 'wait' : 'later'
  return <span className={'badge ' + cls}>{s}</span>
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  useEffect(() => { document.title = `${title} - 크로서블스 ERP` }, [title])
  return <div className="page-title"><h1>{title}</h1><div className="spacer" />{children}</div>
}
