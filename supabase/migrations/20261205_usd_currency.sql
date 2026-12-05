-- Convierte los montos existentes de DOP a USD una sola vez.
-- Tasa usada: RD$60.00 por US$1.00. Sincronizar con
-- frontend/src/config/currency.js antes de ejecutar si se desea otra tasa.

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
