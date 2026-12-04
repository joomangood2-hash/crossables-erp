import { useState } from 'react'
import { loginToEmail, supabase } from '../lib/supabase'

export default function Login({ inactive }: { inactive?: boolean }) {
  const [id, setId] = useState(localStorage.getItem('erp-last-id') ?? '')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email: loginToEmail(id), password: pw })
    setBusy(false)
    if (error) setErr(error.message.includes('Invalid') ? '아이디 또는 비밀번호가 올바르지 않습니다.' : error.message)
    else localStorage.setItem('erp-last-id', id)
  }
  return (
    <div className="login-wrap">
      <form className="login-box" onSubmit={submit}>
        <h1>크로서블스 ERP</h1>
        <p>사내 직원 전용 · 판매/재고 관리</p>
        {inactive ? (
          <>
            <div className="text-red" style={{ marginBottom: 12 }}>이 계정은 아직 승인되지 않았거나 사용 중지되었습니다. 관리자에게 문의하세요.</div>
            <button type="button" className="btn" onClick={() => supabase.auth.signOut()}>다른 계정으로 로그인</button>
          </>
        ) : (
          <>
            <input className="inp" placeholder="아이디" value={id} onChange={(e) => setId(e.target.value)} autoFocus={!id} autoComplete="username" />
            <input className="inp" type="password" placeholder="비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus={!!id} autoComplete="current-password" />
            {err && <div className="text-red" style={{ marginBottom: 10 }}>{err}</div>}
            <button className="btn primary" disabled={busy || !id || !pw}>{busy ? '로그인 중…' : '로그인'}</button>
            <div className="muted" style={{ marginTop: 12, fontSize: 12 }}>계정이 없거나 비밀번호를 잊으셨으면 관리자에게 요청하세요.</div>
          </>
        )}
      </form>
    </div>
  )
}
