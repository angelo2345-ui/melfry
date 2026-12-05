-- ============================================================
-- Melfry Rent Car - Esquema de base de datos (Supabase / PostgreSQL)
-- Ejecutar en: Supabase Dashboard > SQL Editor > New query
-- ============================================================

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------
-- VEHÍCULOS (flota)
-- ------------------------------------------------------------
create table if not exists public.vehicles (
  id           uuid primary key default gen_random_uuid(),
  brand        text not null,
  model        text not null,
  year         int,
  category     text not null default 'Sedán',
  transmission text default 'Automática',
  fuel         text default 'Gasolina',
  seats        int default 5,
  plate        text,
  daily_rate   numeric(12,2) not null default 0,
  weekly_rate  numeric(12,2),
  deposit      numeric(12,2) default 0,
  currency_code text not null default 'USD',
  status       text not null default 'disponible', -- disponible | rentado | mantenimiento
  image_url    text,
  images       text[] default '{}',                -- galería de fotos (URLs públicas de Storage)
  specs        text[] default '{}',
  featured     boolean default false,
  created_at   timestamptz default now()
);

-- ------------------------------------------------------------
-- CLIENTES
-- ------------------------------------------------------------
create table if not exists public.customers (
  id             uuid primary key default gen_random_uuid(),
  full_name      text not null,
  document_id    text,          -- cédula
  phone          text,
  email          text,
  address        text,
  license_number text,
  license_expiry date,
  notes          text,
  created_at     timestamptz default now()
);

-- ------------------------------------------------------------
-- RESERVAS / RENTAS
-- ------------------------------------------------------------
create table if not exists public.reservations (
  id              uuid primary key default gen_random_uuid(),
  vehicle_id      uuid references public.vehicles(id) on delete set null,
  customer_id     uuid references public.customers(id) on delete set null,
  start_date      date not null,
  end_date        date not null,
  days            int generated always as (greatest(end_date - start_date, 0)) stored,
  daily_rate      numeric(12,2) not null default 0,
  total           numeric(12,2) not null default 0,
  currency_code   text not null default 'USD',
  status          text not null default 'pendiente', -- pendiente | confirmada | activa | finalizada | cancelada
  pickup_location text,
  return_location text,
  notes           text,
  created_at      timestamptz default now()
);

-- ------------------------------------------------------------
-- PAGOS
-- ------------------------------------------------------------
create table if not exists public.payments (
  id             uuid primary key default gen_random_uuid(),
  reservation_id uuid references public.reservations(id) on delete cascade,
  amount         numeric(12,2) not null default 0,
  currency_code  text not null default 'USD',
  method         text not null default 'efectivo', -- efectivo | transferencia | tarjeta
  type           text not null default 'abono',    -- abono | total | reembolso
  reference      text,
  payment_date   date not null default current_date,
  receipt_path   text,
  notes          text,
  created_at     timestamptz default now()
);
alter table public.payments
  add column if not exists receipt_path text;

-- ------------------------------------------------------------
-- MIGRACIÓN DE MONEDA: convertir datos existentes de DOP a USD
-- Tasa editable: RD$60.00 por US$1.00. Mantener sincronizada con
-- frontend/src/config/currency.js. Las filas nuevas usan USD.
-- ------------------------------------------------------------
alter table public.vehicles
  add column if not exists currency_code text;
alter table public.reservations
  add column if not exists currency_code text;
alter table public.payments
  add column if not exists currency_code text;

update public.vehicles
set daily_rate = round(daily_rate / 60.00, 2),
    weekly_rate = case when weekly_rate is null then null else round(weekly_rate / 60.00, 2) end,
    deposit = case when deposit is null then null else round(deposit / 60.00, 2) end,
    currency_code = 'USD'
where currency_code is null;

update public.reservations
set daily_rate = round(daily_rate / 60.00, 2),
    total = round(total / 60.00, 2),
    currency_code = 'USD'
where currency_code is null;

update public.payments
set amount = round(amount / 60.00, 2),
    currency_code = 'USD'
where currency_code is null;

alter table public.vehicles alter column currency_code set default 'USD';
alter table public.vehicles alter column currency_code set not null;
alter table public.reservations alter column currency_code set default 'USD';
alter table public.reservations alter column currency_code set not null;
alter table public.payments alter column currency_code set default 'USD';
alter table public.payments alter column currency_code set not null;

-- ------------------------------------------------------------
-- ÍNDICES
-- ------------------------------------------------------------
create index if not exists idx_reservations_vehicle  on public.reservations(vehicle_id);
create index if not exists idx_reservations_customer on public.reservations(customer_id);
create index if not exists idx_reservations_status   on public.reservations(status);
create index if not exists idx_payments_reservation  on public.payments(reservation_id);

-- ------------------------------------------------------------
-- SEGURIDAD A NIVEL DE FILA (RLS)
-- Público (anon): solo lectura de la flota. Admin (authenticated): acceso total.
-- ------------------------------------------------------------
alter table public.vehicles     enable row level security;
alter table public.customers    enable row level security;
alter table public.reservations enable row level security;
alter table public.payments     enable row level security;

drop policy if exists "vehicles_public_read" on public.vehicles;
create policy "vehicles_public_read" on public.vehicles
  for select using (true);

drop policy if exists "vehicles_admin_all" on public.vehicles;
create policy "vehicles_admin_all" on public.vehicles
  for all to authenticated using (true) with check (true);

drop policy if exists "customers_admin_all" on public.customers;
create policy "customers_admin_all" on public.customers
  for all to authenticated using (true) with check (true);

