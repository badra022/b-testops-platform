# B TestOps · Regression health

## Local demo

Use Node 24 and run `npm ci`. Start `npm run api` and `npm run dev` in separate terminals. Open the Vite URL in two separate tabs. Sessions are tab-scoped. Local demo authentication is deliberately unrestricted. Keep both services on loopback.

1. Sign in as Owner and Viewer in separate tabs. Select Staging.
2. Open Checkout API thresholds as Owner. Raise maximum failed from 2 to 3. The Viewer should see the project move to Healthy within five seconds.
3. Use defaults to restore the original state. Sign in as Administrator to change organization defaults or grant and revoke ownership on a card. Ownership spans environments. Project overrides replace the full set of thresholds for one environment.
4. Try Development for a run with no tests and Production for stale results.

Pass rate uses passed divided by passed plus failed. A missing denominator requires attention. The fixture times in src/runs.json are offsets from the first database startup so users share one timeline. Runs age naturally. To restart the mock timeline without losing settings, execute `UPDATE mock_clock SET started=now() WHERE id=1` on the demo database. Execution and report URLs are placeholders.

## Checks

Run `npm test` for isolated health and API checks and `npm run build` for TypeScript and Vite. Run `node smoke.mjs` with a fresh local demo running on port 5173 and Chromium installed (set CHROMIUM for another executable path). This changes and resets the Checkout API override. Local PGlite data lives in .data.

## Production setup

Without VITE_API_URL the production build displays a read-only demo using bundled mock data. Enable GitHub Actions as the Pages source and run the Regression dashboard workflow. Set VITE_API_URL and rebuild to enable authentication and shared settings.

- Provision Neon PostgreSQL. Use a pooled TLS DATABASE_URL with table creation rights for initial startup. Deploy the API folder with the project root on Vercel using Node 24. The Vercel entry point never enables demo auth.
- Create a GitHub OAuth app with the Pages homepage and callback `https://YOUR-API/api/callback`. Set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, DATABASE_URL, SESSION_SECRET (at least 32 random bytes), FRONTEND_URL (exact Pages URL including project path and trailing slash) and GITHUB_ADMIN_ID (trusted numeric GitHub user ID) only on Vercel. Anyone signing in becomes a Viewer unless assigned. The administrator assigns people after their first login. Sessions expire after eight hours.
- Enable Pages from GitHub Actions. Set repository variable VITE_API_URL to `https://YOUR-API/api` without a trailing slash. Push to main or trigger the Pages workflow. Keep the frontend origin trusted. Pages sites on the same host share an origin. Mock fixtures ship publicly in the bundle.
- Before release verify the OAuth callback, cross-origin requests, permissions and persistence with two GitHub accounts. This increment uses mock executions only.
