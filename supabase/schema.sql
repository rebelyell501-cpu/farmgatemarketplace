-- Farmgate Marketplace: Supabase/PostgreSQL schema
-- Run this in Supabase SQL Editor.

begin;

create extension if not exists pgcrypto;

-- Vendors table (maps from SQLite vendors table)
create table if not exists public.vendors (
  id bigserial primary key,
  name text not null default '',
  username text not null,
  type text not null default 'farm' check (type in ('farm', 'farmgate', 'market')),
  description text not null default '',
  address text not null default '',
  lat double precision,
  lng double precision,
  phone text not null default '',
  email text,
  created_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  password_hash text not null default '',
  image text not null default ''
);

-- Case-insensitive uniqueness to match app behavior
create unique index if not exists vendors_username_lower_uniq
  on public.vendors (lower(username));

create unique index if not exists vendors_email_lower_uniq
  on public.vendors (lower(email))
  where email is not null and btrim(email) <> '';

create index if not exists vendors_type_idx on public.vendors (type);
create index if not exists vendors_created_at_idx on public.vendors (created_at desc);

-- Products table (maps from SQLite products table)
create table if not exists public.products (
  id bigserial primary key,
  vendor_id bigint not null references public.vendors(id) on delete cascade,
  name text not null default '',
  category text not null default '',
  price numeric(10,2) not null default 0,
  description text not null default ''
);

create index if not exists products_vendor_id_idx on public.products (vendor_id);
create index if not exists products_category_idx on public.products (lower(category));
create index if not exists products_name_idx on public.products (lower(name));

-- Helpful read view for listings + vendor/product joins
create or replace view public.v_vendor_products as
select
  v.id as vendor_id,
  v.name as vendor_name,
  v.username,
  v.type,
  v.description as vendor_description,
  v.address,
  v.lat,
  v.lng,
  v.phone,
  v.email,
  v.image,
  v.created_at,
  p.id as product_id,
  p.name as product_name,
  p.category,
  p.price,
  p.description as product_description
from public.vendors v
left join public.products p on p.vendor_id = v.id;

commit;

-- Optional (only if you plan to use Supabase Auth directly):
-- alter table public.vendors enable row level security;
-- alter table public.products enable row level security;
