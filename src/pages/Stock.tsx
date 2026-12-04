import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { errMsg, safeQ, supabase } from '../lib/supabase'
import type { Item } from '../lib/types'
import { addDays, monthStart, num, qtyFmt, slipNo, today, won } from '../lib/format'
import { exportXlsx } from '../lib/excel'
import { Modal, PageTitle, useToast } from '../components/ui'
import { ItemSearchModal } from '../components/pickers'

export function StockStatus() {
  const [rows, setRows] = useState<Item[]>([])
  const [q, setQ] = useState('')
  const [onlyLow, setOnlyLow] = useState(false)
  const [adj, setAdj] = useState<Item | null>(null)
  const toast = useToast()
  const load = async () => {
    let r = supabase.from('item_stock').select('*').eq('track_stock', true).eq('active', true).order('category').order('code')
    const s = safeQ(q); if (s) r = r.or(`name.ilike.%${s}%,code.ilike.%${s}%,category.ilike.%${s}%`)
    if (onlyLow) r = r.eq('is_low', true)
    const { data, error } = await r
    if (error) toast(errMsg(error), true)
    setRows((data as Item[]) ?? [])
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [onlyLow])
  const low = rows.filter((r) => r.is_low).length
  const value = rows.reduce((a, r) => a + Number(r.stock_qty) * Number(r.purchase_price), 0)
  return (
    <>
      <PageTitle title="재고현황">
        <Link className="btn primary" to="/purchases/new">+ 입고입력</Link>
      </PageTitle>
      <form className="filters" onSubmit={(e) => { e.preventDefault(); load() }}>
        <span><label>품목</label><input className="inp w200" value={q} onChange={(e) => setQ(e.target.value)} placeholder="품목명/코드/분류" /></span>
        <label className="radio"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />안전재고 이하만</label>
        <button className="btn primary">검색</button>
        <span className="muted">재고관리 품목 {rows.length}개 · 부족 <b className="text-red">{low}</b>개 · 재고금액(원가) {won(value)}원</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={() => exportXlsx('재고현황_' + today(), ['품목코드', '품목명', '규격', '분류', '현재고', '안전재고', '단위', '원가', '재고금액'],
          rows.map((r) => [r.code, r.name, r.spec, r.category, Number(r.stock_qty), Number(r.safety_stock), r.unit, Number(r.purchase_price), Number(r.stock_qty) * Number(r.purchase_price)]))}>엑셀</button>
      </form>
      <div className="tbl-wrap">
        <table className="grid">
          <thead><tr><th>품목코드</th><th>품목명</th><th>규격</th><th>분류</th><th className="num">현재고</th><th className="num">안전재고</th><th>단위</th><th>상태</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.code}</td><td>{r.name}</td><td>{r.spec}</td><td>{r.category}</td>
                <td className={'num bold ' + (Number(r.stock_qty) < 0 || r.is_low ? 'text-red' : '')}>{qtyFmt(r.stock_qty)}</td>
                <td className="num">{qtyFmt(r.safety_stock)}</td><td>{r.unit}</td>
                <td className="c">{Number(r.stock_qty) < 0 ? <span className="badge wait">마이너스</span> : r.is_low ? <span className="badge wait">부족</span> : <span className="badge ok">정상</span>}</td>
                <td><button className="btn sm" onClick={() => setAdj(r)}>재고조정</button> <Link className="btn sm" to={`/stock/moves?item=${r.id}`}>수불내역</Link></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={9} className="empty">재고관리 품목이 없습니다. 품목등록에서 "재고관리"를 체크하세요.</td></tr>}
          </tbody>
        </table>
      </div>
      {adj && <AdjustModal item={adj} onClose={() => setAdj(null)} onDone={() => { setAdj(null); load() }} />}
    </>
  )
}

function AdjustModal({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<'count' | 'delta'>('count')
  const [v, setV] = useState('')
  const [date, setDate] = useState(today())
  const [memo, setMemo] = useState('')
  const toast = useToast()
  const cur = Number(item.stock_qty)
  const delta = mode === 'count' ? num(v) - cur : num(v)
  const save = async () => {
    if (v === '' || delta === 0) { toast('변경할 수량이 없습니다', true); return }
    const { error } = await supabase.from('stock_moves').insert({ item_id: item.id, move_date: date, move_type: '조정', qty: delta, memo: memo || (mode === 'count' ? '실사 재고 조정' : '재고 조정') })
    if (error) { toast(errMsg(error), true); return }
    toast('재고가 조정되었습니다'); onDone()
  }
  return (
    <Modal size="sm" title={`재고조정 — ${item.name}`} onClose={onClose} footer={<><button className="btn primary" onClick={save}>저장</button><button className="btn" onClick={onClose}>취소</button></>}>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        <div className="f"><label>현재고</label><div><b>{qtyFmt(cur)}</b> {item.unit}</div></div>
        <div className="f"><label>방식</label><div>
          <label className="radio"><input type="radio" checked={mode === 'count'} onChange={() => setMode('count')} />실사수량 입력</label>
          <label className="radio"><input type="radio" checked={mode === 'delta'} onChange={() => setMode('delta')} />증감 입력(±)</label>
        </div></div>
        <div className="f"><label>{mode === 'count' ? '실사수량' : '증감수량'}</label><div><input className="inp w120" autoFocus value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.-]/g, ''))} /> <span className="muted">조정량 {delta > 0 ? '+' : ''}{qtyFmt(delta)}</span></div></div>
        <div className="f"><label>일자</label><div><input type="date" className="inp w140" value={date} onChange={(e) => setDate(e.target.value)} /></div></div>
        <div className="f"><label>사유</label><div><input className="inp grow" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 실사, 불량 폐기, 샘플 사용" /></div></div>
      </div>
    </Modal>
  )
}

