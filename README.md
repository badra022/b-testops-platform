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

The Pages workflow for badra022/b-testops-platform uses https://b-testops-platform.vercel.app/api by default. Forks and standalone builds without VITE_API_URL display a read-only demo using bundled mock data.

1. Import this repository into Vercel using the repository root and Node 24. Reserve a stable production hostname for the API. Do not use a per-commit preview hostname for authentication.
2. Create a Neon Postgres database. In Vercel production environment variables, set `DATABASE_URL` to its pooled TLS connection string. The role needs table creation rights on first startup.
3. Register a [GitHub OAuth app](https://github.com/settings/applications/new). Enter `B TestOps` for the name, `https://badra022.github.io/b-testops-platform/` for the homepage and `https://YOUR-API/api/callback` for the callback, substituting your Vercel production host. No repository scopes are required.
4. In Vercel production variables set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `FRONTEND_URL=https://badra022.github.io/b-testops-platform/`. Redeploy. Only this exact frontend defaults to GitHub user ID 42746335 (badra022) as Administrator. Set `GITHUB_ADMIN_ID` to override or when hosting a fork. Keep secrets out of Pages, Git and chat.
5. Confirm `https://YOUR-API/api/health` returns `{"ready":true,"mode":"github"}`. Set the GitHub Actions repository variable `VITE_API_URL` to `https://YOUR-API/api` without a trailing slash and run the Regression dashboard workflow. To restore the static demo on the original repository, remove the workflow’s default API URL and leave the variable unset.
6. Sign in with two accounts. Everyone except the Administrator starts as a Viewer. After the second account signs in, open Checkout API thresholds as Administrator. Confirm the numeric GitHub ID before assigning ownership. Assignments save immediately across environments. Verify the second account can edit Checkout API only and loses edit rights after revocation.

GitHub credentials stay on the server. The redirect carries a single-use grant valid for 90 seconds, bound to the initiating tab. Sessions expire after eight hours and are revoked on sign-out. Keep the entire Pages origin trusted because sites on the same hostname share browser storage. Mock executions ship publicly with the frontend.

Run `npm run test:browser` with Chromium to exercise the production build on loopback using simulated GitHub responses and a temporary database. No provider credentials are needed. The test covers sign-in, shared health updates, reload and logout. It cannot verify the real OAuth app registration, Vercel routing or Neon connectivity.
