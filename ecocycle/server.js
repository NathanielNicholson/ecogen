// ─────────────────────────────────────────────────────────────────────────────
//  EcoGen – server.js
//  npm install  →  node server.js  →  http://localhost:3000
// ─────────────────────────────────────────────────────────────────────────────
const express   = require("express");
const sqlite3   = require("sqlite3").verbose();
const jwt       = require("jsonwebtoken");
const WebSocket = require("ws");
const bp        = require("body-parser");
const bcrypt    = require("bcrypt");
const multer    = require("multer");
const path      = require("path");
const fs        = require("fs");

const app    = express();
const SECRET = process.env.JWT_SECRET || "ecogen_dev_secret";
const PORT   = process.env.PORT || 3000;

app.use(bp.json());
app.use(express.static(path.join(__dirname, "public")));

// ── Uploads ──────────────────────────────────────────────────────────────────
const uploadDir = path.join(__dirname, "public", "uploads");
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_q, _f, cb) => cb(null, uploadDir),
    filename:    (_q,  f,  cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(f.originalname)}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_q, f, cb) => cb(null, /^image\//.test(f.mimetype)),
});

// ── Database ──────────────────────────────────────────────────────────────────
const db = new sqlite3.Database("./ecogen.db", () =>
  console.log("📦 Database ready → ecogen.db")
);

db.serialize(() => {
  db.run("PRAGMA journal_mode = WAL");

  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'citizen',
    points INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS waste_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT 'Waste Report',
    description TEXT,
    plastic_type TEXT NOT NULL,
    quantity REAL NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    lat REAL NOT NULL DEFAULT 17.9712,
    lng REAL NOT NULL DEFAULT -76.7936,
    photo_path TEXT,
    pickup_requested INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    assigned_truck_id INTEGER,
    points_awarded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS recycling_centers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    phone TEXT,
    accepted_types TEXT NOT NULL DEFAULT 'PET,HDPE,PP',
    hours TEXT NOT NULL DEFAULT 'Mon-Fri 8am-5pm',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS trucks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    driver_name TEXT NOT NULL DEFAULT 'Driver',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'idle',
    heading REAL NOT NULL DEFAULT 0,
    capacity_kg REAL NOT NULL DEFAULT 500,
    load_kg REAL NOT NULL DEFAULT 0,
    target_report_id INTEGER,
    target_lat REAL,
    target_lng REAL,
    color TEXT NOT NULL DEFAULT '#22c55e',
    last_updated TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  // ── Seed recycling centers — Jamaica coordinates ──────────────────────────
  db.get("SELECT COUNT(*) AS n FROM recycling_centers", [], (_e, row) => {
    if (row && row.n > 0) return;
    const s = db.prepare(
      "INSERT INTO recycling_centers (name,address,city,phone,accepted_types,hours,lat,lng) VALUES (?,?,?,?,?,?,?,?)"
    );
    [
      // Kingston & St. Andrew
      ["Kingston Eco-Hub",      "45 Washington Blvd",   "Kingston",      "(876) 926-5678", "PET,HDPE,PVC,LDPE,PP,PS", "Mon-Fri 8am-5pm",         17.9712, -76.7936],
      // Portmore
      ["Portmore GreenLoop",    "12 Braeton Pkwy",      "Portmore",      null,             "PET,HDPE,PP,Other",       "Tue,Thu 9am-4pm",         17.9500, -76.8800],
      // Montego Bay
      ["MoBay Recycle Centre",  "8 Harbour St",         "Montego Bay",   "(876) 952-1234", "PET,HDPE,PP,PS",          "Mon-Sat 7am-6pm",         18.4762, -77.8939],
      // Ocho Rios
      ["Ocho Rios Drop-Off",    "3 Main Street",        "Ocho Rios",     "(876) 974-9012", "PET,HDPE",                "Mon-Fri 8am-4pm",         18.4042, -77.1031],
      // Mandeville
      ["Mandeville Station",    "22 Manchester Rd",     "Mandeville",    null,             "PET,PP,LDPE",             "Wed,Fri 10am-2pm",        18.0417, -77.5071],
    ].forEach(c => s.run(c));
    s.finalize();
    console.log("🏭 5 recycling centers seeded (Jamaica)");
  });

  // ── Seed trucks — Jamaica coordinates ────────────────────────────────────
  db.get("SELECT COUNT(*) AS n FROM trucks", [], (_e, row) => {
    if (row && row.n > 0) return;
    const s = db.prepare(
      "INSERT INTO trucks (name,driver_name,lat,lng,status,heading,color,capacity_kg,load_kg) VALUES (?,?,?,?,?,?,?,?,?)"
    );
    [
      // Start trucks near Kingston
      ["ECO-01", "Marcus J.",  17.9800, -76.8000, "idle",       0,   "#22c55e", 500,   0],
      ["ECO-02", "Sarah K.",   17.9600, -76.7700, "idle",       0,   "#0ea5e9", 500,   0],
      ["ECO-03", "Devon R.",   17.9900, -76.7500, "idle",       0,   "#f97316", 500,   0],
      // Near Portmore
      ["ECO-04", "Priya M.",   17.9450, -76.8700, "idle",       0,   "#8b5cf6", 500,   0],
      // Near MoBay
      ["ECO-05", "Liam T.",    18.4700, -77.9000, "idle",       0,   "#ec4899", 500,   0],
    ].forEach(t => s.run(t));
    s.finalize();
    console.log("🚛 5 trucks seeded (Jamaica)");
  });
});

