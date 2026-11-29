# I.M HOTEL — Table Ordering App

A responsive restaurant ordering app for guests and hotel staff. Guests can scan a table QR code to view the menu and place an order. Staff can use role-based screens to manage orders.

## Features

- Customer menu and table-specific ordering
- Kitchen display and cash counter
- Owner dashboard for menu and order management
- Owner option to update the hotel name
- Supabase authentication, database, and realtime updates

## Setup

1. Follow [PRODUCTION_SETUP.md](./PRODUCTION_SETUP.md) to configure Supabase and staff accounts.
2. Deploy the site using HTTPS.
3. Create a separate QR code for each table using a URL like:

   `https://YOUR-SITE.example/?view=customer&table=01`

For local preview, open `index.html`. Cross-device ordering requires the production setup.

## Security

Keep Supabase Row Level Security enabled. Never add a Supabase `service_role` key, passwords, or other secrets to this repository. See [SECURITY.md](./SECURITY.md).
