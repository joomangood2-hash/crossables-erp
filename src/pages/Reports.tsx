import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { errMsg, supabase } from '../lib/supabase'
import type { Item, Sale } from '../lib/types'
import { addDays, monthStart, qtyFmt, slipNo, today, won } from '../lib/format'
import { exportXlsx } from '../lib/excel'
import { PageTitle, PayBadge, useToast } from '../components/ui'

type Sum = { key: string; label: string; cnt: number; qty: number; supply: number; vat: number; amount: number }
const summary = async (from: string, to: string, group: string) => {
  const { data, error } = await supabase.rpc('sales_summary', { p_from: from, p_to: to, p_group: group })
  if (error) throw error
  return (data as Sum[]) ?? []
}

function Bars({ rows, limit = 10 }: { rows: Sum[]; limit?: number }) {
  const top = rows.slice(0, limit)
  const max = Math.max(1, ...top.map((r) => Number(r.amount)))
  return (
    <table className="grid">
      <tbody>
        {top.map((r) => (
          <tr key={r.key}>
            <td className="ellipsis" style={{ width: '38%' }} title={r.label}>{r.label}</td>
            <td><div className="bar" style={{ width: `${(Number(r.amount) / max) * 100}%` }} /></td>
            <td className="num" style={{ width: 110 }}>{won(r.amount)}</td>
          </tr>
        ))}
        {!top.length && <tr><td className="empty">데이터 없음</td></tr>}
      </tbody>
    </table>
  )
}

