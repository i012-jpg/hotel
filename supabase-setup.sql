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
  sort_order integer,
  created_at timestamptz not null default now()
);
alter table public.menu_items add column if not exists sort_order integer;
with ranked_items as (
  select id, row_number() over (partition by category order by name, id) - 1 as position
  from public.menu_items
  where sort_order is null
)
update public.menu_items item
set sort_order = ranked_items.position
from ranked_items
where item.id = ranked_items.id;
alter table public.menu_items alter column sort_order set default 0;
alter table public.menu_items alter column sort_order set not null;
create index if not exists menu_items_category_sort_idx on public.menu_items (category, sort_order);

create table if not exists public.menu_categories (
  name text primary key check (char_length(btrim(name)) between 1 and 40),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default ('MH-' || lpad(nextval('public.order_number_seq')::text, 3, '0')),
  tracking_token uuid not null unique default gen_random_uuid(),
  table_number text not null check (table_number ~ '^[A-Za-z0-9-]{1,12}$'),
  customer_name text not null default 'Guest' check (char_length(btrim(customer_name)) between 1 and 80),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  subtotal integer not null check (subtotal > 0),
  discount_amount integer not null default 0 check (discount_amount >= 0),
  tax integer not null check (tax >= 0),
  total integer not null,
  payment_method text not null check (payment_method in ('Cash', 'Online')),
  payment_received boolean not null default false,
  status text not null default 'new' check (status in ('new', 'preparing', 'ready', 'served')),
  created_at timestamptz not null default now()
);

alter table public.orders
  add column if not exists tracking_token uuid not null default gen_random_uuid();
alter table public.orders
  add column if not exists customer_name text not null default 'Guest' check (char_length(btrim(customer_name)) between 1 and 80);
alter table public.orders
  add column if not exists discount_amount integer not null default 0 check (discount_amount >= 0);
alter table public.orders
  add column if not exists archived_at timestamptz;
alter table public.orders drop constraint if exists orders_check;
alter table public.orders drop constraint if exists orders_total_check;
alter table public.orders add constraint orders_total_check
  check (discount_amount <= subtotal and total = greatest(0, subtotal - discount_amount + tax));
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('new', 'preparing', 'ready', 'served', 'cancelled'));
create unique index if not exists orders_tracking_token_key
  on public.orders (tracking_token);
create index if not exists orders_created_at_idx on public.orders (created_at desc);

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
  name text not null check (char_length(btrim(name)) between 1 and 80),
  opens_at time not null default time '09:00',
  closes_at time not null default time '23:00',
  accepting_orders boolean not null default true,
  upi_id text not null default '',
  upi_qr_url text not null default ''
);
alter table public.hotel_settings add column if not exists opens_at time not null default time '09:00';
alter table public.hotel_settings add column if not exists closes_at time not null default time '23:00';
alter table public.hotel_settings add column if not exists accepting_orders boolean not null default true;
alter table public.hotel_settings add column if not exists upi_id text not null default '';
alter table public.hotel_settings add column if not exists upi_qr_url text not null default '';
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'hotel_settings_payment_details_check'
      and conrelid = 'public.hotel_settings'::regclass
  ) then
    alter table public.hotel_settings add constraint hotel_settings_payment_details_check
      check (char_length(upi_id) <= 100 and char_length(upi_qr_url) <= 500 and (upi_qr_url = '' or upi_qr_url ~ '^https://'));
  end if;
end $$;

create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null check (char_length(btrim(description)) between 1 and 240),
  discount_type text not null check (discount_type in ('percentage', 'fixed')),
  discount_value numeric(10,2) not null check (discount_value > 0),
  banner_image text,
  start_date date not null,
  end_date date not null,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  check (start_date <= end_date),
  check (discount_type <> 'percentage' or discount_value <= 100)
);
create index if not exists offers_active_dates_idx
  on public.offers (start_date, end_date) where status = 'active';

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
alter table public.offers enable row level security;
alter table public.menu_categories enable row level security;

drop policy if exists "staff can read own membership" on public.staff_members;
create policy "staff can read own membership"
  on public.staff_members for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "public can read available menu" on public.menu_items;
create policy "public can read available menu"
  on public.menu_items for select to anon, authenticated
  using (true);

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

