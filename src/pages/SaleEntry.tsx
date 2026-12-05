import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { errMsg, supabase } from '../lib/supabase'
import type { Contact, Customer, Item, LineView, PayStatus, Sale, SaleLine } from '../lib/types'
import { dt, num, qtyFmt, slipNo, today, won } from '../lib/format'
import { emptyLine, isBlank, recalc, TAX_TYPES, type CalcField } from '../lib/calc'
import { EVIDENCE, PAY_STATUSES, PAYMENT_METHODS, SHIP_METHODS } from '../lib/options'
import {
  buildChecks, linesFromParsed, parseChatOrders, pickUnique, rankCustomers, rankItems,
  type FocusTarget, type PasteMeta,
} from '../lib/chatOrder'
import { CustomerPicker, EmployeeSelect, ItemSearchModal } from '../components/pickers'
import { Modal, PageTitle, PayBadge, useToast } from '../components/ui'

type Header = {
  sale_date: string; customer_id: number | null; customer_name: string; employee_id: number | null
  payment_method: string; tax_type: string; memo: string; evidence: string; contact_name: string
  ship_date: string; ship_method: string; pay_status: PayStatus; paid_date: string
}
const newHeader = (date = today()): Header => ({
  sale_date: date, customer_id: null, customer_name: '', employee_id: null, payment_method: '', tax_type: '부가세율 적용',
  memo: '', evidence: '', contact_name: '', ship_date: '', ship_method: '', pay_status: '결제완료', paid_date: '',
})
const ROWS = 6
const fill = (ls: SaleLine[]) => [...ls, ...Array.from({ length: Math.max(0, ROWS - ls.length) }, emptyLine)]
const COLS = ['item_code', 'item_name', 'spec', 'qty', 'unit_price', 'unit_price_vat', 'supply', 'vat', 'amount', 'note'] as const

