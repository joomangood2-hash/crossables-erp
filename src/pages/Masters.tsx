import { useEffect, useState } from 'react'
import { errMsg, safeQ, supabase } from '../lib/supabase'
import type { Contact, Customer, Employee, Item } from '../lib/types'
import { num, qtyFmt, won } from '../lib/format'
import { exportXlsx } from '../lib/excel'
import { PAYMENT_METHODS } from '../lib/options'
import { Modal, PageTitle, useToast } from '../components/ui'

async function nextCode(table: 'items' | 'customers' | 'employees', prefix: string, width = 4) {
  const { data } = await supabase.from(table).select('code').ilike('code', `${prefix}%`).order('code', { ascending: false }).limit(50)
  const max = Math.max(0, ...(data ?? []).map((d) => Number(String(d.code).slice(prefix.length)) || 0))
  return prefix + String(max + 1).padStart(width, '0')
}

/* ───────── 품목 ───────── */
export function Items() {
  const [rows, setRows] = useState<Item[]>([])
  const [q, setQ] = useState('')
  const [onlyTrack, setOnlyTrack] = useState(false)
  const [showInactive, setShowInactive] = useState(false)
  const [edit, setEdit] = useState<Partial<Item> | null>(null)
  const toast = useToast()
  const load = async () => {
    let r = supabase.from('item_stock').select('*').order('code')
    const s = safeQ(q); if (s) r = r.or(`name.ilike.%${s}%,code.ilike.%${s}%,category.ilike.%${s}%,spec.ilike.%${s}%`)
    if (onlyTrack) r = r.eq('track_stock', true)
    if (!showInactive) r = r.eq('active', true)
    const { data, error } = await r
    if (error) toast(errMsg(error), true)
    setRows((data as Item[]) ?? [])
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [onlyTrack, showInactive])
  const openNew = async () => setEdit({ code: await nextCode('items', 'P'), unit: 'EA', sale_price: 0, purchase_price: 0, track_stock: false, safety_stock: 0, active: true })
  return (
    <>
      <PageTitle title="품목등록"><button className="btn primary" onClick={openNew}>+ 신규 품목</button></PageTitle>
      <form className="filters" onSubmit={(e) => { e.preventDefault(); load() }}>
        <span><label>검색</label><input className="inp w200" value={q} onChange={(e) => setQ(e.target.value)} placeholder="코드/품목명/규격/분류" /></span>
        <label className="radio"><input type="checkbox" checked={onlyTrack} onChange={(e) => setOnlyTrack(e.target.checked)} />재고관리 품목만</label>
        <label className="radio"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />사용안함 포함</label>
        <button className="btn primary">검색</button>
        <span className="muted">{rows.length}개</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={() => exportXlsx('품목목록', ['품목코드', '품목명', '규격', '단위', '분류', '판매단가', '입고단가(원가)', '재고관리', '안전재고', '현재고', '사용', '메모'],
          rows.map((r) => [r.code, r.name, r.spec, r.unit, r.category, Number(r.sale_price), Number(r.purchase_price), r.track_stock ? 'Y' : 'N', Number(r.safety_stock), r.track_stock ? Number(r.stock_qty) : null, r.active ? 'Y' : 'N', r.memo]))}>엑셀</button>
      </form>
      <div className="tbl-wrap">
        <table className="grid">
          <thead><tr><th>품목코드</th><th>품목명</th><th>규격</th><th>단위</th><th>분류</th><th className="num">판매단가</th><th className="num">원가</th><th>재고관리</th><th className="num">현재고</th><th className="num">안전재고</th><th>사용</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => setEdit(r)}>
                <td><a>{r.code}</a></td><td>{r.name}</td><td>{r.spec}</td><td>{r.unit}</td><td>{r.category}</td>
                <td className="num">{won(r.sale_price)}</td><td className="num">{won(r.purchase_price)}</td>
                <td className="c">{r.track_stock ? <span className="badge stock">재고관리</span> : ''}</td>
                <td className={'num ' + (r.is_low ? 'text-red bold' : '')}>{r.track_stock ? qtyFmt(r.stock_qty) : ''}</td>
                <td className="num">{r.track_stock ? qtyFmt(r.safety_stock) : ''}</td>
                <td className="c">{r.active ? 'Y' : <span className="muted">N</span>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={11} className="empty">품목이 없습니다</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && <ItemEdit item={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </>
  )
}

function ItemEdit({ item, onClose, onDone }: { item: Partial<Item>; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<Partial<Item>>(item)
  const [opening, setOpening] = useState('')
  const toast = useToast()
  const save = async () => {
    if (!f.code?.trim() || !f.name?.trim()) { toast('품목코드와 품목명은 필수입니다', true); return }
    const row = { code: f.code.trim(), name: f.name.trim(), spec: f.spec || null, unit: f.unit || 'EA', category: f.category || null,
      sale_price: num(f.sale_price), purchase_price: num(f.purchase_price), track_stock: !!f.track_stock, safety_stock: num(f.safety_stock), memo: f.memo || null, active: f.active !== false }
    const res = f.id ? await supabase.from('items').update(row).eq('id', f.id).select().single() : await supabase.from('items').insert(row).select().single()
    if (res.error) { toast(errMsg(res.error), true); return }
    if (!f.id && row.track_stock && num(opening)) {
      await supabase.from('stock_moves').insert({ item_id: res.data.id, move_type: '기초', qty: num(opening), memo: '기초재고' })
    }
    toast('저장되었습니다'); onDone()
  }
  const del = async () => {
    if (!f.id || !confirm(`품목 "${f.name}"을(를) 삭제할까요?`)) return
    await supabase.from('stock_moves').delete().eq('item_id', f.id).eq('move_type', '기초')
    const { error } = await supabase.from('items').delete().eq('id', f.id)
    if (error) { toast(errMsg(error), true); return }
    toast('삭제되었습니다'); onDone()
  }
  const inp = (k: keyof Item, cls = 'grow', ph = '') => (
    <input className={'inp ' + cls} placeholder={ph} value={(f[k] as string | number | undefined) ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
  )
  return (
    <Modal title={f.id ? '품목 수정' : '신규 품목'} onClose={onClose}
      footer={<>{f.id && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={del}>삭제</button>}
        <button className="btn primary" onClick={save}>저장</button><button className="btn" onClick={onClose}>닫기</button></>}>
      <div className="form-grid">
        <div className="f"><label className="req">품목코드</label><div>{inp('code', 'w140')}</div></div>
        <div className="f"><label className="req">품목명</label><div>{inp('name')}</div></div>
        <div className="f"><label>규격</label><div>{inp('spec', 'grow', '예: 20*900mm')}</div></div>
        <div className="f"><label>단위</label><div>{inp('unit', 'w80')}</div></div>
        <div className="f"><label>분류</label><div>
          <input className="inp grow" list="cat-list" value={f.category ?? ''} onChange={(e) => setF({ ...f, category: e.target.value })} />
          <datalist id="cat-list">{['사원증 목걸이줄', 'LED 키캡 키링', '키캡 키링', '키캡 부자재', '디지털밴드', '승화 손목밴드', '입장권팔찌', 'PVC 카드/키링', '아크릴 키링', '포장/부자재', '배송비', '기타'].map((c) => <option key={c} value={c} />)}</datalist>
        </div></div>
        <div className="f"><label>사용여부</label><div><label className="radio"><input type="checkbox" checked={f.active !== false} onChange={(e) => setF({ ...f, active: e.target.checked })} />사용</label></div></div>
        <div className="f"><label>판매단가</label><div>{inp('sale_price', 'w120')}<span className="muted">VAT 별도</span></div></div>
        <div className="f"><label>입고단가(원가)</label><div>{inp('purchase_price', 'w120')}<span className="muted">이익계산에 사용</span></div></div>
        <div className="f"><label>재고관리</label><div>
          <label className="radio"><input type="checkbox" checked={!!f.track_stock} onChange={(e) => setF({ ...f, track_stock: e.target.checked })} />재고 수량 관리 (판매 시 자동 차감)</label>
        </div></div>
        <div className="f"><label>안전재고</label><div>{inp('safety_stock', 'w120')}<span className="muted">이하이면 부족 경고</span></div></div>
        {!f.id && f.track_stock && <div className="f full"><label>기초재고</label><div><input className="inp w120" value={opening} onChange={(e) => setOpening(e.target.value)} /><span className="muted">현재 보유 수량 (선택)</span></div></div>}
        <div className="f full"><label>메모</label><div>{inp('memo')}</div></div>
      </div>
    </Modal>
  )
}

/* ───────── 거래처 ───────── */
export function Customers() {
  const [rows, setRows] = useState<Customer[]>([])
  const [q, setQ] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [edit, setEdit] = useState<Partial<Customer> | null>(null)
  const toast = useToast()
  const load = async () => {
    let r = supabase.from('customers').select('*, customer_contacts(*)').order('name').limit(2000)
    const s = safeQ(q); if (s) r = r.or(`name.ilike.%${s}%,code.ilike.%${s}%,biz_no.ilike.%${s}%,phone.ilike.%${s}%`)
    if (!showInactive) r = r.eq('active', true)
    const { data, error } = await r
    if (error) toast(errMsg(error), true)
    let list = (data as Customer[]) ?? []
    // 거래처 담당자 이름으로도 검색
    if (s) {
      const { data: cs } = await supabase.from('customer_contacts').select('customer_id').ilike('name', `%${s}%`)
      const extra = [...new Set((cs ?? []).map((c) => c.customer_id))].filter((id) => !list.some((l) => l.id === id))
      if (extra.length) {
        const { data: more } = await supabase.from('customers').select('*, customer_contacts(*)').in('id', extra)
        list = [...list, ...((more as Customer[]) ?? [])]
      }
    }
    setRows(list)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [showInactive])
  const openNew = async () => setEdit({ code: await nextCode('customers', 'C'), active: true, customer_contacts: [] })
  return (
    <>
      <PageTitle title="거래처등록"><button className="btn primary" onClick={openNew}>+ 신규 거래처</button></PageTitle>
      <form className="filters" onSubmit={(e) => { e.preventDefault(); load() }}>
        <span><label>검색</label><input className="inp w260" value={q} onChange={(e) => setQ(e.target.value)} placeholder="거래처명/코드/사업자번호/전화/담당자명" /></span>
        <label className="radio"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />사용안함 포함</label>
        <button className="btn primary">검색</button>
        <span className="muted">{rows.length}개</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={() => exportXlsx('거래처목록', ['코드', '거래처명', '사업자번호', '대표자', '전화', '휴대폰', '이메일', '주소', '기본결제방식', '거래처담당자', '메모'],
          rows.map((r) => [r.code, r.name, r.biz_no, r.ceo_name, r.phone, r.mobile, r.email, r.address, r.default_payment, (r.customer_contacts ?? []).map((c) => c.name).join(', '), r.memo]))}>엑셀</button>
      </form>
      <div className="tbl-wrap">
        <table className="grid">
          <thead><tr><th>코드</th><th>거래처명</th><th>사업자번호</th><th>대표자</th><th>전화</th><th>휴대폰</th><th>이메일</th><th>거래처 담당자</th><th>기본결제</th><th>사용</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => setEdit(r)}>
                <td><a>{r.code}</a></td><td>{r.name}</td><td>{r.biz_no}</td><td>{r.ceo_name}</td><td>{r.phone}</td><td>{r.mobile}</td><td>{r.email}</td>
                <td className="ellipsis">{(r.customer_contacts ?? []).map((c) => c.name).join(', ')}</td><td>{r.default_payment}</td>
                <td className="c">{r.active ? 'Y' : <span className="muted">N</span>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={10} className="empty">거래처가 없습니다</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && <CustomerEdit c={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </>
  )
}

function CustomerEdit({ c, onClose, onDone }: { c: Partial<Customer>; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<Partial<Customer>>(c)
  const [contacts, setContacts] = useState<Contact[]>(c.customer_contacts ?? [])
  const toast = useToast()
  const save = async () => {
    if (!f.code?.trim() || !f.name?.trim()) { toast('코드와 거래처명은 필수입니다', true); return }
    const row = { code: f.code.trim(), name: f.name.trim(), biz_no: f.biz_no || null, ceo_name: f.ceo_name || null, phone: f.phone || null, mobile: f.mobile || null,
      email: f.email || null, address: f.address || null, default_payment: f.default_payment || null, memo: f.memo || null, active: f.active !== false }
    const res = f.id ? await supabase.from('customers').update(row).eq('id', f.id).select().single() : await supabase.from('customers').insert(row).select().single()
    if (res.error) { toast(errMsg(res.error), true); return }
    const cid = res.data.id as number
    const keep = contacts.filter((x) => x.name.trim())
    const keepIds = keep.filter((x) => x.id).map((x) => x.id!)
    const old = (c.customer_contacts ?? []).map((x) => x.id!).filter((id) => !keepIds.includes(id))
    if (old.length) await supabase.from('customer_contacts').delete().in('id', old)
    for (const x of keep) {
      const r = { customer_id: cid, name: x.name.trim(), dept: x.dept || null, phone: x.phone || null, email: x.email || null, memo: x.memo || null }
      const { error } = x.id ? await supabase.from('customer_contacts').update(r).eq('id', x.id) : await supabase.from('customer_contacts').insert(r)
      if (error) { toast(errMsg(error), true); return }
    }
    toast('저장되었습니다'); onDone()
  }
  const del = async () => {
    if (!f.id || !confirm(`거래처 "${f.name}"을(를) 삭제할까요?`)) return
    const { error } = await supabase.from('customers').delete().eq('id', f.id)
    if (error) { toast(errMsg(error), true); return }
    toast('삭제되었습니다'); onDone()
  }
  const inp = (k: keyof Customer, cls = 'grow', ph = '') => (
    <input className={'inp ' + cls} placeholder={ph} value={(f[k] as string | undefined) ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
  )
  const setC = (i: number, p: Partial<Contact>) => setContacts((cs) => cs.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <Modal title={f.id ? '거래처 수정' : '신규 거래처'} onClose={onClose}
      footer={<>{f.id && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={del}>삭제</button>}
        <button className="btn primary" onClick={save}>저장</button><button className="btn" onClick={onClose}>닫기</button></>}>
      <div className="form-grid">
        <div className="f"><label className="req">거래처코드</label><div>{inp('code', 'w140')}</div></div>
        <div className="f"><label className="req">거래처명</label><div>{inp('name')}</div></div>
        <div className="f"><label>사업자번호</label><div>{inp('biz_no', 'w160', '000-00-00000')}</div></div>
        <div className="f"><label>대표자</label><div>{inp('ceo_name', 'w160')}</div></div>
        <div className="f"><label>전화</label><div>{inp('phone', 'w160')}</div></div>
        <div className="f"><label>휴대폰</label><div>{inp('mobile', 'w160')}</div></div>
        <div className="f"><label>이메일</label><div>{inp('email')}</div></div>
        <div className="f"><label>기본 결제방식</label><div>
          <input className="inp w160" list="pm-list2" value={f.default_payment ?? ''} onChange={(e) => setF({ ...f, default_payment: e.target.value })} />
          <datalist id="pm-list2">{PAYMENT_METHODS.map((p) => <option key={p} value={p} />)}</datalist></div></div>
        <div className="f full"><label>주소</label><div>{inp('address')}</div></div>
        <div className="f"><label>메모</label><div>{inp('memo')}</div></div>
        <div className="f"><label>사용여부</label><div><label className="radio"><input type="checkbox" checked={f.active !== false} onChange={(e) => setF({ ...f, active: e.target.checked })} />사용</label></div></div>
      </div>
      <div className="panel" style={{ marginTop: 10 }}>
        <div className="panel-h">거래처 담당자 <span style={{ flex: 1 }} /><button className="btn sm" onClick={() => setContacts([...contacts, { name: '', dept: '', phone: '', email: '', memo: '' }])}>+ 담당자 추가</button></div>
        <table className="grid">
          <thead><tr><th>이름</th><th>부서/직책</th><th>연락처</th><th>이메일</th><th>메모</th><th></th></tr></thead>
          <tbody>
            {contacts.map((x, i) => (
              <tr key={x.id ?? 'n' + i}>
                {(['name', 'dept', 'phone', 'email', 'memo'] as const).map((k) => (
                  <td key={k} className="cell"><input value={x[k] ?? ''} onChange={(e) => setC(i, { [k]: e.target.value })} /></td>
                ))}
                <td className="c"><button className="btn sm danger" onClick={() => setContacts(contacts.filter((_, j) => j !== i))}>삭제</button></td>
              </tr>
            ))}
            {!contacts.length && <tr><td colSpan={6} className="empty">등록된 담당자가 없습니다</td></tr>}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

/* ───────── 담당자(사원) ───────── */
export function Employees() {
  const [rows, setRows] = useState<Employee[]>([])
  const [name, setName] = useState('')
  const toast = useToast()
  const load = async () => {
    const { data } = await supabase.from('employees').select('*').order('active', { ascending: false }).order('sort').order('name')
    setRows((data as Employee[]) ?? [])
  }
  useEffect(() => { load() }, [])
  const add = async () => {
    if (!name.trim()) return
    const { error } = await supabase.from('employees').insert({ name: name.trim(), code: await nextCode('employees', 'E', 2), sort: rows.length + 1 })
    if (error) { toast(errMsg(error), true); return }
    setName(''); load()
  }
  const upd = async (id: number, p: Partial<Employee>) => {
    const { error } = await supabase.from('employees').update(p).eq('id', id)
    if (error) toast(errMsg(error), true); else load()
  }
  return (
    <>
      <PageTitle title="담당자(사원) 관리" />
      <p className="muted">판매입력의 "담당자" 목록입니다. 퇴사자는 삭제 대신 "사용안함"으로 바꾸면 과거 전표의 담당자 이름이 유지됩니다. (로그인 계정은 사용자관리에서 별도 관리)</p>
      <div className="filters"><input className="inp w160" placeholder="이름" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} /><button className="btn primary" onClick={add}>추가</button></div>
      <div className="tbl-wrap" style={{ maxWidth: 700 }}>
        <table className="grid">
          <thead><tr><th>코드</th><th>이름</th><th>연락처</th><th>정렬</th><th>사용</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.code}</td>
                <td className="cell"><input defaultValue={r.name} onBlur={(e) => e.target.value !== r.name && upd(r.id, { name: e.target.value })} /></td>
                <td className="cell"><input defaultValue={r.phone ?? ''} onBlur={(e) => e.target.value !== (r.phone ?? '') && upd(r.id, { phone: e.target.value || null })} /></td>
                <td className="cell" style={{ width: 70 }}><input className="num" defaultValue={r.sort} onBlur={(e) => Number(e.target.value) !== r.sort && upd(r.id, { sort: Number(e.target.value) || 0 })} /></td>
                <td className="c"><label className="radio"><input type="checkbox" checked={r.active} onChange={(e) => upd(r.id, { active: e.target.checked })} />{r.active ? '사용' : '사용안함'}</label></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
