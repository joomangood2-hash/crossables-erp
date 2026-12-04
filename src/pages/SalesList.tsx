import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { fetchSaleLines, type SaleFilter } from '../lib/queries'
import type { LineView } from '../lib/types'
import { addDays, monthStart, qtyFmt, slipNo, today, won } from '../lib/format'
import { exportCsv, exportXlsx } from '../lib/excel'
import { errMsg } from '../lib/supabase'
import { PAY_STATUSES } from '../lib/options'
import { EmployeeSelect } from '../components/pickers'
import { PageTitle, PayBadge, useToast } from '../components/ui'

const KEY = 'erp-sales-filter'
const init = (): SaleFilter => {
  const saved = sessionStorage.getItem(KEY)
  if (saved) return JSON.parse(saved)
  return { from: monthStart(), to: today(), customer: '', contact: '', employee_id: null, item: '', pay_status: '', payment: '', memo: '' }
}

export default function SalesList() {
  const [f, setF] = useState<SaleFilter>(init)
  const [rows, setRows] = useState<LineView[]>([])
  const [truncated, setTruncated] = useState(false)
  const [mode, setMode] = useState<'line' | 'slip'>((localStorage.getItem('erp-sales-mode') as 'line') ?? 'line')
  const [loading, setLoading] = useState(false)
  const toast = useToast()
  const nav = useNavigate()

  const run = async (ff = f) => {
    setLoading(true); sessionStorage.setItem(KEY, JSON.stringify(ff))
    try { const r = await fetchSaleLines(ff); setRows(r.rows); setTruncated(r.truncated) } catch (e) { toast(errMsg(e), true) }
    setLoading(false)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { run() }, [])

  const slips = useMemo(() => {
    const m = new Map<number, { first: LineView; n: number; qty: number; supply: number; vat: number; amount: number; names: string[] }>()
    for (const r of rows) {
      const s = m.get(r.sale_id) ?? { first: r, n: 0, qty: 0, supply: 0, vat: 0, amount: 0, names: [] }
      s.n++; s.qty += Number(r.qty); s.supply += Number(r.supply); s.vat += Number(r.vat); s.amount += Number(r.amount); s.names.push(r.item_name)
      m.set(r.sale_id, s)
    }
    return [...m.values()]
  }, [rows])
  const tot = useMemo(() => rows.reduce((a, r) => ({ qty: a.qty + Number(r.qty), supply: a.supply + Number(r.supply), vat: a.vat + Number(r.vat), amount: a.amount + Number(r.amount) }), { qty: 0, supply: 0, vat: 0, amount: 0 }), [rows])

  const header = ['일자-No.', '거래처명', '사원(담당)명', '거래처담당자', '품목코드', '품목명(규격)', '결제방식', '수량', '단가', '공급가액', '부가세', '합계', '결제여부명', '적요', '발송일', '배송방법']
  const data = () => rows.map((r) => [slipNo(r.sale_date, r.sale_no), r.customer_name, r.employee_name, r.contact_name, r.item_code, r.item_name + (r.spec ? ` [${r.spec}]` : ''),
    r.payment_method, Number(r.qty), Number(r.unit_price), Number(r.supply), Number(r.vat), Number(r.amount), r.pay_status, r.memo, r.ship_date, r.ship_method])
  const fname = `판매현황_${f.from}_${f.to}`

  const quick = (from: string, to: string) => { const n = { ...f, from, to }; setF(n); run(n) }
  const d = new Date()
  const lastMonth = new Date(d.getFullYear(), d.getMonth() - 1, 1)

  return (
    <>
      <PageTitle title="판매조회">
        <Link className="btn primary" to="/sales/new">+ 판매입력</Link>
      </PageTitle>
      <form className="filters" onSubmit={(e) => { e.preventDefault(); run() }}>
        <span><label>기간</label>
          <input type="date" className="inp w140" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /> ~{' '}
          <input type="date" className="inp w140" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </span>
        <span style={{ display: 'flex', gap: 3 }}>
          <button type="button" className="btn sm" onClick={() => quick(today(), today())}>오늘</button>
          <button type="button" className="btn sm" onClick={() => quick(addDays(today(), -6), today())}>7일</button>
          <button type="button" className="btn sm" onClick={() => quick(monthStart(), today())}>이번달</button>
          <button type="button" className="btn sm" onClick={() => quick(monthStart(lastMonth), addDays(monthStart(), -1))}>지난달</button>
          <button type="button" className="btn sm" onClick={() => quick(`${d.getFullYear()}-01-01`, today())}>올해</button>
        </span>
        <span><label>거래처</label><input className="inp w160" value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} /></span>
        <span><label>거래처 담당자</label><input className="inp w120" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></span>
        <span><label>담당자</label><EmployeeSelect allowAll className="w100" value={f.employee_id} onChange={(v) => setF({ ...f, employee_id: v })} /></span>
        <span><label>품목</label><input className="inp w160" placeholder="품목명/코드/규격" value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} /></span>
        <span><label>결제여부</label>
          <select className="inp w100" value={f.pay_status} onChange={(e) => setF({ ...f, pay_status: e.target.value })}>
            <option value="">전체</option>{PAY_STATUSES.map((p) => <option key={p}>{p}</option>)}
          </select></span>
        <span><label>결제방식</label><input className="inp w100" value={f.payment} onChange={(e) => setF({ ...f, payment: e.target.value })} /></span>
        <span><label>적요</label><input className="inp w100" value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} /></span>
        <button className="btn primary" disabled={loading}>{loading ? '검색 중…' : '검색'}</button>
        <button type="button" className="btn" onClick={() => { const n = { ...init(), customer: '', contact: '', employee_id: null, item: '', pay_status: '', payment: '', memo: '', from: monthStart(), to: today() }; setF(n); run(n) }}>초기화</button>
      </form>

      <div className="toolbar">
        <label className="radio"><input type="radio" checked={mode === 'line'} onChange={() => { setMode('line'); localStorage.setItem('erp-sales-mode', 'line') }} />품목별</label>
        <label className="radio"><input type="radio" checked={mode === 'slip'} onChange={() => { setMode('slip'); localStorage.setItem('erp-sales-mode', 'slip') }} />전표별</label>
        <span className="muted">전표 {slips.length.toLocaleString()}건 · 품목 {rows.length.toLocaleString()}행 · 합계 <b className="text-blue">{won(tot.amount)}</b>원{truncated && ' (5,000행까지만 표시 — 기간을 좁혀주세요)'}</span>
        <span style={{ flex: 1 }} />
        <button className="btn sm" onClick={() => exportXlsx(fname, header, data(), '판매현황')} disabled={!rows.length}>엑셀(xlsx)</button>
        <button className="btn sm" onClick={() => exportCsv(fname, header, data())} disabled={!rows.length}>CSV</button>
      </div>
      <div className="tbl-wrap" style={{ maxHeight: 'calc(100vh - 290px)' }}>
        {mode === 'line' ? (
          <table className="grid">
            <thead><tr><th>일자-No.</th><th>거래처명</th><th>담당자</th><th>거래처담당자</th><th>품목명(규격)</th><th>결제방식</th>
              <th className="num">수량</th><th className="num">단가</th><th className="num">공급가액</th><th className="num">부가세</th><th className="num">합계</th><th>결제여부</th><th>적요</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.line_id} className="clickable" onDoubleClick={() => nav(`/sales/${r.sale_id}`)}>
                  <td><Link to={`/sales/${r.sale_id}`}>{slipNo(r.sale_date, r.sale_no)}</Link></td>
                  <td className="ellipsis">{r.customer_name}</td><td>{r.employee_name}</td><td>{r.contact_name}</td>
                  <td className="ellipsis" title={r.item_name}>{r.item_name}{r.spec ? ` [${r.spec}]` : ''}</td><td>{r.payment_method}</td>
                  <td className="num">{qtyFmt(r.qty)}</td><td className="num">{won(r.unit_price)}</td><td className="num">{won(r.supply)}</td>
                  <td className="num">{won(r.vat)}</td><td className="num">{won(r.amount)}</td><td className="c"><PayBadge s={r.pay_status} /></td>
                  <td className="ellipsis">{r.memo}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={13} className="empty">{loading ? '불러오는 중…' : '조회 결과가 없습니다'}</td></tr>}
            </tbody>
            {rows.length > 0 && <tfoot><tr><td colSpan={6}>합계</td><td className="num">{qtyFmt(tot.qty)}</td><td></td><td className="num">{won(tot.supply)}</td><td className="num">{won(tot.vat)}</td><td className="num">{won(tot.amount)}</td><td colSpan={2}></td></tr></tfoot>}
          </table>
        ) : (
          <table className="grid">
            <thead><tr><th>일자-No.</th><th>거래처명</th><th>담당자</th><th>거래처담당자</th><th>품목</th><th>결제방식</th>
              <th className="num">공급가액</th><th className="num">부가세</th><th className="num">합계</th><th>결제여부</th><th>발송일</th><th>배송방법</th><th>적요</th></tr></thead>
            <tbody>
              {slips.map(({ first: r, n, supply, vat, amount, names }) => (
                <tr key={r.sale_id} className="clickable" onDoubleClick={() => nav(`/sales/${r.sale_id}`)}>
                  <td><Link to={`/sales/${r.sale_id}`}>{slipNo(r.sale_date, r.sale_no)}</Link></td>
                  <td className="ellipsis">{r.customer_name}</td><td>{r.employee_name}</td><td>{r.contact_name}</td>
                  <td className="ellipsis" title={names.join(', ')}>{names[0]}{n > 1 ? ` 외 ${n - 1}건` : ''}</td><td>{r.payment_method}</td>
                  <td className="num">{won(supply)}</td><td className="num">{won(vat)}</td><td className="num">{won(amount)}</td>
                  <td className="c"><PayBadge s={r.pay_status} /></td><td>{r.ship_date}</td><td>{r.ship_method}</td><td className="ellipsis">{r.memo}</td>
                </tr>
              ))}
              {!slips.length && <tr><td colSpan={13} className="empty">{loading ? '불러오는 중…' : '조회 결과가 없습니다'}</td></tr>}
            </tbody>
            {slips.length > 0 && <tfoot><tr><td colSpan={6}>합계</td><td className="num">{won(tot.supply)}</td><td className="num">{won(tot.vat)}</td><td className="num">{won(tot.amount)}</td><td colSpan={4}></td></tr></tfoot>}
          </table>
        )}
      </div>
      <p className="muted">※ 품목 검색 시 해당 품목이 포함된 행만 표시됩니다. 일자-No. 클릭(또는 행 더블클릭) 시 전표 수정/삭제 화면으로 이동합니다.</p>
    </>
  )
}
