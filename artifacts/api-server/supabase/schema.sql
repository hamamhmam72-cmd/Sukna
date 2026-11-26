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
create index if not exists sukna_orders_phone_idx on public.sukna_orders(phone);
create index if not exists sukna_orders_created_idx on public.sukna_orders(created_at desc);
create index if not exists sukna_uploads_expiry_idx on public.sukna_uploads(expires_at);
alter table public.sukna_products enable row level security;
alter table public.sukna_orders enable row level security;
alter table public.sukna_admins enable row level security;
alter table public.sukna_settings enable row level security;
alter table public.sukna_uploads enable row level security;
-- Customer and admin writes pass through the validated server API.
-- Never expose orders, phone numbers or receipts to anonymous SELECT.
revoke all on public.sukna_orders, public.sukna_admins, public.sukna_uploads from anon, authenticated;
revoke all on public.sukna_products, public.sukna_settings from anon, authenticated;
grant select on public.sukna_products, public.sukna_settings to anon, authenticated;
grant all on public.sukna_products, public.sukna_orders, public.sukna_admins, public.sukna_settings, public.sukna_uploads to service_role;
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
  'woodTypeAr','MDF مغلف','thicknessMm',18,'available',true,'featured',category in ('beds','wardrobes'),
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