drop policy if exists "reservations_admin_all" on public.reservations;
create policy "reservations_admin_all" on public.reservations
  for all to authenticated using (true) with check (true);

drop policy if exists "payments_admin_all" on public.payments;
create policy "payments_admin_all" on public.payments
  for all to authenticated using (true) with check (true);

-- Disponibilidad pública calculada por fecha sin exponer datos de clientes o reservas.
create or replace function public.get_vehicle_availability()
returns table(vehicle_id uuid, status text)
language sql
stable
security definer
set search_path = public
as $$
  with santo_domingo_today as (
    select (now() at time zone 'America/Santo_Domingo')::date as today
  )
  select
    v.id,
    case
      when v.status = 'mantenimiento' then 'mantenimiento'
      when exists (
        select 1
        from public.reservations r
        where r.vehicle_id = v.id
          and r.status in ('confirmada', 'activa')
          and r.start_date <= santo_domingo_today.today
          and r.end_date >= santo_domingo_today.today
      ) then 'rentado'
      else 'disponible'
    end as status
  from public.vehicles v
  cross join santo_domingo_today;
$$;

revoke all on function public.get_vehicle_availability() from public;
grant execute on function public.get_vehicle_availability() to anon, authenticated;

-- ------------------------------------------------------------
-- ALMACENAMIENTO DE IMÁGENES (Supabase Storage)
-- Bucket público "vehicles" para las fotos de la flota.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('vehicles', 'vehicles', true)
on conflict (id) do nothing;

-- Público (anon): lectura de las fotos de los vehículos.
drop policy if exists "vehicles_images_public_read" on storage.objects;
create policy "vehicles_images_public_read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'vehicles');

-- Admin (authenticated): subir y eliminar imágenes.
drop policy if exists "vehicles_images_admin_write" on storage.objects;
create policy "vehicles_images_admin_write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'vehicles');

drop policy if exists "vehicles_images_admin_delete" on storage.objects;
create policy "vehicles_images_admin_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'vehicles');

-- Bucket privado para comprobantes de pago (solo admin autenticado).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-receipts',
  'payment-receipts',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "payment_receipts_admin_read" on storage.objects;
create policy "payment_receipts_admin_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'payment-receipts');

drop policy if exists "payment_receipts_admin_upload" on storage.objects;
create policy "payment_receipts_admin_upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'payment-receipts');

drop policy if exists "payment_receipts_admin_delete" on storage.objects;
create policy "payment_receipts_admin_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'payment-receipts');

-- ------------------------------------------------------------
-- DATOS INICIALES DE LA FLOTA (se insertan solo si la tabla está vacía)
-- ------------------------------------------------------------
do $$
begin
  if (select count(*) from public.vehicles) = 0 then
    insert into public.vehicles
      (brand, model, year, category, transmission, fuel, seats, daily_rate, weekly_rate, deposit, currency_code, status, image_url, specs, featured)
    values
      ('Toyota', 'Corolla', 2022, 'Sedán', 'Automática', 'Gasolina', 5, 58.33, 350, 83.33, 'USD', 'disponible',
       'https://images.pexels.com/photos/170811/pexels-photo-170811.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940',
       ARRAY['Aire acondicionado', 'Bluetooth', 'Cámara de reversa', 'Excelente consumo'], true),
      ('Hyundai', 'Tucson', 2023, 'SUV', 'Automática', 'Gasolina', 5, 86.67, 516.67, 133.33, 'USD', 'disponible',
       'https://images.pexels.com/photos/116675/pexels-photo-116675.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940',
       ARRAY['7 pasajeros opcional', 'Pantalla táctil', 'Control crucero', 'Maletero amplio'], true),
      ('Kia', 'Rio', 2021, 'Compacto', 'Automática', 'Gasolina', 5, 46.67, 283.33, 66.67, 'USD', 'disponible',
       'https://images.pexels.com/photos/337909/pexels-photo-337909.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940',
       ARRAY['Sistema Eco', 'Aire digital', 'Cristales eléctricos', 'Bajo consumo'], true),
      ('Honda', 'CR-V', 2022, 'SUV', 'Automática', 'Gasolina', 5, 91.67, 550, 133.33, 'USD', 'disponible',
       'https://images.pexels.com/photos/6732612/pexels-photo-6732612.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940',
       ARRAY['Cuero', 'Techo panorámico', 'Cámara 360°', 'Sensores de parqueo'], false),
      ('Mercedes-Benz', 'C-Class', 2021, 'Sedán', 'Automática', 'Gasolina', 5, 125, 750, 200, 'USD', 'disponible',
       'https://images.pexels.com/photos/3894049/pexels-photo-3894049.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940',
       ARRAY['Interior de lujo', 'Navegación GPS', 'Asientos eléctricos', 'Sonido premium'], true),
      ('Tesla', 'Model 3', 2023, 'Eléctrico', 'Automática', 'Eléctrico', 5, 150, 900, 250, 'USD', 'mantenimiento',
       'https://images.pexels.com/photos/1280560/pexels-photo-1280560.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940',
       ARRAY['Autonomía 420 km', 'Carga rápida', 'Autopilot', 'Cero emisiones'], false);
  end if;
end $$;

-- ------------------------------------------------------------
-- MIGRACIÓN: agregar columna de galería de imágenes
-- Ejecutar si la tabla vehicles ya existía antes de esta actualización.
-- ------------------------------------------------------------
alter table public.vehicles
  add column if not exists images text[] default '{}';
