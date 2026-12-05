-- Calcula el estado de cada vehículo según las reservas confirmadas/activas.
-- El día de devolución se considera ocupado hasta el final del día local;
-- vuelve a estar disponible al día siguiente en America/Santo_Domingo.
-- Solo expone vehículo y estado calculado, nunca datos privados de reservas.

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
