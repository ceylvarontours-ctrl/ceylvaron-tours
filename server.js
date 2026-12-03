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


const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const statuses = ["New", "Contacted", "Quoted", "Awaiting Payment", "Deposit Paid", "Confirmed", "Completed", "Cancelled", "Closed"];
const adminHead = (title, extra = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#061d18"><title>${esc(title)} | CEYLVARON TOURS</title>${adminPwaHead}<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@500;600;700&display=swap" rel="stylesheet"><link rel="stylesheet" href="/admin-glass.css">${extra}</head>`;
const logout = `<form method="post" action="/admin/logout"><button class="logout-btn" type="submit">↪ <span>Logout</span></button></form>`;
const shellStart = (active="dashboard") => `<aside class="sidebar"><a class="side-brand" href="/admin/"><img src="/logo.PNG" alt="CEYLVARON TOURS"></a><div class="side-caption">MAIN MENU</div><nav class="side-nav"><a class="${active==="dashboard"?"active":""}" href="/admin/"><span>⌂</span>Dashboard</a><a class="${active==="bookings"?"active":""}" href="/admin/#enquiries"><span>▣</span>Bookings</a><a href="/admin/#enquiries"><span>♡</span>Enquiries</a><a href="/admin/#enquiries"><span>♙</span>Customers</a><a href="/#journeys"><span>◇</span>Packages</a><a href="/gallery.html"><span>▧</span>Gallery</a><a href="/admin/#reports"><span>▥</span>Reports</a><a href="/admin/login"><span>⚙</span>Settings</a></nav><div class="side-bottom"><div class="side-procession"></div><div class="side-foot">DISCOVER SRI LANKA<br>BEYOND EXPECTATIONS</div>${logout}</div></aside><div class="mobile-top"><a href="/admin/"><img src="/logo.PNG" alt="CEYLVARON TOURS"></a>${logout}</div>`;
const topbar = `<header class="topbar"><div class="topbar-procession"></div><div class="topbar-right"><span class="flag">🇱🇰</span><div class="clock"><b id="adminClock">--:--:--</b><small id="adminDate">YOUR LOCAL TIME</small></div><span class="bell">♧</span><span class="admin-avatar">A</span><b>Admin</b></div></header>`;
const clockScript = `<script>(()=>{const t=document.getElementById('adminClock'),d=document.getElementById('adminDate');function tick(){const n=new Date();if(t)t.textContent=n.toLocaleTimeString();if(d)d.textContent=n.toLocaleDateString(undefined,{weekday:'short',day:'2-digit',month:'short',year:'numeric'}).toUpperCase()}tick();setInterval(tick,1000)})();</script>`;

app.get("/admin/login", (req, res) => res.send(`${adminHead("Admin Sign In")}<body class="login-page"><div class="login-backdrop"></div><main class="login-glass"><img class="login-logo" src="/logo.PNG" alt="CEYLVARON TOURS"><p class="login-kicker">PRIVATE MANAGEMENT PORTAL</p><h1>Welcome Back</h1><p class="login-copy">Sign in to manage your Sri Lanka journeys.</p><form method="post" action="/admin/login"><label>Username<input name="username" required autocomplete="username" placeholder="Enter username"></label><label>Password<input type="password" name="password" required autocomplete="current-password" placeholder="Enter password"></label><button class="gold-btn" type="submit">SIGN IN <span>→</span></button></form><p class="login-error">${req.query.error ? "Login details not recognised. Please try again." : "SECURE ADMIN ACCESS"}</p><a class="back-site" href="/">← Back to website</a></main></body></html>`));

app.post("/admin/login", (req, res, next) => {
 const expectedUsername = process.env.ADMIN_USERNAME || "admin";
 const expectedPassword = process.env.ADMIN_PASSWORD || "";
 const submittedUsername = String(req.body.username || "").trim();
 const submittedPassword = String(req.body.password || "");
 console.log("[admin-login] attempt", { usernamePresent: Boolean(submittedUsername), passwordPresent: Boolean(submittedPassword), usernameMatches: submittedUsername === expectedUsername, passwordConfigured: Boolean(expectedPassword), passwordMatches: Boolean(expectedPassword) && submittedPassword === expectedPassword, secureRequest: req.secure });
 if (!expectedPassword || submittedUsername !== expectedUsername || submittedPassword !== expectedPassword) return res.redirect("/admin/login?error=1");
 req.session.regenerate(err => { if (err) return next(err); req.session.admin = true; req.session.save(saveErr => { if (saveErr) return next(saveErr); return res.redirect("/admin/"); }); });
});

app.post("/admin/logout", adminOnly, (req, res, next) => {
 req.session.destroy(err => { if (err) return next(err); res.clearCookie("ceylvaron.sid", { path: "/" }); res.redirect("/"); });
});

app.get("/admin", adminOnly, (req, res) => {
 const rows = db.prepare("SELECT * FROM enquiries ORDER BY id DESC LIMIT 500").all();
 const counts = Object.fromEntries(statuses.map(st => [st, rows.filter(r => r.status === st).length]));
 const total = rows.length, confirmed = counts.Confirmed || 0, completed = counts.Completed || 0, fresh = counts.New || 0;
 const pct = n => total ? Math.round(n / total * 100) : 0;
 const recent = rows.slice(0, 6).map(r => `<tr><td><a class="ref-link" href="/admin/enquiry/${r.id}">#CT-${r.id}</a><small>${esc(r.created_at)}</small></td><td><b>${esc(r.name)}</b><small>${esc(r.email)}</small></td><td><span class="country-pill">${esc(r.country || "—")}</span></td><td>${esc(r.tour_package || r.interest || "Custom journey")}</td><td><span class="status status-${String(r.status).toLowerCase().replace(/[^a-z]+/g,"-")}">${esc(r.status)}</span></td><td><a class="view-link" href="/admin/enquiry/${r.id}">View →</a></td></tr>`).join("");
 const other = Math.max(0, total-confirmed-completed);
 const deg1 = total ? confirmed/total*360 : 0, deg2 = total ? (confirmed+completed)/total*360 : 0;
 res.send(`${adminHead("Admin Control Center")}<body class="admin-body">${shellStart("dashboard")}<div class="admin-main-wrap">${topbar}<main class="dashboard-main"><div class="page-heading"><div><p class="eyebrow">CEYLVARON TOURS · MANAGEMENT</p><h1>Admin Control Center</h1><p>Manage bookings, enquiries and your travel operations</p></div><span class="live-chip"><i></i> SYSTEM ONLINE</span></div><section class="welcome-panel"><div class="welcome-copy"><p class="eyebrow">YOUR BUSINESS AT A GLANCE</p><h2>Welcome Back, Admin <span>✦</span></h2><p>Here's what's happening with CEYLVARON TOURS today.</p></div></section><section class="metric-grid"><article class="metric-card"><div class="metric-icon">▣</div><span>Total Bookings</span><strong>${total}</strong><small>All recorded enquiries</small></article><article class="metric-card"><div class="metric-icon">✉</div><span>New Enquiries</span><strong>${fresh}</strong><small>Awaiting first contact</small></article><article class="metric-card"><div class="metric-icon">✓</div><span>Confirmed</span><strong>${confirmed}</strong><small>${pct(confirmed)}% of recorded enquiries</small></article><article class="metric-card"><div class="metric-icon">⚑</div><span>Completed</span><strong>${completed}</strong><small>${pct(completed)}% of recorded enquiries</small></article></section><section class="lower-grid"><article class="glass-panel enquiries-panel" id="enquiries"><div class="panel-heading"><div><span class="panel-icon">✉</span><div><h3>Recent Enquiries</h3><p>Latest customer requests</p></div></div><a href="#all-enquiries">View All →</a></div><div class="table-scroll"><table class="recent-table"><thead><tr><th>Reference</th><th>Customer</th><th>Country</th><th>Tour Interest</th><th>Status</th><th></th></tr></thead><tbody>${recent || `<tr><td colspan="6" class="empty-row">No enquiries received yet. New customer requests will appear here.</td></tr>`}</tbody></table></div></article><article class="glass-panel status-panel" id="reports"><div class="panel-heading"><div><span class="panel-icon">⚙</span><div><h3>Booking Status Overview</h3><p>Current enquiry pipeline</p></div></div></div><div class="status-content"><div class="donut" style="--a:${deg1}deg;--b:${deg2}deg"><div><b>${total}</b><span>Total</span></div></div><div class="legend"><div><i class="green"></i><span>Confirmed</span><b>${confirmed}</b></div><div><i class="gold"></i><span>Completed</span><b>${completed}</b></div><div><i class="muted-dot"></i><span>Other statuses</span><b>${other}</b></div></div></div><div class="status-note">Figures are calculated from your actual enquiry database.</div></article></section><section class="glass-panel all-panel" id="all-enquiries"><div class="panel-heading"><div><span class="panel-icon">▤</span><div><h3>Booking Management</h3><p>Search, review and update customer enquiries</p></div></div><span class="total-badge">${total} RECORDS</span></div><div class="admin-tools"><input id="search" type="search" placeholder="Search name, email, phone or reference…" aria-label="Search enquiries"><select id="statusFilter" aria-label="Filter by status"><option value="">All statuses</option>${statuses.map(st=>`<option>${esc(st)}</option>`).join("")}</select><span id="resultCount">${total} enquiries</span></div><div class="table-scroll"><table class="management-table"><thead><tr><th>Reference</th><th>Customer</th><th>Trip details</th><th>Message</th><th>Update status</th></tr></thead><tbody id="enquiryRows">${rows.map(r=>`<tr data-status="${esc(r.status)}" data-search="${esc([r.id,r.name,r.email,r.phone,r.country,r.tour_package,r.start_date,r.interest,r.message].join(" ").toLowerCase())}"><td><a class="ref-link" href="/admin/enquiry/${r.id}">#CT-${r.id}</a><small>${esc(r.created_at)}</small></td><td><b>${esc(r.name)}</b><small>${esc(r.email)}</small><small>${esc(r.phone)} · ${esc(r.country)}</small></td><td><b>${esc(r.tour_package||"Custom journey")}</b><small>${esc(r.start_date||"Date flexible")} · ${esc(r.duration||"Flexible")} days · ${r.guests} guests</small><small>${esc(r.vehicle)}</small></td><td>${esc(r.interest)}<small>${esc(r.message)}</small></td><td><form method="post" action="/admin/status" class="status-form"><input type="hidden" name="id" value="${r.id}"><select name="status" aria-label="Status for enquiry ${r.id}">${statuses.map(st=>`<option value="${esc(st)}" ${r.status===st?"selected":""}>${esc(st)}</option>`).join("")}</select><button class="save-btn" type="submit">Save</button></form></td></tr>`).join("") || `<tr><td colspan="5" class="empty-row">No enquiries yet.</td></tr>`}</tbody></table></div></section><footer class="admin-footer">CEYLVARON TOURS <span>·</span> PRIVATE ADMINISTRATION PORTAL</footer></main></div>${clockScript}<script>const q=document.getElementById('search'),f=document.getElementById('statusFilter'),trs=[...document.querySelectorAll('#enquiryRows tr[data-search]')],count=document.getElementById('resultCount');function filterRows(){let n=0;const term=q.value.trim().toLowerCase(),status=f.value;trs.forEach(tr=>{const show=tr.dataset.search.includes(term)&&(!status||tr.dataset.status===status);tr.hidden=!show;if(show)n++;});count.textContent=n+' of '+trs.length+' enquiries'}q.addEventListener('input',filterRows);f.addEventListener('change',filterRows);</script></body></html>`);
});

app.get("/admin/enquiry/:id", adminOnly, (req, res) => {
 const id = Number.parseInt(req.params.id, 10);
 if (!Number.isInteger(id) || id < 1) return res.status(400).send("Invalid enquiry reference.");
 const r = db.prepare("SELECT * FROM enquiries WHERE id = ?").get(id);
 if (!r) return res.status(404).send("Enquiry not found.");
 const field = (label, value) => `<div class="detail-card"><small>${esc(label)}</small><div>${esc(value || "—")}</div></div>`;
 const phone = String(r.phone || "").replace(/[^+0-9]/g, "");
 res.send(`${adminHead("Enquiry #CT-"+r.id)}<body class="admin-body">${shellStart("bookings")}<div class="admin-main-wrap">${topbar}<main class="detail-main"><a class="back-site" href="/admin/">← Back to dashboard</a><p class="eyebrow">CUSTOMER ENQUIRY</p><h1>Reference #CT-${r.id}</h1><p class="detail-sub">Received ${esc(r.created_at)} · Review customer details and update progress.</p><section class="glass-panel detail-wrap"><div class="panel-heading"><div><span class="panel-icon">♙</span><div><h3>Customer Details</h3><p>Enquiry information</p></div></div><span class="status status-${String(r.status).toLowerCase().replace(/[^a-z]+/g,"-")}">${esc(r.status)}</span></div><div class="detail-grid">${field("Customer name",r.name)}${field("Email",r.email)}${field("Phone",r.phone)}${field("Country",r.country)}${field("Tour package",r.tour_package||r.interest)}${field("Start date",r.start_date)}${field("Duration",r.duration?r.duration+" days":"Flexible")}${field("Guests",r.guests)}${field("Vehicle",r.vehicle)}${field("Interests",r.interest)}<div class="detail-card wide"><small>Customer message</small><div class="detail-message">${esc(r.message||"—")}</div></div></div><div class="detail-actions"><a class="gold-btn small" href="mailto:${encodeURIComponent(r.email)}">Email Customer ↗</a>${phone?`<a class="outline-btn small" href="tel:${esc(phone)}">Call Customer</a>`:""}<form method="post" action="/admin/status"><input type="hidden" name="id" value="${r.id}"><select name="status" aria-label="Update enquiry status">${statuses.map(st=>`<option value="${esc(st)}" ${r.status===st?"selected":""}>${esc(st)}</option>`).join("")}</select><button class="save-btn" type="submit">Update Status</button></form></div></section></main></div>${clockScript}</body></html>`);
});

app.post("/admin/status", adminOnly, (req, res) => {
 const id = parseInt(req.body.id, 10);
 const status = statuses.includes(req.body.status) ? req.body.status : "New";
 if (id) db.prepare("UPDATE enquiries SET status=? WHERE id=?").run(status, id);
 res.redirect(req.get("referer")?.startsWith(req.protocol + "://" + req.get("host")) ? req.get("referer") : "/admin/");
});

app.listen(PORT, () => console.log(`Ceylvaron Tours running on port ${PORT}`));
