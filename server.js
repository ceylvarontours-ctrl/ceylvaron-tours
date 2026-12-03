require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const Database = require("better-sqlite3");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);

// Render runs behind a proxy. Trust the proxy so secure session cookies
// are correctly issued for HTTPS requests.
app.set("trust proxy", 1);

const db = new Database(path.join(__dirname, "data", "ceylvaron.db"));
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS enquiries (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL, email TEXT NOT NULL, country TEXT DEFAULT '',
 start_date TEXT DEFAULT '', duration TEXT DEFAULT '', guests INTEGER DEFAULT 2,
 interest TEXT DEFAULT '', message TEXT DEFAULT '',
 phone TEXT DEFAULT '',
 tour_package TEXT DEFAULT '',
 vehicle TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'New',
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
// Safe additive migrations for databases created by earlier versions.
const existingColumns = new Set(db.prepare('PRAGMA table_info(enquiries)').all().map(c => c.name));
for (const [column, definition] of [['phone', "TEXT DEFAULT ''"], ['tour_package', "TEXT DEFAULT ''"], ['vehicle', "TEXT DEFAULT ''"]]) {
 if (!existingColumns.has(column)) db.exec(`ALTER TABLE enquiries ADD COLUMN ${column} ${definition}`);
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use(express.json({ limit: "20kb" }));
app.use(session({
 name: "ceylvaron.sid",
 secret: process.env.SESSION_SECRET || "development-only-change-me",
 resave: false,
 saveUninitialized: false,
 cookie: {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  maxAge: 8 * 60 * 60 * 1000
 }
}));
app.use(express.static(path.join(__dirname, "public")));

// Public homepage statistic: only enquiries explicitly marked Completed count as completed tours.
app.get("/api/public-stats", (req, res) => {
 res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
 const completedTours = db.prepare("SELECT COUNT(*) AS total FROM enquiries WHERE status = ?").get("Completed").total;
 res.json({ completedTours });
});

const clean = v => String(v || "").trim().slice(0, 1500);
function adminOnly(req, res, next) {
 if (req.session && req.session.admin) return next();
 return res.redirect("/admin/login");
}

// PWA metadata and registration are included only on private admin screens.
const adminPwaHead = `
<link rel="manifest" href="/admin-manifest.webmanifest">
<meta name="theme-color" content="#123d32">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="CEYLVARON ADMIN">
<link rel="apple-touch-icon" href="/icons/ceylvaron-admin-192.png">
<script>
if ("serviceWorker" in navigator) {
 window.addEventListener("load", () => {
  navigator.serviceWorker.register("/admin-sw.js", { scope: "/admin/" }).catch(err => {
   console.warn("Admin app service worker registration failed", err);
  });
 });
}
</script>`;

app.post("/api/enquiries", (req, res) => {
 const name = clean(req.body.name), email = clean(req.body.email), country = clean(req.body.country);
 const start_date = clean(req.body.start_date), duration = clean(req.body.duration);
 const guests = Math.max(1, Math.min(30, parseInt(req.body.guests, 10) || 2));
 const interest = clean(req.body.interest), message = clean(req.body.message);
 const phone = clean(req.body.phone), tour_package = clean(req.body.tour_package), vehicle = clean(req.body.vehicle);
 if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ ok: false, message: "Please enter your name and a valid email address." });
 if (!phone) return res.status(400).json({ ok: false, message: "Please enter your phone number." });
 const result = db.prepare(`INSERT INTO enquiries(name,email,country,start_date,duration,guests,interest,message,phone,tour_package,vehicle) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
  .run(name, email, country, start_date, duration, guests, interest, message, phone, tour_package, vehicle);
 res.json({ ok: true, id: result.lastInsertRowid });
});

app.get("/admin/login", (req, res) => res.send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin login</title>${adminPwaHead}<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/admin-glass.css"></head><body class="admin-bg"><form class="login panel" method="post" action="/admin/login"><p class="eyebrow">CEYLVARON TOURS</p><h1>Admin sign in</h1><label>Username<input name="username" required autocomplete="username"></label><label>Password<input type="password" name="password" required autocomplete="current-password"></label><button class="btn">Sign in</button><p class="muted">${req.query.error ? "Login details not recognised." : "Private management area"}</p><a href="/">← Back to website</a></form></body></html>`));

app.post("/admin/login", (req, res, next) => {
 const expectedUsername = process.env.ADMIN_USERNAME || "admin";
 const expectedPassword = process.env.ADMIN_PASSWORD || "";
 const submittedUsername = String(req.body.username || "").trim();
 const submittedPassword = String(req.body.password || "");

 // Log diagnostic booleans only. Never log either password or secret.
 console.log("[admin-login] attempt", {
  usernamePresent: Boolean(submittedUsername),
  passwordPresent: Boolean(submittedPassword),
  usernameMatches: submittedUsername === expectedUsername,
  passwordConfigured: Boolean(expectedPassword),
  passwordMatches: Boolean(expectedPassword) && submittedPassword === expectedPassword,
  secureRequest: req.secure
 });

 if (!expectedPassword || submittedUsername !== expectedUsername || submittedPassword !== expectedPassword) {
  return res.redirect("/admin/login?error=1");
 }

 // Regenerate the session on successful authentication, then explicitly save
 // it before redirecting so the browser receives a valid session cookie.
 req.session.regenerate(err => {
  if (err) return next(err);
  req.session.admin = true;
  req.session.save(saveErr => {
   if (saveErr) return next(saveErr);
   return res.redirect("/admin/");
  });
 });
});

app.post("/admin/logout", adminOnly, (req, res, next) => {
 req.session.destroy(err => {
  if (err) return next(err);
  res.clearCookie("ceylvaron.sid", { path: "/" });
  res.redirect("/");
 });
});

app.get("/admin", adminOnly, (req, res) => {
 const rows = db.prepare("SELECT * FROM enquiries ORDER BY id DESC LIMIT 500").all();
 const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
 const statuses = ["New", "Contacted", "Quoted", "Awaiting Payment", "Deposit Paid", "Confirmed", "Completed", "Cancelled", "Closed"];
 const body = rows.map(r => `<tr data-status="${esc(r.status)}" data-search="${esc([r.id, r.name, r.email, r.phone, r.country, r.tour_package, r.start_date, r.interest, r.message].join(" ").toLowerCase())}">
 <td><a class="detail-link" href="/admin/enquiry/${r.id}"><strong>#CT-${r.id}</strong></a><br><small>${esc(r.created_at)}</small><br><a class="detail-link" href="/admin/enquiry/${r.id}">View details →</a></td>
 <td><b>${esc(r.name)}</b><br><a href="mailto:${encodeURIComponent(r.email)}">${esc(r.email)}</a><br>${esc(r.phone)}<br><small>${esc(r.country)}</small></td>
 <td><b>${esc(r.tour_package || "Custom journey")}</b><br>${esc(r.start_date || "Date flexible")}<br>${esc(r.duration || "Flexible")} days · ${r.guests} guests<br><small>${esc(r.vehicle)}</small></td>
 <td>${esc(r.interest)}<br><small>${esc(r.message)}</small></td>
 <td><form method="post" action="/admin/status" class="status-form"><input type="hidden" name="id" value="${r.id}"><select name="status" aria-label="Status for enquiry ${r.id}">${statuses.map(st => `<option value="${esc(st)}" ${r.status === st ? "selected" : ""}>${esc(st)}</option>`).join("")}</select><button class="save" type="submit">Update</button></form></td></tr>`).join("");
 const counts = Object.fromEntries(statuses.map(st => [st, rows.filter(r => r.status === st).length]));
 res.send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Enquiries | Ceylvaron</title>${adminPwaHead}<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/admin-glass.css"><style>
 .admin-main{max-width:1500px;margin:auto}.admin-tools{display:flex;gap:12px;flex-wrap:wrap;margin:24px 0}.admin-tools input,.admin-tools select{padding:12px 14px;border:1px solid #d9dfd8;background:#fff;min-width:210px;font:inherit}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:12px;margin:24px 0}.stat{background:#fff;border:1px solid #e5e8e2;padding:15px}.stat b{display:block;font:600 25px Georgia;color:#174b40}.stat span{font-size:10px;letter-spacing:1px;text-transform:uppercase;color:#66736d}.status-form{display:flex;gap:6px;align-items:center;min-width:190px}.status-form select{max-width:145px;padding:8px;border:1px solid #ddd;background:white}.save{padding:8px 10px;background:#174b40;color:white;border:0;cursor:pointer}.detail-link{color:#174b40;font-weight:700;text-decoration:underline}.detail-main{max-width:900px;margin:32px auto;padding:0 20px}.detail-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:24px 0}.detail-card{background:#fff;color:#173d34;border:1px solid #e5e8e2;padding:16px;overflow-wrap:anywhere}.detail-card small{display:block;color:#66736d;text-transform:uppercase;letter-spacing:1px;margin-bottom:7px}.detail-message{white-space:pre-wrap;overflow-wrap:anywhere}.detail-actions{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:24px 0}.detail-actions select{padding:10px;background:#fff;border:1px solid #ddd}.back-link{color:inherit;text-decoration:underline}.empty-state{padding:25px;text-align:center;color:#66736d}@media(max-width:600px){.admin-main{padding:28px 4%}.admin-tools input,.admin-tools select{width:100%;min-width:0}.adminbar{padding:15px 4%}}
 </style></head><body><header class="adminbar"><a class="brand" href="/">CEYLVARON <em>TOURS</em></a><form method="post" action="/admin/logout"><button class="mini">Sign out</button></form></header><main class="admin-main"><p class="eyebrow">MANAGEMENT</p><h1>Tour enquiries</h1><p class="muted">Manage customer enquiries, review trip details and update each enquiry's progress. An enquiry is not a confirmed reservation.</p>
 <div class="stats"><div class="stat"><b>${rows.length}</b><span>Total enquiries</span></div><div class="stat"><b>${counts.New || 0}</b><span>New</span></div><div class="stat"><b>${counts.Contacted || 0}</b><span>Contacted</span></div><div class="stat"><b>${counts.Quoted || 0}</b><span>Quoted</span></div><div class="stat"><b>${counts.Confirmed || 0}</b><span>Confirmed</span></div><div class="stat"><b>${counts.Completed || 0}</b><span>Completed</span></div></div>
 <div class="admin-tools"><input id="search" type="search" placeholder="Search name, email, phone, reference…" aria-label="Search enquiries"><select id="statusFilter" aria-label="Filter by status"><option value="">All statuses</option>${statuses.map(st => `<option>${esc(st)}</option>`).join("")}</select><span id="resultCount" class="muted" style="align-self:center">${rows.length} enquiries</span></div>
 <div class="tablewrap"><table><thead><tr><th>Reference</th><th>Customer</th><th>Trip details</th><th>Interests / message</th><th>Status</th></tr></thead><tbody id="enquiryRows">${body || '<tr><td colspan="5" class="empty-state">No enquiries yet.</td></tr>'}</tbody></table></div></main>
 <script>const q=document.getElementById('search'),f=document.getElementById('statusFilter'),trs=[...document.querySelectorAll('#enquiryRows tr[data-search]')],count=document.getElementById('resultCount');function filterRows(){let n=0;const term=q.value.trim().toLowerCase(),status=f.value;trs.forEach(tr=>{const show=tr.dataset.search.includes(term)&&(!status||tr.dataset.status===status);tr.hidden=!show;if(show)n++;});count.textContent=n+' of '+trs.length+' enquiries';}q.addEventListener('input',filterRows);f.addEventListener('change',filterRows);</script></body></html>`);
});

app.get("/admin/enquiry/:id", adminOnly, (req, res) => {
 const id = Number.parseInt(req.params.id, 10);
 if (!Number.isInteger(id) || id < 1) return res.status(400).send("Invalid enquiry reference.");
 const r = db.prepare("SELECT * FROM enquiries WHERE id = ?").get(id);
 if (!r) return res.status(404).send("Enquiry not found.");
 const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
 const statuses = ["New", "Contacted", "Quoted", "Awaiting Payment", "Deposit Paid", "Confirmed", "Completed", "Cancelled", "Closed"];
 const field = (label, value) => `<div class="detail-card"><small>${esc(label)}</small><div>${esc(value || "—")}</div></div>`;
 const phone = String(r.phone || "").replace(/[^+0-9]/g, "");
 res.send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Enquiry #CT-${r.id} | Ceylvaron</title>${adminPwaHead}<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/admin-glass.css"><style>
 .detail-main{max-width:900px;margin:32px auto;padding:0 20px}.detail-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:24px 0}.detail-card{background:#fff;color:#173d34;border:1px solid #e5e8e2;padding:16px;overflow-wrap:anywhere}.detail-card small{display:block;color:#66736d;text-transform:uppercase;letter-spacing:1px;margin-bottom:7px}.detail-message{white-space:pre-wrap;overflow-wrap:anywhere}.detail-actions{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:24px 0}.detail-actions select{padding:10px;background:#fff;border:1px solid #ddd}.back-link{color:inherit;text-decoration:underline}
 </style></head><body><header class="adminbar"><a class="brand" href="/">CEYLVARON <em>TOURS</em></a><form method="post" action="/admin/logout"><button class="mini">Sign out</button></form></header><main class="detail-main"><a class="back-link" href="/admin/">← Back to enquiries</a><p class="eyebrow">CUSTOMER ENQUIRY</p><h1>Reference #CT-${r.id}</h1><p class="muted">Received ${esc(r.created_at)}</p><div class="detail-grid">
 ${field("Customer name", r.name)}${field("Email", r.email)}${field("Phone", r.phone)}${field("Country", r.country)}${field("Tour package", r.tour_package || r.interest)}${field("Start date", r.start_date)}${field("Duration", r.duration ? `${r.duration} days` : "Flexible")}${field("Guests", r.guests)}${field("Vehicle", r.vehicle)}${field("Current status", r.status)}
 <div class="detail-card"><small>Interests</small><div>${esc(r.interest || "—")}</div></div><div class="detail-card"><small>Customer message</small><div class="detail-message">${esc(r.message || "—")}</div></div></div>
 <div class="detail-actions"><a class="btn" href="mailto:${encodeURIComponent(r.email)}">Email customer</a>${phone ? `<a class="btn" href="tel:${esc(phone)}">Call customer</a>` : ""}<form method="post" action="/admin/status"><input type="hidden" name="id" value="${r.id}"><select name="status" aria-label="Update enquiry status">${statuses.map(st => `<option value="${esc(st)}" ${r.status === st ? "selected" : ""}>${esc(st)}</option>`).join("")}</select><button class="mini" type="submit">Update status</button></form></div>
 </main></body></html>`);
});

app.post("/admin/status", adminOnly, (req, res) => {
 const id = parseInt(req.body.id, 10);
 const status = ["New", "Contacted", "Quoted", "Awaiting Payment", "Deposit Paid", "Confirmed", "Completed", "Cancelled", "Closed"].includes(req.body.status) ? req.body.status : "New";
 if (id) db.prepare("UPDATE enquiries SET status=? WHERE id=?").run(status, id);
 res.redirect("/admin/");
});

app.listen(PORT, () => console.log(`Ceylvaron Tours running on port ${PORT}`));
