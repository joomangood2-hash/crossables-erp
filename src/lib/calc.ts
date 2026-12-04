import { num } from './format'
import type { SaleLine } from './types'

export const TAX_TYPES = ['부가세율 적용', '부가세 미적용(면세)', '영세율'] as const
export const vatRate = (taxType: string) => (taxType === '부가세율 적용' ? 0.1 : 0)
const r = (v: number) => Math.round(v)
const s = (v: number) => (v === 0 ? '' : String(Math.round(v * 100) / 100))

export type CalcField = 'qty' | 'unit_price' | 'unit_price_vat' | 'supply' | 'vat' | 'amount'

/** 한 행 재계산. changed: 사용자가 마지막으로 수정한 필드 */
export function recalc(line: SaleLine, changed: CalcField, taxType: string): SaleLine {
  const rate = vatRate(taxType)
  const q = num(line.qty)
  const l = { ...line }
  const fromSupply = (supply: number) => {
    const vat = r(supply * rate)
    l.supply = s(supply); l.vat = s(vat); l.amount = s(supply + vat)
  }
  const fromAmount = (amount: number) => {
    const supply = r(amount / (1 + rate))
    l.supply = s(supply); l.vat = s(amount - supply); l.amount = s(amount)
  }
  switch (changed) {
    case 'unit_price': {
      const p = num(l.unit_price)
      l.unit_price_vat = s(Math.round(p * (1 + rate) * 100) / 100)
      fromSupply(r(q * p))
      break
    }
    case 'unit_price_vat': {
      const pv = num(l.unit_price_vat)
      l.unit_price = s(Math.round((pv / (1 + rate)) * 100) / 100)
      fromAmount(r(q * pv))
      break
    }
    case 'qty': {
      if (num(l.unit_price_vat) && !num(l.unit_price)) fromAmount(r(q * num(l.unit_price_vat)))
      else if (l.unit_price !== '') fromSupply(r(q * num(l.unit_price)))
      break
    }
    case 'supply': {
      const sp = num(l.supply)
      fromSupply(sp)
      if (q) { l.unit_price = s(Math.round((sp / q) * 100) / 100); l.unit_price_vat = s(Math.round((num(l.amount) / q) * 100) / 100) }
      break
    }
    case 'vat': {
      l.amount = s(num(l.supply) + num(l.vat))
      break
    }
    case 'amount': {
      fromAmount(num(l.amount))
      if (q) { l.unit_price = s(Math.round((num(l.supply) / q) * 100) / 100); l.unit_price_vat = s(Math.round((num(l.amount) / q) * 100) / 100) }
      break
    }
  }
  return l
}

export const emptyLine = (): SaleLine => ({
  item_id: null, item_code: '', item_name: '', spec: '', qty: '', unit_price: '', unit_price_vat: '', supply: '', vat: '', amount: '', note: '',
})
export const isBlank = (l: SaleLine) => !l.item_id && !l.item_name.trim()