// ── DB helpers ────────────────────────────────────────────────────────────────
const dbRun = (q, p=[]) => new Promise((ok,no) => db.run(q,p,function(e){e?no(e):ok(this);}));
const dbGet = (q, p=[]) => new Promise((ok,no) => db.get(q,p,(e,r)=>e?no(e):ok(r)));
const dbAll = (q, p=[]) => new Promise((ok,no) => db.all(q,p,(e,r)=>e?no(e):ok(r)));

const STATUSES = ["pending","scheduled","collected","processing","recycled","energy","solar"];
const PLASTICS = ["PET","HDPE","PVC","LDPE","PP","PS","Other"];

// ── broadcast — defined here so all routes can use it ─────────────────────────
// wss is defined later but broadcast is only CALLED at runtime (not init time),
// so this is safe. We store it as a forward-reference safe closure.
let wss; // assigned after server starts
function broadcast(data){
  if(!wss) return;
  const msg=JSON.stringify(data);
  wss.clients.forEach(ws=>{if(ws.readyState===WebSocket.OPEN)ws.send(msg);});
}

function auth(req,res,next){
  const h=req.headers.authorization||"";
  const t=h.startsWith("Bearer ")?h.slice(7):h;
  if(!t) return res.status(403).json({error:"No token"});
  try{req.user=jwt.verify(t,SECRET);next();}
  catch{res.status(403).json({error:"Invalid token"});}
}
function adminOnly(req,res,next){
  if(req.user?.role!=="admin") return res.status(403).json({error:"Admin only"});
  next();
}

// ═══════════════════════════════════════════════════════════════════════════════
// AUTH
// ═══════════════════════════════════════════════════════════════════════════════
app.post("/register", async(req,res)=>{
  const {email,password,name=""} = req.body;
  if(!email||!password) return res.status(400).json({error:"Email and password required"});
  if(password.length<6) return res.status(400).json({error:"Password min 6 characters"});
  try{
    if(await dbGet("SELECT id FROM users WHERE email=?",[email]))
      return res.status(409).json({error:"Email already registered"});
    const hash=await bcrypt.hash(password,10);
    const r=await dbRun("INSERT INTO users(email,password,name) VALUES(?,?,?)",[email,hash,name.trim()]);
    const token=jwt.sign({id:r.lastID,email,role:"citizen"},SECRET,{expiresIn:"7d"});
    res.json({token,user:{id:r.lastID,email,name:name.trim(),role:"citizen",points:0}});
  }catch(e){res.status(500).json({error:e.message});}
});

app.post("/login", async(req,res)=>{
  const {email,password}=req.body;
  if(!email||!password) return res.status(400).json({error:"Email and password required"});
  try{
    const user=await dbGet("SELECT * FROM users WHERE email=?",[email]);
    if(!user||!(await bcrypt.compare(password,user.password)))
      return res.status(401).json({error:"Invalid credentials"});
    const token=jwt.sign({id:user.id,email:user.email,role:user.role},SECRET,{expiresIn:"7d"});
    res.json({token,user:{id:user.id,email:user.email,name:user.name,role:user.role,points:user.points}});
  }catch(e){res.status(500).json({error:e.message});}
});

app.get("/me",auth,async(req,res)=>{
  try{
    const u=await dbGet("SELECT id,email,name,role,points,created_at FROM users WHERE id=?",[req.user.id]);
    u?res.json(u):res.status(404).json({error:"Not found"});
  }catch(e){res.status(500).json({error:e.message});}
});

app.patch("/me",auth,async(req,res)=>{
  const {name}=req.body;
  if(!name?.trim()) return res.status(400).json({error:"Name required"});
  try{
    await dbRun("UPDATE users SET name=? WHERE id=?",[name.trim(),req.user.id]);
    res.json(await dbGet("SELECT id,email,name,role,points,created_at FROM users WHERE id=?",[req.user.id]));
  }catch(e){res.status(500).json({error:e.message});}
});

