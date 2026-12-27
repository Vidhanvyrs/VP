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
4. In Generate a random one-time owner setup token and put only its SHA-256 hex digest in `ADMIN_SETUP_TOKEN_HASH`. Keep the token private; use it at `/auth/setup` to choose your owner password. The setup token is accepted only before the owner credential exists.
5. In a local `.env.local` and Vercel Project Settings > Environment Variables, configure the values below. Keep all credentials outside Git. Generate a strong session secret using `openssl rand -hex 32`.
6. Vercel’s build command runs the ordered, idempotent schema migrations if Turso credentials are configured, before building the website. It aborts if migration fails rather than deploying a broken database-backed storefront. To initialize manually, configure `.env.local` and run `npm ci && npm run db:migrate`. The migrations create required tables without deleting existing records and never run per request.
7. Import the repository as a **new Vercel project**, or link the checked-out branch via `vercel link`. Use root directory `.`, Node.js 22, Express framework detection and the build command from `vercel.json`. Do not replace the currently live deployment until the new site has been tested. The Express entry point is `src/index.js`.
8. Automatic Git deployments are enabled on `master`. The storefront can start without database credentials and will serve the bundled 18-product catalogue, details and quote bag; admin editing, uploads and analytics remain disabled until configured. No writes are accepted in catalogue-only mode. Verify the public storefront before promotion, and finish the durable services and secure identity before testing admin access. Test on a protected preview/staging URL before promoting the new project. Set `APP_ORIGIN` for that exact URL.
9. Open `/admin/` and choose first-time setup, then sign in using `ADMIN_OWNER_EMAIL` and your password. The owner can grant staff access in Team access and assign separate passwords in Manage passwords. Check product editing, hiding, uploads, content preview and saves, analytics, and WhatsApp links before launch.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `APP_ORIGIN` | Exact HTTPS origin, without a trailing slash. The canonical administrator login origin. |
| `ADMIN_OWNER_EMAIL` | Your intended owner admin email. |
| `SESSION_SECRET` | Server-only signing secret, at least 32 bytes. |
| `ADMIN_SETUP_TOKEN_HASH` | SHA-256 hex digest of a high-entropy one-time setup code; never store the code itself. |
| `TURSO_DATABASE_URL` | Database connection URL. |
| `TURSO_AUTH_TOKEN` | Database auth token. |
| `BLOB_READ_WRITE_TOKEN` | Optional if Vercel Blob project identity is connected; otherwise private store access token. |

See official [Vercel Express documentation](https://vercel.com/docs/frameworks/backend/express), [private Vercel Blob storage](https://vercel.com/docs/vercel-blob/private-storage), [Turso](https://docs.turso.tech/), and the application’s password setup form.

## Data and security

- The 18 default products and existing sample images are included in the source. The original private deployment's live database, staff list, analytics, uploaded files, secrets and hosting identity are **not** copied to this public repository. If data has been added through that admin dashboard, migrate it privately into the new database and Blob store before launch.
- Product catalogue, website content, staff and analytics are persistent in Turso. Uploaded photos are private Blob objects; drafts are checked by the server before serving them. Vercel's request-size limit means uploaded files are compressed client-side and checked server-side (4 MB maximum).
- Administrator passwords are salted and PBKDF2-hashed; signed HTTP-only sessions check the stored credential version and authorised role. Login and setup use persistent rate limits and same-origin form submissions. Public request headers cannot impersonate admins. Only the configured owner can grant or revoke staff roles. Logout clears the browser session. Website analytics counts anonymous sessions and clicks, not actual purchases.
- The online storefront is a WhatsApp enquiry catalogue, not a payment, delivery or CRM system.

## Source layout

- `web/`: responsive HTML, CSS, JS, images and product layouts.
- `worker/`: shared storefront and admin business logic.
- `src/`: Vercel Express entry point, durable storage and secure login adapters.
- `drizzle/`: ordered SQLite schema scripts.
- `scripts/`: Node build, local demo, database migration and automated tests.

Do not commit `.env.local`, tokens, database backups, private uploads, or `node_modules`.
