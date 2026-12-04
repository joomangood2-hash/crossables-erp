-- 크로서블스 ERP v1 스키마
create extension if not exists pg_trgm with schema extensions;
create schema if not exists private;

-- ───────── 사용자(로그인 계정) ─────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null default '',
  role text not null default 'staff' check (role in ('admin','staff')),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active);
$$;
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'admin');
$$;
revoke all on function private.is_staff() from public, anon;
revoke all on function private.is_admin() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.is_admin() to authenticated;

-- 새 auth 사용자 → 비활성 프로필 자동 생성 (관리자 승인/생성 시 활성화)
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data->>'name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function private.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- 감사 필드 트리거
create or replace function private.touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_table_name <> 'profiles' then
    new.updated_by := (select auth.uid());
  end if;
  return new;
end $$;

-- ───────── 사원(담당자) ─────────
create table public.employees (
  id bigint generated always as identity primary key,
  code text unique,
  name text not null,
  phone text,
  active boolean not null default true,
  sort int not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ───────── 거래처 ─────────
create table public.customers (
  id bigint generated always as identity primary key,
  code text not null unique,
  name text not null,
  biz_no text,
  ceo_name text,
  phone text,
  mobile text,
  email text,
  address text,
  default_payment text,
  memo text,
  active boolean not null default true,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index customers_name_trgm on public.customers using gin (name extensions.gin_trgm_ops);

create table public.customer_contacts (
  id bigint generated always as identity primary key,
  customer_id bigint not null references public.customers(id) on delete cascade,
  name text not null,
  dept text,
  phone text,
  email text,
  memo text,
  created_at timestamptz not null default now()
);
create index customer_contacts_customer_idx on public.customer_contacts (customer_id);

-- ───────── 품목 ─────────
create table public.items (
  id bigint generated always as identity primary key,
  code text not null unique,
  name text not null,
  spec text,
  unit text not null default 'EA',
  category text,
  sale_price numeric(14,2) not null default 0,
  purchase_price numeric(14,2) not null default 0,
  track_stock boolean not null default false,
  safety_stock numeric(14,3) not null default 0,
  memo text,
  active boolean not null default true,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index items_name_trgm on public.items using gin (name extensions.gin_trgm_ops);

-- ───────── 판매 ─────────
create table public.sales (
  id bigint generated always as identity primary key,
  sale_date date not null default current_date,
  sale_no int not null,
  customer_id bigint references public.customers(id) on delete restrict,
  customer_name text not null default '',
  employee_id bigint references public.employees(id) on delete set null,
  payment_method text,
  tax_type text not null default '부가세율 적용',
  memo text,
  evidence text,
  contact_name text,
  ship_date date,
  ship_method text,
  pay_status text not null default '결제완료' check (pay_status in ('결제완료','미결제','후불결제')),
  paid_date date,
  supply_total numeric(16,2) not null default 0,
  vat_total numeric(16,2) not null default 0,
  total numeric(16,2) not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (sale_date, sale_no)
);
create index sales_customer_idx on public.sales (customer_id);
create index sales_employee_idx on public.sales (employee_id);
create index sales_pay_status_idx on public.sales (pay_status) where pay_status <> '결제완료';
create index sales_contact_trgm on public.sales using gin (contact_name extensions.gin_trgm_ops);
create index sales_customer_name_trgm on public.sales using gin (customer_name extensions.gin_trgm_ops);

create table public.sale_lines (
  id bigint generated always as identity primary key,
  sale_id bigint not null references public.sales(id) on delete cascade,
  line_no int not null,
  item_id bigint references public.items(id) on delete restrict,
  item_code text,
  item_name text not null,
  spec text,
  qty numeric(14,3) not null default 0,
  unit_price numeric(14,2) not null default 0,
  unit_price_vat numeric(14,2) not null default 0,
  supply numeric(16,2) not null default 0,
  vat numeric(16,2) not null default 0,
  amount numeric(16,2) not null default 0,
  note text
);
create index sale_lines_sale_idx on public.sale_lines (sale_id);
create index sale_lines_item_idx on public.sale_lines (item_id);
create index sale_lines_name_trgm on public.sale_lines using gin (item_name extensions.gin_trgm_ops);

-- ───────── 입고(구매) ─────────
create table public.purchases (
  id bigint generated always as identity primary key,
  in_date date not null default current_date,
  in_no int not null,
  supplier text,
  memo text,
  total numeric(16,2) not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (in_date, in_no)
);
create table public.purchase_lines (
  id bigint generated always as identity primary key,
  purchase_id bigint not null references public.purchases(id) on delete cascade,
  line_no int not null,
  item_id bigint not null references public.items(id) on delete restrict,
  qty numeric(14,3) not null default 0,
  unit_cost numeric(14,2) not null default 0,
  amount numeric(16,2) not null default 0,
  note text
);
create index purchase_lines_purchase_idx on public.purchase_lines (purchase_id);
create index purchase_lines_item_idx on public.purchase_lines (item_id);

-- ───────── 재고 수불 ─────────
create table public.stock_moves (
  id bigint generated always as identity primary key,
  item_id bigint not null references public.items(id) on delete restrict,
  move_date date not null default current_date,
  move_type text not null check (move_type in ('기초','입고','판매','조정')),
  qty numeric(14,3) not null,
  sale_id bigint references public.sales(id) on delete cascade,
  purchase_id bigint references public.purchases(id) on delete cascade,
  memo text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index stock_moves_item_idx on public.stock_moves (item_id, move_date);
create index stock_moves_sale_idx on public.stock_moves (sale_id);
create index stock_moves_purchase_idx on public.stock_moves (purchase_id);

-- 감사 트리거 연결
create trigger t_touch before update on public.profiles for each row execute function private.touch();
create trigger t_touch before update on public.employees for each row execute function private.touch();
create trigger t_touch before update on public.customers for each row execute function private.touch();
create trigger t_touch before update on public.items for each row execute function private.touch();
create trigger t_touch before update on public.sales for each row execute function private.touch();
create trigger t_touch before update on public.purchases for each row execute function private.touch();

-- ───────── 뷰 ─────────
create view public.item_stock with (security_invoker = true) as
select i.*,
       coalesce(s.qty, 0)::numeric(14,3) as stock_qty,
       (i.track_stock and coalesce(s.qty,0) <= i.safety_stock) as is_low
from public.items i
left join (select item_id, sum(qty) qty from public.stock_moves group by item_id) s on s.item_id = i.id;

create view public.sale_line_view with (security_invoker = true) as
select l.id as line_id, l.line_no, l.item_id, l.item_code, l.item_name, l.spec, l.qty,
       l.unit_price, l.unit_price_vat, l.supply, l.vat, l.amount, l.note,
       s.id as sale_id, s.sale_date, s.sale_no, s.customer_id, s.customer_name, s.employee_id,
       e.name as employee_name, s.payment_method, s.tax_type, s.memo, s.contact_name,
       s.ship_date, s.ship_method, s.pay_status, s.paid_date, s.evidence
from public.sale_lines l
join public.sales s on s.id = l.sale_id
left join public.employees e on e.id = s.employee_id;

-- ───────── RLS ─────────
alter table public.profiles enable row level security;
alter table public.employees enable row level security;
alter table public.customers enable row level security;
alter table public.customer_contacts enable row level security;
alter table public.items enable row level security;
alter table public.sales enable row level security;
alter table public.sale_lines enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_lines enable row level security;
alter table public.stock_moves enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using ((select private.is_staff()) or id = (select auth.uid()));
create policy profiles_admin_update on public.profiles for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

do $$
declare t text;
begin
  foreach t in array array['employees','customers','customer_contacts','items','sales','sale_lines','purchases','purchase_lines','stock_moves'] loop
    execute format('create policy %1$s_staff_all on public.%1$s for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()))', t);
  end loop;
end $$;

-- Data API 권한 (anon 차단, 로그인 사용자만)
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, delete on public.profiles from authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ───────── 전표 저장 RPC (재고 자동 반영) ─────────
create or replace function public.save_sale(p_id bigint, p_header jsonb, p_lines jsonb)
returns public.sales
language plpgsql security invoker set search_path = '' as $$
declare
  v_sale public.sales;
  v_date date := coalesce((p_header->>'sale_date')::date, current_date);
  v_old_date date;
  v_no int;
begin
  if not (select private.is_staff()) then
    raise exception '권한이 없습니다';
  end if;

  if p_id is null then
    perform pg_advisory_xact_lock(hashtext('sale:' || v_date::text));
    select coalesce(max(sale_no), 0) + 1 into v_no from public.sales where sale_date = v_date;
    insert into public.sales (sale_date, sale_no) values (v_date, v_no) returning * into v_sale;
  else
    select * into v_sale from public.sales where id = p_id for update;
    if not found then raise exception '전표를 찾을 수 없습니다'; end if;
    v_old_date := v_sale.sale_date;
    if v_old_date <> v_date then
      perform pg_advisory_xact_lock(hashtext('sale:' || v_date::text));
      select coalesce(max(sale_no), 0) + 1 into v_no from public.sales where sale_date = v_date;
      update public.sales set sale_date = v_date, sale_no = v_no where id = p_id;
    end if;
  end if;

  update public.sales set
    customer_id    = nullif(p_header->>'customer_id','')::bigint,
    customer_name  = coalesce(p_header->>'customer_name',''),
    employee_id    = nullif(p_header->>'employee_id','')::bigint,
    payment_method = nullif(p_header->>'payment_method',''),
    tax_type       = coalesce(nullif(p_header->>'tax_type',''), '부가세율 적용'),
    memo           = nullif(p_header->>'memo',''),
    evidence       = nullif(p_header->>'evidence',''),
    contact_name   = nullif(p_header->>'contact_name',''),
    ship_date      = nullif(p_header->>'ship_date','')::date,
    ship_method    = nullif(p_header->>'ship_method',''),
    pay_status     = coalesce(nullif(p_header->>'pay_status',''), '결제완료'),
    paid_date      = nullif(p_header->>'paid_date','')::date
  where id = v_sale.id;

  delete from public.sale_lines where sale_id = v_sale.id;
  delete from public.stock_moves where sale_id = v_sale.id;

  insert into public.sale_lines (sale_id, line_no, item_id, item_code, item_name, spec, qty, unit_price, unit_price_vat, supply, vat, amount, note)
  select v_sale.id, row_number() over (order by ord), nullif(l->>'item_id','')::bigint, nullif(l->>'item_code',''),
         coalesce(l->>'item_name',''), nullif(l->>'spec',''),
         coalesce(nullif(l->>'qty','')::numeric,0), coalesce(nullif(l->>'unit_price','')::numeric,0),
         coalesce(nullif(l->>'unit_price_vat','')::numeric,0), coalesce(nullif(l->>'supply','')::numeric,0),
         coalesce(nullif(l->>'vat','')::numeric,0), coalesce(nullif(l->>'amount','')::numeric,0), nullif(l->>'note','')
  from jsonb_array_elements(p_lines) with ordinality as x(l, ord)
  where coalesce(l->>'item_name','') <> '' or nullif(l->>'item_id','') is not null;

  insert into public.stock_moves (item_id, move_date, move_type, qty, sale_id, memo)
  select sl.item_id, v_date, '판매', -sl.qty, v_sale.id, null
  from public.sale_lines sl join public.items i on i.id = sl.item_id
  where sl.sale_id = v_sale.id and i.track_stock and sl.qty <> 0;

  update public.sales s set
    supply_total = coalesce(t.supply,0), vat_total = coalesce(t.vat,0), total = coalesce(t.amount,0)
  from (select sum(supply) supply, sum(vat) vat, sum(amount) amount from public.sale_lines where sale_id = v_sale.id) t
  where s.id = v_sale.id
  returning s.* into v_sale;

  return v_sale;
end $$;

create or replace function public.save_purchase(p_id bigint, p_header jsonb, p_lines jsonb)
returns public.purchases
language plpgsql security invoker set search_path = '' as $$
declare
  v_p public.purchases;
  v_date date := coalesce((p_header->>'in_date')::date, current_date);
  v_no int;
begin
  if not (select private.is_staff()) then raise exception '권한이 없습니다'; end if;
  if p_id is null then
    perform pg_advisory_xact_lock(hashtext('purchase:' || v_date::text));
    select coalesce(max(in_no),0)+1 into v_no from public.purchases where in_date = v_date;
    insert into public.purchases (in_date, in_no) values (v_date, v_no) returning * into v_p;
  else
    select * into v_p from public.purchases where id = p_id for update;
    if not found then raise exception '입고 전표를 찾을 수 없습니다'; end if;
    if v_p.in_date <> v_date then
      perform pg_advisory_xact_lock(hashtext('purchase:' || v_date::text));
      select coalesce(max(in_no),0)+1 into v_no from public.purchases where in_date = v_date;
      update public.purchases set in_date = v_date, in_no = v_no where id = p_id;
    end if;
  end if;
  update public.purchases set supplier = nullif(p_header->>'supplier',''), memo = nullif(p_header->>'memo','') where id = v_p.id;

  delete from public.purchase_lines where purchase_id = v_p.id;
  delete from public.stock_moves where purchase_id = v_p.id;

  insert into public.purchase_lines (purchase_id, line_no, item_id, qty, unit_cost, amount, note)
  select v_p.id, row_number() over (order by ord), (l->>'item_id')::bigint,
         coalesce(nullif(l->>'qty','')::numeric,0), coalesce(nullif(l->>'unit_cost','')::numeric,0),
         coalesce(nullif(l->>'amount','')::numeric,0), nullif(l->>'note','')
  from jsonb_array_elements(p_lines) with ordinality as x(l, ord)
  where nullif(l->>'item_id','') is not null;

  insert into public.stock_moves (item_id, move_date, move_type, qty, purchase_id)
  select pl.item_id, v_date, '입고', pl.qty, v_p.id
  from public.purchase_lines pl join public.items i on i.id = pl.item_id
  where pl.purchase_id = v_p.id and i.track_stock and pl.qty <> 0;

  update public.purchases p set total = coalesce((select sum(amount) from public.purchase_lines where purchase_id = v_p.id),0)
  where p.id = v_p.id returning p.* into v_p;
  return v_p;
end $$;

-- ───────── 집계 RPC ─────────
create or replace function public.sales_summary(p_from date, p_to date, p_group text)
returns table (key text, label text, cnt bigint, qty numeric, supply numeric, vat numeric, amount numeric)
language sql stable security invoker set search_path = '' as $$
  select * from (
    select
      case p_group when 'month' then to_char(v.sale_date,'YYYY-MM')
                   when 'customer' then coalesce(v.customer_id::text, v.customer_name)
                   when 'employee' then coalesce(v.employee_id::text,'-')
                   else coalesce(v.item_code, v.item_name) end as key,
      case p_group when 'month' then max(to_char(v.sale_date,'YYYY-MM'))
                   when 'customer' then max(v.customer_name)
                   when 'employee' then coalesce(max(v.employee_name),'(미지정)')
                   else max(v.item_name) end as label,
      count(distinct v.sale_id) as cnt, sum(v.qty) as qty, sum(v.supply) as supply,
      sum(v.vat) as vat, sum(v.amount) as amount
    from public.sale_line_view v
    where v.sale_date between p_from and p_to
    group by 1
  ) t
  order by case when p_group = 'month' then t.key end, t.amount desc nulls last;
$$;

revoke execute on function public.save_sale(bigint, jsonb, jsonb) from public, anon;
revoke execute on function public.save_purchase(bigint, jsonb, jsonb) from public, anon;
revoke execute on function public.sales_summary(date, date, text) from public, anon;
grant execute on function public.save_sale(bigint, jsonb, jsonb) to authenticated;
grant execute on function public.save_purchase(bigint, jsonb, jsonb) to authenticated;
grant execute on function public.sales_summary(date, date, text) to authenticated;
