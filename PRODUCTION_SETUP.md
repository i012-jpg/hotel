# I.M HOTEL production setup

The app is configured for the Supabase project and publishable key supplied by the owner. The publishable key is intended for browser use; never put a Supabase `service_role` or secret key in this website.

## 1. Create the database

1. Open the I.M HOTEL project in the Supabase dashboard.
2. Open **SQL Editor**, create a new query, paste all of `supabase-setup.sql`, and run it.
3. Check that the seeded menu appears in **Table Editor → menu_items**. The script also enables row-level security, creates the order/feedback RPCs and photo bucket, and adds the live tables to Supabase Realtime.

When updating an existing project, run the updated `supabase-setup.sql` before publishing the updated frontend. It is designed to be re-run: it adds order discounts/archive timestamps, opening-hours and UPI settings, menu category/dish ordering, and owner-only report/reorder RPCs without deleting orders. Existing orders remain in place with a zero discount. The order RPC applies the best single active offer to the subtotal, calculates 5% tax on the discounted subtotal, and rejects orders when ordering is switched off or the restaurant is outside its configured hours. Times, report periods, and offer dates use `Asia/Kolkata`.

The owner dashboard can edit opening/closing times, pause online ordering, configure a UPI ID and optional HTTPS QR-image URL, replace/remove dish photos, edit dish details, mark dishes sold out, and reorder categories/dishes. Sold-out dishes remain visible but cannot be added or ordered. Archive completed orders to hide them from the kitchen and register; lifetime and date-range reports include archived orders. Date-range reports show placed orders, collected revenue split by cash/online, daily totals, and busy hours; unpaid orders are counted but excluded from collected revenue. Staff order lists initially load the last seven days and can page to older records. Online-payment order confirmation shows the configured UPI details.

Do not expose orders, staff records, or guest feedback publicly. Keep the RLS policies from the setup script enabled.

## 2. Create the first owner account

1. In **Authentication → Users**, create the first owner account and disable public sign-ups.
2. Copy its user UUID.
3. In **SQL Editor**, assign the owner role:

```sql
insert into public.staff_members (user_id, role)
values ('AUTH_USER_UUID', 'owner');
```

Owners can then invite kitchen, cashier, or additional owner accounts from **Owner dashboard → Staff management**. Invitations are sent by email; staff set their own password through Supabase Auth. Removing staff access removes the `staff_members` role but does not delete the Auth account. Owners can open all staff screens; kitchen and cash-counter accounts are limited to their respective screens.

Guests only see the customer menu. To sign in on a staff device, open the deployed URL with the appropriate screen, for example `?view=kitchen`, `?view=counter`, or `?view=owner`. After sign-in, the navigation shows only the screens allowed for that staff role.

## 3. Publish the website

The website must use HTTPS; `file://` is only for local preview and does not provide live ordering between devices. A static host such as Netlify can publish the files in this folder without a server runtime. After publishing, set the deployed site URL in **Authentication → URL Configuration** in Supabase.

Deploy the staff-management Edge Function before using invitations. From the project folder, initialize/link the Supabase CLI project once if needed, then deploy and set the server-only secret:

```text
supabase init
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy manage-staff
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
```

Set the Auth invite redirect URL to the deployed site. The service-role key belongs only in Supabase Edge Function secrets; never add it to `backend-config.js` or any browser file.

## 4. Set up table QR codes

Make a different QR code for every physical table. Use the deployed site URL with a unique table number, for example:

```text
https://YOUR-SITE.example/?view=customer&table=01
https://YOUR-SITE.example/?view=customer&table=02
```

Print and attach each QR only to its matching table. The order stores that table number and the customer's required name; kitchen and cash-counter screens display both with the order.

After an order is placed, its customer can see status updates on the ordering page while it remains open. Kitchen status changes appear in the page automatically. This is in-app tracking only; it does not send SMS, WhatsApp, or notifications after the page is closed.

The customer menu also keeps the latest 20 order tracking tokens in that browser's local storage and uses them to show order history on the same browser/device; it does not sync across devices, and clearing browser data removes the history. Customers can cancel an order only while its status is **New**. Kitchen staff can cancel orders before they are served. Cancellation does not issue an automatic online-payment refund; hotel staff must handle any applicable refund manually. Run the updated `supabase-setup.sql` before publishing these frontend changes so the history and cancellation RPCs and the `cancelled` status are enabled.

## Configure ordering and payments

- Sign in as the owner and set opening/closing times and the **Accepting online orders** switch in **Hotel settings**. Equal open/close times mean orders are accepted all day unless the switch is off.
- Add the hotel's UPI ID. If you also want a QR image, host it over HTTPS and paste its image URL in **UPI QR image URL**. A QR image is optional; the UPI ID and payment link are shown when configured.
- The displayed offer is a single best offer. Confirm the discount and 5% tax calculation with the hotel before launch.

## Before opening to customers

- Replace the sample menu with I.M HOTEL's actual dishes, prices, and photos.
- The current cart and database RPC use a 5% tax calculation. Confirm the correct tax and service-charge rules with the hotel before launch, then update both `app.js` and `supabase-setup.sql` together if needed.
- Place a test order from a phone on the customer QR and confirm it appears on a separate signed-in kitchen/counter device before printing QR codes for all tables.
