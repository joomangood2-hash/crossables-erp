import type { Customer, Item, PayStatus, SaleLine } from './types'
import { emptyLine, recalc } from './calc'
import { num } from './format'
import { EVIDENCE, PAYMENT_METHODS } from './options'

export type ParsedItem = {
  rawName: string
  qty: number
  qtyGuessed: boolean
  /** VAT-included line amount, if stated */
  amount: number | null
  priceFromTotal: boolean
}

export type ParsedOrder = {
  raw: string
  customerRaw: string
  statedTotal: number | null
  items: ParsedItem[]
  paymentMethod: string
  payStatus: PayStatus | null
  payUnclear: boolean
  shipDate: string
  shipDateRaw: string
  shipDateVague: boolean
  evidence: string
  memo: string
}

export type FocusTarget = { field?: string; row?: number; col?: string }

export type CheckItem = {
  id: string
  text: string
  focus?: FocusTarget
  itemChoices?: Item[]
  customerChoices?: Customer[]
}

export type MatchCandidate<T> = { item: T; score: number }

const BANKS = [
  ...PAYMENT_METHODS,
  '기업은행', '국민은행', '하나은행', '신한은행', '우리은행', '농협', '농협은행', '수협',
  '카카오뱅크', '토스뱅크', '새마을금고', '우체국', 'SC제일은행', '씨티은행',
]
const QTY_RE = /(?:(\d+(?:\.\d+)?)\s*(개|장|ea|EA|세트|셋트|pcs|PCS|본|박스|통|롤|매|입|병|봉|팩|켤레|족)|[xX×]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*[xX×])/
const VAGUE_DATE = /(\d{1,2})\s*월\s*(초|초순|중순|중|말|말경|하순|상순)|(?:이번\s*주|다음\s*주|금주|주중)(?:까지)?(?:\s*출고|\s*발송)?/
const EXACT_DATE = /(?:(\d{4})\s*[./-]\s*)?(\d{1,2})\s*[./-]\s*(\d{1,2})(?:\s*일)?(?:\s*(?:출고|발송|배송))?|(?:(\d{1,2})\s*월\s*(\d{1,2})\s*일)(?:\s*(?:출고|발송|배송))?/
const EVIDENCE_MAP: [RegExp, string][] = [
  [/세금\s*계산서/, '세금계산서'],
  [/현금\s*영수증/, '현금영수증'],
  [/카드\s*전표/, '카드전표'],
  [/간이\s*영수증/, '간이영수증'],
  [/미발행/, '미발행'],
]

export function parseChatOrders(text: string, opts?: { today?: string }): { orders: ParsedOrder[]; error?: string } {
  const src = text.replace(/\r\n/g, '\n').trim()
  if (!src) return { orders: [], error: '붙여넣을 글이 없습니다' }
  const chunks = splitOrders(src)
  const today = opts?.today || todayYmd()
  const orders = chunks.map((c) => parseOne(c, today)).filter((o) => o.customerRaw || o.statedTotal || o.items.length)
  if (!orders.length) return { orders: [], error: '주문 형식(이름 : 금액원)을 찾지 못했습니다' }
  return { orders }
}

function todayYmd() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const pad = (n: number) => String(n).padStart(2, '0')

/** Split pasted text into order blocks; ignore "name : amount" inside parentheses. */
export function splitOrders(text: string): string[] {
  const starts: number[] = []
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '(' || ch === '（') depth++
    else if (ch === ')' || ch === '）') depth = Math.max(0, depth - 1)
    if (depth !== 0) continue
    if (looksLikeOrderStart(text, i)) starts.push(i)
  }
  if (!starts.length) return [text.trim()].filter(Boolean)
  const chunks: string[] = []
  if (starts[0] > 0) {
    const pre = text.slice(0, starts[0]).trim()
    if (pre) chunks.push(pre)
  }
  for (let s = 0; s < starts.length; s++) {
    const end = s + 1 < starts.length ? starts[s + 1] : text.length
    const part = text.slice(starts[s], end).trim()
    if (part) chunks.push(part)
  }
  return chunks
}

