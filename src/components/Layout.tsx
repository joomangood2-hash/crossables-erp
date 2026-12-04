import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth'
import { emailToLogin, supabase } from '../lib/supabase'

const MENU: { to: string; label: string; sub?: { to: string; label: string }[]; admin?: boolean }[] = [
  { to: '/', label: '대시보드' },
  { to: '/sales', label: '판매', sub: [
    { to: '/sales/new', label: '판매입력' }, { to: '/sales', label: '판매조회' }, { to: '/receivables', label: '미결제·후불 관리' },
  ] },
  { to: '/stock', label: '재고', sub: [
    { to: '/stock', label: '재고현황' }, { to: '/purchases/new', label: '입고입력' }, { to: '/purchases', label: '입고조회' }, { to: '/stock/moves', label: '재고수불부' },
  ] },
  { to: '/reports', label: '매출집계' },
  { to: '/items', label: '기초등록', sub: [
    { to: '/items', label: '품목등록' }, { to: '/customers', label: '거래처등록' }, { to: '/employees', label: '담당자(사원)' },
  ] },
  { to: '/admin/users', label: '사용자관리', admin: true },
]

export default function Layout() {
  const { profile } = useAuth()
  const loc = useLocation()
  const path = loc.pathname
  const groupOf = (m: (typeof MENU)[number]) => m.sub?.some((s) => path === s.to || (s.to !== '/' && path.startsWith(s.to + '/'))) || path === m.to
  const cur = MENU.find((m) => m.sub && groupOf(m))
  return (
    <>
      <header className="topbar">
        <NavLink to="/" className="brand">CROSSABLES<small>사내 ERP</small></NavLink>
        <nav>
          {MENU.filter((m) => !m.admin || profile?.role === 'admin').map((m) => (
            <NavLink key={m.label} to={m.sub ? m.sub[0].to : m.to} className={() => (m.to === '/' ? path === '/' : groupOf(m)) ? 'active' : ''}>{m.label}</NavLink>
          ))}
        </nav>
        <div className="user">
          <NavLink to="/me">{profile?.name || emailToLogin(profile?.email ?? '')}{profile?.role === 'admin' ? ' (관리자)' : ''}</NavLink>
          <a href="#" onClick={(e) => { e.preventDefault(); supabase.auth.signOut() }}>로그아웃</a>
        </div>
      </header>
      {cur?.sub && (
        <div className="subnav">
          {cur.sub.map((s) => <NavLink key={s.to} to={s.to} end className={({ isActive }) => (isActive || (s.to === '/sales/new' && /^\/sales\/\d+/.test(path)) || (s.to === '/purchases/new' && /^\/purchases\/\d+/.test(path)) ? 'active' : '')}>{s.label}</NavLink>)}
        </div>
      )}
      <main className="page"><Outlet /></main>
    </>
  )
}
