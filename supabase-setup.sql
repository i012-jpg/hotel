create extension if not exists pgcrypto;
create sequence if not exists public.order_number_seq start 1;

create table if not exists public.staff_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'kitchen', 'cashier')),
  created_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id text primary key,
  name text not null check (char_length(name) between 1 and 70),
  description text not null default '',
  price integer not null check (price > 0),
  category text not null check (char_length(category) between 1 and 40),
  emoji text not null default '🍽️',
  photo_path text,
  is_vegetarian boolean not null default true,
  is_available boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default ('MH-' || lpad(nextval('public.order_number_seq')::text, 3, '0')),
  tracking_token uuid not null unique default gen_random_uuid(),
  table_number text not null check (table_number ~ '^[A-Za-z0-9-]{1,12}$'),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  subtotal integer not null check (subtotal > 0),
  tax integer not null check (tax >= 0),
  total integer not null check (total = subtotal + tax),
  payment_method text not null check (payment_method in ('Cash', 'Online')),
  payment_received boolean not null default false,
  status text not null default 'new' check (status in ('new', 'preparing', 'ready', 'served')),
  created_at timestamptz not null default now()
);

alter table public.orders
  add column if not exists tracking_token uuid not null default gen_random_uuid();
create unique index if not exists orders_tracking_token_key
  on public.orders (tracking_token);

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  rating integer not null check (rating between 1 and 5),
  message text not null check (char_length(message) between 1 and 1500),
  phone text,
  opted_in boolean not null default false,
  created_at timestamptz not null default now(),
  check (not opted_in or (phone is not null and char_length(phone) between 7 and 24))
);

create table if not exists public.hotel_settings (
  id text primary key default 'main' check (id = 'main'),
  name text not null check (char_length(btrim(name)) between 1 and 80)
);

insert into public.hotel_settings (id, name)
values ('main', 'I.M HOTEL')
on conflict (id) do nothing;

create or replace function public.has_staff_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.staff_members
    where user_id = auth.uid() and role = any(allowed_roles)
  );
$$;

alter table public.staff_members enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.feedback enable row level security;
alter table public.hotel_settings enable row level security;

drop policy if exists "staff can read own membership" on public.staff_members;
create policy "staff can read own membership"
  on public.staff_members for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "public can read available menu" on public.menu_items;
create policy "public can read available menu"
  on public.menu_items for select to anon, authenticated
  using (is_available = true);

drop policy if exists "staff can read all menu" on public.menu_items;
create policy "staff can read all menu"
  on public.menu_items for select to authenticated
  using (public.has_staff_role(array['owner', 'kitchen', 'cashier']));

drop policy if exists "owners can add menu items" on public.menu_items;
create policy "owners can add menu items"
  on public.menu_items for insert to authenticated
  with check (public.has_staff_role(array['owner']));

drop policy if exists "owners can update menu items" on public.menu_items;
create policy "owners can update menu items"
  on public.menu_items for update to authenticated
  using (public.has_staff_role(array['owner']))
  with check (public.has_staff_role(array['owner']));

drop policy if exists "owners can remove menu items" on public.menu_items;
create policy "owners can remove menu items"
  on public.menu_items for delete to authenticated
  using (public.has_staff_role(array['owner']));

drop policy if exists "staff can read orders" on public.orders;
create policy "staff can read orders"
  on public.orders for select to authenticated
  using (public.has_staff_role(array['owner', 'kitchen', 'cashier']));

drop policy if exists "public can submit feedback" on public.feedback;
create policy "public can submit feedback"
  on public.feedback for insert to anon, authenticated
  with check (
    rating between 1 and 5
    and char_length(message) between 1 and 1500
    and (not opted_in or (phone is not null and char_length(phone) between 7 and 24))
  );

drop policy if exists "owners can read feedback" on public.feedback;
create policy "owners can read feedback"
  on public.feedback for select to authenticated
  using (public.has_staff_role(array['owner']));

drop policy if exists "public can read hotel settings" on public.hotel_settings;
create policy "public can read hotel settings"
  on public.hotel_settings for select to anon, authenticated
  using (id = 'main');