function looksLikeOrderStart(text: string, i: number): boolean {
  if (i > 0) {
    const prev = text[i - 1]
    if (prev !== '\n' && prev !== '/' && prev !== ' ' && prev !== '\t') {
      // allow start after newline/slash only, or beginning
      const before = text.slice(Math.max(0, i - 3), i)
      if (!/\n\s*$/.test(before) && !/\/\s*$/.test(before)) return false
    }
    if (i > 0 && !/[\n/]/.test(text[i - 1]) && !(/^\s+$/.test(text.slice(text.lastIndexOf('\n', i - 1) + 1, i)))) {
      const atLineStart = text.lastIndexOf('\n', i - 1) === i - 1 || [...text.slice(text.lastIndexOf('\n', i - 1) + 1, i)].every((c) => c === ' ' || c === '\t')
      if (!atLineStart) return false
    }
  }
  const slice = text.slice(i, i + 80)
  return /^(?:[^\d:\n,()][^:\n]{0,50}?)(?:님)?\s*[:：]\s*[\d,]+(?:\s*원)?/.test(slice)
}

function parseOne(raw: string, today: string): ParsedOrder {
  const t = raw.trim().replace(/^\/\s*/, '')
  const head = t.match(/^(.+?)(?:님)?\s*[:：]\s*([\d,]+)\s*원\s*(?:\(([\s\S]*?)\))?(.*)$/s)
    || t.match(/^(.+?)(?:님)?\s*[:：]\s*([\d,]+)\s*원?(?:\(([\s\S]*?)\))?(.*)$/s)
  let customerRaw = ''
  let statedTotal: number | null = null
  let inner = ''
  let rest = t
  if (head) {
    customerRaw = cleanCustomer(head[1])
    statedTotal = parseWon(head[2])
    inner = (head[3] ?? '').trim()
    rest = (head[4] ?? '').trim()
  }

  const items = inner ? parseItems(inner, statedTotal) : (statedTotal != null ? [{ rawName: '', qty: 1, qtyGuessed: true, amount: statedTotal, priceFromTotal: true }] : [])
  // if a single unnamed item, leave name empty — caller may drop it
  const namedItems = items.filter((it) => it.rawName || it.amount)

  const extracted = extractMeta(rest, today)
  return {
    raw: t,
    customerRaw,
    statedTotal,
    items: namedItems.length ? namedItems : items,
    paymentMethod: extracted.paymentMethod,
    payStatus: extracted.payStatus,
    payUnclear: extracted.payUnclear,
    shipDate: extracted.shipDate,
    shipDateRaw: extracted.shipDateRaw,
    shipDateVague: extracted.shipDateVague,
    evidence: extracted.evidence,
    memo: extracted.memo,
  }
}

function cleanCustomer(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/^[\s,./-]+|[\s,./-]+$/g, '').replace(/님$/, '').trim()
}

function parseWon(s: string): number {
  return num(s.replace(/원/g, ''))
}

function parseItems(inner: string, statedTotal: number | null): ParsedItem[] {
  // split top-level commas
  const parts: string[] = []
  let buf = ''
  let depth = 0
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (ch === '(' || ch === '（') depth++
    else if (ch === ')' || ch === '）') depth = Math.max(0, depth - 1)
    const thou = (ch === ',' || ch === '，') && depth === 0 && /\d/.test(buf.slice(-1)) && /\d/.test(inner[i + 1] || '')
    if (depth === 0 && (ch === ',' || ch === '，') && !thou) { parts.push(buf.trim()); buf = ''; continue }
    buf += ch
  }
  if (buf.trim()) parts.push(buf.trim())

  const items: ParsedItem[] = []
  for (const p of parts) {
    if (!p) continue
    const m = p.match(/^(.*?)(?:\s*[:：]\s*([\d,]+)\s*원?)\s*$/)
    let name = (m ? m[1] : p).trim()
    const amount = m ? parseWon(m[2]) : null
    const q = extractQty(name)
    name = q.name
    if (!name && amount == null) continue
    items.push({
      rawName: name,
      qty: q.qty,
      qtyGuessed: q.guessed,
      amount,
      priceFromTotal: amount == null,
    })
  }
  if (items.length === 1 && items[0].amount == null && statedTotal != null) {
    items[0].amount = statedTotal
    items[0].priceFromTotal = true
  }
  // if several items lack amounts and one stated total, don't invent a split
  return items
}