app.patch("/me/password",auth,async(req,res)=>{
  const {current_password,new_password}=req.body;
  if(!current_password||!new_password) return res.status(400).json({error:"Both passwords required"});
  if(new_password.length<6) return res.status(400).json({error:"Min 6 characters"});
  try{
    const user=await dbGet("SELECT * FROM users WHERE id=?",[req.user.id]);
    if(!(await bcrypt.compare(current_password,user.password)))
      return res.status(401).json({error:"Current password wrong"});
    await dbRun("UPDATE users SET password=? WHERE id=?",[await bcrypt.hash(new_password,10),req.user.id]);
    res.json({message:"Password updated"});
  }catch(e){res.status(500).json({error:e.message});}
});

// ═══════════════════════════════════════════════════════════════════════════════
// WASTE REPORTS
// ═══════════════════════════════════════════════════════════════════════════════
app.post("/report",auth,upload.single("photo"),async(req,res)=>{
  const {
    title="Waste Report", description="", plastic_type, quantity,
    address="", lat=17.9712, lng=-76.7936, pickup_requested="false"
  } = req.body;

  if(!plastic_type||!PLASTICS.includes(plastic_type))
    return res.status(400).json({error:`plastic_type must be: ${PLASTICS.join(", ")}`});
  const kg=parseFloat(quantity);
  if(!quantity||isNaN(kg)||kg<=0) return res.status(400).json({error:"quantity must be positive"});

  try{
    const pts=Math.round(kg*10);
    const photo=req.file?`/uploads/${req.file.filename}`:null;
    const r=await dbRun(
      "INSERT INTO waste_reports(user_id,title,description,plastic_type,quantity,address,lat,lng,photo_path,pickup_requested,status,points_awarded) VALUES(?,?,?,?,?,?,?,?,?,?,'pending',?)",
      [req.user.id,title.trim(),description.trim(),plastic_type,kg,address.trim(),
       parseFloat(lat),parseFloat(lng),photo,(pickup_requested==="true")?1:0,pts]
    );
    await dbRun("UPDATE users SET points=points+? WHERE id=?",[pts,req.user.id]);
    const report=await dbGet("SELECT * FROM waste_reports WHERE id=?",[r.lastID]);
    broadcast({type:"NEW_REPORT",report});
    res.json({message:"Report submitted",report,points_awarded:pts});
  }catch(e){res.status(500).json({error:e.message});}
});

app.get("/reports",auth,async(req,res)=>{
  try{
    const {status}=req.query;
    let q="SELECT * FROM waste_reports WHERE user_id=?",p=[req.user.id];
    if(status&&STATUSES.includes(status)){q+=" AND status=?";p.push(status);}
    res.json(await dbAll(q+" ORDER BY created_at DESC",p));
  }catch(e){res.status(500).json({error:e.message});}
});

app.get("/reports/:id",auth,async(req,res)=>{
  try{
    const r=await dbGet(
      "SELECT wr.*,u.name AS user_name FROM waste_reports wr LEFT JOIN users u ON u.id=wr.user_id WHERE wr.id=? AND (wr.user_id=? OR ?='admin')",
      [req.params.id,req.user.id,req.user.role]
    );
    r?res.json(r):res.status(404).json({error:"Not found"});
  }catch(e){res.status(500).json({error:e.message});}
});

// ═══════════════════════════════════════════════════════════════════════════════
// RECYCLING CENTERS
// ═══════════════════════════════════════════════════════════════════════════════
app.get("/centers",async(req,res)=>{
  try{
    const {city}=req.query;
    let q="SELECT * FROM recycling_centers WHERE is_active=1",p=[];
    if(city){q+=" AND city LIKE ?";p.push(`%${city}%`);}
    const rows=await dbAll(q+" ORDER BY city,name",p);
    res.json(rows.map(r=>({...r,accepted_types:r.accepted_types.split(",")})));
  }catch(e){res.status(500).json({error:e.message});}
});

// ═══════════════════════════════════════════════════════════════════════════════
// TRUCKS
// ═══════════════════════════════════════════════════════════════════════════════
app.get("/trucks",async(req,res)=>{
  try{res.json(await dbAll("SELECT * FROM trucks ORDER BY name"));}
  catch(e){res.status(500).json({error:e.message});}
});

app.patch("/trucks/:id",auth,async(req,res)=>{
  try{
    const {lat,lng,status,heading,load_kg}=req.body;
    const t=await dbGet("SELECT * FROM trucks WHERE id=?",[req.params.id]);
    if(!t) return res.status(404).json({error:"Truck not found"});
    const newLat    =lat    !==undefined?parseFloat(lat)   :t.lat;
    const newLng    =lng    !==undefined?parseFloat(lng)   :t.lng;
    const newStatus =status &&["idle","en_route","collecting","returning"].includes(status)?status:t.status;
    const newHeading=heading!==undefined?parseFloat(heading):t.heading;
    const newLoad   =load_kg!==undefined?parseFloat(load_kg):t.load_kg;
    await dbRun(
      "UPDATE trucks SET lat=?,lng=?,status=?,heading=?,load_kg=?,last_updated=datetime('now') WHERE id=?",
      [newLat,newLng,newStatus,newHeading,newLoad,req.params.id]
    );
    const updated=await dbGet("SELECT * FROM trucks WHERE id=?",[req.params.id]);
    broadcast({type:"TRUCK_UPDATE",truck:updated});
    res.json(updated);
  }catch(e){res.status(500).json({error:e.message});}
});

