# I.M HOTEL production setup

The app is configured for the Supabase project and publishable key supplied by the owner. The publishable key is intended for browser use; never put a Supabase `service_role` or secret key in this website.

## 1. Create the database

1. Open the I.M HOTEL project in the Supabase dashboard.
2. Open **SQL Editor**, create a new query, paste all of `supabase-setup.sql`, and run it.
3. Check that the seeded menu appears in **Table Editor → menu_items**. The script also enables row-level security, creates the order/feedback RPCs and photo bucket, and adds the live tables to Supabase Realtime.

When updating an existing project, run the updated `supabase-setup.sql` again to create the hotel settings row, its owner-only update policy, and the secure order-status tracking function. The script preserves existing menu, order, and feedback records.

Do not expose orders, staff records, or guest feedback publicly. Keep the RLS policies from the setup script enabled.

## 2. Create staff accounts

1. In **Authentication → Users**, create one account per owner, kitchen worker, or cashier. Disable public sign-ups after staff accounts have been created.
2. Copy each account's user UUID.
3. In **SQL Editor**, assign its role:

```sql
insert into public.staff_members (user_id, role)
values ('AUTH_USER_UUID', 'owner');
```

Use `kitchen` or `cashier` for the other staff accounts. Owners can open all staff screens; kitchen and cash-counter accounts are limited to their respective screens.

Guests only see the customer menu. To sign in on a staff device, open the deployed URL with the appropriate screen, for example `?view=kitchen`, `?view=counter`, or `?view=owner`. After sign-in, the navigation shows only the screens allowed for that staff role.

## 3. Publish the website

The website must use HTTPS; `file://` is only for local preview and does not provide live ordering between devices. A static host such as Netlify can publish the files in this folder without a server runtime. After publishing, set the deployed site URL in **Authentication → URL Configuration** in Supabase.

## 4. Set up table QR codes

Make a different QR code for every physical table. Use the deployed site URL with a unique table number, for example:

```text
https://YOUR-SITE.example/?view=customer&table=01
https://YOUR-SITE.example/?view=customer&table=02
```

Print and attach each QR only to its matching table. The order stores that table number; kitchen and cash-counter screens display it with the order.

After an order is placed, its customer can see status updates on the ordering page while it remains open. Kitchen status changes appear in the page automatically. This is in-app tracking only; it does not send SMS, WhatsApp, or notifications after the page is closed.

## Before opening to customers

- Replace the sample menu with I.M HOTEL's actual dishes, prices, and photos.
- The current cart and database RPC use a 5% tax calculation. Confirm the correct tax and service-charge rules with the hotel before launch, then update both `app.js` and `supabase-setup.sql` together if needed.
- Place a test order from a phone on the customer QR and confirm it appears on a separate signed-in kitchen/counter device before printing QR codes for all tables.