type Move = { id: number; move_date: string; move_type: string; qty: number; memo: string | null; sale_id: number | null; purchase_id: number | null; created_at: string
  sales?: { sale_no: number; customer_name: string } | null; purchases?: { in_no: number; supplier: string | null } | null }

export function StockMoves() {
  const [sp, setSp] = useSearchParams()
  const [item, setItem] = useState<Item | null>(null)
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [moves, setMoves] = useState<Move[]>([])
  const [opening, setOpening] = useState(0)
  const [finder, setFinder] = useState(false)
  const toast = useToast()
  const itemId = Number(sp.get('item')) || null

  useEffect(() => {
    if (!itemId) { setItem(null); return }
    supabase.from('item_stock').select('*').eq('id', itemId).single().then(({ data }) => setItem(data as Item))
  }, [itemId])

  useEffect(() => {
    if (!itemId) return
    ;(async () => {
      const { data: before } = await supabase.from('stock_moves').select('qty').eq('item_id', itemId).lt('move_date', from)
      setOpening((before ?? []).reduce((a, r) => a + Number(r.qty), 0))
      const { data, error } = await supabase.from('stock_moves').select('*, sales(sale_no, customer_name), purchases(in_no, supplier)')
        .eq('item_id', itemId).gte('move_date', from).lte('move_date', to).order('move_date').order('id')
      if (error) toast(errMsg(error), true)
      setMoves((data as Move[]) ?? [])
    })()
  }, [itemId, from, to, toast])

  const withBal = useMemo(() => { let b = opening; return moves.map((m) => { b += Number(m.qty); return { ...m, bal: b } }) }, [moves, opening])
  const inSum = moves.filter((m) => m.qty > 0).reduce((a, m) => a + Number(m.qty), 0)
  const outSum = moves.filter((m) => m.qty < 0).reduce((a, m) => a - Number(m.qty), 0)

  return (
    <>
      <PageTitle title="재고수불부" />
      <div className="filters">
        <span><label>품목</label>
          <input className="inp w260" readOnly value={item ? `[${item.code}] ${item.name}` : ''} placeholder="품목을 선택하세요" onClick={() => setFinder(true)} />
          <button className="btn sm" onClick={() => setFinder(true)}>찾기</button></span>
        <span><label>기간</label><input type="date" className="inp w140" value={from} onChange={(e) => setFrom(e.target.value)} /> ~ <input type="date" className="inp w140" value={to} onChange={(e) => setTo(e.target.value)} /></span>
        <button className="btn sm" onClick={() => { setFrom(addDays(today(), -365)); setTo(today()) }}>최근 1년</button>
        {item && <span className="muted">현재고 <b>{qtyFmt(item.stock_qty)}</b> {item.unit}</span>}
      </div>
      {item ? (
        <div className="tbl-wrap">
          <table className="grid">
            <thead><tr><th>일자</th><th>구분</th><th>전표/거래처</th><th className="num">입고</th><th className="num">출고</th><th className="num">재고</th><th>비고</th></tr></thead>
            <tbody>
              <tr><td>{from}</td><td colSpan={4} className="muted">이월 재고</td><td className="num bold">{qtyFmt(opening)}</td><td></td></tr>
              {withBal.map((m) => (
                <tr key={m.id}>
                  <td>{m.move_date}</td><td>{m.move_type}</td>
                  <td>{m.sale_id ? <Link to={`/sales/${m.sale_id}`}>{slipNo(m.move_date, m.sales?.sale_no ?? 0)} {m.sales?.customer_name}</Link>
                    : m.purchase_id ? <Link to={`/purchases/${m.purchase_id}`}>입고 {slipNo(m.move_date, m.purchases?.in_no ?? 0)} {m.purchases?.supplier}</Link> : ''}</td>
                  <td className="num">{m.qty > 0 ? qtyFmt(m.qty) : ''}</td><td className="num">{m.qty < 0 ? qtyFmt(-m.qty) : ''}</td>
                  <td className="num bold">{qtyFmt(m.bal)}</td><td>{m.memo}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={3}>기간 합계</td><td className="num">{qtyFmt(inSum)}</td><td className="num">{qtyFmt(outSum)}</td><td className="num">{qtyFmt(opening + inSum - outSum)}</td><td></td></tr></tfoot>
          </table>
        </div>
      ) : <div className="panel empty">품목을 선택하면 입고·판매·조정 내역과 재고 잔량을 보여줍니다.</div>}
      {finder && <ItemSearchModal trackOnly onClose={() => setFinder(false)} onPick={(it) => { setFinder(false); setSp({ item: String(it.id) }) }} />}
    </>
  )
}