// ═══════════════════════════════════════════════════════════════════════════════
// ADMIN
// ═══════════════════════════════════════════════════════════════════════════════
app.get("/admin/reports",auth,adminOnly,async(req,res)=>{
  try{
    const {status}=req.query;
    let q="SELECT wr.*,u.name AS user_name,u.email AS user_email,t.name AS truck_name FROM waste_reports wr LEFT JOIN users u ON u.id=wr.user_id LEFT JOIN trucks t ON t.id=wr.assigned_truck_id";
    const p=[];
    if(status&&STATUSES.includes(status)){q+=" WHERE wr.status=?";p.push(status);}
    res.json(await dbAll(q+" ORDER BY wr.created_at DESC",p));
  }catch(e){res.status(500).json({error:e.message});}
});

app.patch("/admin/reports/:id/status",auth,adminOnly,async(req,res)=>{
  const {status}=req.body;
  if(!STATUSES.includes(status)) return res.status(400).json({error:`status must be: ${STATUSES.join(", ")}`});
  try{
    await dbRun("UPDATE waste_reports SET status=?,updated_at=datetime('now') WHERE id=?",[status,req.params.id]);
    const report=await dbGet("SELECT * FROM waste_reports WHERE id=?",[req.params.id]);
    if(!report) return res.status(404).json({error:"Report not found"});
    broadcast({type:"STATUS_UPDATE",report});
    res.json({message:"Status updated",report});
  }catch(e){res.status(500).json({error:e.message});}
});

app.get("/admin/stats",auth,adminOnly,async(req,res)=>{
  try{
    const [totals,byStatus,users,pickups,trucks]=await Promise.all([
      dbGet("SELECT COUNT(*) AS total_reports,COALESCE(SUM(quantity),0) AS total_kg,COALESCE(SUM(points_awarded),0) AS total_points FROM waste_reports"),
      dbAll("SELECT status,COUNT(*) AS count,COALESCE(SUM(quantity),0) AS total_kg FROM waste_reports GROUP BY status"),
      dbGet("SELECT COUNT(*) AS count FROM users"),
      dbGet("SELECT COUNT(*) AS count FROM waste_reports WHERE pickup_requested=1 AND status='pending'"),
      dbAll("SELECT * FROM trucks ORDER BY name"),
    ]);
    res.json({
      total_reports:totals.total_reports, total_kg:+totals.total_kg.toFixed(2),
      total_points:totals.total_points,   total_users:users.count,
      pickup_pending:pickups.count, trucks,
      by_status:Object.fromEntries(byStatus.map(r=>[r.status,{count:r.count,kg:+r.total_kg.toFixed(2)}])),
    });
  }catch(e){res.status(500).json({error:e.message});}
});

app.get("/admin/users",auth,adminOnly,async(req,res)=>{
  try{res.json(await dbAll("SELECT id,email,name,role,points,created_at FROM users ORDER BY points DESC"));}
  catch(e){res.status(500).json({error:e.message});}
});

app.patch("/admin/users/:id/role",auth,adminOnly,async(req,res)=>{
  const {role}=req.body;
  if(!["citizen","admin"].includes(role)) return res.status(400).json({error:"Invalid role"});
  try{
    await dbRun("UPDATE users SET role=? WHERE id=?",[role,req.params.id]);
    res.json({message:`Role updated to ${role}`});
  }catch(e){res.status(500).json({error:e.message});}
});

app.post("/setup-admin",async(req,res)=>{
  if(req.body.secret!=="SETUP_ECOCYCLE_2024") return res.status(403).json({error:"Wrong secret"});
  try{
    const r=await dbRun("UPDATE users SET role='admin' WHERE email=?",[req.body.email]);
    if(r.changes===0) return res.status(404).json({error:"User not found – sign up first"});
    res.json({message:`${req.body.email} is now admin. Sign in again.`});
  }catch(e){res.status(500).json({error:e.message});}
});

// ═══════════════════════════════════════════════════════════════════════════════
// REDEMPTION PARTNERS  (supermarkets + stores in Jamaica)
// ═══════════════════════════════════════════════════════════════════════════════