drop policy if exists "public can read menu categories" on public.menu_categories;
create policy "public can read menu categories"
  on public.menu_categories for select to anon, authenticated
  using (true);

drop policy if exists "owners can manage menu categories" on public.menu_categories;
create policy "owners can manage menu categories"
  on public.menu_categories for all to authenticated
  using (public.has_staff_role(array['owner']))
  with check (public.has_staff_role(array['owner']));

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

drop policy if exists "customers can read current offers" on public.offers;
create policy "customers can read current offers"
  on public.offers for select to anon, authenticated
  using (status = 'active' and timezone('Asia/Kolkata', now())::date between start_date and end_date);

drop policy if exists "owners can read all offers" on public.offers;
create policy "owners can read all offers"
  on public.offers for select to authenticated
  using (public.has_staff_role(array['owner']));

drop policy if exists "owners can add offers" on public.offers;
create policy "owners can add offers"
  on public.offers for insert to authenticated
  with check (public.has_staff_role(array['owner']));

drop policy if exists "owners can update offers" on public.offers;
create policy "owners can update offers"
  on public.offers for update to authenticated
  using (public.has_staff_role(array['owner']))
  with check (public.has_staff_role(array['owner']));

grant usage on schema public to anon, authenticated;
revoke all on public.staff_members, public.menu_items, public.menu_categories, public.orders, public.feedback, public.hotel_settings, public.offers from anon, authenticated;
grant select on public.menu_items to anon, authenticated;
grant select on public.menu_categories to anon, authenticated;
grant select on public.staff_members, public.orders, public.feedback to authenticated;
grant select on public.offers to anon, authenticated;
grant insert, update on public.offers to authenticated;
grant select on public.hotel_settings to anon, authenticated;
grant insert, update, delete on public.menu_items to authenticated;
grant insert, update, delete on public.menu_categories to authenticated;
grant update on public.hotel_settings to authenticated;
revoke all on function public.has_staff_role(text[]) from public;
grant execute on function public.has_staff_role(text[]) to authenticated;

drop function if exists public.place_order(text, jsonb, text);

