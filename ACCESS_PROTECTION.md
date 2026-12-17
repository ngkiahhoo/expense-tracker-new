# Private access protection

The app now supports a single shared password with a persistent, signed,
HttpOnly cookie. There is no username, email, or public registration.

## Local setup

Add these values to `.env.local`, then restart the dev server:

```env
APP_ACCESS_PASSWORD=choose-a-long-private-password
APP_ACCESS_SECRET=use-a-different-long-random-secret
```

`APP_ACCESS_SECRET` signs the cookie. If it is omitted, the password is used
as a fallback signing secret, but a separate random secret is recommended.

## Deployment setup

Set both variables in the hosting provider's production environment and
redeploy. Do not commit the values to git. Changing either value invalidates
existing access cookies and requires logging in again.

The protected routes redirect browsers to `/access` and return `401` for
protected API requests. The cron routes remain public to the app password and
use their existing `CRON_SECRET` check when that variable is configured.

## Verification

1. Open the site without the cookie; it should redirect to `/access`.
2. Enter the password; the site should open and remain signed in after refresh.
3. Delete the `expense_tracker_access` cookie; the site should require the password again.
4. Use the deployment provider's environment variables, not the repository,
   for the production password.

This gate protects the Next.js site and its API routes. The Supabase anon key
is still a browser-visible key, so Supabase RLS remains the database-level
defense if the project later needs stronger protection against direct database
requests.