const PARTNERS = [
  // ── Supermarkets ───────────────────────────────────────────────────────────
  {
    id:1, category:"supermarket", name:"MegaMart",
    tagline:"Jamaica's largest supermarket chain",
    address:"67 Constant Spring Rd, Kingston",
    city:"Kingston", phone:"(876) 906-0070",
    logo:"https://placehold.co/80x80/16a34a/white?text=MM",
    color:"#16a34a",
    perks:[
      {points:200, reward:"$500 off grocery bill"},
      {points:500, reward:"$1,500 off any purchase"},
      {points:1000,reward:"Free premium item (up to $3,000)"},
    ],
    locations:["Constant Spring Rd, Kingston","Portmore Mall","Liguanea"],
    hours:"Mon-Sat 8am-9pm, Sun 9am-7pm",
  },
  {
    id:2, category:"supermarket", name:"Hi-Lo Food Stores",
    tagline:"Quality groceries at great prices",
    address:"New Kingston Shopping Centre",
    city:"Kingston", phone:"(876) 929-5399",
    logo:"https://placehold.co/80x80/0284c7/white?text=HiLo",
    color:"#0284c7",
    perks:[
      {points:150, reward:"$300 off next shop"},
      {points:400, reward:"$1,000 grocery voucher"},
      {points:800, reward:"$2,500 voucher + free bag"},
    ],
    locations:["New Kingston","Cross Roads","Liguanea","Portmore"],
    hours:"Mon-Sat 8am-8pm, Sun 9am-6pm",
  },
  {
    id:3, category:"supermarket", name:"PriceSmart Jamaica",
    tagline:"Members always save more",
    address:"67 Constant Spring Rd, Kingston",
    city:"Kingston", phone:"(876) 969-3229",
    logo:"https://placehold.co/80x80/dc2626/white?text=PS",
    color:"#dc2626",
    perks:[
      {points:300, reward:"One-day guest pass"},
      {points:600, reward:"$2,000 member credit"},
      {points:1500,reward:"Annual membership (1 month free)"},
    ],
    locations:["Constant Spring Rd, Kingston"],
    hours:"Mon-Fri 9am-8pm, Sat 8am-8pm, Sun 10am-7pm",
  },
  {
    id:4, category:"supermarket", name:"Progressive Grocers",
    tagline:"Fresh food, fresh savings",
    address:"15 King Street, Montego Bay",
    city:"Montego Bay", phone:"(876) 952-2313",
    logo:"https://placehold.co/80x80/15803d/white?text=PG",
    color:"#15803d",
    perks:[
      {points:100, reward:"$200 off groceries"},
      {points:350, reward:"$800 voucher"},
      {points:700, reward:"Free premium hamper"},
    ],
    locations:["Montego Bay","Mandeville","May Pen"],
    hours:"Mon-Sat 7:30am-8pm, Sun 8am-5pm",
  },
  {
    id:5, category:"supermarket", name:"Loshusan Supermarket",
    tagline:"Kingston's neighbourhood favourite",
    address:"Mall Plaza, Liguanea, Kingston",
    city:"Kingston", phone:"(876) 977-2791",
    logo:"https://placehold.co/80x80/7c3aed/white?text=LS",
    color:"#7c3aed",
    perks:[
      {points:150, reward:"$400 off purchase"},
      {points:400, reward:"$1,200 voucher"},
      {points:900, reward:"$3,000 voucher + free delivery"},
    ],
    locations:["Liguanea","Half Way Tree"],
    hours:"Mon-Sat 8am-8pm, Sun 9am-5pm",
  },
  // ── Pharmacies ─────────────────────────────────────────────────────────────
  {
    id:6, category:"pharmacy", name:"Fontana Pharmacy",
    tagline:"Health & wellness partner",
    address:"New Kingston Shopping Centre",
    city:"Kingston", phone:"(876) 960-0599",
    logo:"https://placehold.co/80x80/0891b2/white?text=FP",
    color:"#0891b2",
    perks:[
      {points:200, reward:"10% off any purchase"},
      {points:500, reward:"Free wellness kit ($2,000 value)"},
      {points:1000,reward:"Free health screening + $3,000 credit"},
    ],
    locations:["New Kingston","Half Way Tree","Portmore","Manor Park"],
    hours:"Mon-Sat 8am-8pm, Sun 10am-5pm",
  },
  // ── Hardware / Home ────────────────────────────────────────────────────────
  {
    id:7, category:"hardware", name:"Hardware & Lumber",
    tagline:"Build green, build better",
    address:"69 Maxfield Ave, Kingston",
    city:"Kingston", phone:"(876) 923-5661",
    logo:"https://placehold.co/80x80/b45309/white?text=H&L",
    color:"#b45309",
    perks:[
      {points:300, reward:"$500 off any item"},
      {points:700, reward:"$1,500 off building supplies"},
      {points:2000,reward:"Free solar panel consultation + $5,000 credit"},
    ],
    locations:["Kingston","Montego Bay","Spanish Town","May Pen"],
    hours:"Mon-Fri 7am-5pm, Sat 7am-3pm",
  },
  // ── Food & Dining ──────────────────────────────────────────────────────────
  {
    id:8, category:"dining", name:"Island Grill",
    tagline:"Jamaica's homestyle fast food",
    address:"Multiple locations island-wide",
    city:"Island-wide", phone:"(876) 929-4745",
    logo:"https://placehold.co/80x80/ea580c/white?text=IG",
    color:"#ea580c",
    perks:[
      {points:100, reward:"Free soft drink with meal"},
      {points:250, reward:"Free combo meal"},
      {points:600, reward:"$2,000 dining credit"},
    ],
    locations:["New Kingston","Half Way Tree","Portmore","Montego Bay","Ocho Rios"],
    hours:"Mon-Sun 7am-11pm",
  },
  // ── Fuel / Transport ───────────────────────────────────────────────────────
  {
    id:9, category:"fuel", name:"NuEnergy / Petrojam",
    tagline:"Fuel up, give back",
    address:"Petrojam stations island-wide",
    city:"Island-wide", phone:"(876) 923-8630",
    logo:"https://placehold.co/80x80/ca8a04/white?text=NE",
    color:"#ca8a04",
    perks:[
      {points:200, reward:"5L free fuel"},
      {points:500, reward:"$1,500 fuel credit"},
      {points:1000,reward:"Full tank (up to $5,000)"},
    ],
    locations:["All Petrojam stations island-wide"],
    hours:"24/7",
  },
  // ── Solar / Energy ─────────────────────────────────────────────────────────
  {
    id:10, category:"solar", name:"GraceKennedy Solar",
    tagline:"Power your home sustainably",
    address:"73 Harbour St, Kingston",
    city:"Kingston", phone:"(876) 922-3440",
    logo:"https://placehold.co/80x80/16a34a/white?text=GK☀",
    color:"#f97316",
    perks:[
      {points:1000, reward:"Free solar site assessment"},
      {points:3000, reward:"$15,000 off solar installation"},
      {points:5000, reward:"Free 200W solar panel"},
    ],
    locations:["Kingston HQ","Montego Bay branch"],
    hours:"Mon-Fri 8am-5pm",
  },
];

