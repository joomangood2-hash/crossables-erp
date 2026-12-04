import { useEffect, useState } from 'react'
import { callAdmin, emailToLogin, errMsg, supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'
import { dt } from '../lib/format'
import { useAuth } from '../auth'
import { Modal, PageTitle, useToast } from '../components/ui'

export function Users() {
  const { profile } = useAuth()
  const [rows, setRows] = useState<Profile[]>([])
  const [add, setAdd] = useState(false)
  const [reset, setReset] = useState<Profile | null>(null)
  const toast = useToast()
  const load = async () => {
    const { data } = await supabase.from('profiles').select('*').order('created_at')
    setRows((data as Profile[]) ?? [])
  }
  useEffect(() => { load() }, [])
  if (profile?.role !== 'admin') return <div className="panel empty">관리자만 접근할 수 있습니다.</div>
  const act = async (body: Record<string, unknown>, ok: string) => {
    try { await callAdmin(body); toast(ok); load() } catch (e) { toast(errMsg(e), true) }
  }
  return (
    <>
      <PageTitle title="사용자관리 (로그인 계정)"><button className="btn primary" onClick={() => setAdd(true)}>+ 직원 계정 추가</button></PageTitle>
      <p className="muted">직원에게 아이디와 임시 비밀번호를 알려주면, 직원이 로그인 후 [내 정보]에서 비밀번호를 바꿀 수 있습니다. 퇴사자는 "사용중지"하면 즉시 접근이 차단됩니다.</p>
      <div className="tbl-wrap">
        <table className="grid">
          <thead><tr><th>아이디</th><th>이름</th><th>권한</th><th>상태</th><th>생성일</th><th>관리</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{emailToLogin(r.email)}</td><td>{r.name}</td>
                <td>{r.role === 'admin' ? <span className="badge stock">관리자</span> : '직원'}</td>
                <td>{r.active ? <span className="badge ok">사용</span> : <span className="badge wait">사용중지</span>}</td>
                <td>{dt(r.created_at)}</td>
                <td style={{ display: 'flex', gap: 4 }}>
                  {r.id !== profile.id && <>
                    <button className="btn sm" onClick={() => act({ action: 'update', user_id: r.id, active: !r.active }, r.active ? '사용중지했습니다' : '사용 재개했습니다')}>{r.active ? '사용중지' : '사용재개'}</button>
                    <button className="btn sm" onClick={() => act({ action: 'update', user_id: r.id, role: r.role === 'admin' ? 'staff' : 'admin' }, '권한을 변경했습니다')}>{r.role === 'admin' ? '직원으로' : '관리자로'}</button>
                  </>}
                  <button className="btn sm" onClick={() => setReset(r)}>비밀번호 재설정</button>
                  {r.id !== profile.id && <button className="btn sm danger" onClick={() => confirm(`${r.name || r.email} 계정을 완전히 삭제할까요? (작성한 전표는 유지됩니다)`) && act({ action: 'delete', user_id: r.id }, '삭제했습니다')}>삭제</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {add && <AddUser onClose={() => setAdd(false)} onDone={() => { setAdd(false); load() }} />}
      {reset && <ResetPw p={reset} onClose={() => setReset(null)} />}
    </>
  )
}

function AddUser({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [login, setLogin] = useState('')
  const [name, setName] = useState('')
  const [pw, setPw] = useState('')
  const [role, setRole] = useState('staff')
  const toast = useToast()
  const gen = () => setPw('Cx' + Math.random().toString(36).slice(2, 8) + Math.floor(10 + Math.random() * 89) + '!')
  const save = async () => {
    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(login) && !login.includes('@')) { toast('아이디는 영문/숫자 3~30자 (또는 이메일)', true); return }
    try { await callAdmin({ action: 'create', login, name, password: pw, role }); toast(`${name || login} 계정을 만들었습니다`); onDone() } catch (e) { toast(errMsg(e), true) }
  }
  return (
    <Modal size="sm" title="직원 계정 추가" onClose={onClose} footer={<><button className="btn primary" onClick={save}>만들기</button><button className="btn" onClick={onClose}>취소</button></>}>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        <div className="f"><label className="req">아이디</label><div><input className="inp grow" value={login} onChange={(e) => setLogin(e.target.value.trim())} placeholder="예: yeji (영문)" autoFocus /></div></div>
        <div className="f"><label>이름</label><div><input className="inp grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 이예지" /></div></div>
        <div className="f"><label className="req">임시 비밀번호</label><div><input className="inp grow" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="8자 이상" /><button className="btn sm" onClick={gen}>자동생성</button></div></div>
        <div className="f"><label>권한</label><div>
          <label className="radio"><input type="radio" checked={role === 'staff'} onChange={() => setRole('staff')} />직원</label>
          <label className="radio"><input type="radio" checked={role === 'admin'} onChange={() => setRole('admin')} />관리자</label></div></div>
      </div>
      <p className="muted">만든 뒤 아이디/임시 비밀번호를 직원에게 직접 전달하세요.</p>
    </Modal>
  )
}

function ResetPw({ p, onClose }: { p: Profile; onClose: () => void }) {
  const [pw, setPw] = useState('')
  const toast = useToast()
  const save = async () => {
    try { await callAdmin({ action: 'reset_password', user_id: p.id, password: pw }); toast('비밀번호를 재설정했습니다'); onClose() } catch (e) { toast(errMsg(e), true) }
  }
  return (
    <Modal size="sm" title={`비밀번호 재설정 — ${p.name || emailToLogin(p.email)}`} onClose={onClose} footer={<><button className="btn primary" onClick={save} disabled={pw.length < 8}>저장</button><button className="btn" onClick={onClose}>취소</button></>}>
      <input className="inp" style={{ width: '100%' }} autoFocus value={pw} onChange={(e) => setPw(e.target.value)} placeholder="새 비밀번호 (8자 이상)" />
    </Modal>
  )
}

export function MyInfo() {
  const { profile, reload } = useAuth()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const toast = useToast()
  const change = async () => {
    if (pw.length < 8) { toast('비밀번호는 8자 이상이어야 합니다', true); return }
    if (pw !== pw2) { toast('비밀번호 확인이 일치하지 않습니다', true); return }
    const { error } = await supabase.auth.updateUser({ password: pw })
    if (error) { toast(errMsg(error), true); return }
    setPw(''); setPw2(''); toast('비밀번호가 변경되었습니다'); reload()
  }
  return (
    <>
      <PageTitle title="내 정보" />
      <div className="form-grid" style={{ maxWidth: 560, gridTemplateColumns: '1fr' }}>
        <div className="f"><label>아이디</label><div>{emailToLogin(profile?.email ?? '')}</div></div>
        <div className="f"><label>이름</label><div>{profile?.name}</div></div>
        <div className="f"><label>권한</label><div>{profile?.role === 'admin' ? '관리자' : '직원'}</div></div>
        <div className="f"><label>새 비밀번호</label><div><input type="password" className="inp grow" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></div></div>
        <div className="f"><label>비밀번호 확인</label><div><input type="password" className="inp grow" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /><button className="btn primary" onClick={change}>변경</button></div></div>
      </div>
    </>
  )
}
