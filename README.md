# Om Classes — Institute Website

A full-stack website for Om Classes with a public site, an **Admin portal** and a **Student portal**.
Red and black theme. Built with Node.js + Express, a SQLite database (Turso in production, a local file in development) and plain HTML/CSS/JS, so there is no build step. Deploys to Vercel.

Programs supported:
- **School**: Class 6–12, CBSE / ICSE / State board (Physics, Chemistry, Maths, Biology)
- **IIT JEE Foundation**: Class 9–10
- **IIT JEE Preparation**: Class 11–12 (Physics, Chemistry, Maths)
- **NEET Preparation**: Class 11–12 (Physics, Chemistry, Biology)

## Run it

Requires **Node.js 20 or newer**. Locally the data is kept in `data/omclasses.db`; no database setup is needed.

```powershell
npm install
npm start
```

Open http://localhost:3000

## Logins (first run)

| Role    | Username   | Password      |
|---------|------------|---------------|
| Admin   | `admin`    | `OmAdmin@123` |
| Student | `26JL0001` | `Student@123` (demo student in "Class 11 - IIT JEE") |

These default passwords are public, so the site **forces a new password** the first time anyone logs in with one of them (admin: at least 10 characters with letters and numbers; students: at least 8).

## Student usernames

Student usernames are created automatically in the format **XXYYNNNN**:
- **XX**: year of admission (e.g. `26` for 2026)
- **YY**: level: `SL` School, `FL` Foundation, `JL` IIT JEE, `NL` NEET
- **NNNN**: running number for that year and level, starting at `0001`

Example: `26NL0003` is the third NEET student admitted in 2026. The level comes from the batch chosen at admission; the year comes from the admission (joined on) date.

## Features

**Public website**: home, programs, subjects, faculty, why us, a contact / demo-class enquiry form, and **online student registration** (`/register`). A registered student can log in only after the admin approves them (Admin → Students → Approve).

**Admin portal** (`/admin`)
- Dashboard: student count, fee collection, pending fees, syllabus progress per batch, recent payments
- Students: add (creates their login), edit, deactivate, reset password, delete, search, filter by batch
- Batches: create/edit batches per program and class (the class rules for each program are enforced)
- Syllabus: add chapters one by one or in bulk, set status (pending / ongoing / completed), planned and completed dates, notes
- Notes: upload notes (PDF, Word, PowerPoint, Excel, images or text, up to 4 MB) for one class or a whole program (e.g. all IIT JEE students), see who sent a solution and read it
- Tests & Marks: create tests, enter marks and remarks, see the class average
- Fees: create fee invoices for a whole batch or one student, record cash/UPI/cheque payments with receipts, filter overdue, payment history
- Announcements: for all students or one batch
- Enquiries: leads from the website contact form with a status (new / contacted / admitted / closed)
- Settings: manage subjects (e.g. add Biology), change password

**Student portal** (`/student`)
- Dashboard: latest notes, syllabus progress, fees due, announcements
- My Syllabus: see what has been taught in class and tick off chapters they have revised (personal progress tracking)
- Notes: download notes for their class or program, and optionally paste their solution for the teacher
- Test Results (with class average and highest marks)
- Fees & Payments: pay online, see payment history, view and print receipts
- Profile and change password

## Online fee payment

By default payments run in **demo mode**: the "Pay now" button records a simulated payment, and **no real money is charged**.

To take real payments with Razorpay:
1. Create a Razorpay account and get your Key ID and Key Secret (use test keys first).
2. Copy `.env.example` to `.env` and fill in `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
3. Set `DEMO_PAYMENTS=false`.
4. Restart the server.

The server creates a Razorpay order, opens Razorpay Checkout, and only marks the fee paid after checking Razorpay's signature.

## Configuration (`.env`)

See `.env.example`. Main settings: `PORT`, `JWT_SECRET` (set a long random value in production), `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `SEED_DEMO`, the Razorpay keys, `DEMO_PAYMENTS` and `SHOW_DEMO_LOGINS`.

## Deploy to Vercel (with Turso)

Vercel does not keep files, so the live site stores its data in **Turso**, a hosted SQLite-compatible database (free plan available).

1. **Create the Turso database.** Sign up at turso.tech, create a database (pick the region closest to India, e.g. Mumbai), then copy its **Database URL** (`libsql://...`) and create a **database token**.
2. **Copy your existing data (optional).** Put `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in `.env`, then run `npm run migrate:turso`. This copies everything from `data/omclasses.db` into Turso and **replaces** whatever is in Turso. Afterwards remove the two lines from `.env` again if you want local development to keep using the local file. Skip this step to start the live site with demo data instead.
3. **Import the project in Vercel.** At vercel.com, choose *Add New → Project*, import this GitHub repository and keep the default settings (`vercel.json` is already set up).
4. **Add environment variables** in *Project → Settings → Environment Variables*:
   - `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`
   - `JWT_SECRET`: a long random string (required)
   - `ADMIN_PASSWORD`: used only if Turso has no admin yet
   - `SHOW_DEMO_LOGINS=false`, `DEMO_PAYMENTS=false`
   - `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` when you are ready for real payments
5. **Deploy.** Every push to `main` on GitHub then redeploys the site automatically.

On the first request the app creates the tables in Turso itself.

## Data and backups

Locally all data is in `data/omclasses.db`: to back up, copy the `data/` folder. On the live site the data is in Turso: use Turso's dashboard or CLI (`turso db shell <name> .dump > backup.sql`) to back it up. To start with no demo data, set `SEED_DEMO=false` before the first run.

## Security

- **Passwords:** stored as bcrypt hashes. Published default passwords must be replaced on first login. Changing or resetting a password logs that account out on every other device.
- **Brute-force protection:** failed logins are limited per IP + username, per username and per IP; registrations and enquiries are rate-limited too. The limits are kept in the database, so they hold across all Vercel instances.
- **Access control:** every admin API checks the admin role; students can only read their own records.
- **SQL injection:** all queries use parameters.
- **XSS and clickjacking:** user text is escaped before display, and a strict Content Security Policy only allows scripts from this site and Razorpay. The site cannot be framed.
- **Transport:** HTTPS with HSTS on Vercel; API responses are never cached.
- **Payments:** Razorpay signatures are verified on the server; demo payments are always disabled on the live site.
- **Secrets:** `.env` and `data/` are never committed. Keep the Turso token and `JWT_SECRET` private, and rotate them if they leak.

## Before going live

- Put your real address, phone number and office hours in `public/index.html` (Contact section).
- Set `JWT_SECRET`, change the admin password, and delete or deactivate the demo student.
- Set `SHOW_DEMO_LOGINS=false` in `.env` so the demo login details are no longer shown on the login page.
- Deploy it on Vercel with Turso (see above). Vercel provides HTTPS automatically.

## Project structure

```
server.js              Local server (npm start)
api/index.js           Vercel serverless entry
vercel.json            Vercel settings
src/app.js             Express app (shared by both)
src/db.js              Database (Turso / local file), schema, helpers, seed data
scripts/migrate-to-turso.js  Copies local data into Turso
src/auth.js            Login tokens and role checks
src/payments.js        Razorpay integration
src/routes/public.js   Login, enquiry form, config
src/routes/admin.js    Admin API
src/routes/student.js  Student API
public/                Website pages, CSS and browser JS
```