app.get("/partners", (_req, res) => res.json(PARTNERS));
app.get("/partners/:id", (req, res) => {
  const p = PARTNERS.find(x => x.id === parseInt(req.params.id));
  p ? res.json(p) : res.status(404).json({error:"Partner not found"});
});

// Redeem points at a partner
app.post("/partners/:id/redeem", auth, async(req,res)=>{
  const partner = PARTNERS.find(x => x.id === parseInt(req.params.id));
  if(!partner) return res.status(404).json({error:"Partner not found"});
  const {perk_index} = req.body;
  const perk = partner.perks[perk_index];
  if(!perk) return res.status(400).json({error:"Invalid perk"});
  try{
    const user = await dbGet("SELECT points FROM users WHERE id=?",[req.user.id]);
    if(user.points < perk.points)
      return res.status(400).json({error:`Not enough points. Need ${perk.points}, have ${user.points}.`});
    await dbRun("UPDATE users SET points=points-? WHERE id=?",[perk.points,req.user.id]);
    const updated = await dbGet("SELECT points FROM users WHERE id=?",[req.user.id]);
    res.json({
      message:`Redeemed: ${perk.reward} at ${partner.name}`,
      points_spent: perk.points,
      points_remaining: updated.points,
      voucher_code: `ECO-${Date.now().toString(36).toUpperCase()}-${req.user.id}`,
    });
  }catch(e){res.status(500).json({error:e.message});}
});

// ═══════════════════════════════════════════════════════════════════════════════
// HTTP + WEBSOCKET
// ═══════════════════════════════════════════════════════════════════════════════
const server=app.listen(PORT,()=>{
  console.log(`\n🌿 EcoGen  →  http://localhost:${PORT}`);
  console.log(`   Sign up   →  http://localhost:${PORT}/signup.html`);
  console.log(`   Live map  →  http://localhost:${PORT}/map.html\n`);
});

wss = new WebSocket.Server({server});
wss.on("connection",(ws)=>{
  ws.isAlive=true;
  ws.on("pong",()=>{ws.isAlive=true;});
  ws.on("message",(msg)=>{
    try{const d=JSON.parse(msg.toString());if(d.type==="PING")ws.send(JSON.stringify({type:"PONG"}));}
    catch{}
  });
  ws.on("error",()=>{});
});

setInterval(()=>{
  wss.clients.forEach(ws=>{
    if(!ws.isAlive) return ws.terminate();
    ws.isAlive=false; ws.ping();
  });
},30000);

function broadcast(data){
  const msg=JSON.stringify(data);
  wss.clients.forEach(ws=>{if(ws.readyState===WebSocket.OPEN)ws.send(msg);});
}