drop policy if exists "owners can update hotel settings" on public.hotel_settings;
create policy "owners can update hotel settings"
  on public.hotel_settings for update to authenticated
  using (public.has_staff_role(array['owner']))
  with check (public.has_staff_role(array['owner']) and id = 'main');

grant usage on schema public to anon, authenticated;
revoke all on public.staff_members, public.menu_items, public.orders, public.feedback, public.hotel_settings from anon, authenticated;
grant select on public.menu_items to anon, authenticated;
grant select on public.staff_members, public.orders, public.feedback to authenticated;
grant select on public.hotel_settings to anon, authenticated;
grant insert, update, delete on public.menu_items to authenticated;
grant update on public.hotel_settings to authenticated;
revoke all on function public.has_staff_role(text[]) from public;
grant execute on function public.has_staff_role(text[]) to authenticated;

create or replace function public.place_order(
  p_table_number text,
  p_items jsonb,
  p_payment_method text
)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  requested_count integer;
  matched_count integer;
  calculated_items jsonb;
  calculated_subtotal integer;
  calculated_tax integer;
  new_order public.orders;
begin
  if p_table_number !~ '^[A-Za-z0-9-]{1,12}$' then
    raise exception 'Invalid table number';
  end if;
  if p_payment_method not in ('Cash', 'Online') then
    raise exception 'Invalid payment method';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 30 then
    raise exception 'Invalid order items';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as input(item)
    where coalesce(input.item->>'id', '') = ''
      or coalesce(input.item->>'qty', '') !~ '^[0-9]{1,2}$'
      or (input.item->>'qty')::integer not between 1 and 99
  ) then
    raise exception 'Invalid item quantity';
  end if;

  select count(distinct item->>'id')
  into requested_count
  from jsonb_array_elements(p_items) as input(item);

  select
    count(*),
    jsonb_agg(jsonb_build_object('id', grouped.id, 'name', grouped.name, 'price', grouped.price, 'qty', grouped.qty)),
    coalesce(sum(grouped.price * grouped.qty), 0)::integer
  into matched_count, calculated_items, calculated_subtotal
  from (
    select menu.id, menu.name, menu.price, sum((requested.item->>'qty')::integer)::integer as qty
    from jsonb_array_elements(p_items) requested(item)
    join public.menu_items menu on menu.id = requested.item->>'id' and menu.is_available
    group by menu.id, menu.name, menu.price
  ) grouped;

  if matched_count <> requested_count then
    raise exception 'One or more dishes are unavailable';
  end if;

  calculated_tax := round(calculated_subtotal * 0.05)::integer;
  insert into public.orders (table_number, items, subtotal, tax, total, payment_method)
  values (p_table_number, calculated_items, calculated_subtotal, calculated_tax, calculated_subtotal + calculated_tax, p_payment_method)
  returning * into new_order;

  return new_order;
end;
$$;