export default function SaleEntry() {
  const { id } = useParams()
  const saleId = id && id !== 'new' ? Number(id) : null
  const nav = useNavigate()
  const toast = useToast()
  const [h, setH] = useState<Header>(newHeader())
  const [lines, setLines] = useState<SaleLine[]>(fill([]))
  const [saved, setSaved] = useState<Sale | null>(null)
  const [nextNo, setNextNo] = useState<number | null>(null)
  const [contacts, setContacts] = useState<Contact[]>([])
  const [cur, setCur] = useState(0)
  const [focus, setFocus] = useState<string>('')
  const [finder, setFinder] = useState<{ row: number; q: string } | null>(null)
  const [history, setHistory] = useState<LineView[] | null>(null)
  const [profit, setProfit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [names, setNames] = useState<Record<string, string>>({})
  const gridRef = useRef<HTMLTableElement>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [paste, setPaste] = useState<PasteMeta>(null)
  const [itemChoices, setItemChoices] = useState<Record<number, Item[]>>({})
  const [customerChoices, setCustomerChoices] = useState<Customer[]>([])
  const [masters, setMasters] = useState<{ items: Item[]; customers: Customer[] }>({ items: [], customers: [] })
  const [dups, setDups] = useState<{ id: number; sale_no: number; sale_date: string; total: number }[]>([])
  const pasteTa = useRef<HTMLTextAreaElement>(null)

  // 기존 전표 로드
  useEffect(() => {
    if (!saleId) { setSaved(null); setH(newHeader()); setLines(fill([])); return }
    ;(async () => {
      const { data: s, error } = await supabase.from('sales').select('*').eq('id', saleId).single()
      if (error || !s) { toast('전표를 찾을 수 없습니다', true); nav('/sales'); return }
      const { data: ls } = await supabase.from('sale_lines').select('*, items(track_stock, purchase_price)').eq('sale_id', saleId).order('line_no')
      const sale = s as Sale
      setSaved(sale)
      setH({
        sale_date: sale.sale_date, customer_id: sale.customer_id, customer_name: sale.customer_name, employee_id: sale.employee_id,
        payment_method: sale.payment_method ?? '', tax_type: sale.tax_type, memo: sale.memo ?? '', evidence: sale.evidence ?? '',
        contact_name: sale.contact_name ?? '', ship_date: sale.ship_date ?? '', ship_method: sale.ship_method ?? '',
        pay_status: sale.pay_status, paid_date: sale.paid_date ?? '',
      })
      const str = (v: unknown) => (v === null || v === undefined || Number(v) === 0 ? '' : String(Number(v)))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mapped: SaleLine[] = (ls ?? []).map((l: any) => ({
        item_id: l.item_id, item_code: l.item_code ?? '', item_name: l.item_name, spec: l.spec ?? '',
        qty: str(l.qty), unit_price: str(l.unit_price), unit_price_vat: str(l.unit_price_vat), supply: str(l.supply), vat: str(l.vat), amount: str(l.amount),
        note: l.note ?? '', track_stock: l.items?.track_stock ?? false, purchase_price: Number(l.items?.purchase_price ?? 0),
      }))
      setLines(fill(mapped))
      refreshStock(mapped)
      const ids = [sale.created_by, sale.updated_by].filter(Boolean) as string[]
      if (ids.length) {
        const { data: ps } = await supabase.from('profiles').select('id,name,email').in('id', ids)
        setNames(Object.fromEntries((ps ?? []).map((p) => [p.id, p.name || p.email])))
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saleId])

  // 다음 전표번호 미리보기
  useEffect(() => {
    if (saved && saved.sale_date === h.sale_date) { setNextNo(saved.sale_no); return }
    supabase.from('sales').select('sale_no').eq('sale_date', h.sale_date).order('sale_no', { ascending: false }).limit(1)
      .then(({ data }) => setNextNo((data?.[0]?.sale_no ?? 0) + 1))
  }, [h.sale_date, saved])

  // 거래처 담당자 목록
  useEffect(() => {
    if (!h.customer_id) { setContacts([]); return }
    supabase.from('customer_contacts').select('*').eq('customer_id', h.customer_id).order('name').then(({ data }) => setContacts((data as Contact[]) ?? []))
  }, [h.customer_id])

  useEffect(() => {
    Promise.all([
      supabase.from('item_stock').select('*').eq('active', true).order('name').limit(2000),
      supabase.from('customers').select('*').eq('active', true).order('name').limit(2000),
    ]).then(([it, cu]) => setMasters({ items: (it.data as Item[]) ?? [], customers: (cu.data as Customer[]) ?? [] }))
  }, [])

  useEffect(() => {
    if (pasteOpen) window.setTimeout(() => pasteTa.current?.focus(), 30)
  }, [pasteOpen])

  const refreshStock = async (ls: SaleLine[] = lines) => {
    const ids = [...new Set(ls.filter((l) => l.item_id).map((l) => l.item_id!))]
    if (!ids.length) return
    const { data } = await supabase.from('item_stock').select('id, stock_qty, track_stock').in('id', ids)
    const m = new Map((data ?? []).map((d) => [d.id, d]))
    setLines((cur) => cur.map((l) => (l.item_id && m.has(l.item_id) ? { ...l, track_stock: m.get(l.item_id)!.track_stock, stock_qty: Number(m.get(l.item_id)!.stock_qty) } : l)))
  }

  const setLine = (i: number, patch: Partial<SaleLine>, calc?: CalcField) => {
    setLines((cur) => {
      const next = [...cur]
      let l = { ...next[i], ...patch }
      if (calc) l = recalc(l, calc, h.tax_type)
      next[i] = l
      if (i === next.length - 1 && !isBlank(l)) next.push(emptyLine())
      return next
    })
    if (paste && 'qty' in patch) setPaste((m) => m && ({ ...m, qtyGuessedRows: m.qtyGuessedRows.filter((r) => r !== i) }))
    if (paste && ('unit_price' in patch || 'unit_price_vat' in patch || 'amount' in patch)) {
      setPaste((m) => m && ({ ...m, priceFromTotalRows: m.priceFromTotalRows.filter((r) => r !== i) }))
    }
  }

  const applyItem = (row: number, it: Item) => {
    setLines((cur) => {
      const next = [...cur]
      let l: SaleLine = {
        ...next[row], item_id: it.id, item_code: it.code, item_name: it.name, spec: it.spec ?? '',
        track_stock: it.track_stock, stock_qty: it.stock_qty !== undefined ? Number(it.stock_qty) : null, purchase_price: Number(it.purchase_price),
      }
      if (num(l.amount)) l = recalc(l, 'amount', h.tax_type)
      else {
        if (!num(l.unit_price) && Number(it.sale_price) > 0) l.unit_price = String(Number(it.sale_price))
        if (!l.qty) l.qty = '1'
        l = recalc(l, 'unit_price', h.tax_type)
      }
      next[row] = l
      if (row === next.length - 1) next.push(emptyLine())
      return next
    })
    setFinder(null)
    window.setTimeout(() => focusCell(row, 'qty'), 30)
  }

  const lookupCode = async (row: number) => {
    const l = lines[row]
    const code = l.item_code.trim()
    if (!code || (l.item_id && code === l.item_code)) return
    const { data } = await supabase.from('item_stock').select('*').eq('active', true).ilike('code', code).limit(1)
    if (data?.[0]) applyItem(row, data[0] as Item)
    else setFinder({ row, q: code })
  }

  const focusCell = (row: number, col: string) => {
    const el = gridRef.current?.querySelector<HTMLInputElement>(`input[data-r="${row}"][data-c="${col}"]`)
    el?.focus(); el?.select()
  }

  const onCellKey = (e: React.KeyboardEvent<HTMLInputElement>, row: number, col: (typeof COLS)[number]) => {
    if (e.key === 'F2' || (e.key === 'Enter' && col === 'item_name' && !lines[row].item_id && !lines[row].item_name)) {
      e.preventDefault(); setFinder({ row, q: col === 'item_code' ? lines[row].item_code : lines[row].item_name }); return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (col === 'item_code' && lines[row].item_code && !lines[row].item_id) { lookupCode(row); return }
      const idx = COLS.indexOf(col)
      if (idx < COLS.length - 1) focusCell(row, COLS[idx + 1])
      else focusCell(row + 1, 'item_code')
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); focusCell(row + 1, col) }
    if (e.key === 'ArrowUp') { e.preventDefault(); focusCell(row - 1, col) }
  }

  const totals = useMemo(() => lines.reduce((a, l) => ({
    qty: a.qty + num(l.qty), supply: a.supply + num(l.supply), vat: a.vat + num(l.vat), amount: a.amount + num(l.amount),
  }), { qty: 0, supply: 0, vat: 0, amount: 0 }), [lines])

  const checks = useMemo(() => {
    const pasteForChecks: PasteMeta = paste && paste.shipDateVague && h.ship_date ? { ...paste, shipDateVague: false } : paste
    return buildChecks({
      customerName: h.customer_name, customerId: h.customer_id, shipDate: h.ship_date, payStatus: h.pay_status,
      paymentMethod: h.payment_method, saleDate: h.sale_date, lines, lineAmountTotal: totals.amount,
      savedId: saved?.id, paste: pasteForChecks, duplicates: dups, itemChoices, customerChoices,
    })
  }, [h.customer_name, h.customer_id, h.ship_date, h.pay_status, h.payment_method, h.sale_date, lines, totals.amount, saved?.id, paste, dups, itemChoices, customerChoices])

  useEffect(() => {
    if (!h.customer_name.trim() || !totals.amount) { setDups([]); return }
    let q = supabase.from('sales').select('id,sale_no,sale_date,total').eq('sale_date', h.sale_date).eq('total', totals.amount)
    q = h.customer_id ? q.eq('customer_id', h.customer_id) : q.eq('customer_name', h.customer_name)
    const t = window.setTimeout(() => {
      q.then(({ data }) => setDups(((data ?? []) as { id: number; sale_no: number; sale_date: string; total: number }[]).filter((d) => d.id !== saved?.id)))
    }, 300)
    return () => window.clearTimeout(t)
  }, [h.customer_name, h.customer_id, h.sale_date, totals.amount, saved?.id])

  const focusTarget = (f?: FocusTarget) => {
    if (!f) return
    if (f.field) {
      const el = document.querySelector<HTMLInputElement>(`[data-f="${f.field}"]`)
      el?.focus()
      if (f.field === 'pay_status') el?.scrollIntoView({ block: 'center' })
    }
    if (f.row != null && f.col) { setCur(f.row); window.setTimeout(() => focusCell(f.row!, f.col!), 30) }
  }

  const applyParsedOrder = (text: string) => {
    const { orders, error } = parseChatOrders(text, { today: h.sale_date || today() })
    if (!orders.length) { toast(error || '주문 글을 읽지 못했습니다', true); return }
    const order = orders[0]
    const cuRank = rankCustomers(order.customerRaw, masters.customers)
    const cuPick = pickUnique(cuRank)
    const cuChoices = cuPick.unique ? [] : (cuPick.ambiguous.length ? cuPick.ambiguous : cuRank.slice(0, 6).map((r) => r.item))
    setCustomerChoices(cuChoices)
    setH((x) => ({
      ...x,
      customer_id: cuPick.unique?.id ?? null,
      customer_name: cuPick.unique?.name ?? order.customerRaw,
      payment_method: order.paymentMethod || x.payment_method,
      pay_status: order.payStatus ?? x.pay_status,
      evidence: order.evidence || x.evidence,
      ship_date: order.shipDate,
      memo: order.memo,
    }))
    const choices: Record<number, Item[]> = {}
    const qtyGuessedRows: number[] = []
    const priceFromTotalRows: number[] = []
    const built: SaleLine[] = order.items.map((it, i) => {
      let l = linesFromParsed({ ...order, items: [it] }, h.tax_type)[0]
      const ranked = rankItems(it.rawName, masters.items)
      const pick = pickUnique(ranked)
      if (pick.unique) {
        l = {
          ...l, item_id: pick.unique.id, item_code: pick.unique.code, item_name: pick.unique.name,
          spec: l.spec || pick.unique.spec || '', track_stock: pick.unique.track_stock,
          stock_qty: pick.unique.stock_qty !== undefined ? Number(pick.unique.stock_qty) : null,
          purchase_price: Number(pick.unique.purchase_price),
        }
        if (num(l.amount)) l = recalc(l, 'amount', h.tax_type)
      } else {
        choices[i] = pick.ambiguous.length ? pick.ambiguous : ranked.slice(0, 6).map((r) => r.item)
      }
      if (it.qtyGuessed) qtyGuessedRows.push(i)
      if (it.priceFromTotal) priceFromTotalRows.push(i)
      return l
    })
    setItemChoices(choices)
    setLines(fill(built))
    setPaste({
      raw: text.trim(), statedTotal: order.statedTotal, qtyGuessedRows, priceFromTotalRows,
      shipDateVague: order.shipDateVague, shipDateRaw: order.shipDateRaw,
      payUnclearAtPaste: order.payUnclear, orderCount: orders.length,
    })
    setPasteOpen(false)
    refreshStock(built)
    toast('붙여넣은 글로 칸을 채웠습니다. 확인하고 저장하세요')
  }

  const changeTax = (t: string) => {
    setH((x) => ({ ...x, tax_type: t }))
    setLines((cur) => cur.map((l) => (isBlank(l) ? l : recalc(l, num(l.unit_price) ? 'unit_price' : 'amount', t))))
  }

  const reset = (keepDate = true) => {
    const d = keepDate ? h.sale_date : today()
    setH(newHeader(d)); setLines(fill([])); setSaved(null)
    setPaste(null); setItemChoices({}); setCustomerChoices([]); setDups([])
    if (saleId) nav('/sales/new')
  }

  const save = useCallback(async () => {
    if (busy) return
    const real = lines.filter((l) => !isBlank(l))
    if (!h.customer_name.trim()) { toast('거래처를 입력하세요', true); return }
    if (!real.length) { toast('품목을 1개 이상 입력하세요', true); return }
    if (checks.length && !confirm(`확인할 것이 ${checks.length}건 있습니다:\n${checks.map((c) => '· ' + c.text).join('\n')}\n\n그래도 저장할까요?`)) return
    setBusy(true)
    const payload = real.map((l) => ({
      item_id: l.item_id, item_code: l.item_code, item_name: l.item_name, spec: l.spec, qty: num(l.qty), unit_price: num(l.unit_price),
      unit_price_vat: num(l.unit_price_vat), supply: num(l.supply), vat: num(l.vat), amount: num(l.amount), note: l.note,
    }))
    const header = { ...h, paid_date: h.pay_status === '결제완료' ? h.paid_date || null : h.paid_date || null }
    const { data, error } = await supabase.rpc('save_sale', { p_id: saved?.id ?? null, p_header: header, p_lines: payload })
    setBusy(false)
    if (error) { toast('저장 실패: ' + errMsg(error), true); return }
    const s = data as Sale
    if (saved) {
      toast(`수정 저장되었습니다 (${slipNo(s.sale_date, s.sale_no)})`)
      setSaved(s); refreshStock()
    } else {
      toast(`저장되었습니다 (${slipNo(s.sale_date, s.sale_no)}) — 새 전표를 입력하세요`)
      setH(newHeader(h.sale_date)); setLines(fill([])); setNextNo(s.sale_no + 1)
      setPaste(null); setItemChoices({}); setCustomerChoices([]); setDups([])
    }
  }, [busy, lines, h, saved, toast, checks])

  const del = async () => {
    if (!saved || !confirm(`전표 ${slipNo(saved.sale_date, saved.sale_no)} 를 삭제할까요?\n재고관리 품목의 재고는 자동으로 되돌려집니다.`)) return
    const { error } = await supabase.from('sales').delete().eq('id', saved.id)
    if (error) { toast('삭제 실패: ' + errMsg(error), true); return }
    toast('삭제되었습니다'); nav('/sales')
  }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'F8') { e.preventDefault(); save() }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (pasteOpen) return
        const t = e.target as HTMLElement | null
        const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
        if (typing) return
        e.preventDefault()
        setPasteOpen(true)
        if (navigator.clipboard?.readText) navigator.clipboard.readText().then((v) => { if (v) setPasteText(v) }).catch(() => {})
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [save, pasteOpen])

  const openHistory = async () => {
    if (!h.customer_name) { toast('거래처를 먼저 선택하세요', true); return }
    let q = supabase.from('sale_line_view').select('*').order('sale_date', { ascending: false }).order('sale_no', { ascending: false }).limit(100)
    q = h.customer_id ? q.eq('customer_id', h.customer_id) : q.eq('customer_name', h.customer_name)
    const { data } = await q
    setHistory((data as LineView[]) ?? [])
  }

  const copyFromHistory = (rows: LineView[]) => {
    const add: SaleLine[] = rows.map((r) => ({
      item_id: r.item_id, item_code: r.item_code ?? '', item_name: r.item_name, spec: r.spec ?? '', qty: String(Number(r.qty) || ''),
      unit_price: String(Number(r.unit_price) || ''), unit_price_vat: String(Number(r.unit_price_vat) || ''), supply: String(Number(r.supply) || ''),
      vat: String(Number(r.vat) || ''), amount: String(Number(r.amount) || ''), note: '',
    }))
    const base = lines.filter((l) => !isBlank(l))
    const merged = fill([...base, ...add, emptyLine()])
    setLines(merged); setHistory(null); refreshStock(merged)
    toast(`${add.length}개 품목을 불러왔습니다`)
  }

  const pickCustomer = (c: Customer | null, typed: string) => {
    if (c) setH((x) => ({ ...x, customer_id: c.id, customer_name: c.name, payment_method: x.payment_method || c.default_payment || '' }))
    else setH((x) => ({ ...x, customer_id: null, customer_name: typed }))
  }

  const cell = (i: number, col: (typeof COLS)[number], cls = '', calc?: CalcField) => (
    <td className="cell">
      <input data-r={i} data-c={col} className={cls}
        value={cls === 'num' && focus !== `${i}:${col}` && lines[i][col] !== '' ? (col === 'qty' ? qtyFmt(lines[i][col]) : won(lines[i][col])) : lines[i][col]}
        onFocus={(e) => { setCur(i); setFocus(`${i}:${col}`); const t = e.currentTarget; window.setTimeout(() => t.select(), 0) }}
        onChange={(e) => {
          const v = e.target.value
          if (col === 'item_code') setLine(i, { item_code: v, item_id: lines[i].item_code === v ? lines[i].item_id : null, track_stock: false, stock_qty: null })
          else if (col === 'item_name') setLine(i, { item_name: v })
          else setLine(i, { [col]: v.replace(/[^\d.,-]/g, '') } as Partial<SaleLine>, calc)
        }}
        onBlur={() => { setFocus(''); if (col === 'item_code') lookupCode(i) }}
        onKeyDown={(e) => onCellKey(e, i, col)} />
    </td>
  )

  return (
    <>
      <PageTitle title={saved ? '판매수정' : '판매입력'}>
        {saved && <span className="muted">작성 {names[saved.created_by ?? ''] ?? ''} {dt(saved.created_at)} · 수정 {names[saved.updated_by ?? ''] ?? ''} {dt(saved.updated_at)}</span>}
      </PageTitle>
      {paste && (
        <div className="paste-banner">
          <p className="paste-msg">붙여넣은 글로 채웠습니다 — 확인하고 저장(F8)하세요</p>
          <div className="paste-raw">{paste.raw}</div>
        </div>
      )}
      {checks.length > 0 && (
        <div className="check-box">
          <h3>확인할 것</h3>
          <ul>
            {checks.map((c) => (
              <li key={c.id}>
                <span onClick={() => focusTarget(c.focus)}>{c.text}</span>
                {!!c.itemChoices?.length && (
                  <div className="choices">
                    {c.itemChoices.map((it) => (
                      <button key={it.id} type="button" className="btn sm" onClick={() => {
                        const row = c.focus?.row ?? 0
                        applyItem(row, it)
                        setItemChoices((m) => { const n = { ...m }; delete n[row]; return n })
                      }}>{it.code} {it.name}</button>
                    ))}
                  </div>
                )}
                {!!c.customerChoices?.length && (
                  <div className="choices">
                    {c.customerChoices.map((cu) => (
                      <button key={cu.id} type="button" className="btn sm" onClick={() => {
                        pickCustomer(cu, cu.name)
                        setCustomerChoices([])
                      }}>{cu.code} {cu.name}</button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="form-grid">
        <div className="f"><label className="req">일자</label><div>
          <input type="date" className="inp w140" value={h.sale_date} onChange={(e) => setH({ ...h, sale_date: e.target.value || today() })} />
          <span>- No. <b>{nextNo ?? ''}</b></span>{saved && saved.sale_date !== h.sale_date && <span className="muted">(날짜 변경 시 번호 재부여)</span>}
        </div></div>
        <div className="f"><label className="req">거래처</label><div>
          <CustomerPicker value={{ id: h.customer_id, name: h.customer_name }} onSelect={pickCustomer} autoFocus={!saved} />
          {!h.customer_id && h.customer_name && <span className="muted" title="거래처 등록 없이 이름만 저장됩니다">미등록</span>}
        </div></div>
        <div className="f"><label>담당자</label><div><EmployeeSelect value={h.employee_id} onChange={(v) => setH({ ...h, employee_id: v })} /></div></div>
        <div className="f"><label>결제방식</label><div>
          <input data-f="payment_method" className="inp w200" list="pm-list" value={h.payment_method} onChange={(e) => setH({ ...h, payment_method: e.target.value })} placeholder="예: 국민은행, 카드결제" />
          <datalist id="pm-list">{PAYMENT_METHODS.map((p) => <option key={p} value={p} />)}</datalist>
        </div></div>
        <div className="f"><label>거래유형</label><div>
          <select className="inp w200" value={h.tax_type} onChange={(e) => changeTax(e.target.value)}>{TAX_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        </div></div>
        <div className="f"><label>적요</label><div><input className="inp grow" value={h.memo} onChange={(e) => setH({ ...h, memo: e.target.value })} /></div></div>
        <div className="f"><label>증빙여부</label><div>
          <select data-f="evidence" className="inp w160" value={h.evidence} onChange={(e) => setH({ ...h, evidence: e.target.value })}>
            <option value="">선택</option>{EVIDENCE.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div></div>
        <div className="f"><label>거래처 담당자</label><div>
          <input className="inp w200" list="ct-list" value={h.contact_name} onChange={(e) => setH({ ...h, contact_name: e.target.value })} placeholder={contacts.length ? '선택 또는 입력' : '이름 입력'} />
          <datalist id="ct-list">{contacts.map((c) => <option key={c.id} value={c.name}>{[c.dept, c.phone].filter(Boolean).join(' ')}</option>)}</datalist>
        </div></div>
        <div className="f"><label>발송일</label><div><input data-f="ship_date" type="date" className="inp w140" value={h.ship_date} onChange={(e) => setH({ ...h, ship_date: e.target.value })} /></div></div>
        <div className="f"><label>배송방법</label><div>
          <input className="inp w200" list="sm-list" value={h.ship_method} onChange={(e) => setH({ ...h, ship_method: e.target.value })} />
          <datalist id="sm-list">{SHIP_METHODS.map((p) => <option key={p} value={p} />)}</datalist>
        </div></div>
        <div className="f full"><label>결제여부</label><div data-f="pay_status">
          {PAY_STATUSES.map((p) => (
            <label key={p} className="radio"><input type="radio" name="pay" checked={h.pay_status === p} onChange={() => setH({ ...h, pay_status: p })} />{p}</label>
          ))}
          {h.pay_status === '결제완료' && <><span className="muted">입금일</span><input type="date" className="inp w140" value={h.paid_date} onChange={(e) => setH({ ...h, paid_date: e.target.value })} /></>}
        </div></div>
      </div>

      <div style={{ height: 10 }} />
      <div className="toolbar">
        <button className="btn sm primary" onClick={() => { setPasteText(''); setPasteOpen(true) }}>채팅 글 붙여넣기</button>
        <button className="btn sm" onClick={() => setFinder({ row: cur, q: lines[cur]?.item_name || lines[cur]?.item_code || '' })}>찾기 <span className="key">F2</span></button>
        <button className="btn sm" onClick={openHistory}>거래내역보기</button>
        <button className="btn sm" onClick={() => { refreshStock(); toast('현재 재고를 불러왔습니다') }}>재고불러오기</button>
        <button className="btn sm" onClick={() => setProfit(true)}>이익계산</button>
        <span style={{ width: 12 }} />
        <button className="btn sm" onClick={() => setLines((c) => [...c, emptyLine()])}>행 추가</button>
        <button className="btn sm" onClick={() => setLines((c) => { const n = c.filter((_, i) => i !== cur); return fill(n.length ? n : []) })}>선택행 삭제</button>
        <button className="btn sm" onClick={() => setLines((c) => { const n = [...c]; n.splice(cur + 1, 0, emptyLine()); return n })}>행 삽입</button>
        <span className="spacer" style={{ flex: 1 }} />
        <span className="muted">품목코드 입력 후 Enter · 품목명 칸 F2 = 찾기 · 단가 또는 단가(vat포함) 입력 시 자동계산</span>
      </div>
      <div className="tbl-wrap">
        <table className="grid" ref={gridRef}>
          <thead><tr>
            <th style={{ width: 34 }}></th><th style={{ width: 90 }}>품목코드</th><th style={{ minWidth: 220 }}>품목명</th><th style={{ width: 110 }}>규격</th>
            <th style={{ width: 80 }}>수량</th><th style={{ width: 90 }}>단가</th><th style={{ width: 100 }}>단가(vat포함)</th>
            <th style={{ width: 105 }}>공급가액</th><th style={{ width: 90 }}>부가세</th><th style={{ width: 110 }}>합계금액</th>
            <th style={{ width: 140 }}>비고</th><th style={{ width: 80 }}>현재고</th>
          </tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className={i === cur ? 'sel' : ''}>
                <td className="c muted">{i + 1}</td>
                {cell(i, 'item_code')}
                {cell(i, 'item_name')}
                {cell(i, 'spec')}
                {cell(i, 'qty', 'num', 'qty')}
                {cell(i, 'unit_price', 'num', 'unit_price')}
                {cell(i, 'unit_price_vat', 'num', 'unit_price_vat')}
                {cell(i, 'supply', 'num', 'supply')}
                {cell(i, 'vat', 'num', 'vat')}
                {cell(i, 'amount', 'num', 'amount')}
                {cell(i, 'note')}
                <td className={'num ro ' + (l.track_stock && l.stock_qty != null && num(l.qty) > l.stock_qty && !saved ? 'text-red bold' : '')}>
                  {l.track_stock ? <span title="재고관리 품목 — 저장 시 재고 차감">{qtyFmt(l.stock_qty)}</span> : ''}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr>
            <td></td><td colSpan={3}>합계</td><td className="num">{qtyFmt(totals.qty)}</td><td></td><td></td>
            <td className="num">{won(totals.supply)}</td><td className="num">{won(totals.vat)}</td><td className="num">{won(totals.amount)}</td><td colSpan={2}></td>
          </tr></tfoot>
        </table>
      </div>
      <div className="bottom-bar">
        <button className="btn primary lg" onClick={save} disabled={busy}>{busy ? '저장 중…' : <>저장 <span className="key">(F8)</span></>}</button>
        <button className="btn lg" onClick={() => (saved ? nav(0) : reset())}>다시 작성</button>
        <Link to="/sales" className="btn lg">리스트</Link>
        {saved && <button className="btn lg" onClick={() => reset(false)}>신규 전표</button>}
        {saved && <span style={{ flex: 1 }} />}
        {saved && <button className="btn lg danger" onClick={del}>삭제</button>}
      </div>

      {pasteOpen && (
        <Modal title="채팅 글 붙여넣기" onClose={() => setPasteOpen(false)}
          footer={<>
            <span className="muted" style={{ marginRight: 'auto' }}>모달에서 Ctrl+V로 붙여넣을 수 있습니다</span>
            <button className="btn" onClick={() => setPasteOpen(false)}>닫기</button>
            <button className="btn primary" onClick={() => applyParsedOrder(pasteText)}>칸 채우기</button>
          </>}>
          <p className="paste-hint">네이버웍스 채팅방의 주문 글을 복사해서 붙여넣어 주세요. 거래처·금액·내역·결제·출고일·세금계산서를 읽어 판매입력 칸을 채웁니다.</p>
          <p className="paste-hint">예) 김나연 : 40,750원(블랙프린트 : 32,750원, 인쇄비용 : 5,000원, 배송비 : 3,000원), 기업은행, 11/26 출고 / 세금계산서 발행</p>
          <textarea ref={pasteTa} className="inp paste-ta" value={pasteText} onChange={(e) => setPasteText(e.target.value)}
            placeholder="채팅 글을 여기에 붙여넣으세요" onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); applyParsedOrder(pasteText) }
            }} />
        </Modal>
      )}
      {finder && <ItemSearchModal initial={finder.q} onClose={() => setFinder(null)} onPick={(it) => applyItem(finder.row, it)} />}
      {history && <HistoryModal rows={history} name={h.customer_name} onClose={() => setHistory(null)} onCopy={copyFromHistory} />}
      {profit && <ProfitModal lines={lines.filter((l) => !isBlank(l))} onClose={() => setProfit(false)} />}
    </>
  )
}

function HistoryModal({ rows, name, onClose, onCopy }: { rows: LineView[]; name: string; onClose: () => void; onCopy: (r: LineView[]) => void }) {
  const [sel, setSel] = useState<Set<number>>(new Set())
  const toggle = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <Modal title={`거래내역 — ${name} (최근 100건)`} onClose={onClose}
      footer={<><span className="muted" style={{ marginRight: 'auto' }}>체크한 품목을 현재 전표에 추가할 수 있습니다</span>
        <button className="btn primary" disabled={!sel.size} onClick={() => onCopy(rows.filter((r) => sel.has(r.line_id)))}>선택 품목 불러오기</button>
        <button className="btn" onClick={onClose}>닫기</button></>}>
      <div className="tbl-wrap" style={{ maxHeight: '60vh' }}>
        <table className="grid">
          <thead><tr><th></th><th>일자-No.</th><th>품목명</th><th>규격</th><th className="num">수량</th><th className="num">단가</th><th className="num">합계</th><th>결제</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.line_id} className="clickable" onClick={() => toggle(r.line_id)}>
                <td className="c"><input type="checkbox" readOnly checked={sel.has(r.line_id)} /></td>
                <td><Link to={`/sales/${r.sale_id}`} onClick={(e) => { e.stopPropagation(); onClose() }}>{slipNo(r.sale_date, r.sale_no)}</Link></td>
                <td>{r.item_name}</td><td>{r.spec}</td><td className="num">{qtyFmt(r.qty)}</td><td className="num">{won(r.unit_price)}</td>
                <td className="num">{won(r.amount)}</td><td><PayBadge s={r.pay_status} /></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="empty">거래내역이 없습니다</td></tr>}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

function ProfitModal({ lines, onClose }: { lines: SaleLine[]; onClose: () => void }) {
  const rows = lines.map((l) => {
    const cost = num(l.qty) * (l.purchase_price ?? 0)
    return { l, cost, profit: num(l.supply) - cost }
  })
  const t = rows.reduce((a, r) => ({ s: a.s + num(r.l.supply), c: a.c + r.cost, p: a.p + r.profit }), { s: 0, c: 0, p: 0 })
  return (
    <Modal title="이익계산 (공급가액 − 품목 원가×수량)" onClose={onClose} footer={<button className="btn" onClick={onClose}>닫기</button>}>
      <table className="grid">
        <thead><tr><th>품목명</th><th className="num">수량</th><th className="num">공급가액</th><th className="num">원가(단가)</th><th className="num">원가합계</th><th className="num">이익</th><th className="num">이익률</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}><td>{r.l.item_name}</td><td className="num">{qtyFmt(r.l.qty)}</td><td className="num">{won(r.l.supply)}</td>
              <td className="num">{r.l.item_id ? won(r.l.purchase_price) : <span className="muted">미등록</span>}</td><td className="num">{won(r.cost)}</td>
              <td className="num">{won(r.profit)}</td><td className="num">{num(r.l.supply) ? ((r.profit / num(r.l.supply)) * 100).toFixed(1) + '%' : ''}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={2}>합계</td><td className="num">{won(t.s)}</td><td></td><td className="num">{won(t.c)}</td><td className="num">{won(t.p)}</td>
          <td className="num">{t.s ? ((t.p / t.s) * 100).toFixed(1) + '%' : ''}</td></tr></tfoot>
      </table>
      <p className="muted">원가는 품목등록의 "입고단가(원가)" 기준입니다. 품목 원가가 0이면 이익이 공급가액과 같게 표시됩니다.</p>
    </Modal>
  )
}
