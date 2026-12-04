import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { errMsg, safeQ, supabase } from '../lib/supabase'
import type { Item } from '../lib/types'
import { monthStart, num, qtyFmt, slipNo, today, won } from '../lib/format'
import { exportXlsx } from '../lib/excel'
import { ItemSearchModal } from '../components/pickers'
import { PageTitle, useToast } from '../components/ui'

type PL = { item_id: number | null; code: string; name: string; spec: string; track: boolean; qty: string; unit_cost: string; amount: string; note: string }
const blank = (): PL => ({ item_id: null, code: '', name: '', spec: '', track: false, qty: '', unit_cost: '', amount: '', note: '' })
const fill = (l: PL[]) => [...l, ...Array.from({ length: Math.max(0, 5 - l.length) }, blank)]

export function PurchaseEntry() {
  const { id } = useParams()
  const pid = id && id !== 'new' ? Number(id) : null
  const nav = useNavigate()
  const toast = useToast()
  const [date, setDate] = useState(today())
  const [no, setNo] = useState<number | null>(null)
  const [supplier, setSupplier] = useState('')
  const [memo, setMemo] = useState('')
  const [lines, setLines] = useState<PL[]>(fill([]))
  const [finder, setFinder] = useState<number | null>(null)
  const [suppliers, setSuppliers] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.from('purchases').select('supplier').not('supplier', 'is', null).order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => setSuppliers([...new Set((data ?? []).map((d) => d.supplier as string))]))
  }, [])
  useEffect(() => {
    if (!pid) { setNo(null); setSupplier(''); setMemo(''); setLines(fill([])); return }
    ;(async () => {
      const { data: p } = await supabase.from('purchases').select('*').eq('id', pid).single()
      if (!p) { toast('입고 전표를 찾을 수 없습니다', true); nav('/purchases'); return }
      setDate(p.in_date); setNo(p.in_no); setSupplier(p.supplier ?? ''); setMemo(p.memo ?? '')
      const { data: ls } = await supabase.from('purchase_lines').select('*, items(code,name,spec,track_stock)').eq('purchase_id', pid).order('line_no')
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      setLines(fill((ls ?? []).map((l: any) => ({ item_id: l.item_id, code: l.items?.code, name: l.items?.name, spec: l.items?.spec ?? '', track: l.items?.track_stock,
        qty: String(Number(l.qty)), unit_cost: Number(l.unit_cost) ? String(Number(l.unit_cost)) : '', amount: Number(l.amount) ? String(Number(l.amount)) : '', note: l.note ?? '' }))))
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid])

  const set = (i: number, p: Partial<PL>, calc?: 'qty' | 'unit_cost' | 'amount') => setLines((cur) => {
    const n = [...cur]; const l = { ...n[i], ...p }
    if (calc === 'qty' || calc === 'unit_cost') l.amount = num(l.qty) && num(l.unit_cost) ? String(Math.round(num(l.qty) * num(l.unit_cost))) : l.amount
    if (calc === 'amount' && num(l.qty)) l.unit_cost = String(Math.round((num(l.amount) / num(l.qty)) * 100) / 100)
    n[i] = l; if (i === n.length - 1 && l.item_id) n.push(blank()); return n
  })
  const pick = (i: number, it: Item) => {
    set(i, { item_id: it.id, code: it.code, name: it.name, spec: it.spec ?? '', track: it.track_stock, unit_cost: Number(it.purchase_price) ? String(Number(it.purchase_price)) : '' }, 'unit_cost')
    setFinder(null)
  }
  const real = lines.filter((l) => l.item_id)
  const total = real.reduce((a, l) => a + num(l.amount), 0)

  const save = async () => {
    if (!real.length) { toast('품목을 입력하세요', true); return }
    setBusy(true)
    const { data, error } = await supabase.rpc('save_purchase', { p_id: pid, p_header: { in_date: date, supplier, memo },
      p_lines: real.map((l) => ({ item_id: l.item_id, qty: num(l.qty), unit_cost: num(l.unit_cost), amount: num(l.amount), note: l.note })) })
    setBusy(false)
    if (error) { toast('저장 실패: ' + errMsg(error), true); return }
    toast(`입고 저장 완료 (${slipNo(data.in_date, data.in_no)}) — 재고에 반영되었습니다`)
    if (pid) nav('/purchases'); else { setLines(fill([])); setMemo('') }
  }
  const del = async () => {
    if (!pid || !confirm('이 입고 전표를 삭제할까요? 입고된 재고 수량도 함께 차감됩니다.')) return
    const { error } = await supabase.from('purchases').delete().eq('id', pid)
    if (error) { toast(errMsg(error), true); return }
    toast('삭제되었습니다'); nav('/purchases')
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'F8') { e.preventDefault(); save() } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })

  return (
    <>
      <PageTitle title={pid ? '입고수정' : '입고입력 (구매/수입)'} />
      <div className="form-grid">
        <div className="f"><label className="req">입고일자</label><div><input type="date" className="inp w140" value={date} onChange={(e) => setDate(e.target.value || today())} />{no && <span>- No. <b>{no}</b></span>}</div></div>
        <div className="f"><label>공급처</label><div>
          <input className="inp w260" list="sup-list" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="예: 중국 공급처명" />
          <datalist id="sup-list">{suppliers.map((s) => <option key={s} value={s} />)}</datalist></div></div>
        <div className="f full"><label>적요</label><div><input className="inp grow" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: PI 번호, 운송장 번호" /></div></div>
      </div>
      <div style={{ height: 10 }} />
      <div className="toolbar"><span className="muted">품목 칸을 클릭해 품목을 선택하세요. 재고관리 품목만 재고 수량에 반영됩니다. 금액은 원화 기준.</span></div>
      <div className="tbl-wrap">
        <table className="grid">
          <thead><tr><th style={{ width: 34 }}></th><th style={{ width: 90 }}>품목코드</th><th>품목명</th><th>규격</th><th style={{ width: 90 }}>수량</th><th style={{ width: 100 }}>입고단가</th><th style={{ width: 120 }}>금액</th><th>비고</th><th>재고</th></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="c muted">{i + 1}</td>
                <td className="clickable" onClick={() => setFinder(i)}>{l.code || <span className="muted">찾기…</span>}</td>
                <td className="clickable" onClick={() => setFinder(i)}>{l.name}</td>
                <td>{l.spec}</td>
                <td className="cell"><input className="num" value={l.qty} onChange={(e) => set(i, { qty: e.target.value.replace(/[^\d.-]/g, '') }, 'qty')} /></td>
                <td className="cell"><input className="num" value={l.unit_cost} onChange={(e) => set(i, { unit_cost: e.target.value.replace(/[^\d.]/g, '') }, 'unit_cost')} /></td>
                <td className="cell"><input className="num" value={l.amount} onChange={(e) => set(i, { amount: e.target.value.replace(/[^\d.]/g, '') }, 'amount')} /></td>
                <td className="cell"><input value={l.note} onChange={(e) => set(i, { note: e.target.value })} /></td>
                <td className="c">{l.item_id ? (l.track ? <span className="badge stock">반영</span> : <span className="badge gray">미관리</span>) : ''}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td></td><td colSpan={3}>합계</td><td className="num">{qtyFmt(real.reduce((a, l) => a + num(l.qty), 0))}</td><td></td><td className="num">{won(total)}</td><td colSpan={2}></td></tr></tfoot>
        </table>
      </div>
      <div className="bottom-bar">
        <button className="btn primary lg" onClick={save} disabled={busy}>저장 <span className="key">(F8)</span></button>
        <Link className="btn lg" to="/purchases">리스트</Link>
        {pid && <><span style={{ flex: 1 }} /><button className="btn lg danger" onClick={del}>삭제</button></>}
      </div>
      {finder !== null && <ItemSearchModal onClose={() => setFinder(null)} onPick={(it) => pick(finder, it)} />}
    </>
  )
}

