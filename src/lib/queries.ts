import { safeQ, supabase } from './supabase'
import type { LineView } from './types'

export type SaleFilter = {
  from: string; to: string; customer: string; contact: string; employee_id: number | null; item: string
  pay_status: string; payment: string; memo: string
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilter(q: any, f: SaleFilter) {
  q = q.gte('sale_date', f.from).lte('sale_date', f.to)
  const c = safeQ(f.customer); if (c) q = q.ilike('customer_name', `%${c}%`)
  const ct = safeQ(f.contact); if (ct) q = q.ilike('contact_name', `%${ct}%`)
  if (f.employee_id) q = q.eq('employee_id', f.employee_id)
  const it = safeQ(f.item); if (it) q = q.or(`item_name.ilike.%${it}%,item_code.ilike.%${it}%,spec.ilike.%${it}%`)
  if (f.pay_status) q = q.eq('pay_status', f.pay_status)
  const pm = safeQ(f.payment); if (pm) q = q.ilike('payment_method', `%${pm}%`)
  const m = safeQ(f.memo); if (m) q = q.ilike('memo', `%${m}%`)
  return q
}

/** 판매 라인 조회 (최대 maxRows 행, 1000행씩 페이지) */
export async function fetchSaleLines(f: SaleFilter, maxRows = 5000): Promise<{ rows: LineView[]; truncated: boolean }> {
  const rows: LineView[] = []
  const page = 1000
  for (let off = 0; off < maxRows; off += page) {
    const q = applyFilter(supabase.from('sale_line_view').select('*'), f)
      .order('sale_date', { ascending: false }).order('sale_no', { ascending: false }).order('line_no')
      .range(off, off + page - 1)
    const { data, error } = await q
    if (error) throw error
    rows.push(...((data as LineView[]) ?? []))
    if (!data || data.length < page) return { rows, truncated: false }
  }
  return { rows, truncated: true }
}