// ═══════════════════════════════════════════════════════════════════════════════
//  SMART TRUCK SIMULATION ENGINE
//
//  Each truck follows this real mission loop:
//    1. IDLE      → look for a pending pickup report → go en_route to it
//    2. EN_ROUTE  → drive toward the report's GPS location
//    3. COLLECTING→ arrived at report, pick up waste, mark report as "collected"
//    4. RETURNING → drive to nearest recycling center
//    5. At center → unload, mark report "processing" then "recycled", go IDLE
//
//  All coordinates are in Jamaica. Updates broadcast every 2 seconds.
// ═══════════════════════════════════════════════════════════════════════════════

// Jamaica recycling center coordinates (mirrors DB seed)
const DEPOT_COORDS = [
  {id:1, lat:17.9712, lng:-76.7936},  // Kingston
  {id:2, lat:17.9500, lng:-76.8800},  // Portmore
  {id:3, lat:18.4762, lng:-77.8939},  // Montego Bay
  {id:4, lat:18.4042, lng:-77.1031},  // Ocho Rios
  {id:5, lat:18.0417, lng:-77.5071},  // Mandeville
];

// Distance between two lat/lng points (degrees, approximate)
function dist(lat1,lng1,lat2,lng2){
  return Math.sqrt((lat2-lat1)**2+(lng2-lng1)**2);
}

// Bearing from point A to point B in degrees
function bearing(lat1,lng1,lat2,lng2){
  return ((Math.atan2(lng2-lng1,lat2-lat1)*180/Math.PI)+360)%360;
}

// Find nearest depot to a position
function nearestDepot(lat,lng){
  return DEPOT_COORDS.reduce((best,d)=>
    dist(lat,lng,d.lat,d.lng)<dist(lat,lng,best.lat,best.lng)?d:best
  );
}

// Scatter idle trucks around Jamaica if they stack at one spot
const JAMAICA_SCATTER = [
  {lat:17.9800,lng:-76.8000},{lat:17.9600,lng:-76.7700},
  {lat:17.9900,lng:-76.7500},{lat:17.9450,lng:-76.8700},
  {lat:18.4700,lng:-77.9000},
];

