-- Additive Sukna Home schema. Apply only to the intended Supabase project.
-- No unrelated tables, authentication accounts, or data are changed.
begin;
create table if not exists public.sukna_products (
  id text primary key,
  slug text not null unique,
  visible boolean not null default true,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now()
);
create table if not exists public.sukna_orders (
  id text primary key,
  checkout_attempt_key text,
  phone text not null,
  stage text not null default 'received' check (stage in ('received','design','carpentry','finishing','ready','delivered')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Additive for projects that already have Sukna tables. NULL allows existing
-- orders to remain unchanged; every newly submitted order supplies a key.
alter table public.sukna_orders add column if not exists checkout_attempt_key text;
create unique index if not exists sukna_orders_checkout_attempt_key_idx
  on public.sukna_orders(checkout_attempt_key)
  where checkout_attempt_key is not null;
create table if not exists public.sukna_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table if not exists public.sukna_settings (
  id text primary key check (id = 'shop'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object')
);
create table if not exists public.sukna_uploads (
  object_path text primary key,
  bucket text not null check (bucket in ('sukna-private','sukna-products')),
  content_type text not null,
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  expires_at timestamptz not null,
  claimed_order_id text references public.sukna_orders(id),
  created_at timestamptz not null default now()
);
-- A reservation prevents order submission from claiming an object while Storage
-- deletion is in flight. Stale reservations can be reclaimed by a later run.
alter table public.sukna_uploads add column if not exists cleanup_run_id uuid;
alter table public.sukna_uploads add column if not exists cleanup_reserved_at timestamptz;
create table if not exists public.sukna_upload_cleanup_runs (
  id uuid primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  grace_days integer not null check (grace_days between 1 and 365),
  cutoff_at timestamptz not null,
  batch_limit integer not null check (batch_limit between 1 and 100),
  dry_run boolean not null,
  state text not null check (state in ('dry_run','running','complete','partial','interrupted')),
  eligible_count integer not null default 0,
  candidate_count integer not null default 0,
  claimed_skipped_count integer not null default 0,
  order_reference_skipped_count integer not null default 0,
  active_reservation_skipped_count integer not null default 0,
  deleted_count integer not null default 0,
  failed_count integer not null default 0,
  candidate_paths text[] not null default '{}',
  deleted_paths text[] not null default '{}',
  failed_paths text[] not null default '{}',
  candidates jsonb not null default '[]'::jsonb check (jsonb_typeof(candidates) = 'array')
);
create table if not exists public.sukna_order_upload_refs (
  order_id text not null references public.sukna_orders(id) on delete cascade,
  object_path text not null,
  created_at timestamptz not null default now(),
  primary key (order_id, object_path)
);
create index if not exists sukna_orders_phone_idx on public.sukna_orders(phone);
create index if not exists sukna_orders_created_idx on public.sukna_orders(created_at desc);
create index if not exists sukna_uploads_expiry_idx on public.sukna_uploads(expires_at);
create index if not exists sukna_uploads_cleanup_run_idx on public.sukna_uploads(cleanup_run_id) where cleanup_run_id is not null;
create index if not exists sukna_order_upload_refs_path_idx on public.sukna_order_upload_refs(object_path);

-- Check exact string references anywhere in an order payload. This is
-- intentionally conservative: an unexpected payload shape keeps the file.
create or replace function public.sukna_jsonb_string_values(p_value jsonb)
returns setof text
language sql
immutable
set search_path = pg_catalog, public
as $$
  with recursive nodes(value) as (
    select p_value
    union all
    select child.value
    from nodes n
    cross join lateral (
      select a.value
        from jsonb_array_elements(
          case when jsonb_typeof(n.value) = 'array' then n.value else '[]'::jsonb end
        ) as a(value)
      union all
      select o.value
        from jsonb_each(
          case when jsonb_typeof(n.value) = 'object' then n.value else '{}'::jsonb end
        ) as o(key, value)
    ) child
  )
  select n.value #>> '{}'
  from nodes n
  where jsonb_typeof(n.value) = 'string';
$$;

create or replace function public.sukna_upload_is_order_referenced(p_path text)
returns boolean
language sql
stable
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.sukna_order_upload_refs r where r.object_path = p_path
  );
$$;

-- Backfill attachments that were already referenced before this guard existed.
insert into public.sukna_order_upload_refs(order_id, object_path)
select o.id, p.path
from public.sukna_orders o
cross join lateral public.sukna_jsonb_string_values(o.payload) as p(path)
where p.path ~ '^(receipt|room-photo)/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$'
on conflict(order_id, object_path) do nothing;

-- Every order insert claims its receipt and room photo in the same database
-- transaction. Cleanup reservations and order claims serialize on upload rows.
create or replace function public.sukna_claim_order_uploads()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_path text;
  v_upload public.sukna_uploads%rowtype;
  v_paths text[];
begin
  select coalesce(array_agg(distinct p.path order by p.path), '{}'::text[])
    into v_paths
  from public.sukna_jsonb_string_values(new.payload) as p(path)
  where p.path ~ '^(receipt|room-photo)/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$';

  foreach v_path in array v_paths loop
    if v_path !~ '^(receipt|room-photo)/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$' then
      raise exception 'SUKNA_UPLOAD_UNAVAILABLE' using errcode = 'P0001';
    end if;

    select * into v_upload
      from public.sukna_uploads
      where object_path = v_path
      for update;

    if not found
       or v_upload.bucket <> 'sukna-private'
       or (v_upload.claimed_order_id is not null and v_upload.claimed_order_id <> new.id)
       or exists (
            select 1 from public.sukna_order_upload_refs r
            where r.object_path = v_path and r.order_id <> new.id
          )
       or v_upload.cleanup_run_id is not null
       or (v_upload.expires_at <= now() and v_upload.claimed_order_id is distinct from new.id) then
      raise exception 'SUKNA_UPLOAD_UNAVAILABLE' using errcode = 'P0001';
    end if;
  end loop;

  if cardinality(v_paths) > 0 then
    insert into public.sukna_order_upload_refs(order_id, object_path)
      select new.id, p.path from unnest(v_paths) as p(path)
      on conflict(order_id, object_path) do nothing;
    update public.sukna_uploads
      set claimed_order_id = new.id
      where object_path = any(v_paths);
  end if;
  return new;
end;
$$;

drop trigger if exists sukna_claim_order_uploads_insert on public.sukna_orders;
create trigger sukna_claim_order_uploads_insert
after insert on public.sukna_orders
for each row execute function public.sukna_claim_order_uploads();
drop trigger if exists sukna_claim_order_uploads_payload_update on public.sukna_orders;
create trigger sukna_claim_order_uploads_payload_update
after update of payload on public.sukna_orders
for each row execute function public.sukna_claim_order_uploads();

-- Tracked inventory is decremented atomically with order creation. Products
-- without a stockQuantity value remain made-to-order and are not decremented.
create or replace function public.sukna_reserve_order_inventory()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_item record;
  v_product public.sukna_products%rowtype;
  v_stock integer;
begin
  if jsonb_typeof(new.payload->'items') <> 'array' then
    raise exception 'SUKNA_STOCK_UNAVAILABLE' using errcode = 'P0001';
  end if;

  for v_item in
    select item.value->>'productId' as product_id,
           sum((item.value->>'quantity')::integer)::integer as quantity
      from jsonb_array_elements(new.payload->'items') as item(value)
     group by item.value->>'productId'
     order by item.value->>'productId'
  loop
    select * into v_product
      from public.sukna_products
     where id = v_item.product_id
     for update;

    if not found
       or v_product.visible is not true
       or v_product.payload->>'available' is distinct from 'true' then
      raise exception 'SUKNA_STOCK_UNAVAILABLE' using errcode = 'P0001';
    end if;

    v_stock := nullif(v_product.payload->>'stockQuantity', '')::integer;
    if v_stock is not null then
      if v_stock < v_item.quantity then
        raise exception 'SUKNA_STOCK_UNAVAILABLE' using errcode = 'P0001';
      end if;
      update public.sukna_products
         set payload = jsonb_set(payload, '{stockQuantity}', to_jsonb(v_stock - v_item.quantity), true)
       where id = v_item.product_id;
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists sukna_reserve_order_inventory_insert on public.sukna_orders;
create trigger sukna_reserve_order_inventory_insert
after insert on public.sukna_orders
for each row execute function public.sukna_reserve_order_inventory();

create or replace function public.sukna_upload_cleanup_preview(p_grace_days integer default 30, p_limit integer default 25)
returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_run_id uuid := gen_random_uuid();
  v_cutoff timestamptz;
  v_eligible integer;
  v_claimed integer;
  v_referenced integer;
  v_reserved integer;
  v_candidates jsonb;
  v_paths text[];
  v_candidate_count integer;
begin
  if p_grace_days is null or p_grace_days < 1 or p_grace_days > 365
     or p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'Invalid cleanup bounds' using errcode = '22023';
  end if;
  v_cutoff := now() - make_interval(days => p_grace_days);

  select count(*)::integer into v_claimed
    from public.sukna_uploads u
    where u.bucket = 'sukna-private'
      and (u.object_path like 'receipt/%' or u.object_path like 'room-photo/%')
      and u.expires_at <= v_cutoff
      and u.claimed_order_id is not null;

  select count(*)::integer into v_referenced
    from public.sukna_uploads u
    where u.bucket = 'sukna-private'
      and (u.object_path like 'receipt/%' or u.object_path like 'room-photo/%')
      and u.expires_at <= v_cutoff
      and u.claimed_order_id is null
      and public.sukna_upload_is_order_referenced(u.object_path);

  select count(*)::integer into v_reserved
    from public.sukna_uploads u
    where u.bucket = 'sukna-private'
      and (u.object_path like 'receipt/%' or u.object_path like 'room-photo/%')
      and u.expires_at <= v_cutoff
      and u.cleanup_run_id is not null
      and u.cleanup_reserved_at >= now() - interval '1 hour';

  select count(*)::integer into v_eligible
    from public.sukna_uploads u
    where u.bucket = 'sukna-private'
      and (u.object_path ~ '^receipt/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$'
        or u.object_path ~ '^room-photo/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$')
      and u.expires_at <= v_cutoff
      and u.claimed_order_id is null
      and not public.sukna_upload_is_order_referenced(u.object_path)
      and (u.cleanup_run_id is null or u.cleanup_reserved_at < now() - interval '1 hour');

  select coalesce(jsonb_agg(jsonb_build_object(
           'objectPath', c.object_path,
           'purpose', split_part(c.object_path, '/', 1),
           'expiresAt', c.expires_at,
           'sizeBytes', c.size_bytes
         ) order by c.expires_at, c.object_path), '[]'::jsonb),
         coalesce(array_agg(c.object_path order by c.expires_at, c.object_path), '{}'::text[])
    into v_candidates, v_paths
    from (
      select u.object_path, u.expires_at, u.size_bytes
      from public.sukna_uploads u
      where u.bucket = 'sukna-private'
        and (u.object_path ~ '^receipt/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$'
          or u.object_path ~ '^room-photo/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$')
        and u.expires_at <= v_cutoff
        and u.claimed_order_id is null
        and not public.sukna_upload_is_order_referenced(u.object_path)
        and (u.cleanup_run_id is null or u.cleanup_reserved_at < now() - interval '1 hour')
      order by u.expires_at, u.object_path
      limit p_limit
    ) c;
  v_candidate_count := coalesce(cardinality(v_paths), 0);

  insert into public.sukna_upload_cleanup_runs(
    id, finished_at, grace_days, cutoff_at, batch_limit, dry_run, state,
    eligible_count, candidate_count, claimed_skipped_count,
    order_reference_skipped_count, active_reservation_skipped_count,
    candidate_paths, candidates
  ) values (
    v_run_id, now(), p_grace_days, v_cutoff, p_limit, true, 'dry_run',
    v_eligible, v_candidate_count, v_claimed, v_referenced, v_reserved,
    v_paths, v_candidates
  );

  return jsonb_build_object(
    'runId', v_run_id, 'dryRun', true, 'graceDays', p_grace_days,
    'cutoffAt', v_cutoff, 'limit', p_limit, 'eligibleCount', v_eligible,
    'candidateCount', v_candidate_count, 'truncated', v_eligible > v_candidate_count,
    'claimedSkippedCount', v_claimed, 'orderReferenceSkippedCount', v_referenced,
    'activeReservationSkippedCount', v_reserved, 'candidates', v_candidates
  );
end;
$$;

-- The workshop-approved destructive cleanup window is 30 days. Preview may
-- compare other windows, but this reservation function cannot execute them.
create or replace function public.sukna_upload_cleanup_reserve(p_run_id uuid, p_grace_days integer default 30, p_limit integer default 25)
returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_cutoff timestamptz;
  v_eligible integer;
  v_claimed integer;
  v_referenced integer;
  v_reserved integer;
  v_candidates jsonb;
  v_paths text[];
  v_candidate_count integer;
  v_previous_runs uuid[];
  v_updated_count integer;
begin
  if p_run_id is null or p_grace_days is distinct from 30
     or p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'Invalid cleanup bounds' using errcode = '22023';
  end if;
  v_cutoff := now() - make_interval(days => p_grace_days);

  select count(*)::integer into v_claimed
    from public.sukna_uploads u
    where u.bucket = 'sukna-private'
      and (u.object_path like 'receipt/%' or u.object_path like 'room-photo/%')
      and u.expires_at <= v_cutoff
      and u.claimed_order_id is not null;
  select count(*)::integer into v_referenced
    from public.sukna_uploads u
    where u.bucket = 'sukna-private'
      and (u.object_path like 'receipt/%' or u.object_path like 'room-photo/%')
      and u.expires_at <= v_cutoff
      and u.claimed_order_id is null
      and public.sukna_upload_is_order_referenced(u.object_path);
  select count(*)::integer into v_reserved
    from public.sukna_uploads u
    where u.bucket = 'sukna-private'
      and (u.object_path like 'receipt/%' or u.object_path like 'room-photo/%')
      and u.expires_at <= v_cutoff
      and u.cleanup_run_id is not null
      and u.cleanup_reserved_at >= now() - interval '1 hour';
  select count(*)::integer into v_eligible
    from public.sukna_uploads u
    where u.bucket = 'sukna-private'
      and (u.object_path ~ '^receipt/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$'
        or u.object_path ~ '^room-photo/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$')
      and u.expires_at <= v_cutoff
      and u.claimed_order_id is null
      and not public.sukna_upload_is_order_referenced(u.object_path)
      and (u.cleanup_run_id is null or u.cleanup_reserved_at < now() - interval '1 hour');

  select coalesce(array_agg(c.object_path order by c.expires_at, c.object_path), '{}'::text[]),
         coalesce(jsonb_agg(jsonb_build_object(
           'objectPath', c.object_path,
           'purpose', split_part(c.object_path, '/', 1),
           'expiresAt', c.expires_at,
           'sizeBytes', c.size_bytes
         ) order by c.expires_at, c.object_path), '[]'::jsonb),
         coalesce(array_agg(distinct c.cleanup_run_id) filter (where c.cleanup_run_id is not null), '{}'::uuid[])
    into v_paths, v_candidates, v_previous_runs
    from (
      select u.object_path, u.expires_at, u.size_bytes, u.cleanup_run_id
      from public.sukna_uploads u
      where u.bucket = 'sukna-private'
        and (u.object_path ~ '^receipt/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$'
          or u.object_path ~ '^room-photo/[0-9a-f-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$')
        and u.expires_at <= v_cutoff
        and u.claimed_order_id is null
        and not public.sukna_upload_is_order_referenced(u.object_path)
        and (u.cleanup_run_id is null or u.cleanup_reserved_at < now() - interval '1 hour')
      order by u.object_path
      limit p_limit
      for update skip locked
    ) c;
  v_candidate_count := coalesce(cardinality(v_paths), 0);

  if coalesce(cardinality(v_previous_runs), 0) > 0 then
    update public.sukna_upload_cleanup_runs
      set state = 'interrupted', finished_at = now()
      where id = any(v_previous_runs) and state = 'running';
  end if;

  insert into public.sukna_upload_cleanup_runs(
    id, finished_at, grace_days, cutoff_at, batch_limit, dry_run, state,
    eligible_count, candidate_count, claimed_skipped_count,
    order_reference_skipped_count, active_reservation_skipped_count,
    candidate_paths, candidates
  ) values (
    p_run_id, case when v_candidate_count = 0 then now() else null end,
    p_grace_days, v_cutoff, p_limit, false,
    case when v_candidate_count = 0 then 'complete' else 'running' end,
    v_eligible, v_candidate_count, v_claimed, v_referenced, v_reserved,
    v_paths, v_candidates
  );

  if v_candidate_count > 0 then
    update public.sukna_uploads
      set cleanup_run_id = p_run_id, cleanup_reserved_at = now()
      where object_path = any(v_paths)
        and claimed_order_id is null
        and (cleanup_run_id is null or cleanup_reserved_at < now() - interval '1 hour');
    get diagnostics v_updated_count = row_count;
    if v_updated_count <> v_candidate_count then
      raise exception 'SUKNA_CLEANUP_RESERVATION_FAILED' using errcode = 'P0001';
    end if;
  end if;

  return jsonb_build_object(
    'runId', p_run_id, 'dryRun', false, 'graceDays', p_grace_days,
    'cutoffAt', v_cutoff, 'limit', p_limit, 'eligibleCount', v_eligible,
    'candidateCount', v_candidate_count, 'truncated', v_eligible > v_candidate_count,
    'claimedSkippedCount', v_claimed, 'orderReferenceSkippedCount', v_referenced,
    'activeReservationSkippedCount', v_reserved, 'candidates', v_candidates
  );
end;
$$;

alter table public.sukna_products enable row level security;
alter table public.sukna_orders enable row level security;
alter table public.sukna_admins enable row level security;
alter table public.sukna_settings enable row level security;
alter table public.sukna_uploads enable row level security;
alter table public.sukna_upload_cleanup_runs enable row level security;
alter table public.sukna_order_upload_refs enable row level security;
-- Customer and admin writes pass through the validated server API.
-- Never expose orders, phone numbers or receipts to anonymous SELECT.
revoke all on public.sukna_orders, public.sukna_admins, public.sukna_uploads, public.sukna_upload_cleanup_runs, public.sukna_order_upload_refs from anon, authenticated;
revoke all on public.sukna_products, public.sukna_settings from anon, authenticated;
grant select on public.sukna_products, public.sukna_settings to anon, authenticated;
grant all on public.sukna_products, public.sukna_orders, public.sukna_admins, public.sukna_settings, public.sukna_uploads, public.sukna_upload_cleanup_runs, public.sukna_order_upload_refs to service_role;
revoke all on function public.sukna_upload_is_order_referenced(text) from public, anon, authenticated;
revoke all on function public.sukna_reserve_order_inventory() from public, anon, authenticated;
revoke all on function public.sukna_jsonb_string_values(jsonb) from public, anon, authenticated;
revoke all on function public.sukna_upload_cleanup_preview(integer, integer) from public, anon, authenticated;
revoke all on function public.sukna_upload_cleanup_reserve(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.sukna_upload_is_order_referenced(text) to service_role;
grant execute on function public.sukna_jsonb_string_values(jsonb) to service_role;
grant execute on function public.sukna_upload_cleanup_preview(integer, integer) to service_role;
grant execute on function public.sukna_upload_cleanup_reserve(uuid, integer, integer) to service_role;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='sukna_products' and policyname='sukna_public_visible_products') then
    create policy sukna_public_visible_products on public.sukna_products for select to anon, authenticated using (visible = true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='sukna_settings' and policyname='sukna_public_settings') then
    create policy sukna_public_settings on public.sukna_settings for select to anon, authenticated using (true);
  end if;
end $$;
insert into public.sukna_settings(id,payload) values ('shop','{"cliqAlias":"","cliqInstructionsAr":"لا تحول أي مبلغ قبل تأكيد بيانات الدفع من الورشة.","deliveryLeadTimeAr":"تحدد مدة التجهيز بعد مراجعة القياسات والتصميم."}')
on conflict(id) do nothing;
-- Explicitly labelled sample designs for a new catalog only. Existing rows are
-- left untouched; workshop staff must review prices before accepting orders.
with samples(id,name,category,price,dimensions,image) as (
  values
  ('shelf-bed','سرير سكنى بالرفوف','beds',220,'200 × 120 × 110','/assets/bed-white.webp'),
  ('work-desk','مكتب حسب القياس','desks',160,'140 × 65 × 75',null),
  ('bedroom-suite','غرفة نوم متكاملة','bedroom-sets',850,'200 × 160 × 110','/assets/bed-white.webp'),
  ('wardrobe','خزانة ملابس حسب المساحة','wardrobes',390,'180 × 60 × 220',null),
  ('shoe-cabinet','خزانة مدخل وأحذية','shoe-cabinets',130,'90 × 35 × 100',null)
)
insert into public.sukna_products(id,slug,visible,payload)
select id,id,true,jsonb_build_object(
  'id',id,'slug',id,'nameAr',name,'category',category,'basePriceJod',price,
  'standardDimensions',dimensions,'imageUrl',image,'images',case when image is null then '[]'::jsonb else jsonb_build_array(image) end,
  'descriptionAr','تصميم مرجعي وسعر استرشادي — يؤكد السعر والمواصفات بعد مراجعة الورشة.',
   'woodTypeAr','MDF مغلف','thicknessMm',18,'thicknessOptionsMm','[18]'::jsonb,
   'available',true,'visible',true,
   'discountPercent',0,'stockQuantity',null,'featured',category in ('beds','wardrobes'),
  'createdAt',now(),
  'swatches','[{"id":"white","nameAr":"الأبيض","hex":"#F4F2EC","finish":"lacquer"},{"id":"oak","nameAr":"الخشابي","hex":"#BB9364","finish":"oak"},{"id":"walnut","nameAr":"العسلي الجوزي","hex":"#784420","finish":"walnut"},{"id":"smoked","nameAr":"البني المحروق","hex":"#3B281C","finish":"smoked"},{"id":"black","nameAr":"الأسود","hex":"#191919","finish":"wood"},{"id":"grey","nameAr":"السكني","hex":"#999183","finish":"ash"},{"id":"beige","nameAr":"البيج","hex":"#CBC0AC","finish":"matte"},{"id":"cream","nameAr":"أوف وايت كريمي","hex":"#E8DFCE","finish":"matte"},{"id":"greige","nameAr":"بيج رمادي دافئ","hex":"#AA9B84","finish":"matte"},{"id":"medium-grey","nameAr":"رمادي متوسط","hex":"#777771","finish":"matte"},{"id":"taupe","nameAr":"رمادي بني غامق","hex":"#62594F","finish":"matte"},{"id":"striped","nameAr":"المخطط الرمادي","hex":"#73736C","finish":"ash"},{"id":"deep-black","nameAr":"أسود غامق","hex":"#101112","finish":"matte"},{"id":"rustic","nameAr":"العنفي","hex":"#8B633B","finish":"rustic"}]'::jsonb
)
from samples
where not exists(select 1 from public.sukna_products)
on conflict(id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
('sukna-products','sukna-products',true,10485760,array['image/jpeg','image/png','image/webp']),
('sukna-private','sukna-private',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf','video/mp4','video/quicktime','video/webm'])
on conflict(id) do nothing;
commit;