create or replace function public.place_order(
  p_table_number text,
  p_items jsonb,
  p_payment_method text,
  p_customer_name text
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
  calculated_discount integer;
  calculated_tax integer;
  hotel public.hotel_settings;
  local_now timestamp without time zone := timezone('Asia/Kolkata', now());
  new_order public.orders;
begin
  select * into hotel
  from public.hotel_settings
  where id = 'main';
  if not found then
    raise exception 'Restaurant settings are unavailable';
  end if;
  if not hotel.accepting_orders then
    raise exception 'The restaurant is not accepting orders right now';
  end if;
  if hotel.opens_at = hotel.closes_at then
    null;
  elsif hotel.opens_at < hotel.closes_at then
    if local_now::time < hotel.opens_at or local_now::time >= hotel.closes_at then
      raise exception 'The restaurant is currently closed';
    end if;
  elsif local_now::time < hotel.opens_at and local_now::time >= hotel.closes_at then
    raise exception 'The restaurant is currently closed';
  end if;

  if p_table_number !~ '^[A-Za-z0-9-]{1,12}$' then
    raise exception 'Invalid table number';
  end if;
  if p_payment_method not in ('Cash', 'Online') then
    raise exception 'Invalid payment method';
  end if;
  if p_customer_name is null or char_length(btrim(p_customer_name)) not between 1 and 80 then
    raise exception 'Enter your name (up to 80 characters)';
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

  select least(calculated_subtotal, coalesce(max(
    case
      when offer.discount_type = 'percentage'
        then round(calculated_subtotal * offer.discount_value / 100)::integer
      else round(offer.discount_value)::integer
    end
  ), 0))
  into calculated_discount
  from public.offers offer
  where offer.status = 'active'
    and local_now::date between offer.start_date and offer.end_date;

  calculated_tax := round((calculated_subtotal - calculated_discount) * 0.05)::integer;
  insert into public.orders (table_number, customer_name, items, subtotal, discount_amount, tax, total, payment_method)
  values (
    p_table_number,
    btrim(p_customer_name),
    calculated_items,
    calculated_subtotal,
    calculated_discount,
    calculated_tax,
    greatest(0, calculated_subtotal - calculated_discount + calculated_tax),
    p_payment_method
  )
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

create or replace function public.get_customer_order_history(p_tracking_tokens uuid[])
returns setof public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_tracking_tokens is null or cardinality(p_tracking_tokens) > 20 then
    raise exception 'Order history request is invalid';
  end if;
  if array_position(p_tracking_tokens, null) is not null then
    raise exception 'Order history contains an invalid tracking token';
  end if;

  return query
  select orders.*
  from public.orders
  where orders.tracking_token = any(p_tracking_tokens)
  order by orders.created_at desc
  limit 20;
end;
$$;

create or replace function public.cancel_customer_order(p_tracking_token uuid)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cancelled_order public.orders;
begin
  if p_tracking_token is null then
    raise exception 'Order tracking token is required';
  end if;

  update public.orders
  set status = 'cancelled'
  where tracking_token = p_tracking_token
    and status = 'new'
  returning * into cancelled_order;

  if cancelled_order.id is null then
    if exists (select 1 from public.orders where tracking_token = p_tracking_token) then
      raise exception 'This order can only be cancelled before the kitchen starts preparing it';
    end if;
    raise exception 'Order not found';
  end if;
  return cancelled_order;
end;
$$;

create or replace function public.cancel_kitchen_order(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cancelled_order public.orders;
begin
  if not public.has_staff_role(array['owner', 'kitchen']) then
    raise exception 'Kitchen staff access required';
  end if;
  if p_order_id is null then
    raise exception 'Order ID is required';
  end if;

  update public.orders
  set status = 'cancelled'
  where id = p_order_id
    and status in ('new', 'preparing', 'ready')
    and archived_at is null
  returning * into cancelled_order;

  if cancelled_order.id is null then
    raise exception 'Order not found or can no longer be cancelled';
  end if;
  return cancelled_order;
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
    and status <> 'cancelled'
  returning * into updated_order;
  if updated_order.id is null then
    raise exception 'Order not found';
  end if;
  return updated_order;
end;
$$;

create or replace function public.archive_completed_orders()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_staff_role(array['owner']) then
    raise exception 'Owner access required';
  end if;
  update public.orders
  set archived_at = now()
  where archived_at is null and status = 'served';
end;
$$;

create or replace function public.get_order_analytics()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
begin
  if not public.has_staff_role(array['owner']) then
    raise exception 'Owner access required';
  end if;

  select jsonb_build_object(
    'revenue', coalesce(sum(total) filter (where payment_received), 0),
    'order_count', count(*) filter (where status <> 'cancelled'),
    'average', coalesce(round(avg(total) filter (where status <> 'cancelled')), 0),
    'popular', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', popular.id,
        'name', popular.name,
        'qty', popular.qty,
        'revenue', popular.revenue
      ) order by popular.qty desc)
      from (
        select item->>'id' as id,
          max(item->>'name') as name,
          sum((item->>'qty')::integer) as qty,
          sum((item->>'price')::integer * (item->>'qty')::integer) as revenue
        from public.orders archived_order
        cross join lateral jsonb_array_elements(archived_order.items) as expanded(item)
        where archived_order.status <> 'cancelled'
        group by item->>'id'
        order by sum((item->>'qty')::integer) desc
        limit 4
      ) popular
    ), '[]'::jsonb)
  ) into result
  from public.orders;

  return result;
end;
$$;

