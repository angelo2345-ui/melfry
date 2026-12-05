-- Guarda la ruta de la foto del comprobante en cada pago.
alter table public.payments
  add column if not exists receipt_path text;

-- Bucket privado, con límite de 5 MB y solo imágenes permitidas.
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
