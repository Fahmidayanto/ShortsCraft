# Account access — ShortsCraft Web

The frontend provides `/#/sign-in` and `/#/sign-up`. Existing login triggers open the same experience in a native dialog (focus containment, Escape, focus restoration). Authentication errors stay on the form; successful sign-in returns to `#app`.

## Local configuration

Keep database credentials in `backend/.env`, never in a `VITE_*` variable. The root Compose service reads that file at runtime. `AUTH_ENABLED=true` enables accounts independently from Stripe billing; `BILLING_ENABLED` retains the existing cloud behavior.

```dotenv
AUTH_ENABLED=true
PGHOST=your-neon-pooler-host
PGDATABASE=neondb
PGUSER=your-database-user
PGPASSWORD=your-database-password
PGSSLMODE=require
PGCHANNELBINDING=require
JWT_SECRET=generate-a-long-random-secret
FRONTEND_URL=http://localhost:5175
ALLOWED_ORIGINS=http://localhost:5175,http://127.0.0.1:5175
```

Use HTTPS in production and set both URL settings to the real origin. HTTPS frontend URLs enable Secure cookies. A same-origin reverse proxy is recommended; local Vite forwards `/api` to port 8000. Docker Vite uses the backend service hostname. The existing BYOK video processing and file-ownership model is unchanged: account sign-in alone does not turn a shared self-hosted studio into isolated multi-tenant video storage.

The Neon connection uses the [SQLAlchemy psycopg async dialect](https://docs.sqlalchemy.org/en/20/dialects/postgresql.html#module-sqlalchemy.dialects.postgresql.psycopg) and preserves SSL/channel-binding settings. SQLAlchemy builds the connection URL without interpolating credentials. Startup creates missing account tables only in auth-only mode; it never drops existing tables. Prepared statements are disabled for compatibility with the transaction pooler.

## Behavior and security

- Email/password sign-up stores a salted scrypt hash (`N=32768, r=8, p=3`), a display name, and the existing User identity. Existing Google/email-link accounts cannot have passwords attached without proof of account ownership.
- Random browser sessions are stored as SHA-256 hashes in Postgres. Cookies are HttpOnly and SameSite=Strict. Normal sessions expire after 12 hours; “Keep me signed in” lasts 30 days. Login rotates the browser session and logout revokes it in the database.
- Mutations verify the request Origin. Password attempts are limited per normalized email and source IP, using database counters and transaction locks. Configure trusted proxy IPs correctly at deployment; do not trust arbitrary forwarded addresses.
- Sign-in failures use the same response for an unknown account and a wrong password. Validation responses do not echo submitted passwords. Account/auth responses use `Cache-Control: no-store`.
- Google and email-link recovery are shown only when configured. This local setup does not configure Google OAuth or SMTP. Password registration does not claim email verification or grant cloud billing entitlements. The legacy cloud OAuth/magic-link bearer session implementation remains separate from the new cookie transport.

## Verification

```powershell
# Frontend build and scoped lint
npm run build
npx eslint src/components/AuthPage.jsx src/components/LoginModal.jsx src/components/ProfileMenu.jsx src/contexts/AuthContext.jsx src/lib/api.js src/main.jsx src/Landing.jsx vite.config.js --max-warnings 0

# Backend tests, from the workspace (real configured Neon DB; unique fixtures removed)
docker exec shortscraft-web-backend python -m unittest discover -s tests -p test_password_auth.py -v

# From frontend, with Playwright available (or PLAYWRIGHT_MODULE set to its module URL)
node tests/auth.e2e.mjs
node tests/auth-session.e2e.mjs
```

The session browser test requires the local `shortscraft-web-backend` Docker container for cleanup of its uniquely named test account. It verifies sign-up, returned profile, cookie flags, reload persistence, logout, returning login, and remember-me. UI checks cover 360/390/768/1440-pixel layouts, native form validation, password visibility, server/network errors, reduced motion, modal Escape, and focus restoration. Screenshots are written to ignored `frontend/test-results/`.

The repository-wide lint currently has unrelated existing findings in App, Legal, ClipGeneratorStudio, KeyInput, NordicDashboard, and PricingPage. Scoped authentication lint is checked separately.
