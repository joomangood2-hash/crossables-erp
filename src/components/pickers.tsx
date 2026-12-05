import { useEffect, useRef, useState } from 'react'
import { safeQ, supabase } from '../lib/supabase'
import type { Customer, Employee, Item } from '../lib/types'
import { qtyFmt, won } from '../lib/format'
import { Modal } from './ui'

export function useEmployees(includeInactive = false) {
  const [list, setList] = useState<Employee[]>([])
  useEffect(() => {
    let q = supabase.from('employees').select('*').order('sort').order('name')
    if (!includeInactive) q = q.eq('active', true)
    q.then(({ data }) => setList((data as Employee[]) ?? []))
  }, [includeInactive])
  return list
}

export function EmployeeSelect({ value, onChange, allowAll, className }: { value: number | null; onChange: (v: number | null) => void; allowAll?: boolean; className?: string }) {
  const list = useEmployees()
  return (
    <select className={'inp ' + (className ?? 'w140')} value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{allowAll ? '전체' : '선택'}</option>
      {list.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
    </select>
  )
}

/** 거래처 검색 입력 (코드/이름) */
export function CustomerPicker({ value, onSelect, placeholder, autoFocus }: {
  value: { id: number | null; name: string }; onSelect: (c: Customer | null, typedName: string) => void; placeholder?: string; autoFocus?: boolean
}) {
  const [text, setText] = useState(value.name)
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<Customer[]>([])
  const [hl, setHl] = useState(0)
  const [code, setCode] = useState('')
  const timer = useRef<number>(0)
  useEffect(() => { setText(value.name); setOpen(false) }, [value.name])
  useEffect(() => {
    if (!value.id) { setCode(''); return }
    supabase.from('customers').select('code').eq('id', value.id).maybeSingle().then(({ data }) => setCode(data?.code ?? ''))
  }, [value.id])

  const search = (q: string) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      let req = supabase.from('customers').select('*, customer_contacts(*)').eq('active', true).order('name').limit(30)
      const sq = safeQ(q); if (sq) req = req.or(`name.ilike.%${sq}%,code.ilike.%${sq}%,biz_no.ilike.%${sq}%`)
      const { data } = await req
      setList((data as Customer[]) ?? []); setHl(0); setOpen(true)
    }, 180)
  }
  const pick = (c: Customer) => { setText(c.name); setOpen(false); onSelect(c, c.name) }

  return (
    <span className="picker">
      <input className="inp w80" value={code} readOnly placeholder="코드" tabIndex={-1} />
      <input data-f="customer_name" className="inp w260" value={text} placeholder={placeholder ?? '거래처명/코드 입력 후 선택'} autoFocus={autoFocus}
        onChange={(e) => { setText(e.target.value); search(e.target.value); onSelect(null, e.target.value) }}
        onFocus={() => search(text && !value.id ? text : '')}
        onBlur={() => window.setTimeout(() => setOpen(false), 180)}
        onKeyDown={(e) => {
          if (!open) return
          if (e.key === 'ArrowDown') { e.preventDefault(); setHl((h) => Math.min(h + 1, list.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setHl((h) => Math.max(h - 1, 0)) }
          if (e.key === 'Enter' && list[hl]) { e.preventDefault(); pick(list[hl]) }
        }} />
      {open && list.length > 0 && (
        <div className="dd">
          {list.map((c, i) => (
            <div key={c.id} className={i === hl ? 'hl' : ''} onMouseDown={() => pick(c)}>
              <span className="code">{c.code}</span><span>{c.name}</span>
              {c.phone && <span className="muted">{c.phone}</span>}
            </div>
          ))}
        </div>
      )}
    </span>
  )
}

/** 품목 찾기 팝업 */
export function ItemSearchModal({ initial, onPick, onClose, trackOnly }: { initial?: string; onPick: (it: Item) => void; onClose: () => void; trackOnly?: boolean }) {
  const [q, setQ] = useState(initial ?? '')
  const [list, setList] = useState<Item[]>([])
  const [hl, setHl] = useState(0)
  useEffect(() => {
    const t = window.setTimeout(async () => {
      let req = supabase.from('item_stock').select('*').eq('active', true).order('code').limit(100)
      if (trackOnly) req = req.eq('track_stock', true)
      const sq = safeQ(q); if (sq) req = req.or(`name.ilike.%${sq}%,code.ilike.%${sq}%,spec.ilike.%${sq}%,category.ilike.%${sq}%`)
      const { data } = await req
      setList((data as Item[]) ?? []); setHl(0)
    }, 150)
    return () => window.clearTimeout(t)
  }, [q, trackOnly])
  return (
    <Modal title="품목 찾기" onClose={onClose}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <input className="inp grow" autoFocus value={q} placeholder="품목코드 / 품목명 / 규격 / 분류" onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHl((h) => Math.min(h + 1, list.length - 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setHl((h) => Math.max(h - 1, 0)) }
            if (e.key === 'Enter' && list[hl]) { e.preventDefault(); onPick(list[hl]) }
          }} />
      </div>
      <div className="tbl-wrap" style={{ maxHeight: '55vh' }}>
        <table className="grid">
          <thead><tr><th>품목코드</th><th>품목명</th><th>규격</th><th>분류</th><th className="num">판매단가</th><th>재고관리</th><th className="num">현재고</th></tr></thead>
          <tbody>
            {list.map((it, i) => (
              <tr key={it.id} className={'clickable ' + (i === hl ? 'sel' : '')} onClick={() => onPick(it)}>
                <td>{it.code}</td><td>{it.name}</td><td>{it.spec}</td><td>{it.category}</td>
                <td className="num">{won(it.sale_price)}</td>
                <td className="c">{it.track_stock ? <span className="badge stock">재고</span> : ''}</td>
                <td className={'num ' + (it.is_low ? 'text-red bold' : '')}>{it.track_stock ? qtyFmt(it.stock_qty) : '-'}</td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={7} className="empty">검색 결과가 없습니다</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="muted" style={{ marginTop: 6 }}>↑↓ 이동, Enter 선택, Esc 닫기</div>
    </Modal>
  )
}
