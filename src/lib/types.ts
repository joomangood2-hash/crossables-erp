export type Item = {
  id: number; code: string; name: string; spec: string | null; unit: string; category: string | null
  sale_price: number; purchase_price: number; track_stock: boolean; safety_stock: number
  memo: string | null; active: boolean; stock_qty?: number; is_low?: boolean
  updated_at?: string
}
export type Customer = {
  id: number; code: string; name: string; biz_no: string | null; ceo_name: string | null
  phone: string | null; mobile: string | null; email: string | null; address: string | null
  default_payment: string | null; memo: string | null; active: boolean
  customer_contacts?: Contact[]
}
export type Contact = { id?: number; customer_id?: number; name: string; dept: string | null; phone: string | null; email: string | null; memo: string | null }
export type Employee = { id: number; code: string | null; name: string; phone: string | null; active: boolean; sort: number }
export type Profile = { id: string; email: string; name: string; role: 'admin' | 'staff'; active: boolean; created_at: string }
export type Sale = {
  id: number; sale_date: string; sale_no: number; customer_id: number | null; customer_name: string
  employee_id: number | null; payment_method: string | null; tax_type: string; memo: string | null
  evidence: string | null; contact_name: string | null; ship_date: string | null; ship_method: string | null
  pay_status: PayStatus; paid_date: string | null; supply_total: number; vat_total: number; total: number
  created_by: string | null; created_at: string; updated_by: string | null; updated_at: string
}
export type PayStatus = '결제완료' | '미결제' | '후불결제'
export type SaleLine = {
  item_id: number | null; item_code: string; item_name: string; spec: string
  qty: string; unit_price: string; unit_price_vat: string; supply: string; vat: string; amount: string; note: string
  track_stock?: boolean; stock_qty?: number | null; purchase_price?: number
}
export type LineView = {
  line_id: number; line_no: number; item_id: number | null; item_code: string | null; item_name: string; spec: string | null
  qty: number; unit_price: number; unit_price_vat: number; supply: number; vat: number; amount: number; note: string | null
  sale_id: number; sale_date: string; sale_no: number; customer_id: number | null; customer_name: string
  employee_id: number | null; employee_name: string | null; payment_method: string | null; tax_type: string
  memo: string | null; contact_name: string | null; ship_date: string | null; ship_method: string | null
  pay_status: PayStatus; paid_date: string | null; evidence: string | null
}
