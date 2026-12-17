# HDS Rentals — private admin

A private business app for the two HDS Rentals admins: overview, demand test, bookings with a calendar and payments, launch tasks, partners, budget, pricing and quotes, expenses, supplier and competitor listings, all 63 research sources, and a private media library. It works on a phone (390 px) and on a desktop.

**Two modes**

| | Local (default) | Connected (Supabase) |
|---|---|---|
| Where data lives | Built-in Postgres database in `.data/` on this computer | Hosted Postgres + private file bucket |
| Sign-in | Simple “Who is working?” picker | Invited account + authenticator app (MFA). Open signup off |
| Safe to share? | **No.** Anyone at this computer can open it. Server listens on 127.0.0.1 only | Yes, once set up and checked |
| Status | Built and tested | Prepared, **not yet run against a real project** |

The same SQL migrations (`db/migrations`) and row-level security rules run in both modes. Every request runs as the signed-in admin, so the database itself refuses non-members, including direct requests.

## Windows setup (PowerShell)

Install Node.js 20 or newer from nodejs.org, then:

```powershell
cd C:\path\to\HDS-Rentals\hds-admin
npm install
Copy-Item .env.example .env
```

Put the private business files in a folder **outside** the project, for example `C:\Users\you\hds-private\`. Then preview and run the import:

```powershell
npm run import -- --file C:\Users\you\hds-private\HDS-Research.json --dry-run
npm run import -- --file C:\Users\you\hds-private\HDS-Research.json
```

The dry run saves nothing. The real import prints every table and a reconciliation check (63 research entries, 13 budget lines, 18 tasks, 19 listings, 3 packages, 6 prospects, expense totals).

Start the app:

```powershell
npm run build
npm start
```

Open **http://localhost:8787**. For development with live reload use `npm run dev` and open http://localhost:5173.

macOS/Linux use the same commands (`cp` instead of `Copy-Item`).

## Checks

```powershell
npm run typecheck   # TypeScript
npm test            # calculations, access rules, double-booking, payment dedupe, uploads, import, restore
npm run build       # production build
```

## Import rules

- Stable IDs from the workbook (R01–R63, T01–T18, L01–L19, budget IDs such as Box and Phone). Repeating the import inserts only missing rows and **never overwrites edits made in the app**.
- The decision log is read from an optional private `HDS-Decisions.json` placed beside the snapshot, so no business text lives in this code.
- Bad rows are skipped and reported by row ID. Private text is not printed.
- The workbook stays the main copy until **both** admins confirm in *Settings → Workbook or website?*. There is no automatic sync between them.

**Undo an import.** Before importing into a database that already has work in it, run `npm run backup`. To undo, stop the server and restore that backup (below). On a fresh install you can instead stop the server, delete the `.data` folder, and import again.

## Backup and restore

```powershell
npm run backup                                                  # backups\<date-time>\ db.json + files\ + checksums
npm run restore -- --from backups\<stamp> --rows                # put back missing records (existing ones are kept)
npm run restore -- --from backups\<stamp> --files               # put back missing file contents (checksums verified)
npm run restore -- --from backups\<stamp> --booking B-XXXXXX    # one booking with its quotes, payments, receipts and files
```

Records and file contents are restored separately. Files past their agreed deletion date and private client links are never restored. *Settings → Download records backup* gives a records-only copy from the browser. Keep `backups\` somewhere private; it is git-ignored.

## Privacy and files

- Uploads are checked by their actual content (not just the name) and size: photos and PDFs 25 MB, MP3/M4A audio 100 MB, WAV audio and video 200 MB. They are stored under random names and only shown to signed-in admins.
- Inspiration is saved as links, never as copies. Nothing is published automatically. Public use needs owned or licensed rights, Marketing permission, approval and the client's separate consent — the database enforces this.
- Client delivery uses a private link to that booking's approved delivery files only, valid 1–30 days. Only a fingerprint of the link is stored. Revoking it or its expiry stops it at once (HTTP 410); a file someone already downloaded stays with them.
- Card numbers are never stored, only the processor's reference. Re-entering the same reference never counts a payment twice.

## Browser demo (made-up data)

`npm run build:demo` builds a copy of the app into `dist-demo/` that runs entirely in the browser:
the same server code and database rules run inside the page, filled with made-up sample data
(no business files are read or bundled). Changes are kept only in that browser, and
**Settings → Reset demo** starts over.

It is for trying the screens and giving feedback, not for real use: anyone with the page can
pick either admin, nothing is shared between people, and it is not secure shared access.
Inside the claude.ai viewer, CSV/backup downloads, printing and private client links are
turned off.

## Connected mode (for real shared use) — not yet done

Nothing below has been run. It needs the admins' own Supabase project.

1. Create a Supabase project. In *Authentication*: turn **off** “Allow new users to sign up”; turn **on** TOTP multifactor.
2. `npm run supabase:prepare` writes `supabase/hds-setup.sql` (migrations + private storage bucket and policies). Review it, then run it in the project's SQL editor.
3. Invite each admin from the dashboard (*Authentication → Users → Invite*) with their own email. After they accept, run `supabase/add-admin.sql` once per person with their user ID and display name. Never create passwords for them.
4. Set `HDS_AUTH_MODE=supabase` and the `SUPABASE_*` and `DATABASE_URL` values in `.env` on the server only. The service key is used only for client delivery links.
5. Import with `DATABASE_URL` set, then `npm run build` and `npm start` on a private host with HTTPS.
6. Each admin signs in and enrolls an authenticator app. Test that a signed-out browser and a removed admin are both refused.

Deferred on purpose: public checkout, customer accounts, automatic messages, external calendar sync.

## Layout

```
db/migrations      schema, business rules, row-level security (shared by both modes)
db/local           local-only stand-in for Supabase auth
server             API (Hono), database adapters, private file storage, importer
shared/calc.ts     money maths in integer cents (tax, deposit, fees, payback, forecast)
src                React app
scripts            import, backup, restore, supabase:prepare
tests              Vitest suites with a synthetic data fixture
supabase           storage policies and admin setup SQL for connected mode
```
