# Deployment

The app stores its data in **PostgreSQL** whenever `DATABASE_URL` is set, and in
a local JSON file otherwise. In production it refuses to start without
`DATABASE_URL` rather than silently running on the JSON file, which has no
backups and loses everything if the process is killed mid-write.

Nothing else changes between the two: same code, same records, same behaviour.
Local development still needs no database running.

## Environment

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | **yes in production** | `postgresql://user:pass@host:5432/db`. Injected automatically by both Railway and Render when you attach their managed PostgreSQL. |
| `JWT_SECRET` | **yes** | Set it once and never change it — rotating it invalidates every issued login token, and everyone gets `401` until they log in again. |
| `NODE_ENV` | yes | `production`, so the server serves `dist/` instead of running Vite. |
| `PORT` | no | Set by the platform; the app binds it. Defaults to 3000 locally. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | no | Transactional email (signup notice, RIB, payment confirmation, password reset). Unset, sends are logged and skipped instead of failing. **`SMTP_FROM` must be an address the relay is authorised to send as** — anything else is rejected with `550 sender address rejected`. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | no | Web Push. Without them the running chronometer still shows in the app, the tab title and (while the browser is open) a system notification — but it cannot reach a **closed** browser. Generate once with `node -e "console.log(JSON.stringify(require('web-push').generateVAPIDKeys()))"` and never rotate them: changing the keys silently invalidates every device subscription already issued. |
| `VAPID_SUBJECT` | no | `mailto:` address for the push service to contact. Defaults to `mailto:support@taches-and-cash.com`. |
| `GEMINI_API_KEY` | no | AI analysis on the executive dashboard's "Analyser avec l'IA" button (Gemini Flash's free tier). Unset, the button says the feature isn't configured instead of failing — no other part of the app depends on it. |
| `GEMINI_MODEL` | no | Overrides the Gemini model id. Defaults to `gemini-flash-lite-latest` (a Google-maintained alias, not a pinned version — see CLAUDE.md; chosen over `gemini-flash-latest` because that alias's free tier is capped at 20 requests/**day**, while the lite alias's is 15/**minute**). |

## Railway (the production target)

1. Create the project from the GitHub repo. `railway.json` supplies the build
   and start commands.
2. **+ New → Database → PostgreSQL.** Railway injects `DATABASE_URL` into the
   web service automatically — do not paste it by hand.
3. Add `JWT_SECRET` (any long random string) and `NODE_ENV=production` as
   service variables.
4. Deploy. The schema is created on first boot; there is no migration step.
5. Import existing data, if any — see below.

Railway takes **automated backups of the PostgreSQL volume**; check the retention
on your plan and keep your own dumps as well (below).

## Render (currently the test deployment)

`render.yaml` declares the web service *and* a managed PostgreSQL instance, and
wires `DATABASE_URL` between them. Note that Render's **free** PostgreSQL plan is
deleted after 30 days — fine for testing, not for real data.

## Écrans de l'équipe (MeshCentral) — optional

The admin-only **Écrans** page shows a collaborator's screen, view-only. The
screen itself is carried by **MeshCentral**, a separate server deployed as a
second Railway service from [meshcentral/](meshcentral/). Without it the page
simply says the feature isn't configured; nothing else depends on it.

1. **Generate the shared key once:** `openssl rand -hex 80` (160 hex chars).
   The app uses it to mint MeshCentral login tokens, so both services carry the
   same value. Never rotate it casually: it changes nothing stored, but every
   token in flight stops working until both sides are updated.
2. **+ New → GitHub repo** (same repo) → service settings:
   - *Root Directory*: `meshcentral`
   - *Config-as-code path*: `/meshcentral/railway.json` (otherwise the root
     `railway.json` — the app's Nixpacks build — is applied instead)
   - **Volume** mounted at `/opt/meshcentral/meshcentral-data` (accounts,
     device groups, server certificates, agent binaries). Losing it means
     every agent has to be reinstalled.
   - *Networking → Generate Domain* (or a custom domain, see below).
3. Variables on the **MeshCentral** service:

| Variable | Required | Notes |
|---|---|---|
| `MC_HOSTNAME` | yes | The public hostname of this service, no scheme (`ecrans.example.com`). Must contain a dot. |
| `MC_LOGIN_KEY` | yes | The 160-hex key from step 1. |
| `MC_APP_ORIGIN` | yes | The app's origin(s), comma-separated (`https://app.example.com`) — the only pages allowed to frame MeshCentral. |
| `MC_ADMIN_USER` | no | MeshCentral admin account the app drives. Default `tcadmin`. Created on the first boot only. |
| `MC_ADMIN_PASS` | no | Only to log into the MeshCentral console yourself. Unset, a random password is used and never shown — the app authenticates by token. |

4. Variables on the **app** service: `MESHCENTRAL_URL=https://<MC_HOSTNAME>`,
   `MESHCENTRAL_LOGIN_KEY=<same key>`, and `MESHCENTRAL_ADMIN_USER` if you
   changed `MC_ADMIN_USER`.
5. In the app, **Écrans → Générer le lien**: each collaborator opens the link
   on their own computer and installs the agent; the admin then attaches the
   device to the person in the table.

The first boot downloads MeshCentral's agent binaries (~106 MiB) from GitHub
into the volume, so it takes a minute longer than later ones.

**Use a sub-domain of the app's own domain** (app on `app.example.com`, MeshCentral
on `ecrans.example.com`). The viewer is an iframe; on two `*.up.railway.app`
hosts it is cross-site, and Safari or any browser blocking third-party cookies
then refuses the MeshCentral session inside it ("Unable to perform
authentication"). The "Nouvel onglet" button always works regardless.

**Legal:** the collaborator is notified and sees a bar for the whole session —
that is enforced in MeshCentral's config, not by the app. Inform staff in
writing before using it (information duty, INPDP / Code du travail).

## Moving existing data in

The old `local.db.json` (or any `npm run db:backup` output) loads into an empty
database:

```bash
DATABASE_URL="postgresql://..." npm run db:import -- local.db.json
```

It refuses to run if the target already holds rows, so it cannot overwrite live
data by accident. Order is preserved, including the newest-first ordering of
time entries and invoices, and the legal invoice counter carries over so
numbering continues rather than restarting.

## Backups

Two layers, and you want both:

1. **The platform's managed backups** — the primary mechanism. They cover the
   case where the instance itself is lost. Confirm they are actually enabled on
   your plan; do not assume.
2. **Your own portable dump** — an off-platform copy you hold:

```bash
DATABASE_URL="postgresql://..." npm run db:backup            # -> backups/backup-<timestamp>.json
DATABASE_URL="postgresql://..." npm run db:backup -- /some/dir
```

It needs no `pg_dump` binary installed, and writes the same shape `db:import`
reads, so restoring is:

```bash
# create an empty database first, then:
DATABASE_URL="postgresql://...new..." npm run db:import -- backups/backup-2026-08-19T10-43-01.json
```

That round-trip is verified to restore every collection identically, invoice
sequence included.

**The dump contains bcrypt password hashes and real client data.** Keep it
private; `backups/` is gitignored.

A backup nobody has ever restored is not a backup — run the restore into a
throwaway database once, so you know the procedure works before you need it.
