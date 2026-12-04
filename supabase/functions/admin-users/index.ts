// 사용자(직원 계정) 관리 Edge Function — 관리자만 호출 가능
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const LOGIN_DOMAIN = 'crossables-erp.app'
const toEmail = (id: string) => (id.includes('@') ? id.trim().toLowerCase() : `${id.trim().toLowerCase()}@${LOGIN_DOMAIN}`)

function secretKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')['default']
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), { auth: { persistSession: false } })
    const body = await req.json()
    const BOOTSTRAP = ''  // 최초 관리자 생성 후 비활성화됨

    // 최초 관리자 생성(관리자가 하나도 없을 때만, 1회용 토큰 필요)
    if (body.action === 'bootstrap') {
      if (!BOOTSTRAP || body.token !== BOOTSTRAP) return json({ error: 'forbidden' }, 403)
      const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin')
      if ((count ?? 0) > 0) return json({ error: '이미 관리자가 있습니다' }, 400)
    } else {
      const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
      const { data: u, error: ue } = await admin.auth.getUser(token)
      if (ue || !u.user) return json({ error: '로그인이 필요합니다' }, 401)
      const { data: me } = await admin.from('profiles').select('role, active').eq('id', u.user.id).single()
      if (!me || !me.active || me.role !== 'admin') return json({ error: '관리자만 사용할 수 있습니다' }, 403)
      if (body.action === 'update' && body.user_id === u.user.id && (body.active === false || body.role === 'staff'))
        return json({ error: '본인 계정의 관리자 권한/활성 상태는 변경할 수 없습니다' }, 400)
      if (body.action === 'delete' && body.user_id === u.user.id) return json({ error: '본인 계정은 삭제할 수 없습니다' }, 400)
    }

    switch (body.action) {
      case 'bootstrap':
      case 'create': {
        const { login, password, name } = body
        const role = body.action === 'bootstrap' ? 'admin' : body.role === 'admin' ? 'admin' : 'staff'
        if (!login || !password || String(password).length < 8) return json({ error: '아이디와 8자 이상 비밀번호가 필요합니다' }, 400)
        const { data, error } = await admin.auth.admin.createUser({
          email: toEmail(login), password, email_confirm: true, user_metadata: { name: name ?? '' },
        })
        if (error) return json({ error: error.message.includes('already') ? '이미 존재하는 아이디입니다' : error.message }, 400)
        const { error: pe } = await admin.from('profiles').upsert({
          id: data.user.id, email: data.user.email, name: name ?? '', role, active: true,
        })
        if (pe) return json({ error: pe.message }, 400)
        return json({ ok: true, user_id: data.user.id, email: data.user.email })
      }
      case 'update': {
        const patch: Record<string, unknown> = {}
        if (typeof body.name === 'string') patch.name = body.name
        if (body.role === 'admin' || body.role === 'staff') patch.role = body.role
        if (typeof body.active === 'boolean') patch.active = body.active
        const { error } = await admin.from('profiles').update(patch).eq('id', body.user_id)
        if (error) return json({ error: error.message }, 400)
        return json({ ok: true })
      }
      case 'reset_password': {
        if (!body.password || String(body.password).length < 8) return json({ error: '비밀번호는 8자 이상' }, 400)
        const { error } = await admin.auth.admin.updateUserById(body.user_id, { password: body.password })
        if (error) return json({ error: error.message }, 400)
        return json({ ok: true })
      }
      case 'delete': {
        await admin.from('profiles').update({ active: false }).eq('id', body.user_id)
        const { error } = await admin.auth.admin.deleteUser(body.user_id)
        if (error) return json({ error: error.message }, 400)
        return json({ ok: true })
      }
      default:
        return json({ error: 'unknown action' }, 400)
    }
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
