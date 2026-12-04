import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { errMsg, safeQ, supabase } from '../lib/supabase'
import type { PayStatus, Sale } from '../lib/types'
import { slipNo, today, won } from '../lib/format'
import { exportXlsx } from '../lib/excel'
import { PageTitle, PayBadge, useToast } from '../components/ui'
import { EmployeeSelect, useEmployees } from '../components/pickers'

export default function Receivables() {
  const [rows, setRows] = useState<Sale[]>([])
  const [status, setStatus] = useState<'' | PayStatus>('')
  const [cust, setCust] = useState('')
  const [emp, setEmp] = useState<number | null>(null)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [paidDate, setPaidDate] = useState(today())
  const [loading, setLoading] = useState(false)
  const toast = useToast()
  const emps = useEmployees(true)
  const empName = (id: number | null) => emps.find((e) => e.id === id)?.name ?? ''

  const load = async () => {
    setLoading(true)
    let q = supabase.from('sales').select('*').neq('pay_status', '결제완료').order('sale_date').order('sale_no').limit(2000)
    if (status) q = q.eq('pay_status', status)
    const c = safeQ(cust); if (c) q = q.ilike('customer_name', `%${c}%`)
    if (emp) q = q.eq('employee_id', emp)
    const { data, error } = await q
    setLoading(false)
    if (error) { toast(errMsg(error), true); return }
    setRows((data as Sale[]) ?? []); setSel(new Set())
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [])

  const setPay = async (ids: number[], s: PayStatus) => {
    if (!ids.length) return
    const { error } = await supabase.from('sales').update({ pay_status: s, paid_date: s === '결제완료' ? paidDate : null }).in('id', ids)
    if (error) { toast(errMsg(error), true); return }
    toast(`${ids.length}건을 ${s}(으)로 변경했습니다`); load()
  }

  const byCustomer = useMemo(() => {
    const m = new Map<string, { name: string; n: number; amount: number; oldest: string }>()
    for (const r of rows) {
      const k = r.customer_name
      const v = m.get(k) ?? { name: k, n: 0, amount: 0, oldest: r.sale_date }
      v.n++; v.amount += Number(r.total); if (r.sale_date < v.oldest) v.oldest = r.sale_date
      m.set(k, v)
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount)
  }, [rows])
  const total = rows.reduce((a, r) => a + Number(r.total), 0)
  const days = (d: string) => Math.floor((Date.now() - new Date(d + 'T00:00:00').getTime()) / 86400000)

  return (
    <>
      <PageTitle title="미결제 · 후불결제 관리" />
      <form className="filters" onSubmit={(e) => { e.preventDefault(); load() }}>
        <span><label>결제여부</label><select className="inp w100" value={status} onChange={(e) => setStatus(e.target.value as PayStatus)}>
          <option value="">미결제+후불</option><option>미결제</option><option>후불결제</option></select></span>
        <span><label>거래처</label><input className="inp w160" value={cust} onChange={(e) => setCust(e.target.value)} /></span>
        <span><label>담당자</label><EmployeeSelect allowAll className="w100" value={emp} onChange={setEmp} /></span>
        <button className="btn primary">{loading ? '조회 중…' : '조회'}</button>
        <span className="muted">총 {rows.length}건 · 미수금 합계 <b className="text-red">{won(total)}</b>원</span>
      </form>
      <div className="two-col" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <div>
          <div className="toolbar">
            <span>선택 {sel.size}건 →</span>
            <span className="muted">입금일</span><input type="date" className="inp w140" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
            <button className="btn sm primary" disabled={!sel.size} onClick={() => setPay([...sel], '결제완료')}>결제완료 처리</button>
            <button className="btn sm" disabled={!sel.size} onClick={() => setPay([...sel], '후불결제')}>후불결제로</button>
            <button className="btn sm" disabled={!sel.size} onClick={() => setPay([...sel], '미결제')}>미결제로</button>
            <span style={{ flex: 1 }} />
            <button className="btn sm" disabled={!rows.length} onClick={() => exportXlsx('미결제_후불결제_' + today(), ['일자-No.', '거래처', '담당자', '거래처담당자', '결제방식', '합계', '결제여부', '경과일', '적요'],
              rows.map((r) => [slipNo(r.sale_date, r.sale_no), r.customer_name, empName(r.employee_id), r.contact_name, r.payment_method, Number(r.total), r.pay_status, days(r.sale_date), r.memo]))}>엑셀</button>
          </div>
          <div className="tbl-wrap" style={{ maxHeight: 'calc(100vh - 260px)' }}>
            <table className="grid">
              <thead><tr>
                <th><input type="checkbox" checked={rows.length > 0 && sel.size === rows.length} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
                <th>일자-No.</th><th>거래처</th><th>담당자</th><th>거래처담당자</th><th>결제방식</th><th className="num">합계</th><th>결제여부</th><th className="num">경과일</th><th>빠른 변경</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={sel.has(r.id) ? 'sel' : ''}>
                    <td className="c"><input type="checkbox" checked={sel.has(r.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n })} /></td>
                    <td><Link to={`/sales/${r.id}`}>{slipNo(r.sale_date, r.sale_no)}</Link></td>
                    <td className="ellipsis">{r.customer_name}</td><td>{empName(r.employee_id)}</td><td>{r.contact_name}</td>
                    <td className="ellipsis">{r.payment_method}</td><td className="num">{won(r.total)}</td><td className="c"><PayBadge s={r.pay_status} /></td>
                    <td className={'num ' + (days(r.sale_date) > 30 ? 'text-red bold' : '')}>{days(r.sale_date)}</td>
                    <td><button className="btn sm primary" onClick={() => setPay([r.id], '결제완료')}>결제완료</button></td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={10} className="empty">미결제/후불결제 전표가 없습니다 👍</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <div className="panel">
          <div className="panel-h">거래처별 미수금</div>
          <table className="grid">
            <thead><tr><th>거래처</th><th className="num">건수</th><th className="num">금액</th><th>최초일자</th></tr></thead>
            <tbody>
              {byCustomer.map((c) => (
                <tr key={c.name} className="clickable" onClick={() => { setCust(c.name) }}><td className="ellipsis">{c.name}</td><td className="num">{c.n}</td><td className="num">{won(c.amount)}</td><td>{c.oldest}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