async function simulateTrucks(){
  try{
    const trucks = await dbAll("SELECT * FROM trucks");

    for(const t of trucks){
      let {lat,lng,status,heading,load_kg,target_report_id,target_lat,target_lng} = t;
      const STEP = 0.004; // degrees per tick (~440m at Jamaica latitude)

      // ── IDLE: find an unassigned pending pickup report ──────────────────
      if(status === "idle"){
        const report = await dbGet(
          "SELECT * FROM waste_reports WHERE status='pending' AND pickup_requested=1 AND assigned_truck_id IS NULL ORDER BY created_at ASC LIMIT 1"
        );

        if(report){
          // Assign truck to this report
          await dbRun(
            "UPDATE waste_reports SET assigned_truck_id=?,status='scheduled',updated_at=datetime('now') WHERE id=?",
            [t.id, report.id]
          );
          const updatedReport = await dbGet("SELECT * FROM waste_reports WHERE id=?",[report.id]);
          broadcast({type:"STATUS_UPDATE", report:updatedReport});

          target_report_id = report.id;
          target_lat       = report.lat;
          target_lng       = report.lng;
          status           = "en_route";

          await dbRun(
            "UPDATE trucks SET status=?,target_report_id=?,target_lat=?,target_lng=?,last_updated=datetime('now') WHERE id=?",
            [status, target_report_id, target_lat, target_lng, t.id]
          );
          console.log(`🚛 ${t.name} → en_route to report #${report.id} at (${target_lat.toFixed(4)},${target_lng.toFixed(4)})`);
        } else {
          // No pending reports — patrol slowly near home position
          const home  = JAMAICA_SCATTER[(t.id-1) % JAMAICA_SCATTER.length];
          const dlat  = home.lat - lat;
          const dlng  = home.lng - lng;
          const d     = dist(lat,lng,home.lat,home.lng);
          if(d > 0.01){
            lat += (dlat/d)*STEP*0.3;
            lng += (dlng/d)*STEP*0.3;
            heading = bearing(t.lat,t.lng,lat,lng);
          }
          await dbRun(
            "UPDATE trucks SET lat=?,lng=?,heading=?,last_updated=datetime('now') WHERE id=?",
            [lat,lng,heading,t.id]
          );
        }

        const truckOut = await dbGet("SELECT * FROM trucks WHERE id=?",[t.id]);
        broadcast({type:"TRUCK_UPDATE", truck:truckOut});
        continue;
      }

      // ── EN_ROUTE: drive toward the report's GPS location ────────────────
      if(status === "en_route" && target_lat && target_lng){
        const dlat = target_lat - lat;
        const dlng = target_lng - lng;
        const d    = dist(lat,lng,target_lat,target_lng);

        if(d < 0.006){
          // Arrived at pickup location
          status  = "collecting";
          lat     = target_lat;
          lng     = target_lng;

          // Mark report as "collected"
          if(target_report_id){
            await dbRun(
              "UPDATE waste_reports SET status='collected',updated_at=datetime('now') WHERE id=?",
              [target_report_id]
            );
            const rep = await dbGet("SELECT * FROM waste_reports WHERE id=?",[target_report_id]);
            broadcast({type:"STATUS_UPDATE", report:rep});

            // Add weight to truck
            if(rep) load_kg = Math.min(load_kg + rep.quantity, t.capacity_kg);
          }

          await dbRun(
            "UPDATE trucks SET lat=?,lng=?,status=?,load_kg=?,heading=?,last_updated=datetime('now') WHERE id=?",
            [lat,lng,status,load_kg,heading,t.id]
          );
          console.log(`✅ ${t.name} → collecting at report #${target_report_id}`);
        } else {
          // Move toward pickup
          lat    += (dlat/d)*STEP;
          lng    += (dlng/d)*STEP;
          heading = bearing(t.lat,t.lng,lat,lng);

          await dbRun(
            "UPDATE trucks SET lat=?,lng=?,heading=?,last_updated=datetime('now') WHERE id=?",
            [lat,lng,heading,t.id]
          );
        }

        const truckOut = await dbGet("SELECT * FROM trucks WHERE id=?",[t.id]);
        broadcast({type:"TRUCK_UPDATE", truck:truckOut});
        continue;
      }

      // ── COLLECTING: brief pause then head to nearest depot ──────────────
      if(status === "collecting"){
        // Mark report as "processing"
        if(target_report_id){
          await dbRun(
            "UPDATE waste_reports SET status='processing',updated_at=datetime('now') WHERE id=?",
            [target_report_id]
          );
          const rep = await dbGet("SELECT * FROM waste_reports WHERE id=?",[target_report_id]);
          broadcast({type:"STATUS_UPDATE", report:rep});
        }

        // Head to nearest recycling center
        const depot    = nearestDepot(lat,lng);
        status         = "returning";
        target_lat     = depot.lat;
        target_lng     = depot.lng;

        await dbRun(
          "UPDATE trucks SET status=?,target_lat=?,target_lng=?,last_updated=datetime('now') WHERE id=?",
          [status, target_lat, target_lng, t.id]
        );
        console.log(`🏭 ${t.name} → returning to depot at (${target_lat.toFixed(4)},${target_lng.toFixed(4)})`);

        const truckOut = await dbGet("SELECT * FROM trucks WHERE id=?",[t.id]);
        broadcast({type:"TRUCK_UPDATE", truck:truckOut});
        continue;
      }

      // ── RETURNING: drive to recycling center ────────────────────────────
      if(status === "returning" && target_lat && target_lng){
        const dlat = target_lat - lat;
        const dlng = target_lng - lng;
        const d    = dist(lat,lng,target_lat,target_lng);

        if(d < 0.006){
          // Arrived at recycling center — unload
          lat = target_lat;
          lng = target_lng;

          // Mark report outcome: recycled / energy / solar (cycle through for variety)
          if(target_report_id){
            const outcomes = ["recycled","recycled","energy","solar","recycled"];
            const outcome  = outcomes[target_report_id % outcomes.length];
            await dbRun(
              "UPDATE waste_reports SET status=?,updated_at=datetime('now') WHERE id=?",
              [outcome, target_report_id]
            );
            const rep = await dbGet("SELECT * FROM waste_reports WHERE id=?",[target_report_id]);
            broadcast({type:"STATUS_UPDATE", report:rep});
            console.log(`♻️  Report #${target_report_id} → ${outcome}`);
          }

          // Reset truck
          status           = "idle";
          load_kg          = 0;
          target_report_id = null;
          target_lat       = null;
          target_lng       = null;
          heading          = 0;

          await dbRun(
            "UPDATE trucks SET lat=?,lng=?,status=?,load_kg=?,heading=?,target_report_id=NULL,target_lat=NULL,target_lng=NULL,last_updated=datetime('now') WHERE id=?",
            [lat,lng,status,load_kg,heading,t.id]
          );
          console.log(`💤 ${t.name} → idle at depot`);
        } else {
          // Move toward depot
          lat    += (dlat/d)*STEP;
          lng    += (dlng/d)*STEP;
          heading = bearing(t.lat,t.lng,lat,lng);

          await dbRun(
            "UPDATE trucks SET lat=?,lng=?,heading=?,last_updated=datetime('now') WHERE id=?",
            [lat,lng,heading,t.id]
          );
        }

        const truckOut = await dbGet("SELECT * FROM trucks WHERE id=?",[t.id]);
        broadcast({type:"TRUCK_UPDATE", truck:truckOut});
        continue;
      }
    }
  }catch(e){
    // Silent — keep simulation running
  }
}

// Run every 2 seconds
setInterval(simulateTrucks, 2000);
console.log("🚛 Smart truck simulation engine started (2s updates)");