function extractQty(name: string): { name: string; qty: number; guessed: boolean } {
  const m = name.match(QTY_RE)
  if (!m) return { name: name.trim(), qty: 1, guessed: true }
  const qty = Number(m[1] || m[3] || m[4] || 1)
  const cleaned = name.replace(m[0], ' ').replace(/\s+/g, ' ').trim()
  return { name: cleaned || name.trim(), qty: qty || 1, guessed: false }
}

function extractMeta(rest: string, today: string) {
  let s = rest.replace(/^[,\s/]+/, '')
  let paymentMethod = ''
  let payStatus: PayStatus | null = null
  let evidence = ''
  let shipDate = ''
  let shipDateRaw = ''
  let shipDateVague = false

  // evidence first
  for (const [re, val] of EVIDENCE_MAP) {
    if (re.test(s) && (val !== '세금계산서' || /발행|세금\s*계산서/.test(s))) {
      evidence = val
      if (EVIDENCE.includes(val)) s = s.replace(/세금\s*계산서(?:\s*발행)?|현금\s*영수증|카드\s*전표|간이\s*영수증|미발행/g, ' ')
      break
    }
  }

  if (/후불\s*결제|후불/.test(s)) {
    paymentMethod = '후불결제'
    payStatus = '후불결제'
    s = s.replace(/후불\s*결제|후불/g, ' ')
  } else if (/미결제|미입금/.test(s)) {
    payStatus = '미결제'
    s = s.replace(/미결제|미입금/g, ' ')
  } else if (/결제\s*완료|입금\s*완료|입금됨/.test(s)) {
    payStatus = '결제완료'
    s = s.replace(/결제\s*완료|입금\s*완료|입금됨/g, ' ')
  }

  if (/카드\s*결제|카드/.test(s) && !paymentMethod) {
    paymentMethod = '카드결제'
    if (!payStatus) payStatus = '결제완료'
    s = s.replace(/카드\s*결제|카드/g, ' ')
  }
  if (!paymentMethod) {
    const bank = BANKS.slice().sort((a, b) => b.length - a.length).find((b) => s.includes(b))
    if (bank) {
      paymentMethod = bank
      if (!payStatus) payStatus = '결제완료'
      s = s.replace(bank, ' ')
    }
  }

  const vague = s.match(VAGUE_DATE)
  const exact = s.match(EXACT_DATE)
  // prefer exact if both (e.g. shouldn't happen often)
  if (exact && !vagueOverlapsExact(s, vague, exact)) {
    const y = exact[1] ? Number(exact[1]) : yearOf(today)
    const mo = Number(exact[2] || exact[4])
    const d = Number(exact[3] || exact[5])
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      shipDate = `${y}-${pad(mo)}-${pad(d)}`
      shipDateRaw = exact[0].trim()
      s = s.replace(exact[0], ' ')
    }
  } else if (vague) {
    shipDateVague = true
    shipDateRaw = vague[0].trim()
    shipDate = ''
    s = s.replace(vague[0], ' ')
  }

  // leftover "출고/발송" hanging tokens
  s = s.replace(/출고|발송일?|배송일?/g, ' ')

  const memo = s
    .replace(/[*＊]/g, ' ')
    .replace(/[/,，]+/g, ' / ')
    .replace(/\s+/g, ' ')
    .replace(/^(?:\s*\/\s*)+|(?:\s*\/\s*)+$/g, '')
    .trim()

  const payUnclear = !payStatus
  return { paymentMethod, payStatus, payUnclear, shipDate, shipDateRaw, shipDateVague, evidence, memo }
}

function vagueOverlapsExact(_s: string, vague: RegExpMatchArray | null, exact: RegExpMatchArray): boolean {
  if (!vague || vague.index == null || exact.index == null) return false
  // if vague is just "12월 초" and exact is unrelated
  const v0 = vague.index, v1 = v0 + vague[0].length
  const e0 = exact.index, e1 = e0 + exact[0].length
  return !(e1 <= v0 || v1 <= e0)
}

function yearOf(ymd: string): number {
  const y = Number((ymd || '').slice(0, 4))
  return y || new Date().getFullYear()
}

export function normKey(s: string): string {
  return (s || '').toLowerCase().replace(/\s+/g, '').replace(/[()[\]{}（）.,_\-/]/g, '')
}