export function Dashboard() {
  const toast = useToast()
  const [month, setMonth] = useState<Sum[]>([])
  const [cust, setCust] = useState<Sum[]>([])
  const [items, setItems] = useState<Sum[]>([])
  const [todaySum, setTodaySum] = useState({ amount: 0, cnt: 0 })
  const [unpaid, setUnpaid] = useState({ amount: 0, cnt: 0 })
  const [low, setLow] = useState<Item[]>([])
  const [recent, setRecent] = useState<Sale[]>([])
  useEffect(() => {
    ;(async () => {
      try {
        const d = new Date()
        const from12 = monthStart(new Date(d.getFullYear(), d.getMonth() - 11, 1))
        const [m, c, i, t, u, l, r] = await Promise.all([
          summary(from12, today(), 'month'), summary(monthStart(), today(), 'customer'), summary(monthStart(), today(), 'item'), summary(today(), today(), 'month'),
          supabase.from('sales').select('total').neq('pay_status', '결제완료').limit(5000),
          supabase.from('item_stock').select('*').eq('is_low', true).eq('active', true).order('stock_qty').limit(20),
          supabase.from('sales').select('*').order('created_at', { ascending: false }).limit(8),
        ])
        setMonth(m); setCust(c); setItems(i)
        setTodaySum({ amount: Number(t[0]?.amount ?? 0), cnt: Number(t[0]?.cnt ?? 0) })
        setUnpaid({ amount: (u.data ?? []).reduce((a, x) => a + Number(x.total), 0), cnt: u.data?.length ?? 0 })
        setLow((l.data as Item[]) ?? [])
        setRecent((r.data as Sale[]) ?? [])
      } catch (e) { toast(errMsg(e), true) }
    })()
  }, [toast])
  const thisMonth = month.find((m) => m.key === today().slice(0, 7))
  const prevKey = monthStart(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)).slice(0, 7)
  const prev = month.find((m) => m.key === prevKey)
  const maxM = Math.max(1, ...month.map((m) => Number(m.amount)))
  return (
    <>
      <PageTitle title="대시보드"><Link className="btn primary" to="/sales/new">+ 판매입력</Link></PageTitle>
      <div className="cards">
        <div className="card"><div className="t">오늘 매출 (VAT포함)</div><div className="v">{won(todaySum.amount)}원</div><div className="s">전표 {todaySum.cnt}건</div></div>
        <div className="card"><div className="t">이번 달 매출 (VAT포함)</div><div className="v">{won(thisMonth?.amount ?? 0)}원</div><div className="s">공급가 {won(thisMonth?.supply ?? 0)} · 전표 {thisMonth?.cnt ?? 0}건</div></div>
        <div className="card"><div className="t">지난 달 매출</div><div className="v">{won(prev?.amount ?? 0)}원</div><div className="s">전표 {prev?.cnt ?? 0}건</div></div>
        <Link to="/receivables" className="card" style={{ color: 'inherit' }}><div className="t">미결제·후불 미수금</div><div className="v text-red">{won(unpaid.amount)}원</div><div className="s">{unpaid.cnt}건 → 관리하기</div></Link>
        <Link to="/stock" className="card" style={{ color: 'inherit' }}><div className="t">재고 부족 품목</div><div className={'v ' + (low.length ? 'text-red' : '')}>{low.length}개</div><div className="s">안전재고 이하</div></Link>
      </div>
      <div className="two-col">
        <div className="panel"><div className="panel-h">월별 매출 (최근 12개월)</div>
          <div className="panel-b" style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 200 }}>
            {month.map((m) => (
              <div key={m.key} style={{ flex: 1, textAlign: 'center', fontSize: 11 }} title={`${m.key}: ${won(m.amount)}원`}>
                <div style={{ fontSize: 10, color: '#555' }}>{Math.round(Number(m.amount) / 10000).toLocaleString()}만</div>
                <div className="bar" style={{ height: `${(Number(m.amount) / maxM) * 140}px`, margin: '2px auto 0', width: '70%' }} />
                <div className="muted">{m.key.slice(2).replace('-', '.')}</div>
              </div>
            ))}
            {!month.length && <div className="empty" style={{ width: '100%' }}>아직 매출 데이터가 없습니다</div>}
          </div>
        </div>
        <div className="panel"><div className="panel-h">재고 부족 경고</div>
          <table className="grid">
            <thead><tr><th>품목</th><th className="num">현재고</th><th className="num">안전재고</th></tr></thead>
            <tbody>
              {low.map((r) => <tr key={r.id}><td><Link to={`/stock/moves?item=${r.id}`}>{r.name}</Link></td><td className="num text-red bold">{qtyFmt(r.stock_qty)}</td><td className="num">{qtyFmt(r.safety_stock)}</td></tr>)}
              {!low.length && <tr><td colSpan={3} className="empty">부족한 품목이 없습니다</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="panel"><div className="panel-h">이번 달 거래처 TOP 10</div><Bars rows={cust} /></div>
        <div className="panel"><div className="panel-h">이번 달 품목 TOP 10</div><Bars rows={items} /></div>
      </div>
      <div className="panel"><div className="panel-h">최근 입력 전표 <span style={{ flex: 1 }} /><Link to="/sales">전체보기</Link></div>
        <table className="grid">
          <thead><tr><th>일자-No.</th><th>거래처</th><th>거래처담당자</th><th className="num">합계</th><th>결제여부</th></tr></thead>
          <tbody>
            {recent.map((r) => <tr key={r.id}><td><Link to={`/sales/${r.id}`}>{slipNo(r.sale_date, r.sale_no)}</Link></td><td>{r.customer_name}</td><td>{r.contact_name}</td><td className="num">{won(r.total)}</td><td className="c"><PayBadge s={r.pay_status} /></td></tr>)}
            {!recent.length && <tr><td colSpan={5} className="empty">전표가 없습니다</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function Reports() {
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [group, setGroup] = useState('month')
  const [rows, setRows] = useState<Sum[]>([])
  const toast = useToast()
  const run = async (g = group, f = from, t = to) => {
    try { setRows(await summary(f, t, g)) } catch (e) { toast(errMsg(e), true) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { run() }, [group])
  const label = { month: '월', customer: '거래처', item: '품목', employee: '담당자' }[group]
  const tot = rows.reduce((a, r) => ({ cnt: a.cnt + Number(r.cnt), qty: a.qty + Number(r.qty), supply: a.supply + Number(r.supply), vat: a.vat + Number(r.vat), amount: a.amount + Number(r.amount) }), { cnt: 0, qty: 0, supply: 0, vat: 0, amount: 0 })
  const max = Math.max(1, ...rows.map((r) => Number(r.amount)))
  const d = new Date()
  return (
    <>
      <PageTitle title="매출집계" />
      <form className="filters" onSubmit={(e) => { e.preventDefault(); run() }}>
        <span><label>기준</label>
          {[['month', '월별'], ['customer', '거래처별'], ['item', '품목별'], ['employee', '담당자별']].map(([k, v]) => (
            <label key={k} className="radio"><input type="radio" checked={group === k} onChange={() => setGroup(k)} />{v}</label>
          ))}</span>
        <span><label>기간</label><input type="date" className="inp w140" value={from} onChange={(e) => setFrom(e.target.value)} /> ~ <input type="date" className="inp w140" value={to} onChange={(e) => setTo(e.target.value)} /></span>
        <button type="button" className="btn sm" onClick={() => { setFrom(monthStart()); setTo(today()); run(group, monthStart(), today()) }}>이번달</button>
        <button type="button" className="btn sm" onClick={() => { const f = `${d.getFullYear()}-01-01`; setFrom(f); setTo(today()); run(group, f, today()) }}>올해</button>
        <button type="button" className="btn sm" onClick={() => { const f = addDays(today(), -365); setFrom(f); setTo(today()); run(group, f, today()) }}>최근 1년</button>
        <button className="btn primary">조회</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" disabled={!rows.length} onClick={() => exportXlsx(`매출집계_${label}_${from}_${to}`, [label!, '전표수', '수량', '공급가액', '부가세', '합계'],
          rows.map((r) => [r.label, Number(r.cnt), Number(r.qty), Number(r.supply), Number(r.vat), Number(r.amount)]))}>엑셀</button>
      </form>
      <div className="tbl-wrap">
        <table className="grid">
          <thead><tr><th>{label}</th><th className="num">전표수</th><th className="num">수량</th><th className="num">공급가액</th><th className="num">부가세</th><th className="num">합계</th><th className="num">비중</th><th style={{ width: '22%' }}></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}><td className="ellipsis" title={r.label}>{r.label}</td><td className="num">{Number(r.cnt).toLocaleString()}</td><td className="num">{qtyFmt(r.qty)}</td>
                <td className="num">{won(r.supply)}</td><td className="num">{won(r.vat)}</td><td className="num bold">{won(r.amount)}</td>
                <td className="num">{tot.amount ? ((Number(r.amount) / tot.amount) * 100).toFixed(1) + '%' : ''}</td>
                <td><div className="bar" style={{ width: `${(Number(r.amount) / max) * 100}%` }} /></td></tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="empty">데이터가 없습니다</td></tr>}
          </tbody>
          {rows.length > 0 && <tfoot><tr><td>합계</td><td className="num">{group === 'month' ? tot.cnt.toLocaleString() : ''}</td><td className="num">{qtyFmt(tot.qty)}</td><td className="num">{won(tot.supply)}</td><td className="num">{won(tot.vat)}</td><td className="num">{won(tot.amount)}</td><td colSpan={2}></td></tr></tfoot>}
        </table>
      </div>
      <p className="muted">※ 거래처별 전표수 합계는 중복 집계 방지를 위해 월별 기준에서만 표시합니다.</p>
    </>
  )
}
