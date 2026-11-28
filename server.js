require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const Database = require("better-sqlite3");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const db = new Database(path.join(__dirname, "data", "ceylvaron.db"));
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS enquiries (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL, email TEXT NOT NULL, country TEXT DEFAULT '',
 start_date TEXT DEFAULT '', duration TEXT DEFAULT '', guests INTEGER DEFAULT 2,
 interest TEXT DEFAULT '', message TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'New',
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use(express.json({ limit: "20kb" }));
app.use(session({
 secret: process.env.SESSION_SECRET || "development-only-change-me",
 resave: false, saveUninitialized: false,
 cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8*60*60*1000 }
}));
app.use(express.static(path.join(__dirname, "public")));

const clean = v => String(v || "").trim().slice(0, 1500);
function adminOnly(req,res,next){ if(req.session && req.session.admin) return next(); return res.redirect("/admin/login"); }

app.post("/api/enquiries", (req,res) => {
 const name=clean(req.body.name), email=clean(req.body.email), country=clean(req.body.country);
 const start_date=clean(req.body.start_date), duration=clean(req.body.duration);
 const guests=Math.max(1,Math.min(30,parseInt(req.body.guests,10)||2));
 const interest=clean(req.body.interest), message=clean(req.body.message);
 if(!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ok:false,message:"Please enter your name and a valid email address."});
 const result=db.prepare(`INSERT INTO enquiries(name,email,country,start_date,duration,guests,interest,message) VALUES(?,?,?,?,?,?,?,?)`)
 .run(name,email,country,start_date,duration,guests,interest,message);
 res.json({ok:true,id:result.lastInsertRowid});
});

app.get("/admin/login", (req,res) => res.send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin login</title><link rel="stylesheet" href="/style.css"></head><body class="admin-bg"><form class="login panel" method="post" action="/admin/login"><p class="eyebrow">CEYLVARON TOURS</p><h1>Admin sign in</h1><label>Username<input name="username" required autocomplete="username"></label><label>Password<input type="password" name="password" required autocomplete="current-password"></label><button class="btn">Sign in</button><p class="muted">${req.query.error ? "Login details not recognised." : "Private management area"}</p><a href="/">← Back to website</a></form></body></html>`));
app.post("/admin/login",(req,res)=>{
 const u=process.env.ADMIN_USERNAME || "admin", p=process.env.ADMIN_PASSWORD || "";
 if(p && req.body.username===u && req.body.password===p){req.session.admin=true; return res.redirect("/admin");}
 res.redirect("/admin/login?error=1");
});
app.post("/admin/logout",adminOnly,(req,res)=>req.session.destroy(()=>res.redirect("/")));
app.get("/admin",adminOnly,(req,res)=>{
 const rows=db.prepare("SELECT * FROM enquiries ORDER BY id DESC LIMIT 300").all();
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const body=rows.map(r=>`<tr><td>#${r.id}<br><small>${esc(r.created_at)}</small></td><td><b>${esc(r.name)}</b><br>${esc(r.email)}<br><small>${esc(r.country)}</small></td><td>${esc(r.start_date)}<br>${esc(r.duration)} days<br>${r.guests} guests</td><td>${esc(r.interest)}<br><small>${esc(r.message)}</small></td><td><form method="post" action="/admin/status"><input type="hidden" name="id" value="${r.id}"><select name="status">${["New","Contacted","Quoted","Confirmed","Closed"].map(s=>`<option ${r.status===s?"selected":""}>${s}</option>`).join("")}</select><button class="mini">Save</button></form></td></tr>`).join("");
 res.send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Enquiries | Ceylvaron</title><link rel="stylesheet" href="/style.css"></head><body><header class="adminbar"><a class="brand" href="/">CEYLVARON <em>TOURS</em></a><form method="post" action="/admin/logout"><button class="mini">Sign out</button></form></header><main class="admin-main"><p class="eyebrow">MANAGEMENT</p><h1>Tour enquiries</h1><p class="muted">These are enquiries only. Confirm supplier availability and send a quote before accepting a booking.</p><div class="tablewrap"><table><thead><tr><th>Reference</th><th>Customer</th><th>Trip</th><th>Interests / message</th><th>Status</th></tr></thead><tbody>${body || '<tr><td colspan="5">No enquiries yet.</td></tr>'}</tbody></table></div></main></body></html>`);
});
app.post("/admin/status",adminOnly,(req,res)=>{
 const id=parseInt(req.body.id,10), status=["New","Contacted","Quoted","Confirmed","Closed"].includes(req.body.status)?req.body.status:"New";
 if(id) db.prepare("UPDATE enquiries SET status=? WHERE id=?").run(status,id);
 res.redirect("/admin");
});
app.listen(PORT,()=>console.log(`Ceylvaron Tours running on http://localhost:${PORT}`));
