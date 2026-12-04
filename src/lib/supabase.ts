import { createClient } from '@supabase/supabase-js'

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string
export const supabase = createClient(SUPABASE_URL, KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'crossables-erp-auth' },
})

export const LOGIN_DOMAIN = 'crossables-erp.app'
export const loginToEmail = (id: string) =>
  id.includes('@') ? id.trim().toLowerCase() : `${id.trim().toLowerCase()}@${LOGIN_DOMAIN}`
export const emailToLogin = (email: string) =>
  email.endsWith('@' + LOGIN_DOMAIN) ? email.slice(0, -(LOGIN_DOMAIN.length + 1)) : email

export async function callAdmin(body: Record<string, unknown>) {
  const { data: s } = await supabase.auth.getSession()
  const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${s.session?.access_token ?? ''}` },
    body: JSON.stringify(body),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || j.error) throw new Error(j.error ?? `오류 (${res.status})`)
  return j
}

/** Postgres/PostgREST 에러 메시지를 사용자 친화적으로 */
export function errMsg(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e)
  if (m.includes('violates foreign key')) return '다른 전표에서 사용 중이라 삭제할 수 없습니다. "사용안함"으로 변경하세요.'
  if (m.includes('duplicate key') && m.includes('code')) return '이미 사용 중인 코드입니다.'
  if (m.includes('JWT') || m.includes('permission denied')) return '권한이 없거나 로그인이 만료되었습니다. 다시 로그인하세요.'
  return m
}

/** PostgREST or() 필터에 넣을 검색어 정리 */
export const safeQ = (q: string) => q.replace(/[,()"\\%*:]/g, ' ').trim()
