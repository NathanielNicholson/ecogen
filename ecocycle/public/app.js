/* ── Auth ── */
const Auth={
  token:()=>localStorage.getItem("ec_token"),
  user:()=>{try{return JSON.parse(localStorage.getItem("ec_user"));}catch{return null;}},
  save:(t,u)=>{localStorage.setItem("ec_token",t);localStorage.setItem("ec_user",JSON.stringify(u));},
  clear:()=>{localStorage.removeItem("ec_token");localStorage.removeItem("ec_user");},
  isAdmin:()=>Auth.user()?.role==="admin",
  check:()=>{if(!Auth.token()){location.href="/login.html";return false;}return true;},
  checkAdmin:()=>{
    if(!Auth.token()){location.href="/login.html";return false;}
    if(Auth.user()?.role!=="admin"){location.href="/dashboard.html";return false;}
    return true;
  },
};

/* ── API ── */
const API={
  async call(method,url,body,isForm){
    const h={};const t=Auth.token();
    if(t)h["Authorization"]=`Bearer ${t}`;
    if(!isForm&&body)h["Content-Type"]="application/json";
    const r=await fetch(url,{method,headers:h,body:isForm?body:(body?JSON.stringify(body):undefined)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(d.error||`Error ${r.status}`);
    return d;
  },
  get:(u)=>API.call("GET",u),
  post:(u,b)=>API.call("POST",u,b),
  patch:(u,b)=>API.call("PATCH",u,b),
  upload:(u,f)=>API.call("POST",u,f,true),
};

/* ── Toast ── */
const Toast={
  init(){if(!document.getElementById("toasts")){const d=document.createElement("div");d.id="toasts";document.body.appendChild(d);}},
  show(msg,type="ok",ms=4000){
    this.init();
    const icons={ok:"✅",err:"❌",inf:"ℹ️"};
    const t=document.createElement("div");t.className=`toast toast-${type}`;
    t.innerHTML=`<span>${icons[type]||"•"}</span><span style="flex:1;line-height:1.4;">${msg}</span><button class="toast-x" onclick="this.closest('.toast').remove()">×</button>`;
    document.getElementById("toasts").prepend(t);
    setTimeout(()=>t?.remove(),ms);
  },
  ok:(m,ms)=>Toast.show(m,"ok",ms),
  err:(m,ms)=>Toast.show(m,"err",ms),
  inf:(m,ms)=>Toast.show(m,"inf",ms),
};

/* ── Status helpers ── */
const STATUS={
  list:["pending","scheduled","collected","processing","recycled","energy","solar"],
  label:{pending:"⏳ Pending",scheduled:"📅 Scheduled",collected:"✅ Collected",
         processing:"⚙️ Processing",recycled:"♻️ Recycled",energy:"⚡ Energy",solar:"☀️ Solar"},
  badge(s){return `<span class="badge b-${s}">${this.label[s]||s}</span>`;},
  stepper(cur){
    const steps=["pending","scheduled","collected","processing","recycled"];
    const icons=["⏳","📅","✅","⚙️","♻️"];
    const idx=["energy","solar"].includes(cur)?4:steps.indexOf(cur);
    return `<div class="stepper">${steps.map((s,i)=>{
      const cls=i<idx?"done":i===idx?"active":"";
      return `<div class="step">
        <div class="step-dot ${cls}">${i<idx?"✓":icons[i]}</div>
        <div class="step-lbl">${s}</div>
      </div>${i<steps.length-1?`<div class="step-line${i<idx?" done":""}"></div>`:""}`;
    }).join("")}</div>`;
  },
};

/* ── Tier system ── */
const TIERS=[
  {name:"Seedling 🌱",min:0,   grad:"linear-gradient(135deg,#16a34a,#15803d)",emoji:"🌱"},
  {name:"Sprout 🌿",  min:100, grad:"linear-gradient(135deg,#0891b2,#0e7490)",emoji:"🌿"},
  {name:"Grove 🌳",   min:500, grad:"linear-gradient(135deg,#6366f1,#4f46e5)",emoji:"🌳"},
  {name:"Forest 🌲",  min:1500,grad:"linear-gradient(135deg,#7c3aed,#6d28d9)",emoji:"🌲"},
  {name:"Guardian 🌍",min:5000,grad:"linear-gradient(135deg,#be185d,#9d174d)",emoji:"🌍"},
];
const getTier    =(pts)=>[...TIERS].reverse().find(t=>pts>=t.min)||TIERS[0];
const getNextTier=(pts)=>TIERS.find(t=>t.min>pts)||null;

/* ── Partner category config ── */
const CAT_CONFIG={
  supermarket:{icon:"🛒",label:"Supermarket",color:"#16a34a",bg:"#f0fdf4"},
  pharmacy:   {icon:"💊",label:"Pharmacy",   color:"#0891b2",bg:"#f0f9ff"},
  hardware:   {icon:"🔧",label:"Hardware",   color:"#b45309",bg:"#fffbeb"},
  dining:     {icon:"🍽️",label:"Dining",     color:"#ea580c",bg:"#fff7ed"},
  fuel:       {icon:"⛽",label:"Fuel",       color:"#ca8a04",bg:"#fefce8"},
  solar:      {icon:"☀️",label:"Solar/Energy",color:"#f97316",bg:"#fff7ed"},
};

/* ── Plastic labels ── */
const PLASTICS={
  PET:"PET #1 – Bottles",HDPE:"HDPE #2 – Jugs",PVC:"PVC #3 – Pipes",
  LDPE:"LDPE #4 – Bags",PP:"PP #5 – Caps",PS:"PS #6 – Foam",Other:"Other / Mixed",
};

/* ── Truck status ── */
const TRUCK_STATUS={
  idle:      {label:"Idle",      color:"#94a3b8"},
  en_route:  {label:"En Route",  color:"#22c55e"},
  collecting:{label:"Collecting",color:"#0ea5e9"},
  returning: {label:"Returning", color:"#f97316"},
};

/* ── Date helpers ── */
function timeAgo(d){
  const s=Math.round((Date.now()-new Date(d))/1000);
  if(s<60)return"just now";
  if(s<3600)return`${Math.floor(s/60)}m ago`;
  if(s<86400)return`${Math.floor(s/3600)}h ago`;
  return`${Math.floor(s/86400)}d ago`;
}
function fmtDate(d){
  return new Date(d).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
}
function fmtDateShort(d){
  return new Date(d).toLocaleDateString("en-US",{month:"short",day:"numeric"});
}

/* ── Number helpers ── */
function fmtPts(n){return Number(n||0).toLocaleString();}

/* ── WebSocket live feed ── */
const LiveFeed={
  ws:null,el:null,timer:null,
  start(elId){this.el=document.getElementById(elId);this._open();},
  _open(){
    const proto=location.protocol==="https:"?"wss":"ws";
    const t=Auth.token();
    this.ws=new WebSocket(`${proto}://${location.host}${t?"?token="+t:""}`);
    this.ws.onopen=()=>{clearTimeout(this.timer);if(this.el)this._add("🟢","Connected to live feed");};
    this.ws.onclose=()=>{if(this.el)this._add("🔴","Disconnected – reconnecting…");
      this.timer=setTimeout(()=>this._open(),3000);};
    this.ws.onerror=()=>{};
    this.ws.onmessage=(e)=>{try{this._handle(JSON.parse(e.data));}catch{}};
    setInterval(()=>{if(this.ws?.readyState===1)this.ws.send(JSON.stringify({type:"PING"}));},25000);
  },
  _handle(d){
    if(d.type==="NEW_REPORT"){
      if(this.el)this._add("📦",`New report: ${d.report.plastic_type} · ${d.report.quantity}kg`);
      Toast.inf(`New waste report: ${d.report.plastic_type} (${d.report.quantity}kg)`);
      document.dispatchEvent(new CustomEvent("eco:report",{detail:d.report}));
    }
    if(d.type==="STATUS_UPDATE"){
      if(this.el)this._add("🔄",`Report #${d.report.id} → ${STATUS.label[d.report.status]||d.report.status}`);
      document.dispatchEvent(new CustomEvent("eco:status",{detail:d.report}));
    }
    if(d.type==="TRUCK_UPDATE"){
      document.dispatchEvent(new CustomEvent("eco:truck",{detail:d.truck}));
    }
  },
  _add(icon,text){
    if(!this.el)return;
    const li=document.createElement("li");
    li.innerHTML=`<span class="feed-dot"></span><span>${icon} ${text}</span><span class="feed-time">${new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</span>`;
    this.el.prepend(li);
    while(this.el.children.length>30)this.el.lastChild.remove();
  },
};

/* ── Build sidebar HTML + init ── */
function buildShell(){
  const sideEl=document.getElementById("sidebar");
  const topEl=document.getElementById("topbar");

  if(sideEl)sideEl.innerHTML=`
    <div class="sidebar-logo">
      <div class="logo-icon">🌿</div>
      <div class="plasmond-slogan">
        <span class="p1">Plast0-Nd</span>
        <span class="p2">EcoGen</span>
        <span class="p3">Zero waste · Full circle</span>
      </div>
    </div>
    <nav class="sidebar-nav">
      <a href="/dashboard.html" class="nav-link" data-page="dashboard"><span class="ni">📊</span>Dashboard</a>
      <a href="/report.html"    class="nav-link" data-page="report">   <span class="ni">📋</span>Report Waste</a>
      <a href="/map.html"       class="nav-link" data-page="map">      <span class="ni">🗺️</span>Live Map</a>
      <a href="/track.html"     class="nav-link" data-page="track">    <span class="ni">📦</span>My Reports</a>
      <a href="/centers.html"   class="nav-link" data-page="centers">  <span class="ni">🏭</span>Centers</a>
      <a href="/rewards.html"   class="nav-link" data-page="rewards">  <span class="ni">🏆</span>Rewards</a>
      <a href="/stores.html"    class="nav-link" data-page="stores">   <span class="ni">🛒</span>Redeem Points</a>
      <a href="/profile.html"   class="nav-link" data-page="profile">  <span class="ni">⚙️</span>Settings</a>
      <div class="admin-nav hidden">
        <div class="nav-section">Admin</div>
        <a href="/admin.html"         class="nav-link" data-page="admin">        <span class="ni">⚡</span>Overview</a>
        <a href="/admin-reports.html" class="nav-link" data-page="admin-reports"><span class="ni">📁</span>All Reports</a>
        <a href="/admin-users.html"   class="nav-link" data-page="admin-users">  <span class="ni">👥</span>Users</a>
      </div>
    </nav>
    <div class="sidebar-footer">
      <div class="user-chip">
        <div class="user-av" id="user-av">?</div>
        <div style="min-width:0;">
          <div class="user-name" id="user-nm">Loading…</div>
          <div class="user-pts" id="user-pt">0 pts</div>
        </div>
      </div>
      <button class="btn-logout" id="logout-btn">🚪 Sign out</button>
    </div>`;

  if(topEl)topEl.innerHTML=`
    <div class="flex items-center gap8">
      <div style="width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#22c55e,#15803d);display:flex;align-items:center;justify-content:center;font-size:16px;">🌿</div>
      <div>
        <div style="font-size:9px;font-weight:800;letter-spacing:.18em;color:var(--g500);text-transform:uppercase;line-height:1;">Plast0-Nd</div>
        <div style="font-size:14px;font-weight:800;color:var(--gray900);letter-spacing:-.02em;line-height:1.1;">EcoGen</div>
      </div>
    </div>
    <button class="ham" id="ham">☰</button>`;
}

function initSidebar(activePage){
  const u=Auth.user();if(!u)return;
  const av=document.getElementById("user-av");
  const nm=document.getElementById("user-nm");
  const pt=document.getElementById("user-pt");
  if(av)av.textContent=(u.name||u.email)[0].toUpperCase();
  if(nm)nm.textContent=u.name||u.email;
  if(pt)pt.textContent=`${fmtPts(u.points)} pts`;
  if(u.role==="admin")document.querySelectorAll(".admin-nav").forEach(el=>el.classList.remove("hidden"));
  document.querySelectorAll(".nav-link[data-page]").forEach(a=>{
    if(a.dataset.page===activePage)a.classList.add("active");
  });
  document.getElementById("logout-btn")?.addEventListener("click",()=>{Auth.clear();location.href="/login.html";});
  const side=document.getElementById("sidebar");
  const ov=document.getElementById("overlay");
  document.getElementById("ham")?.addEventListener("click",()=>{side.classList.toggle("open");ov.classList.toggle("open");});
  ov?.addEventListener("click",()=>{side.classList.remove("open");ov.classList.remove("open");});
  API.get("/me").then(f=>{
    if(pt)pt.textContent=`${fmtPts(f.points)} pts`;
    Auth.save(Auth.token(),{...Auth.user(),...f});
  }).catch(()=>{});
}