create or replace function public.reorder_menu_categories(p_categories text[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_staff_role(array['owner']) then
    raise exception 'Owner access required';
  end if;
  if p_categories is null
    or cardinality(p_categories) <> (select count(*) from public.menu_categories)
    or cardinality(p_categories) <> (select count(distinct category) from unnest(p_categories) as input(category))
    or exists (select 1 from public.menu_categories where not (name = any(p_categories)))
    or exists (select 1 from unnest(p_categories) as input(category) where not exists (select 1 from public.menu_categories where name = input.category))
  then
    raise exception 'The category order must include every menu category exactly once';
  end if;

  update public.menu_categories category
  set sort_order = ordered.position - 1
  from unnest(p_categories) with ordinality as ordered(name, position)
  where category.name = ordered.name;
end;
$$;

create or replace function public.reorder_menu_items(p_category text, p_item_ids text[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_staff_role(array['owner']) then
    raise exception 'Owner access required';
  end if;
  if p_category is null
    or p_item_ids is null
    or cardinality(p_item_ids) <> (select count(*) from public.menu_items where category = p_category)
    or cardinality(p_item_ids) <> (select count(distinct item_id) from unnest(p_item_ids) as input(item_id))
    or exists (select 1 from public.menu_items where category = p_category and not (id = any(p_item_ids)))
    or exists (select 1 from unnest(p_item_ids) as input(item_id) where not exists (select 1 from public.menu_items where id = input.item_id and category = p_category))
  then
    raise exception 'The dish order must include every dish in the category exactly once';
  end if;

  update public.menu_items item
  set sort_order = ordered.position - 1
  from unnest(p_item_ids) with ordinality as ordered(item_id, position)
  where item.id = ordered.item_id and item.category = p_category;
end;
$$;

create or replace function public.get_sales_report(p_period text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  local_now timestamp without time zone := timezone('Asia/Kolkata', now());
  start_date date;
  start_at timestamptz;
  end_at timestamptz;
  result jsonb;
begin
  if not public.has_staff_role(array['owner']) then
    raise exception 'Owner access required';
  end if;
  if p_period is null or p_period not in ('today', 'week', 'month') then
    raise exception 'Report period must be today, week or month';
  end if;

  start_date := case p_period
    when 'today' then local_now::date
    when 'week' then date_trunc('week', local_now)::date
    else date_trunc('month', local_now)::date
  end;
  start_at := start_date::timestamp at time zone 'Asia/Kolkata';
  end_at := (local_now::date + 1)::timestamp at time zone 'Asia/Kolkata';

  select jsonb_build_object(
    'period', p_period,
    'start_date', start_date,
    'end_date', local_now::date,
    'order_count', count(*) filter (where orders.status <> 'cancelled'),
    'paid_order_count', count(*) filter (where orders.payment_received),
    'revenue', coalesce(sum(orders.total) filter (where orders.payment_received), 0),
    'average_order_value', coalesce(round(avg(orders.total) filter (where orders.payment_received and orders.status <> 'cancelled')), 0),
    'cash_revenue', coalesce(sum(orders.total) filter (where orders.payment_received and orders.payment_method = 'Cash'), 0),
    'online_revenue', coalesce(sum(orders.total) filter (where orders.payment_received and orders.payment_method = 'Online'), 0),
    'hourly', (
      select coalesce(jsonb_agg(jsonb_build_object('hour', hours.hour, 'orders', hours.order_count, 'revenue', hours.revenue) order by hours.hour), '[]'::jsonb)
      from (
        select generated.hour,
          coalesce(hourly_totals.order_count, 0) as order_count,
          coalesce(hourly_totals.revenue, 0) as revenue
        from generate_series(0, 23) as generated(hour)
        left join (
          select extract(hour from timezone('Asia/Kolkata', created_at)) as hour,
            count(*) filter (where status <> 'cancelled') as order_count,
            coalesce(sum(total) filter (where payment_received), 0) as revenue
          from public.orders
          where created_at >= start_at and created_at < end_at
          group by extract(hour from timezone('Asia/Kolkata', created_at))
        ) hourly_totals on hourly_totals.hour = generated.hour
      ) hours
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('date', days.day::date, 'orders', days.order_count, 'revenue', days.revenue) order by days.day), '[]'::jsonb)
      from (
        select generated.day,
          coalesce(daily_totals.order_count, 0) as order_count,
          coalesce(daily_totals.revenue, 0) as revenue
        from generate_series(start_date::timestamp, local_now::date::timestamp, interval '1 day') as generated(day)
        left join (
          select timezone('Asia/Kolkata', created_at)::date as day,
            count(*) filter (where status <> 'cancelled') as order_count,
            coalesce(sum(total) filter (where payment_received), 0) as revenue
          from public.orders
          where created_at >= start_at and created_at < end_at
          group by timezone('Asia/Kolkata', created_at)::date
        ) daily_totals on daily_totals.day = generated.day::date
      ) days
    )
  ) into result
  from public.orders
  where orders.created_at >= start_at and orders.created_at < end_at;

  return result;
end;
$$;

revoke all on function public.archive_completed_orders() from public;
grant execute on function public.archive_completed_orders() to authenticated;
revoke all on function public.get_order_analytics() from public;
grant execute on function public.get_order_analytics() to authenticated;
revoke all on function public.reorder_menu_categories(text[]) from public, anon, authenticated;
grant execute on function public.reorder_menu_categories(text[]) to authenticated;
revoke all on function public.reorder_menu_items(text, text[]) from public, anon, authenticated;
grant execute on function public.reorder_menu_items(text, text[]) to authenticated;
revoke all on function public.get_sales_report(text) from public, anon, authenticated;
grant execute on function public.get_sales_report(text) to authenticated;
drop function if exists public.clear_order_history();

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

revoke all on function public.place_order(text, jsonb, text, text) from public;
revoke all on function public.get_order_status(uuid) from public;
revoke all on function public.get_customer_order_history(uuid[]) from public, anon, authenticated;
revoke all on function public.cancel_customer_order(uuid) from public, anon, authenticated;
revoke all on function public.cancel_kitchen_order(uuid) from public, anon, authenticated;
revoke all on function public.update_order_status(uuid, text) from public;
revoke all on function public.mark_order_paid(uuid) from public;
revoke all on function public.submit_feedback(integer, text, text, boolean) from public;
grant execute on function public.place_order(text, jsonb, text, text) to anon, authenticated;
grant execute on function public.get_order_status(uuid) to anon, authenticated;
grant execute on function public.get_customer_order_history(uuid[]) to anon, authenticated;
grant execute on function public.cancel_customer_order(uuid) to anon, authenticated;
grant execute on function public.cancel_kitchen_order(uuid) to authenticated;
grant execute on function public.update_order_status(uuid, text) to authenticated;
grant execute on function public.mark_order_paid(uuid) to authenticated;
grant execute on function public.submit_feedback(integer, text, text, boolean) to anon, authenticated;

insert into public.menu_items (id, name, description, price, category, emoji, is_vegetarian, sort_order)
values
  ('paneer-tikka', 'Paneer Tikka', 'Smoky paneer, mint chutney & a squeeze of lime.', 289, 'Starters', '🧀', true, 0),
  ('crispy-corn', 'Crispy Corn', 'Golden sweet corn tossed with house spices.', 199, 'Starters', '🌽', true, 1),
  ('chicken-tikka', 'Chicken Tikka', 'Tandoor-charred chicken with our signature masala.', 329, 'Starters', '🍗', false, 2),
  ('butter-chicken', 'Butter Chicken Thali', 'Creamy tomato gravy, naan, rice & a little love.', 399, 'Main course', '🍛', false, 0),
  ('dal-makhani', 'Dal Makhani', 'Slow-cooked overnight, finished with a touch of cream.', 289, 'Main course', '🥘', true, 1),
  ('paneer-lababadar', 'Paneer Lababdar', 'Soft paneer in a rich, silky tomato gravy.', 319, 'Main course', '🍲', true, 2),
  ('garlic-naan', 'Garlic Naan', 'Tandoor-baked, brushed with butter & garlic.', 69, 'Breads & rice', '🫓', true, 0),
  ('jeera-rice', 'Jeera Rice', 'Fluffy basmati rice with toasted cumin.', 149, 'Breads & rice', '🍚', true, 1),
  ('gulab-jamun', 'Gulab Jamun', 'Warm, soft & soaked in fragrant sugar syrup.', 129, 'Desserts', '🍮', true, 0),
  ('lassi', 'Mango Lassi', 'Chilled creamy yogurt blended with ripe mango.', 119, 'Drinks', '🥭', true, 0)
on conflict (id) do nothing;

insert into public.menu_categories (name, sort_order)
select category, row_number() over (order by category) - 1
from (select distinct category from public.menu_items) categories
on conflict (name) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dish-photos', 'dish-photos', true, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('offer-banners', 'offer-banners', true, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "offer banners are public" on storage.objects;
create policy "offer banners are public"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'offer-banners');

drop policy if exists "owners can upload offer banners" on storage.objects;
create policy "owners can upload offer banners"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'offer-banners'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.has_staff_role(array['owner'])
  );

drop policy if exists "owners can delete offer banners" on storage.objects;
create policy "owners can delete offer banners"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'offer-banners'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.has_staff_role(array['owner'])
  );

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
  alter publication supabase_realtime add table public.menu_categories;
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
  alter publication supabase_realtime add table public.offers;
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