type PRow = { id: number; in_date: string; in_no: number; supplier: string | null; memo: string | null; total: number; purchase_lines: { qty: number; items: { name: string } | null }[] }

export function PurchasesList() {
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [sup, setSup] = useState('')
  const [rows, setRows] = useState<PRow[]>([])
  const toast = useToast()
  const load = async () => {
    let q = supabase.from('purchases').select('*, purchase_lines(qty, items(name))').gte('in_date', from).lte('in_date', to).order('in_date', { ascending: false }).order('in_no', { ascending: false })
    const s = safeQ(sup); if (s) q = q.ilike('supplier', `%${s}%`)
    const { data, error } = await q
    if (error) toast(errMsg(error), true)
    setRows((data as PRow[]) ?? [])
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [])
  return (
    <>
      <PageTitle title="입고조회"><Link className="btn primary" to="/purchases/new">+ 입고입력</Link></PageTitle>
      <form className="filters" onSubmit={(e) => { e.preventDefault(); load() }}>
        <span><label>기간</label><input type="date" className="inp w140" value={from} onChange={(e) => setFrom(e.target.value)} /> ~ <input type="date" className="inp w140" value={to} onChange={(e) => setTo(e.target.value)} /></span>
        <span><label>공급처</label><input className="inp w160" value={sup} onChange={(e) => setSup(e.target.value)} /></span>
        <button className="btn primary">검색</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={() => exportXlsx(`입고현황_${from}_${to}`, ['일자-No.', '공급처', '품목', '총수량', '금액', '적요'],
          rows.map((r) => [slipNo(r.in_date, r.in_no), r.supplier, r.purchase_lines.map((l) => l.items?.name).join(', '), r.purchase_lines.reduce((a, l) => a + Number(l.qty), 0), Number(r.total), r.memo]))}>엑셀</button>
      </form>
      <div className="tbl-wrap">
        <table className="grid">
          <thead><tr><th>일자-No.</th><th>공급처</th><th>품목</th><th className="num">총수량</th><th className="num">금액</th><th>적요</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}><td><Link to={`/purchases/${r.id}`}>{slipNo(r.in_date, r.in_no)}</Link></td><td>{r.supplier}</td>
                <td className="ellipsis">{r.purchase_lines[0]?.items?.name}{r.purchase_lines.length > 1 ? ` 외 ${r.purchase_lines.length - 1}건` : ''}</td>
                <td className="num">{qtyFmt(r.purchase_lines.reduce((a, l) => a + Number(l.qty), 0))}</td><td className="num">{won(r.total)}</td><td className="ellipsis">{r.memo}</td></tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="empty">입고 내역이 없습니다</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
