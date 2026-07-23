# Bench — Repair Shop Ticket Manager

## Quick start (no typing commands)

- **Windows:** double-click **`Start Bench.bat`**. It starts the server and
  opens your browser to the app automatically. A small window titled
  "Bench Server" stays open in the background — leave it running while you
  use the app; closing it stops the server.
- **Mac:** double-click **`Start Bench (Mac).command`**. Same idea — it
  starts the server and opens your browser. If macOS blocks it the first
  time ("cannot be opened because it is from an unidentified developer"),
  right-click the file → **Open** → **Open** to approve it once.

If you'd rather use the command line, see below.

A job-ticket tracking system for a phone/electronics repair shop: log a device
at drop-off, track it through repair, and keep a customer history — all with
**zero external dependencies**.

## Why it's easy to deploy

The whole app is plain Node.js:

- **Backend:** built-in `http` module (no Express, no npm install)
- **Database:** built-in `node:sqlite` (no Postgres/MySQL to provision, no ORM)
- **Frontend:** plain HTML/CSS/JS single-page app, no build step

That means deployment anywhere is just: copy the files, run `node server.js`.
No `npm install` step is required at all.

The only requirement is **Node.js 22.5 or newer** (needed for `node:sqlite`).

## Running it locally

```bash
node server.js
```

Then open **http://localhost:3000**.

The database file is created automatically at `data/shop.db` the first time
you run it. To start fresh, just delete the `data/` folder.

To run with auto-restart on file changes during development:

```bash
node --watch server.js
```

## Deploying

### Option A — any VPS (DigitalOcean, EC2, a spare machine, etc.)

1. Copy this folder to the server.
2. Make sure Node 22.5+ is installed (`node --version`).
3. Run it under a process manager so it survives reboots/crashes:
   ```bash
   npm install -g pm2      # one-time, needs internet on that machine
   pm2 start server.js --name bench
   pm2 save
   pm2 startup
   ```
4. Put it behind a reverse proxy (Nginx/Caddy) for HTTPS and a real domain.
   Set the `PORT` environment variable if you don't want the default 3000.

### Option B — Render / Railway / Fly.io (PaaS)

These platforms run any Node app with almost no config:

1. Push this folder to a GitHub repo.
2. Create a new "Web Service" from that repo.
3. Build command: *(leave blank — there's nothing to build)*
4. Start command: `node server.js`
5. **Important:** set the Node version to 22.5+ in the platform's settings
   (often a `.node-version` file or an "environment" dropdown). If the
   platform defaults to an older Node, `node:sqlite` won't be available.
6. Attach a persistent disk/volume mounted at the app's `data/` folder so the
   SQLite file survives deploys (otherwise each deploy starts with an empty
   database). Most PaaS call this a "volume" or "persistent disk."

### Option C — Docker

```dockerfile
FROM node:22-slim
WORKDIR /app
COPY . .
EXPOSE 3000
CMD ["node", "server.js"]
```

Mount a volume at `/app/data` so ticket data persists across container
restarts:

```bash
docker build -t bench .
docker run -p 3000:3000 -v bench-data:/app/data bench
```

## Growing beyond SQLite

This is a real SQL database, not a toy — `node:sqlite` is fine for a single
shop location with one server. If you eventually need multiple servers
writing at once (e.g. several locations sharing one database), the `db.js`
file is the only place that touches the database, so swapping in Postgres
later means rewriting that one file — the API routes and frontend don't
change.

## What's included (v1)

- **Dashboard** — open/urgent ticket counts, revenue this month, recent activity
- **Tickets** — create, search, filter by status, update status/cost/notes,
  automatic status-change history per ticket
- **Customers** — auto-created from tickets (matched by phone number), full
  repair history per customer

Ticket statuses: Pending → In Progress → Waiting on Parts → Completed →
Picked Up (or Cannot Repair).

## Printing labels (Dymo LabelWriter)

"Print label" on a ticket's page opens a small print window sized for a
32mm × 57mm label (portrait) and prints two labels back-to-back: a
**device tag** to stick on the unit and a **claim stub** to hand the customer.

First time setup, in the print dialog:
- Set **Destination** to your DYMO LabelWriter
- Set **Paper size** to match your label (32mm × 57mm, or the closest match
  your Dymo driver lists)
- Set **Margins** to "None"
- Turn off "Headers and footers"

Chrome/Edge remember these settings after the first print, so future labels
print with one click.

## Ideas for next steps

- Login/auth for staff accounts
- SMS/email notifications when a ticket status changes
- Printable ticket/claim slips
- Photo attachments per ticket (before/after)
- Parts inventory tracking