export function similarity(a: string, b: string): number {
  const na = normKey(a), nb = normKey(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  if (na.includes(nb) || nb.includes(na)) {
    const r = Math.min(na.length, nb.length) / Math.max(na.length, nb.length)
    return 0.82 + 0.18 * r
  }
  // dice on bigrams
  const grams = (s: string) => {
    const g = new Map<string, number>()
    if (s.length < 2) { g.set(s, 1); return g }
    for (let i = 0; i < s.length - 1; i++) g.set(s.slice(i, i + 2), (g.get(s.slice(i, i + 2)) || 0) + 1)
    return g
  }
  const ga = grams(na), gb = grams(nb)
  let inter = 0, tot = 0
  for (const v of ga.values()) tot += v
  for (const v of gb.values()) tot += v
  for (const [k, v] of ga) inter += Math.min(v, gb.get(k) || 0)
  const dice = tot ? (2 * inter) / tot : 0
  return dice
}

export function rankItems(query: string, items: Item[]): MatchCandidate<Item>[] {
  if (!query.trim()) return []
  const scored: MatchCandidate<Item>[] = []
  for (const it of items) {
    const alias = [it.name, it.code, it.spec ?? '', it.memo ?? '']
      .flatMap((s) => String(s).split(/[,/|;]+/))
      .map((s) => s.trim())
      .filter(Boolean)
    const score = Math.max(...alias.map((a) => similarity(query, a)))
    if (score >= 0.55) scored.push({ item: it, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored
}

export function rankCustomers(query: string, customers: Customer[]): MatchCandidate<Customer>[] {
  if (!query.trim()) return []
  const variants = customerVariants(query)
  const scored: MatchCandidate<Customer>[] = []
  for (const c of customers) {
    const fields = [c.name, c.code, c.ceo_name ?? '', c.memo ?? '']
    const score = Math.max(...variants.flatMap((v) => fields.map((f) => similarity(v, f))))
    if (score >= 0.55) scored.push({ item: c, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored
}

export function customerVariants(q: string): string[] {
  const s = q.replace(/님$/, '').trim()
  const out = [s]
  const m = s.match(/^(.+?)\s*[\(（](.+?)[\)）]\s*$/)
  if (m) out.push(m[1].trim(), m[2].trim(), `${m[1].trim()}(${m[2].trim()})`)
  return [...new Set(out.filter(Boolean))]
}

export function pickUnique<T>(ranked: MatchCandidate<T>[], auto = 0.78, gap = 0.08): { unique?: T; ambiguous: T[] } {
  if (!ranked.length) return { ambiguous: [] }
  const top = ranked[0]
  const next = ranked[1]
  if (top.score >= auto && (!next || top.score - next.score >= gap)) return { unique: top.item, ambiguous: [] }
  const close = ranked.filter((r) => r.score >= 0.7 && top.score - r.score <= 0.1).map((r) => r.item)
  if (close.length > 1) return { ambiguous: close }
  if (top.score >= auto) return { unique: top.item, ambiguous: [] }
  return { ambiguous: [] }
}

export function linesFromParsed(order: ParsedOrder, taxType = '부가세율 적용'): SaleLine[] {
  return order.items.map((it) => {
    let l: SaleLine = { ...emptyLine(), item_name: it.rawName, qty: String(it.qty) }
    if (it.amount != null) {
      l.amount = String(it.amount)
      l = recalc(l, 'amount', taxType)
    }
    return l
  })
}

export type PasteMeta = {
  raw: string
  statedTotal: number | null
  qtyGuessedRows: number[]
  priceFromTotalRows: number[]
  shipDateVague: boolean
  shipDateRaw: string
  payUnclearAtPaste: boolean
  orderCount: number
} | null

function hasBatchim(s: string) {
  const last = s[s.length - 1]
  if (!last) return false
  const c = last.charCodeAt(0)
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0
}
function eun(s: string) { return hasBatchim(s) ? '이(가)' : '는' }
function wa(s: string) { return hasBatchim(s) ? '과' : '와' }

export type CheckCtx = {
  customerName: string
  customerId: number | null
  shipDate: string
  payStatus: PayStatus
  paymentMethod: string
  saleDate: string
  lines: SaleLine[]
  lineAmountTotal: number
  savedId?: number | null
  paste: PasteMeta
  duplicates?: { id: number; sale_no: number; sale_date: string; total: number }[]
  itemChoices?: Record<number, Item[]>
  customerChoices?: Customer[]
}

export function buildChecks(ctx: CheckCtx): CheckItem[] {
  const out: CheckItem[] = []
  const real = ctx.lines.map((l, i) => ({ l, i })).filter(({ l }) => l.item_id || l.item_name.trim())

  if (ctx.paste && ctx.paste.orderCount > 1) {
    out.push({ id: 'multi', text: `붙여넣은 글에 주문이 ${ctx.paste.orderCount}건 있습니다. 첫 번째만 채웠습니다.` })
  }

  if (ctx.customerName.trim() && !ctx.customerId) {
    out.push({
      id: 'customer',
      text: `거래처 ‘${ctx.customerName}’${eun(ctx.customerName)} 등록되어 있지 않습니다. 선택하거나 이름만 저장됩니다.`,
      focus: { field: 'customer_name' },
      customerChoices: ctx.customerChoices,
    })
  }

  for (const { l, i } of real) {
    if (l.item_name.trim() && !l.item_id) {
      out.push({
        id: `item-${i}`,
        text: `‘${l.item_name}’${wa(l.item_name)} 맞는 품목을 찾지 못했습니다.`,
        focus: { row: i, col: 'item_name' },
        itemChoices: ctx.itemChoices?.[i],
      })
    }
  }

  if (ctx.paste) {
    for (const i of ctx.paste.qtyGuessedRows) {
      if (real.some((r) => r.i === i)) {
        out.push({ id: `qty-${i}`, text: '수량이 글에 없어 1로 넣었습니다.', focus: { row: i, col: 'qty' } })
      }
    }
    for (const i of ctx.paste.priceFromTotalRows) {
      if (real.some((r) => r.i === i)) {
        out.push({ id: `price-${i}`, text: '글에 단가 나눔이 없어 합계 금액으로 단가를 계산했습니다.', focus: { row: i, col: 'unit_price' } })
      }
    }
    if (ctx.paste.statedTotal != null && real.length) {
      const diff = Math.abs(ctx.lineAmountTotal - ctx.paste.statedTotal)
      if (diff > 1) {
        out.push({
          id: 'sum',
          text: `줄 합계(${ctx.lineAmountTotal.toLocaleString('ko-KR')}원)가 글의 합계(${ctx.paste.statedTotal.toLocaleString('ko-KR')}원)와 다릅니다.`,
          focus: { row: real[0].i, col: 'amount' },
        })
      }
    }
    if (ctx.paste.shipDateVague) {
      out.push({
        id: 'ship-vague',
        text: `출고일이 ‘${ctx.paste.shipDateRaw}’로 모호해 발송일을 비워 두었습니다.`,
        focus: { field: 'ship_date' },
      })
    }
    if (ctx.paste.payUnclearAtPaste && !ctx.paymentMethod && ctx.payStatus === '결제완료') {
      out.push({ id: 'pay', text: '결제 여부·입금 방법을 글에서 확인하지 못했습니다.', focus: { field: 'pay_status' } })
    }
  }

  // missing ship date (after paste already covered if vague; still warn if empty once the slip has content)
  if (real.length && ctx.customerName.trim() && !ctx.shipDate && !ctx.paste?.shipDateVague) {
    out.push({ id: 'ship-missing', text: '발송일이 비어 있습니다.', focus: { field: 'ship_date' } })
  }
  // if vague was resolved by filling a date, the vague warning is dropped automatically because we should clear shipDateVague when user sets date — handled by caller

  for (const { l, i } of real) {
    if (l.track_stock && l.stock_qty != null && num(l.qty) > l.stock_qty) {
      out.push({
        id: `stock-${i}`,
        text: `‘${l.item_name}’ 재고가 부족합니다 (재고 ${l.stock_qty} / 판매 ${l.qty}).`,
        focus: { row: i, col: 'qty' },
      })
    }
  }

  if (ctx.duplicates?.length && ctx.customerName.trim() && ctx.lineAmountTotal) {
    const d = ctx.duplicates[0]
    out.push({
      id: 'dup',
      text: `같은 거래처·금액·일자로 이미 저장된 전표가 있습니다 (${d.sale_date.replaceAll('-', '/')}-${d.sale_no}).`,
      focus: { field: 'customer_name' },
    })
  }

  return out
}
