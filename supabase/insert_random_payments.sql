-- Pagos ficticios para las siete reservas creadas por
-- insert_random_reservations.sql.
-- Reservas 1, 3, 5 y 7 se pagan completas.
-- Reservas 2, 4 y 6 tienen dos abonos que suman exactamente el total.
-- Las fechas se distribuyen en los últimos seis meses para poblar el gráfico.
-- Son fechas ficticias de demostración; no representan movimientos reales.
-- Solo usa efectivo/tarjeta; las transferencias requieren foto de comprobante.
-- Al reejecutarlo, actualiza los pagos de prueba existentes en vez de duplicarlos.

with plan_pagos (
  reservation_ref,
  payment_ref,
  payment_type,
  installment_number,
  method,
  payment_date
) as (
  values
    ('RESERVA_PRUEBA_CLIENTE_01', 'TEST-PAGO-01-TOTAL', 'total', 1, 'tarjeta', current_date),
    ('RESERVA_PRUEBA_CLIENTE_02', 'TEST-PAGO-02-ABONO-1', 'abono', 1, 'efectivo', (current_date - interval '1 month')::date),
    ('RESERVA_PRUEBA_CLIENTE_02', 'TEST-PAGO-02-ABONO-2', 'abono', 2, 'tarjeta', (current_date - interval '1 month')::date + 14),
    ('RESERVA_PRUEBA_CLIENTE_03', 'TEST-PAGO-03-TOTAL', 'total', 1, 'efectivo', (current_date - interval '2 months')::date),
    ('RESERVA_PRUEBA_CLIENTE_04', 'TEST-PAGO-04-ABONO-1', 'abono', 1, 'tarjeta', (current_date - interval '3 months')::date),
    ('RESERVA_PRUEBA_CLIENTE_04', 'TEST-PAGO-04-ABONO-2', 'abono', 2, 'efectivo', (current_date - interval '3 months')::date + 14),
    ('RESERVA_PRUEBA_CLIENTE_05', 'TEST-PAGO-05-TOTAL', 'total', 1, 'tarjeta', (current_date - interval '4 months')::date),
    ('RESERVA_PRUEBA_CLIENTE_06', 'TEST-PAGO-06-ABONO-1', 'abono', 1, 'efectivo', (current_date - interval '5 months')::date),
    ('RESERVA_PRUEBA_CLIENTE_06', 'TEST-PAGO-06-ABONO-2', 'abono', 2, 'tarjeta', (current_date - interval '5 months')::date + 14),
    ('RESERVA_PRUEBA_CLIENTE_07', 'TEST-PAGO-07-TOTAL', 'total', 1, 'efectivo', current_date - 7)
),
pagos_con_reserva as (
  select
    r.id as reservation_id,
    p.payment_ref,
    p.payment_type,
    p.installment_number,
    p.method,
    p.payment_date,
    case
      when p.payment_type = 'total' then r.total
      when p.installment_number = 1 then round(r.total / 2, 2)
      else r.total - round(r.total / 2, 2)
    end as amount
  from plan_pagos p
  join public.reservations r
    on r.notes = p.reservation_ref
),
pagos_actualizados as (
  update public.payments existing
  set reservation_id = calculated.reservation_id,
      amount = calculated.amount,
      method = calculated.method,
      type = calculated.payment_type,
      payment_date = calculated.payment_date,
      notes = 'Pago ficticio para pruebas'
  from pagos_con_reserva calculated
  where existing.reference = calculated.payment_ref
  returning
    existing.id,
    existing.reservation_id,
    existing.amount,
    existing.method,
    existing.type,
    existing.reference,
    existing.payment_date
),
pagos_insertados as (
  insert into public.payments (
    reservation_id,
    amount,
    method,
    type,
    reference,
    payment_date,
    notes
  )
  select
    calculated.reservation_id,
    calculated.amount,
    calculated.method,
    calculated.payment_type,
    calculated.payment_ref,
    calculated.payment_date,
    'Pago ficticio para pruebas'
  from pagos_con_reserva calculated
  where not exists (
    select 1
    from public.payments existing
    where existing.reference = calculated.payment_ref
  )
  returning id, reservation_id, amount, method, type, reference, payment_date
)
select * from pagos_actualizados
union all
select * from pagos_insertados;