create or replace function public.get_order_status(p_tracking_token uuid)
returns table(order_number text, table_number text, status text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_tracking_token is null then
    raise exception 'Order tracking token is required';
  end if;

  return query
  select orders.order_number, orders.table_number, orders.status
  from public.orders
  where orders.tracking_token = p_tracking_token;

  if not found then
    raise exception 'Order status not found';
  end if;
end;
$$;

create or replace function public.update_order_status(p_order_id uuid, p_status text)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  updated_order public.orders;
begin
  if not public.has_staff_role(array['owner', 'kitchen']) then
    raise exception 'Kitchen staff access required';
  end if;
  if p_status not in ('new', 'preparing', 'ready', 'served') then
    raise exception 'Invalid order status';
  end if;

  update public.orders
  set status = p_status
  where id = p_order_id
    and (
      public.has_staff_role(array['owner'])
      or (status = 'new' and p_status = 'preparing')
      or (status = 'preparing' and p_status = 'ready')
      or (status = 'ready' and p_status = 'served')
    )
  returning * into updated_order;

  if updated_order.id is null then
    raise exception 'Order not found or status transition is not allowed';
  end if;
  return updated_order;
end;
$$;

create or replace function public.mark_order_paid(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  updated_order public.orders;
begin
  if not public.has_staff_role(array['owner', 'cashier']) then
    raise exception 'Cash counter access required';
  end if;
  update public.orders
  set payment_received = true
  where id = p_order_id
  returning * into updated_order;
  if updated_order.id is null then
    raise exception 'Order not found';
  end if;
  return updated_order;
end;
$$;

create or replace function public.submit_feedback(
  p_rating integer,
  p_message text,
  p_phone text,
  p_opted_in boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_rating not between 1 and 5 or char_length(trim(p_message)) not between 1 and 1500 then
    raise exception 'Invalid feedback';
  end if;
  if p_opted_in and (p_phone is null or char_length(trim(p_phone)) not between 7 and 24) then
    raise exception 'A valid phone number is required for offer consent';
  end if;
  insert into public.feedback (rating, message, phone, opted_in)
  values (p_rating, trim(p_message), nullif(trim(p_phone), ''), p_opted_in);
end;
$$;

revoke all on function public.place_order(text, jsonb, text) from public;
revoke all on function public.get_order_status(uuid) from public;
revoke all on function public.update_order_status(uuid, text) from public;
revoke all on function public.mark_order_paid(uuid) from public;
revoke all on function public.submit_feedback(integer, text, text, boolean) from public;
grant execute on function public.place_order(text, jsonb, text) to anon, authenticated;
grant execute on function public.get_order_status(uuid) to anon, authenticated;
grant execute on function public.update_order_status(uuid, text) to authenticated;
grant execute on function public.mark_order_paid(uuid) to authenticated;
grant execute on function public.submit_feedback(integer, text, text, boolean) to anon, authenticated;

insert into public.menu_items (id, name, description, price, category, emoji, is_vegetarian)
values
  ('paneer-tikka', 'Paneer Tikka', 'Smoky paneer, mint chutney & a squeeze of lime.', 289, 'Starters', '🧀', true),
  ('crispy-corn', 'Crispy Corn', 'Golden sweet corn tossed with house spices.', 199, 'Starters', '🌽', true),
  ('chicken-tikka', 'Chicken Tikka', 'Tandoor-charred chicken with our signature masala.', 329, 'Starters', '🍗', false),
  ('butter-chicken', 'Butter Chicken Thali', 'Creamy tomato gravy, naan, rice & a little love.', 399, 'Main course', '🍛', false),
  ('dal-makhani', 'Dal Makhani', 'Slow-cooked overnight, finished with a touch of cream.', 289, 'Main course', '🥘', true),
  ('paneer-lababadar', 'Paneer Lababdar', 'Soft paneer in a rich, silky tomato gravy.', 319, 'Main course', '🍲', true),
  ('garlic-naan', 'Garlic Naan', 'Tandoor-baked, brushed with butter & garlic.', 69, 'Breads & rice', '🫓', true),
  ('jeera-rice', 'Jeera Rice', 'Fluffy basmati rice with toasted cumin.', 149, 'Breads & rice', '🍚', true),
  ('gulab-jamun', 'Gulab Jamun', 'Warm, soft & soaked in fragrant sugar syrup.', 129, 'Desserts', '🍮', true),
  ('lassi', 'Mango Lassi', 'Chilled creamy yogurt blended with ripe mango.', 119, 'Drinks', '🥭', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dish-photos', 'dish-photos', true, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "dish photos are public" on storage.objects;
create policy "dish photos are public"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'dish-photos');

drop policy if exists "owners can upload dish photos" on storage.objects;
create policy "owners can upload dish photos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'dish-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.has_staff_role(array['owner'])
  );

drop policy if exists "owners can delete dish photos" on storage.objects;
create policy "owners can delete dish photos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'dish-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.has_staff_role(array['owner'])
  );

do $$
begin
  alter publication supabase_realtime add table public.menu_items;
exception when duplicate_object then
  null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then
  null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.feedback;
exception when duplicate_object then
  null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.hotel_settings;
exception when duplicate_object then
  null;
end $$;
