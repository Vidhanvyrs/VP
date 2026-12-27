# Vidhan Publicity | Online product catalogue

This branch is the upgraded Vidhan Publicity shopping and management website. This is the new default website on `master`. The previous website is preserved in Git history and the tag `legacy-website-2026-12-26`. This branch includes the current storefront design, 18 starter products with images, product detail pages, the quote bag and product-specific WhatsApp enquiries. It also contains the improved admin catalogue editor, website content manager, staff roles and anonymous website analytics.

## Quick local preview

Node.js 22 or later is required.

```bash
npm ci
npm test
npm run dev
```

Open http://127.0.0.1:4173 and /admin/ to preview. **This development-only preview uses an in-memory database and a mock owner, and resets on restart. Never deploy the dev script publicly.** The real Express server uses authenticated sessions and persistent storage.

## Deploy to Vercel when ready

The original prototype used platform-specific identity, database and file storage. This branch retains its website features and layouts while replacing those bindings with Vercel-compatible equivalents. The bundled catalogue works without environment variables. The database and identity configuration below are required for the full admin experience.

1. Clone the default branch (`git clone https://github.com/Vidhanvyrs/VP.git`).
2. Create a separate **Turso** SQLite database; get its database URL and an auth token.
3. Create a **private Vercel Blob** store and connect it to the new Vercel project. Allow the recommended OIDC connection, or supply `BLOB_READ_WRITE_TOKEN` for private storage. Never use a public Blob store for drafts.
4. In Google Cloud Console configure the OAuth consent screen, create a web-application OAuth client, and register the exact redirect URL `https://YOUR-VERCEL-DOMAIN/auth/callback`. Only verified Gmail or Google Workspace identities can sign in. Add your owner account and any staff as OAuth test users if the app is still in testing mode.
5. In a local `.env.local` and Vercel Project Settings > Environment Variables, configure the values below. Keep all credentials outside Git. Generate a strong session secret using `openssl rand -hex 32`.
6. Vercel’s build command runs the ordered, idempotent schema migrations if Turso credentials are configured, before building the website. It aborts if migration fails rather than deploying a broken database-backed storefront. To initialize manually, configure `.env.local` and run `npm ci && npm run db:migrate`. The migrations create required tables without deleting existing records and never run per request.
7. Import the repository as a **new Vercel project**, or link the checked-out branch via `vercel link`. Use root directory `.`, Node.js 22, Express framework detection and the build command from `vercel.json`. Do not replace the currently live deployment until the new site has been tested. The Express entry point is `src/index.js`.
8. Automatic Git deployments are enabled on `master`. The storefront can start without database credentials and will serve the bundled 18-product catalogue, details and quote bag; admin editing, uploads and analytics remain disabled until configured. No writes are accepted in catalogue-only mode. Verify the public storefront before promotion, and finish the durable services and secure identity before testing admin access. Test on a protected preview/staging URL before promoting the new project. Set `APP_ORIGIN` and the Google callback for that exact URL.
9. Open `/admin/` and click **Sign in with Google** using `ADMIN_OWNER_EMAIL`; the owner can grant staff access in Team access. Check product editing, hiding, uploads, content preview and saves, analytics, and WhatsApp links before launch.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `APP_ORIGIN` | Exact HTTPS origin, without a trailing slash. Also the Google callback base. |
| `ADMIN_OWNER_EMAIL` | Your verified Google account email; must be your own admin account. |
| `SESSION_SECRET` | Server-only signing secret, at least 32 bytes. |
| `GOOGLE_CLIENT_ID` | Google OAuth web client ID. |
| `GOOGLE_CLIENT_SECRET` | Google OAuth web client secret. |
| `TURSO_DATABASE_URL` | Database connection URL. |
| `TURSO_AUTH_TOKEN` | Database auth token. |
| `BLOB_READ_WRITE_TOKEN` | Optional if Vercel Blob project identity is connected; otherwise private store access token. |

See official [Vercel Express documentation](https://vercel.com/docs/frameworks/backend/express), [private Vercel Blob storage](https://vercel.com/docs/vercel-blob/private-storage), [Turso](https://docs.turso.tech/), and [Google OAuth web server setup](https://developers.google.com/identity/protocols/oauth2/web-server).

## Data and security

- The 18 default products and existing sample images are included in the source. The original private deployment's live database, staff list, analytics, uploaded files, secrets and hosting identity are **not** copied to this public repository. If data has been added through that admin dashboard, migrate it privately into the new database and Blob store before launch.
- Product catalogue, website content, staff and analytics are persistent in Turso. Uploaded photos are private Blob objects; drafts are checked by the server before serving them. Vercel's request-size limit means uploaded files are compressed client-side and checked server-side (4 MB maximum).
- Administrator identity is based on a verified Google ID token and an HTTP-only signed session; public request headers cannot impersonate admins. Only the configured owner can grant or revoke staff roles. Logout clears the browser session. Website analytics counts anonymous sessions and clicks, not actual purchases.
- The online storefront is a WhatsApp enquiry catalogue, not a payment, delivery or CRM system.

## Source layout

- `web/`: responsive HTML, CSS, JS, images and product layouts.
- `worker/`: shared storefront and admin business logic.
- `src/`: Vercel Express entry point, durable storage and secure login adapters.
- `drizzle/`: ordered SQLite schema scripts.
- `scripts/`: Node build, local demo, database migration and automated tests.

Do not commit `.env.local`, tokens, database backups, private uploads, or `node_modules`.
