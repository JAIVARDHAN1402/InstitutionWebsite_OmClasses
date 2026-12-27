# Om Classes — Institute Website

A full-stack website for Om Classes with a public site, an **Admin portal** and a **Student portal**.
Red and black theme. Built with Node.js + Express, the built-in SQLite database (`node:sqlite`) and plain HTML/CSS/JS, so there is no build step.

Programs supported:
- **School**: Class 6–12, CBSE / ICSE / State board (Physics, Chemistry, Maths, Biology)
- **IIT JEE Foundation**: Class 9–10
- **IIT JEE Preparation**: Class 11–12 (Physics, Chemistry, Maths)
- **NEET Preparation**: Class 11–12 (Physics, Chemistry, Biology)

## Run it

Requires **Node.js 22.13 or newer**.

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

**Change the admin password right away** (Admin → Settings → Change password), or set `ADMIN_USERNAME` / `ADMIN_PASSWORD` in `.env` before the first run.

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
- Timetable: weekly timetable per batch with clash detection, printable
- Attendance: mark Present / Absent / Late per batch per day
- Tests & Marks: create tests, enter marks and remarks, see the class average
- Fees: create fee invoices for a whole batch or one student, record cash/UPI/cheque payments with receipts, filter overdue, payment history
- Announcements: for all students or one batch
- Enquiries: leads from the website contact form with a status (new / contacted / admitted / closed)
- Settings: manage subjects (e.g. add Biology), change password

**Student portal** (`/student`)
- Dashboard: today's classes, syllabus progress, attendance %, fees due, announcements
- My Syllabus: see what has been taught in class and tick off chapters they have revised (personal progress tracking)
- Timetable, Attendance, Test Results (with class average and highest marks)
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

See `.env.example`. Main settings: `PORT`, `JWT_SECRET` (set a long random value in production), `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `SEED_DEMO`, the Razorpay keys, and `DEMO_PAYMENTS`.

## Data and backups

All data is in `data/omclasses.db`. To back up, copy the `data/` folder. To start fresh, stop the server and delete `data/`. To start with no demo data, set `SEED_DEMO=false` before the first run.

## Before going live

- Put your real address, phone number and office hours in `public/index.html` (Contact section).
- Set `JWT_SECRET`, change the admin password, and delete or deactivate the demo student.
- Set `SHOW_DEMO_LOGINS=false` in `.env` so the demo login details are no longer shown on the login page.
- Run it behind HTTPS (for example on a VPS with Nginx, or a host such as Render or Railway that has a persistent disk for `data/`).

## Project structure

```
server.js              Express app entry
src/db.js              Database schema, helpers, first-run seed data
src/auth.js            Login tokens and role checks
src/payments.js        Razorpay integration
src/routes/public.js   Login, enquiry form, config
src/routes/admin.js    Admin API
src/routes/student.js  Student API
public/                Website pages, CSS and browser JS
```
