require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const Database = require("better-sqlite3");
const path = require("path");
const nodemailer = require("nodemailer");
const PDFDocument = require("pdfkit");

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
// USD invoice fields. Additive only: existing enquiry records are preserved.
for (const [column, definition] of [
 ['total_usd', 'REAL DEFAULT 0'],
 ['deposit_usd', 'REAL DEFAULT 0'],
 ['invoice_number', "TEXT DEFAULT ''"],
 ['invoice_sent_at', "TEXT DEFAULT ''"],
 ['adults', 'INTEGER DEFAULT 0'],
 ['children', 'INTEGER DEFAULT 0']
]) {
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
const moneyUSD = n => `$${Number(n || 0).toFixed(2)}`;
function invoicePdfBuffer(enquiry) {
 return new Promise((resolve, reject) => {
  // Fixed-position A4 layout: everything is deliberately kept on ONE page.
  const doc = new PDFDocument({
   size: "A4",
   margins: { top: 28, bottom: 28, left: 38, right: 38 },
   autoFirstPage: true
  });
  const chunks = [];
  doc.on("data", chunk => chunks.push(chunk));
  doc.on("end", () => resolve(Buffer.concat(chunks)));
  doc.on("error", reject);

  const W = 595.28, H = 841.89;
  const green = "#082D25", green2 = "#10483B";
  const gold = "#D5B15B", ink = "#24443A";
  const muted = "#789087", pale = "#EAF2ED";
  const white = "#F9FCFA";
  const total = Number(enquiry.total_usd || 0);
  const deposit = Number(enquiry.deposit_usd || 0);
  const balance = Math.max(0, total - deposit);
  const invoiceNo = enquiry.invoice_number ||
   `CT-INV-${String(enquiry.id).padStart(5, "0")}`;
  const money = n => `$${Number(n || 0).toFixed(2)}`;
  const safe = v => String(v == null || v === "" ? "—" : v);

  // Page background and premium glass-inspired panels.
  doc.rect(0, 0, W, H).fill(pale);

  // Header panel.
  doc.roundedRect(30, 28, 535, 166, 18).fill(green);
  doc.roundedRect(36, 34, 523, 154, 14)
   .lineWidth(1.2).stroke(gold);

  const logoPath = path.join(__dirname, "public", "logo.PNG");
  try {
   doc.image(logoPath, 55, 52, { fit: [145, 105], align: "center", valign: "center" });
  } catch (e) {
   // Keep invoice generation working even if the optional logo file is absent.
   doc.fillColor(gold).font("Helvetica-Bold").fontSize(19)
    .text("CEYLVARON", 55, 88, { width: 145, align: "center" });
   doc.fillColor(white).fontSize(10)
    .text("TOURS", 55, 113, { width: 145, align: "center" });
  }

  doc.fillColor(gold).font("Helvetica-Bold").fontSize(22)
   .text("CEYLVARON TOURS", 220, 59, { width: 315, lineBreak: false });
  doc.fillColor("#C4D7CF").font("Helvetica").fontSize(8)
   .text("DISCOVER SRI LANKA  •  BEYOND EXPECTATIONS", 221, 89, { width: 315 });
  doc.moveTo(220, 108).lineTo(535, 108).lineWidth(1).strokeColor(gold).stroke();
  doc.fillColor(white).font("Helvetica-Bold").fontSize(23)
   .text("INVOICE", 220, 126);

  // Invoice metadata glass card.
  doc.roundedRect(42, 211, 511, 76, 12).fill("#DCEAE2");
  doc.roundedRect(42, 211, 511, 76).lineWidth(1).stroke("#AFC8BA");
  doc.fillColor(green).font("Helvetica-Bold").fontSize(9)
   .text("INVOICE DETAILS", 58, 225);
  doc.fillColor(ink).font("Helvetica").fontSize(8.5)
   .text(`Invoice Number: ${invoiceNo}`, 58, 246, { width: 230 })
   .text(`Booking Reference: CT-${safe(enquiry.id)}`, 58, 263, { width: 230 })
   .text(`Issue Date: ${new Date().toISOString().slice(0, 10)}`, 325, 246, { width: 205 })
   .text("Currency: USD", 325, 263, { width: 205 });

  // Customer and tour cards.
  doc.roundedRect(42, 302, 247, 119, 11).fill(white);
  doc.roundedRect(42, 302, 247, 119).lineWidth(1).stroke("#B8CEC2");
  doc.roundedRect(306, 302, 247, 119, 11).fill(white);
  doc.roundedRect(306, 302, 247, 119).lineWidth(1).stroke("#B8CEC2");

  doc.fillColor(green2).font("Helvetica-Bold").fontSize(10)
   .text("BILL TO", 57, 317)
   .text("TOUR DETAILS", 321, 317);

  doc.fillColor(ink).font("Helvetica").fontSize(8.5)
   .text(safe(enquiry.name), 57, 339, { width: 215, height: 13, ellipsis: true })
   .text(safe(enquiry.email), 57, 357, { width: 215, height: 13, ellipsis: true })
   .text(safe(enquiry.country), 57, 375, { width: 215, height: 13, ellipsis: true })
   .text(safe(enquiry.phone), 57, 393, { width: 215, height: 13, ellipsis: true });

  const packageName = safe(enquiry.tour_package || enquiry.interest || "Custom journey");
  doc.fillColor(ink).font("Helvetica").fontSize(8.2)
   .text(`Package: ${packageName}`, 321, 339, { width: 215, height: 26, ellipsis: true })
   .text(`Start Date: ${safe(enquiry.start_date || "To be arranged")}`, 321, 370, { width: 215, height: 13, ellipsis: true })
   .text(`Duration: ${enquiry.duration ? `${enquiry.duration} days` : "Flexible"}`, 321, 388, { width: 215, height: 13, ellipsis: true })
   .text(`Guests: ${safe(enquiry.guests || 1)}`, 321, 406, { width: 215, height: 13, ellipsis: true });

  // Description row.
  doc.roundedRect(42, 443, 511, 30, 7).fill(green);
  doc.fillColor(gold).font("Helvetica-Bold").fontSize(8.5)
   .text("DESCRIPTION", 57, 454)
   .text("AMOUNT (USD)", 420, 454, { width: 118, align: "right" });

  doc.roundedRect(42, 481, 511, 48, 8).fill(white);
  doc.roundedRect(42, 481, 511, 48).lineWidth(1).stroke("#B8CEC2");
  doc.fillColor(ink).font("Helvetica").fontSize(8.5)
   .text(packageName + (Number(enquiry.total_usd || 0) > 0 ? " · All-inclusive package" : ""), 57, 499, { width: 335, height: 20, ellipsis: true })
   .text(money(total), 420, 499, { width: 118, align: "right" });

  // Payment summary panel.
  doc.roundedRect(270, 551, 283, 128, 12).fill(green);
  doc.roundedRect(270, 551, 283, 128).lineWidth(1.2).stroke(gold);
  doc.fillColor("#C4D7CF").font("Helvetica").fontSize(9)
   .text("Total Tour Price", 289, 570)
   .text("Advance Payment", 289, 596);
  doc.fillColor(white).font("Helvetica-Bold").fontSize(9)
   .text(money(total), 421, 570, { width: 112, align: "right" })
   .text(money(deposit), 421, 596, { width: 112, align: "right" });
  doc.moveTo(289, 625).lineTo(534, 625).lineWidth(1).strokeColor(gold).stroke();
  doc.fillColor(gold).font("Helvetica-Bold").fontSize(10)
   .text("BALANCE DUE", 289, 645);
  doc.fillColor(white).font("Helvetica-Bold").fontSize(14)
   .text(money(balance), 410, 641, { width: 123, align: "right" });

  // Footer is positioned within the same A4 page (no automatic overflow).
  doc.moveTo(42, 741).lineTo(553, 741).lineWidth(1).strokeColor(gold).stroke();
  doc.fillColor(green).font("Helvetica-Bold").fontSize(9)
   .text("Thank you for choosing CEYLVARON TOURS!", 42, 757, {
    width: 511, align: "center", lineBreak: false
   });
  doc.fillColor(muted).font("Helvetica").fontSize(8)
   .text("We look forward to welcoming you to beautiful Sri Lanka.", 42, 775, {
    width: 511, align: "center", lineBreak: false
   });

  doc.end();
 });
}
async function sendInvoiceEmail(enquiry) {
 const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, INVOICE_FROM } = process.env;
 if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !INVOICE_FROM) {
  throw new Error("Invoice email is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and INVOICE_FROM in Render.");
 }
 const transporter = nodemailer.createTransport({
  host: SMTP_HOST, port: Number(SMTP_PORT || 587),
  secure: Number(SMTP_PORT || 587) === 465,
  auth: { user: SMTP_USER, pass: SMTP_PASS }
 });
 const pdf = await invoicePdfBuffer(enquiry);
 await transporter.sendMail({
  from: INVOICE_FROM,
  to: enquiry.email,
  subject: `Your CEYLVARON TOURS invoice ${enquiry.invoice_number}`,
  text: `Dear ${enquiry.name},\\n\\nThank you for choosing CEYLVARON TOURS. Please find your tour invoice attached.\\n\\nBooking reference: CT-${enquiry.id}\\nTotal: ${moneyUSD(enquiry.total_usd)}\\nAdvance payment: ${moneyUSD(enquiry.deposit_usd)}\\nBalance due: ${moneyUSD(Math.max(0, Number(enquiry.total_usd)-Number(enquiry.deposit_usd)))}\\n\\nKind regards,\\nCEYLVARON TOURS`,
  attachments: [{ filename: `${enquiry.invoice_number}.pdf`, content: pdf, contentType: "application/pdf" }]
 });
}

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
 const adults = Math.max(0, Math.min(6, parseInt(req.body.adults, 10) || 0));
 const children = Math.max(0, Math.min(6, parseInt(req.body.children, 10) || 0));
 const safariCode = String(req.body.safari_code || '').toLowerCase();
 const safariRates = { kaudulla: 72, minneriya: 72, hurulu: 55 };
 const isSafari = Object.prototype.hasOwnProperty.call(safariRates, safariCode);
 const totalUsd = isSafari ? adults * safariRates[safariCode] : 0;
 if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ ok: false, message: "Please enter your name and a valid email address." });
 if (!phone) return res.status(400).json({ ok: false, message: "Please enter your phone number." });
 if (isSafari && adults < 1) return res.status(400).json({ ok: false, message: "Please select at least one adult for the safari price." });
 const result = db.prepare(`INSERT INTO enquiries(name,email,country,start_date,duration,guests,interest,message,phone,tour_package,vehicle,total_usd,adults,children) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  .run(name, email, country, start_date, duration, guests, interest, message, phone, tour_package, vehicle, totalUsd, adults, children);
 res.json({ ok: true, id: result.lastInsertRowid, total_usd: totalUsd, currency: 'USD' });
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
 
.tablewrap{width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
.tablewrap table{width:100%;border-collapse:collapse}
.tablewrap td{vertical-align:top;overflow-wrap:anywhere}
@media(max-width:700px){
 .admin-main{padding:24px 4%;min-width:0}
 .admin-tools input,.admin-tools select{width:100%;min-width:0}
 .adminbar{padding:14px 4%}
 .tablewrap{overflow:visible;border:0;background:transparent;box-shadow:none}
 .tablewrap table,.tablewrap tbody{display:block;width:100%;min-width:0}
 .tablewrap thead{display:none}
 .tablewrap tbody tr[data-search]{display:block;margin:0 0 14px;padding:12px;border:1px solid rgba(226,197,132,.42);border-radius:14px;background:rgba(8,43,35,.78);box-shadow:0 10px 28px rgba(0,0,0,.16)}
 .tablewrap tbody td{display:grid;grid-template-columns:minmax(90px,30%) minmax(0,1fr);gap:9px;width:100%;padding:9px 3px;border:0;border-bottom:1px solid rgba(226,197,132,.16);box-sizing:border-box;white-space:normal;overflow-wrap:anywhere}
 .tablewrap tbody td:last-child{border-bottom:0}
 .tablewrap tbody td:before{font-size:9px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:#dfbd78}
 .tablewrap tbody td:nth-child(1):before{content:"Reference"}.tablewrap tbody td:nth-child(2):before{content:"Customer"}.tablewrap tbody td:nth-child(3):before{content:"Trip details"}.tablewrap tbody td:nth-child(4):before{content:"Interests / message"}.tablewrap tbody td:nth-child(5):before{content:"Status"}
 .tablewrap .status-form{min-width:0;flex-wrap:wrap}.tablewrap .status-form select{max-width:100%;min-width:0;flex:1 1 125px}
}
</style></head><body><header class="adminbar"><a class="brand" href="/">CEYLVARON <em>TOURS</em></a><form method="post" action="/admin/logout"><button class="mini">Sign out</button></form></header><main class="admin-main"><p class="eyebrow">MANAGEMENT</p><h1>Tour enquiries</h1><p><a class="btn" href="/admin/billing">Open Billing</a></p><p class="muted">Manage customer enquiries, review trip details and update each enquiry's progress. An enquiry is not a confirmed reservation.</p>
 <div class="stats"><div class="stat"><b>${rows.length}</b><span>Total enquiries</span></div><div class="stat"><b>${counts.New || 0}</b><span>New</span></div><div class="stat"><b>${counts.Contacted || 0}</b><span>Contacted</span></div><div class="stat"><b>${counts.Quoted || 0}</b><span>Quoted</span></div><div class="stat"><b>${counts.Confirmed || 0}</b><span>Confirmed</span></div><div class="stat"><b>${counts.Completed || 0}</b><span>Completed</span></div></div>
 <div class="admin-tools"><input id="search" type="search" placeholder="Search name, email, phone, reference…" aria-label="Search enquiries"><select id="statusFilter" aria-label="Filter by status"><option value="">All statuses</option>${statuses.map(st => `<option>${esc(st)}</option>`).join("")}</select><span id="resultCount" class="muted" style="align-self:center">${rows.length} enquiries</span></div>
 <div class="tablewrap"><table><thead><tr><th>Reference</th><th>Customer</th><th>Trip details</th><th>Interests / message</th><th>Status</th></tr></thead><tbody id="enquiryRows">${body || '<tr><td colspan="5" class="empty-state">No enquiries yet.</td></tr>'}</tbody></table></div></main>
 <script>const q=document.getElementById('search'),f=document.getElementById('statusFilter'),trs=[...document.querySelectorAll('#enquiryRows tr[data-search]')],count=document.getElementById('resultCount');function filterRows(){let n=0;const term=q.value.trim().toLowerCase(),status=f.value;trs.forEach(tr=>{const show=tr.dataset.search.includes(term)&&(!status||tr.dataset.status===status);tr.hidden=!show;if(show)n++;});count.textContent=n+' of '+trs.length+' enquiries';}q.addEventListener('input',filterRows);f.addEventListener('change',filterRows);</script></body></html>`);
});

