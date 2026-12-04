export const won = (n: number | string | null | undefined) => {
  const v = Number(n ?? 0)
  if (!isFinite(v)) return ''
  return v.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
}
export const qtyFmt = (n: number | string | null | undefined) => {
  const v = Number(n ?? 0)
  return isFinite(v) ? v.toLocaleString('ko-KR', { maximumFractionDigits: 3 }) : ''
}
/** 입력 문자열 → 숫자 (콤마 허용) */
export const num = (s: string | number | null | undefined) => {
  if (s === null || s === undefined || s === '') return 0
  const v = Number(String(s).replace(/,/g, ''))
  return isFinite(v) ? v : 0
}
const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const today = () => ymd(new Date())
export const monthStart = (d = new Date()) => ymd(new Date(d.getFullYear(), d.getMonth(), 1))
export const monthEnd = (d = new Date()) => ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0))
export const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d) }
export const slipNo = (date: string, no: number) => `${date.replaceAll('-', '/')} -${no}`
export const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) : '')