app.get("/admin/billing", adminOnly, (req, res) => {
 const invoices = db.prepare("SELECT * FROM enquiries WHERE invoice_number <> '' ORDER BY id DESC").all();
 const total = invoices.reduce((a,r)=>a+Number(r.total_usd||0),0);
 const paid = invoices.reduce((a,r)=>a+Number(r.deposit_usd||0),0);
 const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 res.send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Billing | Ceylvaron</title>${adminPwaHead}<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/admin-glass.css"></head><body><header class="adminbar"><a class="brand" href="/">CEYLVARON <em>TOURS</em></a><a href="/admin/">Enquiries</a><form method="post" action="/admin/logout"><button class="mini">Sign out</button></form></header><main class="admin-main" style="max-width:1200px;margin:35px auto;padding:20px"><p class="eyebrow">FINANCE</p><h1>Billing & Invoices</h1><div class="stats"><div class="stat"><b>${invoices.length}</b><span>Invoices issued</span></div><div class="stat"><b>${moneyUSD(total)}</b><span>Total invoiced</span></div><div class="stat"><b>${moneyUSD(paid)}</b><span>Advance payments recorded</span></div><div class="stat"><b>${moneyUSD(Math.max(0,total-paid))}</b><span>Balance outstanding</span></div></div><div class="tablewrap"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Tour</th><th>Total</th><th>Advance</th><th>Balance</th><th>Email sent</th><th>PDF</th></tr></thead><tbody>${invoices.map(r=>`<tr><td>${esc(r.invoice_number)}</td><td>${esc(r.name)}<br>${esc(r.email)}</td><td>${esc(r.tour_package||r.interest)}</td><td>${moneyUSD(r.total_usd)}</td><td>${moneyUSD(r.deposit_usd)}</td><td>${moneyUSD(Math.max(0,Number(r.total_usd)-Number(r.deposit_usd)))}</td><td>${esc(r.invoice_sent_at||"Not sent")}</td><td><a href="/admin/invoice/${r.id}.pdf">Download</a></td></tr>`).join("")||'<tr><td colspan="8">No invoices issued yet.</td></tr>'}</tbody></table></div></main></body></html>`);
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
 ${field("Customer name", r.name)}${field("Email", r.email)}${field("Phone", r.phone)}${field("Country", r.country)}${field("Tour package", r.tour_package || r.interest)}${field("Start date", r.start_date)}${field("Duration", r.duration ? `${r.duration} days` : "Flexible")}${field("Guests", r.guests)}${field("Adults", r.adults || "—")}${field("Children", r.children || 0)}${field("Saved total (USD)", r.total_usd ? moneyUSD(r.total_usd) : "Quotation pending")}${field("Vehicle", r.vehicle)}${field("Current status", r.status)}
 <div class="detail-card"><small>Interests</small><div>${esc(r.interest || "—")}</div></div><div class="detail-card"><small>Customer message</small><div class="detail-message">${esc(r.message || "—")}</div></div></div>
 <section class="detail-card" style="margin:18px 0"><h2>USD Billing & Invoice</h2><form method="post" action="/admin/confirm-and-invoice" class="detail-actions"><input type="hidden" name="id" value="${r.id}"><label>Total tour price (USD)<input type="number" name="total_usd" min="0.01" step="0.01" required value="${Number(r.total_usd || 0) || ""}"></label><label>Advance payment (USD)<input type="number" name="deposit_usd" min="0" step="0.01" required value="${Number(r.deposit_usd || 0)}"></label><button class="mini" type="submit">Confirm & Email Invoice</button></form><p><b>Invoice:</b> ${esc(r.invoice_number || "Not issued yet")} · <b>Email sent:</b> ${esc(r.invoice_sent_at || "Not sent")}</p>${r.invoice_number ? `<a class="btn" href="/admin/invoice/${r.id}.pdf">Download invoice PDF</a><form method="post" action="/admin/resend-invoice" style="display:inline"><input type="hidden" name="id" value="${r.id}"><button class="mini" type="submit">Resend invoice email</button></form>` : ""}</section>
 <div class="detail-actions"><a class="btn" href="mailto:${encodeURIComponent(r.email)}">Email customer</a>${phone ? `<a class="btn" href="tel:${esc(phone)}">Call customer</a>` : ""}<form method="post" action="/admin/status"><input type="hidden" name="id" value="${r.id}"><select name="status" aria-label="Update enquiry status">${statuses.map(st => `<option value="${esc(st)}" ${r.status === st ? "selected" : ""}>${esc(st)}</option>`).join("")}</select><button class="mini" type="submit">Update status</button></form></div>
 </main></body></html>`);
});

app.post("/admin/confirm-and-invoice", adminOnly, async (req, res) => {
 const id = Number.parseInt(req.body.id, 10);
 const total = Number(req.body.total_usd);
 const deposit = Number(req.body.deposit_usd);
 if (!Number.isInteger(id) || id < 1 || !Number.isFinite(total) || total <= 0 || !Number.isFinite(deposit) || deposit < 0 || deposit > total) {
  return res.status(400).send("Enter a valid total price and an advance payment between zero and the total.");
 }
 const row = db.prepare("SELECT * FROM enquiries WHERE id=?").get(id);
 if (!row) return res.status(404).send("Enquiry not found.");
 const invoiceNumber = row.invoice_number || `CT-INV-${String(id).padStart(5, "0")}`;
 db.prepare("UPDATE enquiries SET status='Confirmed', total_usd=?, deposit_usd=?, invoice_number=? WHERE id=?")
  .run(total, deposit, invoiceNumber, id);
 const updated = db.prepare("SELECT * FROM enquiries WHERE id=?").get(id);
 try {
  await sendInvoiceEmail(updated);
  db.prepare("UPDATE enquiries SET invoice_sent_at=datetime('now') WHERE id=?").run(id);
  return res.redirect(`/admin/enquiry/${id}?invoice=sent`);
 } catch (err) {
  console.error("[invoice-email] failed:", err.message);
  return res.status(500).send(`Booking was saved as Confirmed and invoice ${invoiceNumber} was created, but email was not sent. Check SMTP settings in Render, then use Resend invoice email. Details: ${String(err.message).replace(/[<>]/g,"")}`);
 }
});

app.post("/admin/resend-invoice", adminOnly, async (req, res) => {
 const id = Number.parseInt(req.body.id, 10);
 const row = db.prepare("SELECT * FROM enquiries WHERE id=?").get(id);
 if (!row || !row.invoice_number) return res.status(404).send("Invoice not found.");
 try {
  await sendInvoiceEmail(row);
  db.prepare("UPDATE enquiries SET invoice_sent_at=datetime('now') WHERE id=?").run(id);
  res.redirect(`/admin/enquiry/${id}?invoice=resent`);
 } catch (err) {
  console.error("[invoice-email] resend failed:", err.message);
  res.status(500).send(`Invoice email could not be sent: ${String(err.message).replace(/[<>]/g,"")}`);
 }
});

app.get("/admin/invoice/:id.pdf", adminOnly, async (req, res) => {
 const id = Number.parseInt(req.params.id, 10);
 const row = db.prepare("SELECT * FROM enquiries WHERE id=?").get(id);
 if (!row || !row.invoice_number) return res.status(404).send("Invoice not found.");
 try {
  const pdf = await invoicePdfBuffer(row);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${row.invoice_number}.pdf"`);
  res.send(pdf);
 } catch (err) {
  console.error("[invoice-pdf] failed:", err.message);
  res.status(500).send("Could not generate invoice PDF.");
 }
});

app.post("/admin/status", adminOnly, (req, res) => {
 const id = parseInt(req.body.id, 10);
 const status = ["New", "Contacted", "Quoted", "Awaiting Payment", "Deposit Paid", "Confirmed", "Completed", "Cancelled", "Closed"].includes(req.body.status) ? req.body.status : "New";
 if (id) db.prepare("UPDATE enquiries SET status=? WHERE id=?").run(status, id);
 res.redirect("/admin/");
});

app.listen(PORT, () => console.log(`Ceylvaron Tours running on port ${PORT}`));
