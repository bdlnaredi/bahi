/* Bahi — phone app for Tally data synced to your server */
"use strict";
const APP_VERSION = "3.5.0";

const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");
const S = {
  companies: [], cid: null, period: null, // period: {key, from, to} or null = full synced year
  sync: { mode: "auto", every: 10 }, dueKind: "receivable", dayType: "", cache: {}, me: { owner: true, perms: [], name: "" }, approvals: 0,
};
const can = (p) => S.me.owner || S.me.perms.includes(p);
const canLedgers = () => can("ledgers") || can("parties");
const ENTRY = { sales: ["Sales invoice", "e_sales"], purchase: ["Purchase", "e_purchase"], receipt: ["Receipt", "e_receipt"], payment: ["Payment", "e_payment"], journal: ["Journal", "e_journal"], contra: ["Contra", "e_contra"], order: ["Sales order", "e_order"], stockitem: ["Stock item", "e_item"],
  dnote: ["Delivery note", "e_sales"], porder: ["Purchase order", "e_purchase"], credit: ["Credit note", "e_sales"], debit: ["Debit note", "e_purchase"], rnote: ["Receipt note", "e_purchase"], sjournal: ["Stock journal", "e_stock"], party: ["Party", "e_party"] };
const INVK = ["sales", "purchase", "credit", "debit", "dnote", "rnote"], SALESIDE = ["sales", "credit", "dnote"];
/* the Create list, in Livekeeping's order: [key, label, link, allowed?] */
const CREATE = () => [["quote", "Quotation", "#/quote/new", can("e_sales") || can("e_order")], ["sales", "Sales"], ["receipt", "Receipt"], ["payment", "Payment"],
  ["order", "Sales Order"], ["dnote", "Delivery Note"], ["purchase", "Purchase"], ["journal", "Journal"], ["contra", "Contra"], ["porder", "Purchase Order"],
  ["credit", "Credit Note"], ["debit", "Debit Note"], ["rnote", "Receipt Note"], ["pstock", "Physical Stock", "#/count", can("stock")], ["sjournal", "Stock Journal"],
  ["party", "Party"], ["stockitem", "Stock Item"]]
  .map(([k, l, href, ok]) => [k, l, href || `#/new/${k}`, ok === undefined ? !!ENTRY[k] && can(ENTRY[k][1]) : ok]).filter((x) => x[3]);
const entryKinds = () => Object.keys(ENTRY).filter((k) => can(ENTRY[k][1]));
function applyTabs() {
  const tn = $("#tabnew"); if (tn) { const mk = entryKinds().length > 0; tn.classList.toggle("asitems", !mk); tn.querySelector("span").textContent = mk ? "New" : "Items"; tn.hidden = !mk && !can("stock"); }
  const show = { home: true, sales: can("sales"), parties: canLedgers(), vouchers: can("vouchers"), dues: can("dues"), stock: can("stock"), reports: true };
  document.querySelectorAll("#tabs a[data-tab]").forEach((a) => a.hidden = !show[a.dataset.tab]);
  document.querySelectorAll("#tabs a[data-need]").forEach((a) => a.hidden = !a.dataset.need.split(" ").some((p) => p === "owner" ? S.me.owner : can(p)));
  renderSide();
}
const EICON = { sales: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6", purchase: "M4 6h16l-2 9H6z M6 6L5 3H2 M8 20a1 1 0 1 0 0-.1 M17 20a1 1 0 1 0 0-.1",
  receipt: "M12 19V5 M6 13l6 6 6-6", payment: "M12 5v14 M6 11l6-6 6 6", journal: "M5 4h14v16H5z M9 9h6 M9 13h6",
  contra: "M7 7h12l-3-3 M17 17H5l3 3", order: "M9 4h6v3H9z M6 6h12v15H6z M9 12h6 M9 16h4", stockitem: "M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8" };
function entryBar() {
  const ks = entryKinds();
  if (!ks.length && !S.approvals) return "";
  return `<div class="entrybar">
    ${S.me.owner && S.approvals ? `<a class="approve" href="#/entries"><b>${S.approvals}</b> ${S.approvals === 1 ? "entry waits" : "entries wait"} for your approval<span class="chev"></span></a>` : ""}
    ${ks.length ? `<div class="newrow"><button class="btn primary big" id="newentry">${ICON.plus}New entry</button><a class="btn big" href="#/entries">Entries</a></div>` : ""}</div>`;
}
function wireEntryBar() {
  const b = $("#newentry");
  if (b) b.onclick = openEntryChooser;
}
function openEntryChooser() {
  {
    const dlg = $("#sheet");
    dlg.innerHTML = `<div class="ctsheet"><div class="cthead"><h3>Create Transaction</h3><button class="ctx" type="button" aria-label="Close" onclick="this.closest('dialog').close()">✕</button></div>
      <div class="clist">${CREATE().map(([k, l, href]) => `<a href="${href}">${l}<span class="chev"></span></a>`).join("")}</div>
      <a class="ctall" href="#/entries">Entries made in the app ›</a></div>`;
    dlg.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => dlg.close()));
    dlg.showModal();
  }
}
/* a sheet of extra actions behind a "More" button */
function moreSheet(title, items) {
  const dlg = $("#sheet");
  dlg.innerHTML = `<h3>${h(title)}</h3><div class="menu">${items.map((it, i) => it.href ? `<a href="${it.href}" ${it.blank ? 'target="_blank" rel="noopener"' : ""} ${it.download ? "download" : ""} data-mi="${i}">${it.icon || ""}<span>${it.label}</span></a>`
      : `<button data-mi="${i}">${it.icon || ""}<span>${it.label}</span></button>`).join("")}</div>
    <div class="actions" style="justify-content:flex-end"><button class="btn" onclick="this.closest('dialog').close()">Close</button></div>`;
  dlg.querySelectorAll("[data-mi]").forEach((el) => el.addEventListener("click", () => { dlg.close(); const f = items[+el.dataset.mi].run; if (f) f(); }));
  dlg.showModal();
}
/* bank, cash and overdraft accounts: money in (Dr) is good news, so the colours swap */
const CASHBANK = /\|(Bank Accounts|Bank OD A\/c|Cash-in-Hand)\|/;
const isCashBank = (chain, ...names) => CASHBANK.test(chain || "") || names.some((n) => ["Bank Accounts", "Bank OD A/c", "Cash-in-Hand"].includes(n));
try { S.cid = Number(localStorage.getItem("cid")) || null; } catch (e) {}
try { S.lsort = localStorage.getItem("lsort") || "name"; S.esort = localStorage.getItem("esort") || "old"; S.lview = localStorage.getItem("lview") || "grouped"; } catch (e) { S.lsort = "name"; S.esort = "old"; S.lview = "grouped"; }
function savePref(k, v) { S[k] = v; try { localStorage.setItem(k, v); } catch (e) {} }
function sortChips(id, opts, cur) {
  return `<div class="toolbar sortbar" id="${id}" role="group" aria-label="Sort"><span class="sortlabel">Sort</span>${opts.map(([k, l]) =>
    `<button class="chip ${k === cur ? "on" : ""}" data-sort="${k}" aria-pressed="${k === cur}">${l}</button>`).join("")}</div>`;
}
try { const p = JSON.parse(localStorage.getItem("period") || "null"); if (p && p.key !== "custom") S.period = p; } catch (e) {}

/* ---------------------------------------------------------------- formatting */
const nf2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const nfq = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const enc = encodeURIComponent;

function rupees(n, dp = true) { return "₹" + (dp ? nf2 : nf0).format(Math.abs(n || 0)); }
function short(n) {
  const a = Math.abs(n || 0), s = n < 0 ? "−" : "";
  if (a >= 1e7) return s + "₹" + (a / 1e7).toFixed(a >= 1e9 ? 0 : 2) + " Cr";
  if (a >= 1e5) return s + "₹" + (a / 1e5).toFixed(2) + " L";
  return s + "₹" + nf0.format(a);
}
/* debit-positive amount -> "1,234.00 Dr" */
function drcr(n, opts = {}) {
  const v = Math.round((n || 0) * 100) / 100;
  if (Math.abs(v) < 0.005) return `<span class="amt">${opts.short ? "₹0" : "₹0.00"}</span>`;
  const side = v > 0 ? "Dr" : "Cr";
  return `<span class="amt ${side.toLowerCase()}">${opts.short ? short(Math.abs(v)) : rupees(v)}<span class="side">${side}</span></span>`;
}
const XL = '<svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5z M14 3v5h5 M8 12l5 6 M13 12l-5 6"/></svg>';
function excelBtn(what, params = {}) {
  const u = cpath("export", { what, ...params });
  return `<a class="btn" href="${u}" download>${XL}Excel</a>`;
}
function badge(st) { return st ? `<span class="badge">${st === "cancelled" ? "Cancelled" : "Optional"}</span>` : ""; }
/* vouchers made in the Bahi app carry "(entered on phone by …, Bahi #12)" in their narration */
const APP_RE = /\s*\(entered on phone by ([^,)]+)(?:, Bahi #\d+)?\)\s*/i;
function appBy(v) { const m = APP_RE.exec((v && v.narration) || ""); return m ? (m[1] === "owner" ? "Owner" : m[1]) : null; }
function appBadge(v) { const by = appBy(v); return by ? `<span class="badge appb" title="Made in the Bahi app by ${h(by)}">App</span>` : ""; }
function cleanNarr(n) { return String(n || "").replace(APP_RE, " ").trim(); }
function money(n, cls = "") { return `<span class="amt ${cls}">${(n || 0) < 0 ? "−" : ""}${rupees(n)}</span>`; }
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fdate(iso) { if (!iso) return ""; const [y, m, d] = iso.split("-"); return `${+d} ${MON[+m - 1]} ${y}`; }
function ago(ts) {
  if (!ts) return "never";
  const s = Date.now() / 1000 - ts;
  if (s < 90) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " hr ago";
  const d = Math.round(s / 86400); return d === 1 ? "1 day ago" : d + " days ago";
}
function daysSince(iso) { if (!iso) return null; return Math.floor((Date.now() - new Date(iso + "T00:00:00")) / 864e5); }
function qty(q, unit) { return `${nfq.format(q || 0)} ${h(unit || "")}`.trim(); }
function digits(p) { let d = String(p || "").replace(/\D/g, ""); if (d.length === 10) d = "91" + d; if (d.length === 11 && d[0] === "0") d = "91" + d.slice(1); return d.length >= 11 ? d : ""; }
function iso(d) { return d.toISOString().slice(0, 10); }

/* ---------------------------------------------------------------- data */
let offlineSeen = false;
async function api(path, opts) {
  // opts (method, body) sends a change, as JSON; without it, a plain read that the offline copy can answer
  const r = await fetch(path, opts ? { credentials: "same-origin", ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } } : { credentials: "same-origin" });
  if (r.headers.get("X-From-Cache")) offlineSeen = true;
  if (r.status === 401) { throw Object.assign(new Error("login"), { login: true }); }
  if (r.status >= 502 && !r.headers.get("X-From-Cache")) throw new Error("offline");   // server down (Cloudflare 502/530) and nothing saved
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Server error " + r.status);
  return r.json();
}
function cpath(what, params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, v);
  const s = q.toString();
  return `/api/c/${S.cid}/${what}${s ? "?" + s : ""}`;
}
/* ---------------------------------------------------------------- offline copy
   Everything the app shows, downloaded in bulk into the same saved copy the service worker serves offline. */
function dataKey(u) {
  const url = new URL(u, location.origin);
  const p = [...url.searchParams.entries()].filter(([, v]) => v !== "").sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return url.origin + url.pathname + (p.length ? "?" + new URLSearchParams(p).toString() : "");
}
function pathFor(cid, what, params = {}, arg) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, v);
  const s = q.toString();
  return `/api/c/${cid}/${what}${arg ? "/" + arg : ""}${s ? "?" + s : ""}`;
}
const OFF = { running: false };
async function downloadOffline(onProgress = () => {}) {
  if (OFF.running || !("caches" in window)) return null;
  OFF.running = true;
  try {
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
    const cache = await caches.open("bahi-data-v1");
    let done = 0, total = 0;
    const save = (path, data) => cache.put(dataKey(path), new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } }));
    const uniq = (list) => [...new Map(list.map((p) => [JSON.stringify(p), p])).values()];
    const periods = uniq([periodParams(), {}]);
    const run = async (cid, reqs) => {
      total += reqs.length; onProgress(done, total);
      const results = [];
      for (let i = 0; i < reqs.length; i += 60) {
        const part = reqs.slice(i, i + 60);
        const r = await fetch(pathFor(cid, "bulk"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requests: part }) });
        if (!r.ok) throw new Error(r.status === 401 ? "login" : "Server error " + r.status);
        const j = await r.json();
        await Promise.all(part.map((q, k) => j.results[k] ? save(pathFor(cid, q.what, q.params, q.arg), j.results[k]) : null));
        part.forEach((q, k) => results.push(j.results[k]));
        done += part.length; onProgress(done, total);
      }
      return results;
    };
    await api("/api/me"); await api("/api/companies");
    for (const c of S.companies) {
      const core = [];
      const add = (what, list) => list.forEach((params) => core.push({ what, params }));
      add("dashboard", periods);
      add("ledgers", ["name", "balance", "recent"].map((sort) => ({ sort })));
      ["sales", "purchase"].forEach((kind) => add("daily", periods.map((p) => ({ kind, ...p }))));
      add("outstanding", [{ kind: "receivable" }, { kind: "payable" }]);
      add("stock", periods); add("godowns", [{}]); add("pl", periods); add("bs", [{}]);
      add("cashbank", periods); add("collections", [{}]); add("check", [{}]); add("group", [{}]);
      ["sales", "purchase"].forEach((kind) => add("a_parties", periods.map((p) => ({ kind, ...p }))));
      add("a_items", periods); add("a_years", [{}]); add("a_slow", [30, 60, 90, 180].map((days) => ({ days })));
      add("daybook", periods.map((p) => ({ type: "", ...p }))); add("vouchers", periods);

      const yearAgo = iso(new Date(Date.now() - 365 * 864e5));
      core.push({ what: "voucher_ids", params: { from: yearAgo, to: iso(new Date()) } });
      const res = await run(c.id, core);
      const ledgers = (res[1] && res[1].ledgers || []).map((l) => l.name);
      const items = (res.find((x, i) => core[i].what === "stock") || { items: [] }).items.map((x) => x.name);
      const ids = (res[res.length - 1] || { ids: [] }).ids;
      const groups = ((res.find((x, i) => core[i].what === "group") || {}).groups || []).map((g) => g.name);
      const more = [];
      const lper = uniq([ledgerParams(), {}]);
      ledgers.forEach((name) => lper.forEach((p) => more.push({ what: "ledger", params: { name, ...p } })));
      items.forEach((name) => periods.forEach((p) => more.push({ what: "stock_item", params: { name, ...p } })));
      groups.forEach((name) => more.push({ what: "group", params: { name } }));
      ids.forEach((id) => more.push({ what: "voucher", arg: id, params: {} }));
      await run(c.id, more);
    }
    // the entry forms of each company, so entries can be made without internet
    for (const c of S.companies) for (const kind of entryKinds()) {
      try {
        const p = pathFor(c.id, "entry_form", { kind });
        const r = await fetch(p, { credentials: "same-origin" });
        if (r.ok && !r.headers.get("X-From-Cache")) await save(p, await r.json());
      } catch (e) {}
    }
    const info = { at: Date.now(), items: done };
    try { localStorage.setItem("offline", JSON.stringify(info)); } catch (e) {}
    return info;
  } finally { OFF.running = false; }
}
function langSection() {
  const hi = hindiOn();
  return `<section class="page" data-sec="language"><div class="block-title" data-notr>Language / भाषा</div>
    <form class="form" style="padding-top:0" data-notr><label><span><input type="radio" name="lang" value="en" ${hi ? "" : "checked"} onchange="setLang('en')"> English</span></label>
      <label><span><input type="radio" name="lang" value="hi" ${hi ? "checked" : ""} onchange="setLang('hi')"> हिन्दी (Hindi)</span></label>
      <p class="hint">Menus, headings and buttons in Hindi. Names of parties, items and ledgers stay as they are in Tally. Set on each phone. / मेन्यू, शीर्षक और बटन हिन्दी में। पार्टी, आइटम और लेजर के नाम Tally जैसे ही रहेंगे।</p></form></section>`;
}
function setLang(l) { try { localStorage.setItem("lang", l); } catch (e) {} location.reload(); }
function androidSection() {
  if (!window.BahiAndroid) return "";
  return `<section class="page" data-sec="android"><div class="block-title">Android app <span>version ${h(BahiAndroid.version())}</span></div>
    <div class="info"><div>Server: ${h(BahiAndroid.server())}</div><div>Update app checks for a newer version and installs it here, keeping your login and saved data. The app also checks by itself twice a day.</div></div>
    <div class="actions"><button class="btn" onclick="BahiAndroid.changeServer()">Change server address</button><button class="btn primary" onclick="BahiAndroid.checkUpdate()">Update app</button></div>
    ${typeof BahiAndroid.setLock === "function" ? `<div class="block-title" style="padding-top:6px">App lock</div>
    <form class="form" style="padding-top:0"><label><span><input type="checkbox" id="applock" ${BahiAndroid.lockOn() ? "checked" : ""} onchange="appLock(this)"> Lock the app with your fingerprint, face or phone PIN</span></label>
      <p class="hint">Asked when Bahi opens, and when you come back to it after more than a minute. It uses your phone's own screen lock.</p></form>
    ${typeof BahiAndroid.setPayAlerts === "function" ? `<div class="block-title" style="padding-top:0">Payment notifications</div>
    <form class="form" style="padding-top:0"><label><span><input type="checkbox" ${BahiAndroid.payAlertsOn() ? "checked" : ""} onchange="payAlerts(this)"> Notify me when a customer's payment is entered in Tally</span></label>
      <p class="hint">After each sync, this phone shows "₹… received from …". Tap it to open the receipt and send a thank-you.</p></form>` : ""}
    <div class="block-title" style="padding-top:0">Home-screen widget</div>
    <div class="info"><div>Long-press an empty spot on your home screen, tap <b>Widgets</b>, find <b>Bahi</b> and drag it out. It shows today's sales, cash and money to receive for the company you last opened, and refreshes every 30 minutes and whenever you open Home.</div></div>` : ""}</section>`;
}
/* a tapped "payment received" notification opens that receipt, in its company */
window.bahiGo = (cid, hash) => {
  if (cid && S.cid !== cid && (!(S.companies || []).length || S.companies.some((c) => c.id === cid))) { S.cid = cid; try { localStorage.setItem("cid", cid); } catch (e) {} }
  if (location.hash === hash) route(); else location.hash = hash;
};
function payAlerts(box) {
  BahiAndroid.setPayAlerts(box.checked);
  toast(box.checked ? "You'll get a notification for each payment received (checked about every 15 minutes)." : "Payment notifications are off.");
}
function appLock(box) {
  const r = BahiAndroid.setLock(box.checked);
  if (r === "nolock") { box.checked = false; toast("Set a screen lock on your phone first (Settings, Security), then turn this on."); return; }
  toast(box.checked ? "Bahi will ask for your fingerprint or PIN." : "App lock is off.");
}
function offlineSection() {
  const el = $("#offsec");
  if (!el) return;
  if (!("caches" in window)) { el.innerHTML = '<div class="block-title">Offline copy</div><div class="info">This browser can\'t keep an offline copy.</div>'; return; }
  const o = offlineInfo();
  el.innerHTML = `<div class="block-title">Offline copy <span>${o ? `saved ${ago(o.at / 1000)}` : "not saved yet"}</span></div>
    <div class="info"><div>Keeps everything on this phone to view without internet: every ledger (this month and this year), stock, dues, reports and the last 12 months' vouchers.${o ? ` ${nf0.format(o.items)} screens saved.` : ""}</div><div id="offsize"></div></div>
    <label style="display:flex;gap:8px;align-items:center;padding:0 0 8px"><input type="checkbox" id="offauto" ${offlineAuto() ? "checked" : ""}> Update it by itself every 6 hours while the app is open</label>
    <div class="actions"><button class="btn" id="offnow">${OFF.running ? "Saving" : "Save offline copy now"}</button></div><p class="meta" id="offmsg" role="status"></p>`;
  if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then((e) => { const x = $("#offsize"); if (x && e.usage) x.textContent = `Space used on this phone: ${(e.usage / 1048576).toFixed(1)} MB`; }).catch(() => {});
  $("#offauto").onchange = (e) => { try { localStorage.setItem("offline_auto", e.target.checked ? "1" : "0"); } catch (err) {} };
  $("#offnow").onclick = async () => {
    const b = $("#offnow"); b.disabled = true; b.textContent = "Saving";
    try {
      await downloadOffline((d, t) => { const m = $("#offmsg"); if (m) m.textContent = `Saving ${nf0.format(d)} of ${nf0.format(t)}`; });
      toast("Offline copy saved."); offlineSection();
    } catch (e) { const m = $("#offmsg"); if (m) m.textContent = e.message === "login" ? "Log in again, then try." : "Couldn't finish: " + e.message; b.disabled = false; b.textContent = "Save offline copy now"; }
  };
}
function offlineInfo() { try { return JSON.parse(localStorage.getItem("offline") || "null"); } catch (e) { return null; } }
function offlineAuto() { try { return localStorage.getItem("offline_auto") !== "0"; } catch (e) { return true; } }
// keep the offline copy fresh: in the background, at most every 6 hours, when the server can be reached
async function autoOffline() {
  const o = offlineInfo();
  if (!offlineAuto() || !navigator.onLine || (o && Date.now() - o.at < 6 * 3600e3) || !S.companies.length) return;
  try { await downloadOffline(); } catch (e) { /* tried again next time */ }
}

function periodParams() { return S.period ? { from: S.period.from, to: S.period.to } : {}; }

async function loadCompanies() {
  const d = await api("/api/companies");
  S.companies = d.companies;
  S.approvals = d.approvals || 0;
  S.sync = d.sync || { mode: "auto", every: 10 };
  if (d.now && Date.now() / 1000 - d.now > 300) S.sync.running = null;   // an offline copy: that sync is long over
  if (!S.companies.find((c) => c.id === S.cid)) {
    // start with the company holding the most recent vouchers (usually the current year's)
    const latest = S.companies.slice().sort((a, b) => (b.last_vch || "").localeCompare(a.last_vch || ""))[0];
    S.cid = latest?.id ?? null;
  }
  renderCover();
  watchSync();
}

/* "15 Nov 2026, 11:42 am": the moment the figures on screen were last confirmed against Tally */
const asOf = (t) => new Date(t * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).replace(/\b(am|pm)\b/i, (m) => m.toLowerCase());
/* "today, 4:19 pm" / "yesterday, 4:19 pm" / "12 Dec, 4:19 pm" */
function syncWhen(ts) {
  if (!ts) return "never";
  const d = new Date(ts * 1000), now = new Date();
  const t = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }).toLowerCase();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 864e5);
  if (Date.now() / 1000 - ts < 90) return "just now";
  return `${diff === 0 ? "today" : diff === 1 ? "yesterday" : `${d.getDate()} ${MON[d.getMonth()]}`}, ${t}`;
}
function renderCover() {
  const c = S.companies.find((x) => x.id === S.cid);
  $("#company").textContent = c ? c.name : "Bahi";
  if (c && S.companies.length > 1) $("#company").insertAdjacentHTML("beforeend", ' <span class="caret" aria-hidden="true">▾</span>');
  const st = $("#status");
  if (!c) { st.innerHTML = S.sync && S.sync.running ? '<span class="dot busy"></span>Syncing from Tally now, for the first time' : ""; return; }
  const at = c.data_at || c.last_sync;
  const online = c.last_seen && Date.now() / 1000 - c.last_seen < 30 * 60;
  const age = Date.now() / 1000 - at;
  const old = age > Math.max(3 * 3600, (S.sync.every || 10) * 180);    // older than 3 hours (or 3 sync rounds): say so
  const run = S.sync.running;
  let dot = "", line;
  if (run) {
    const which = run.company && S.companies.length > 1 ? (run.company === c.name ? "" : run.company) : "";
    dot = "busy"; line = `Syncing from Tally now${which ? ` (${h(which)})` : ""}, started ${ago(run.since)}`;
  } else if (c.paused) { dot = "off"; line = "Sync paused for this company"; }
  else if (S.sync.mode === "paused") { dot = "off"; line = "Sync paused"; }
  else if (S.sync.mode === "manual") { dot = "off"; line = "Manual sync: tap ⟳ for fresh figures"; }
  else if (online) line = `Tally connected, checked ${ago(c.last_seen)}`;
  else { dot = "off"; line = `Tally PC not reachable since ${ago(c.last_seen)}`; }
  const tone = run ? "busy" : (old || dot === "off") ? "old" : "";
  $("#company").insertAdjacentHTML("beforeend", `<span class="syncmini ${tone}" role="status">${run ? "Syncing from Tally now" : `Synced ${syncWhen(at)}`}</span>`);
  st.innerHTML = `<div class="asof${old ? " old" : ""}" role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
      <div><div class="asof-t">Data as of <b>${asOf(at)}</b>${old ? ` <span class="asof-age">(${ago(at)})</span>` : ""}</div>
      <div class="asof-s"><span class="dot ${dot}"></span>${line}</div></div></div>`;
}

// While the Tally PC is syncing, check every 15 seconds; when it finishes, show the new figures
let runWatch = null, wasRunning = false;
function watchSync() {
  const run = !!(S.sync && S.sync.running);
  if (wasRunning && !run && !syncPoll) route();
  wasRunning = run;
  clearTimeout(runWatch);
  if (run) runWatch = setTimeout(() => { if (!document.hidden) loadCompanies().then(watchSync).catch(() => {}); else watchSync(); }, 15000);
}

/* ---------------------------------------------------------------- shared bits */
const ICON = {
  call: '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  wa: '<svg viewBox="0 0 24 24"><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z M9 9.5c.5 2 2.5 4 5 5l1.2-1.2 1.8.9-.4 1.6c-3.5.2-8-4.3-8-7.8L10.2 7l.9 1.8z"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3v12 M7 8l5-5 5 5 M5 14v6h14v-6"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><path d="M3 6h18v12H3z M3 7l9 6 9-6"/></svg>',
  print: '<svg viewBox="0 0 24 24"><path d="M7 9V3h10v6 M7 17H4v-7h16v7h-3 M7 14h10v7H7z"/></svg>',
  view: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14 M5 12h14"/></svg>',
  more: '<svg viewBox="0 0 24 24"><path d="M5 12h.01 M12 12h.01 M19 12h.01" stroke-width="3.2"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  rupee: '<svg viewBox="0 0 24 24"><path d="M7 4h11 M7 9h11 M7 4c6 0 6 9 0 9h-1l8 8"/></svg>',
  xl: '<svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5z M14 3v5h5 M8 12l5 6 M13 12l-5 6"/></svg>',
};

/* the small round actions on list rows, as in Livekeeping: WhatsApp (green), PDF (red), statement */
const RICON = {
  wa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3.5 20.5l1.4-4.2A8.6 8.6 0 1 1 8 19.3z"/><path d="M8.8 8.3c.2-.6.6-.8 1-.8h.5l1 2.3-.8 1c.6 1.3 1.6 2.3 2.9 2.9l1-.8 2.3 1v.5c0 .4-.2.8-.8 1-2.6 1-7.9-4.3-7.1-7.1z" fill="currentColor" stroke="none"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M6 2.8h8.5L19 7.3v13.9H6z M14.3 2.8v4.6H19"/><text x="12.5" y="17.6" text-anchor="middle" font-size="5.6" font-weight="700" font-family="Arial, sans-serif" fill="currentColor" stroke="none">PDF</text></svg>',
  stmt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h9l3 3v15H7z M4 6h3 M4 10h3 M4 14h3 M4 18h3 M13 12l4-4 1.5 1.5-4 4H13z"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.9" fill="currentColor"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/><circle cx="12" cy="19" r="1.9" fill="currentColor"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z M10 21h4 M19 3v4 M17 5h4"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6.5h17v11h-17z M3.5 7l8.5 6.5L20.5 7"/></svg>',
};
/* Email a party its statement (kind "statement", dates from..to) or its pending bills (kind "outstanding"),
   from the company's own email account. Without an address, ask once and keep it for next time. */
async function emailReport(party, kind, o = {}) {
  const info = await api(cpath("email_party", { name: party }));
  if (!info.ready) {
    toast(S.me && S.me.owner ? "Email isn't set up for this company yet: Settings → Email receipts and invoices." : "Email isn't set up for this company yet. Ask the owner.");
    return;
  }
  const what = kind === "outstanding" ? "pending bills" : `statement${o.from && o.to ? ` (${fdate(o.from)} to ${fdate(o.to)})` : ""}`;
  let to = "", save = false;
  if (!info.to.length) {
    to = (prompt(`Email address for ${party}? It's kept for their next emails.`) || "").trim();
    if (!to) return;
    save = true;
  } else if (!confirm(`Email the ${what} to ${info.to.join(", ")}\nfrom ${info.sender}?`)) return;
  try {
    const r = await api(cpath("email_report"), { method: "POST", body: JSON.stringify({ kind, name: party, from: o.from, to_date: o.to, side: o.side, to, save }) });
    toast(`Emailed to ${r.to.join(", ")}.`);
  } catch (e) { toast(e.message); }
}
function vActs(v) {
  return `<span class="rowacts"><button class="ra wa" data-vshare="${v.id}" data-party="${h(v.party || "")}" data-name="${h(`${v.vtype} ${v.number}`)}" aria-label="Share on WhatsApp">${RICON.wa}</button>
    <a class="ra pdf" href="/api/c/${S.cid}/voucher_pdf/${v.id}" target="_blank" rel="noopener" aria-label="PDF">${RICON.pdf}</a></span>`;
}
function ledActs(name, extra = "") {
  const url = cpath("ledger_pdf", { name, ...ledgerParams() });
  return `<span class="rowacts"><button class="ra wa" data-lshare="${h(name)}" aria-label="Share statement on WhatsApp">${RICON.wa}</button>
    <a class="ra pdf" href="${url}" target="_blank" rel="noopener" aria-label="Statement PDF">${RICON.pdf}</a>
    <a class="ra" href="#/ledger/${enc(name)}" aria-label="Open ledger">${RICON.stmt}</a>${extra}</span>`;
}
document.addEventListener("click", (ev) => {
  const v = ev.target.closest && ev.target.closest("[data-vshare]");
  if (v) { ev.preventDefault(); sharePdf(`/api/c/${S.cid}/voucher_pdf/${v.dataset.vshare}`, v.dataset.name, v.dataset.party || null); return; }
  const l = ev.target.closest && ev.target.closest("[data-lshare]");
  if (l) { ev.preventDefault(); const n = l.dataset.lshare; sharePdf(cpath("ledger_pdf", { name: n, ...ledgerParams() }), `${n} statement`, n, true); return; }
  const m = ev.target.closest && ev.target.closest("[data-lmail]");
  if (m) { ev.preventDefault(); emailReport(m.dataset.lmail, m.dataset.kind || "statement", { side: m.dataset.side }).catch(fail); }
});

const PERIODS = [
  ["year", "This year"], ["month", "This month"], ["last", "Last month"], ["quarter", "This quarter"], ["all", "All dates"], ["custom", "Custom"],
];
function periodFor(key) {
  const t = new Date(); const y = t.getFullYear(), m = t.getMonth();
  if (key === "all") return { key, from: "2000-01-01", to: "2099-12-31" };
  if (key === "month") return { key, from: iso(new Date(Date.UTC(y, m, 1))), to: iso(new Date(Date.UTC(y, m + 1, 0))) };
  if (key === "last") return { key, from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))) };
  if (key === "quarter") { const q0 = m - ((m - 3 + 12) % 3); return { key, from: iso(new Date(Date.UTC(y, q0, 1))), to: iso(new Date(Date.UTC(y, q0 + 3, 0))) }; }
  return null;
}
function periodBar(from, to, slot = "period") {
  const P = slot === "period" ? S.period : ledgerPeriod();
  const key = slot !== "period" && !S.lperiod && S.lperiodNow ? S.lperiodNow : P ? P.key : "year";
  const opts = slot === "period" ? PERIODS : [["lastentry", "Month of last entry"], ...PERIODS];
  return `<div class="periodbar"><span class="plabel">Showing</span><label class="pselect"><span class="sr">Period</span><select data-period aria-label="Period">${opts.map(([k, l]) =>
    `<option value="${k}" ${k === key ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    ${key === "custom" ? `<div class="dates"><input type="date" id="pf" value="${from}" aria-label="From date"> to <input type="date" id="pt" value="${to}" aria-label="To date"> <button class="chip on" id="papply">Show</button></div>` :
      `<span class="prange">${key === "all" ? "All synced dates" : `${fdate(from)} – ${fdate(to)}`}</span>`}</div>`;
}
function wirePeriod(from, to, slot = "period") {
  const set = (v) => {
    if (slot === "period") { S.period = v; try { localStorage.setItem("period", JSON.stringify(S.period)); } catch (e) {} }
    else S.lperiod = v || { key: "year" };     // a ledger's period lasts until the app is closed
  };
  view.querySelectorAll("select[data-period]").forEach((b) => b.onchange = () => {
    const k = b.value;
    set(k === "year" ? null : k === "lastentry" ? { key: "lastentry" } : k === "custom" ? { key: "custom", from: from < "2001" ? iso(new Date(Date.now() - 30 * 864e5)) : from, to: to > "2098" ? iso(new Date()) : to } : periodFor(k));
    route();
  });
  const ap = $("#papply");
  if (ap) ap.onclick = () => { set({ key: "custom", from: $("#pf").value, to: $("#pt").value }); route(); };
}
/* Ledgers open on the whole financial year's statement unless another period was picked on a ledger (a party with
   nothing this year opens on all dates) */
function ledgerPeriod() {
  const p = S.lperiod || { key: "year" };
  return p.key === "year" ? null : p;
}
function ledgerParams() { const p = ledgerPeriod(); return !p ? {} : p.key === "lastentry" ? { from: "last", to: "last" } : { from: p.from, to: p.to }; }

function loading() { view.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>'; }
function setTitle(back) {
  $("#back").hidden = !back;
  const tab = (location.hash.split("/")[1] || "home").split("?")[0];
  const map = { "": "home", whatsnew: "reports", gstr: "reports", compare: "reports", reorder: "reports", profit: "reports", quotes: "reports", quote: "reports", duedates: "dues", reminders: "dues", crm: "reports", ledger: "parties", group: "parties", item: "stock", daybook: "reports", voucher: "vouchers", pl: "reports", gst: "reports", check: "reports", settings: "reports", analysis: "reports", bs: "reports", dash: "reports", tb: "reports", changes: "reports", expenses: "reports", top: "reports", so: "reports", cashbook: "reports", collect: "dues", entries: "reports", new: "home", day: "reports", sales: "reports", stock: "stock", groups: "reports", godowns: "stock", brs: "reports", count: "stock", reorder: "stock" };
  const on = map[tab] || tab;
  document.querySelectorAll("#tabs a[data-tab]").forEach((a) => a.classList.toggle("on", a.dataset.tab === on));
  document.querySelectorAll("#tabs a[data-route]").forEach((a) => a.classList.toggle("on", a.dataset.route === tab));
  if (document.querySelector(`#tabs a[data-route="${tab}"]`)) document.querySelectorAll("#tabs a[data-tab]").forEach((a) => a.classList.remove("on"));
  markSide();
  const tq = $("#topq"); if (tq && tab !== "find" && tq.value) tq.value = "";
}

/* ---------------------------------------------------------------- views */
/* ---------------------------------------------------------------- search everything
   One box for parties, items, vouchers and screens: each part asks the search the app already has. */
let findTimer, findSeq = 0;
async function vFind() {
  setTitle(true);
  if (!$("#fq")) {
    view.innerHTML = `<input class="search" id="fq" type="search" inputmode="search" autocomplete="off" placeholder="Party, item, voucher no., amount or a screen" aria-label="Search everything" value="${h(S.fq || "")}">
      <div id="fres"></div>`;
    $("#fq").oninput = (e) => { S.fq = e.target.value; clearTimeout(findTimer); findTimer = setTimeout(() => findRun().catch(fail), 220); };
    setTimeout(() => { const x = $("#fq"); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }, 50);
  }
  await findRun();
}
async function findRun() {
  const q = (S.fq || "").trim(), out = $("#fres"), seq = ++findSeq;
  if (!out) return;
  if (q.length < 2) {
    const rec = recentList();
    out.innerHTML = rec.length ? `<section class="page"><div class="block-title">Recently opened</div>${rec.map(recentRow).join("")}</section>`
      : '<div class="empty">Type at least 2 letters or digits: a party or item name, a voucher number, an amount, or a screen such as "cheques".</div>';
    return;
  }
  out.innerHTML = '<div class="empty">Searching…</div>';
  const ql = q.toLowerCase();
  // screens: a word of the name starting with what was typed comes first, then a word of the description
  const starts = (t) => t.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.startsWith(ql));
  const screens = [...reportItems().filter(([, name]) => starts(name)), ...reportItems().filter(([, name, meta]) => !starts(name) && starts(meta))].slice(0, 4);
  const none = () => Promise.resolve(null), safe = (p) => p.catch(() => null);
  const [L, I, V] = await Promise.all([
    canLedgers() ? safe(api(cpath("ledgers", { q }))) : none(),
    can("stock") ? safe(api(cpath("stock", { q }))) : none(),
    can("vouchers") ? safe(api(cpath("vouchers", { q, from: "2000-01-01", to: "2099-12-31" }))) : none(),
  ]);
  if (seq !== findSeq || !$("#fres")) return;            // a newer search has started
  const parts = [];
  const screenCard = screens.length ? `<section class="page"><div class="block-title">Screens</div>
    ${screens.map(([href, name, meta]) => `<a class="row" href="${href}"><div class="main"><div class="name">${hl(name, q)}</div><div class="meta">${meta}</div></div><span class="chev"></span></a>`).join("")}</section>` : "";
  if (screens.length && starts(screens[0][1])) parts.push(screenCard);          // "cheq" is most likely the screen
  const ls = (L && L.ledgers || []).slice(0, 8);
  if (ls.length) parts.push(`<section class="page"><div class="block-title">Ledgers${L.ledgers.length > 8 ? ` <a href="#/parties">All ${L.ledgers.length}</a>` : ""}</div>
    ${ls.map((l) => `<a class="row" href="#/ledger/${enc(l.name)}"><div class="main"><div class="name">${hl(l.name, q)}</div><div class="meta">${h(l.parent || "")}</div></div><div class="end">${drcr(l.closing)}</div><span class="chev"></span></a>`).join("")}</section>`);
  const is = (I && I.items || []).slice(0, 8);
  if (is.length) parts.push(`<section class="page"><div class="block-title">Items</div>
    ${is.map((i) => `<a class="row" href="#/item/${enc(i.name)}"><div class="main"><div class="name">${hl(i.name, q)}</div><div class="meta">${h(i.parent || "")}</div></div><div class="end">${qty(i.close_qty ?? i.closing_qty, i.unit)}</div><span class="chev"></span></a>`).join("")}</section>`);
  const vs = (V && V.vouchers || []).slice(0, 10);
  if (vs.length) parts.push(`<section class="page"><div class="block-title">Vouchers${(V.vouchers.length > 10 || V.more) ? ` <a href="#/vouchers" id="fallv">More</a>` : ""}</div>${vs.map(vrow).join("")}</section>`);
  if (screens.length && !starts(screens[0][1])) parts.push(screenCard);
  out.innerHTML = parts.join("") || `<div class="empty">Nothing matches “${h(q)}”.</div>`;
  const more = $("#fallv"); if (more) more.onclick = () => { S.vq = q; S.period = null; };
}
/* the matched letters in bold */
function hl(text, q) {
  const t = String(text || ""), i = t.toLowerCase().indexOf(q.toLowerCase());
  return i < 0 ? h(t) : `${h(t.slice(0, i))}<b>${h(t.slice(i, i + q.length))}</b>${h(t.slice(i + q.length))}`;
}

/* ---------------------------------------------------------------- recently opened parties and items (this phone) */
function recentKey() { return `bahi-recent-${S.cid}`; }
function recentList() { try { return JSON.parse(localStorage.getItem(recentKey()) || "[]"); } catch (e) { return []; } }
function remember(kind, name) {
  if (!name) return;
  try {
    const list = [{ k: kind, n: name }, ...recentList().filter((r) => !(r.k === kind && r.n === name))].slice(0, 8);
    localStorage.setItem(recentKey(), JSON.stringify(list));
  } catch (e) {}
}
function recentRow(r) {
  return `<a class="row" href="#/${r.k === "item" ? "item" : "ledger"}/${enc(r.n)}"><div class="main"><div class="name">${h(r.n)}</div><div class="meta">${r.k === "item" ? "Stock item" : "Ledger"}</div></div><span class="chev"></span></a>`;
}
function recentChips() {
  const rec = recentList().filter((r) => r.k === "item" ? can("stock") : canLedgers()).slice(0, 6);
  if (!rec.length) return "";
  return `<section class="recent"><div class="rlabel">Recently opened</div><div class="rchips">${rec.map((r) =>
    `<a class="rchip" href="#/${r.k === "item" ? "item" : "ledger"}/${enc(r.n)}">${r.k === "item" ? '<span class="rk">▦</span>' : ""}${h(r.n)}</a>`).join("")}</div></section>`;
}

/* ---------------------------------------------------------------- home */
async function vHome() {
  setTitle(false);
  if (!can("accounts")) return vStaffHome();
  // the figures shown last time appear at once; the fresh ones replace them as soon as they come
  const key = `bahi-home-${S.cid}-${JSON.stringify(periodParams())}`, at = location.hash;
  let old = null;
  try { old = JSON.parse(localStorage.getItem(key) || "null"); } catch (e) {}
  if (old) homeDraw(old, true);
  const d = await api(cpath("dashboard", periodParams()));
  try { localStorage.setItem(key, JSON.stringify(d)); } catch (e) {}
  if (location.hash !== at) return;                      // moved on to another screen meanwhile
  homeDraw(d, false);
}

const QICON = {
  eway: "M3 7h11v9H3z M14 10h4l3 3v3h-7 M7 19a1.8 1.8 0 1 0 0-.1 M17 19a1.8 1.8 0 1 0 0-.1",
  einv: "M7 3h7l4 4v14H7z M14 3v4h4 M10 12h5 M10 16h5",
  mine: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 9l2 2 4-4",
  gst: "M4 5h16v4H4z M6 9v10h12V9 M10 13h4",
  cheque: "M3 7h18v10H3z M6 11h7 M6 14h4 M16 13l2 2",
  brs: "M4 10h16 M6 10v7 M10 10v7 M14 10v7 M18 10v7 M3 20h18 M12 3l9 5H3z",
};
const XICON = { sales: "M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21z M10 8h4 M10 12h4 M9.5 15.5h5",
  receipt: "M12 4v12 M7 11l5 5 5-5 M5 20h14", payment: "M12 20V8 M7 13l5-5 5 5 M5 4h14", quote: "M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M9 8h6 M9 12h6 M9 16h3",
  journal: "M6 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6z M9 3v18 M12 8h3 M12 12h3", order: "M8 3h8v3H8z M6 5h12v16H6z M9 11h6 M9 15h4",
  purchase: "M4 6h16l-2 9H6z M6 6L5 3H2 M8 20a1 1 0 1 0 0-.1 M17 20a1 1 0 1 0 0-.1", contra: "M7 7h12l-3-3 M17 17H5l3 3",
  stockitem: "M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8" };
function qtile(href, icon, label, n, attrs = "") {
  return `<a class="qtile" href="${href}" ${attrs}>${n ? `<span class="nb">${n > 99 ? "99+" : n}</span>` : ""}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${QICON[icon]}"/></svg>${label}</a>`;
}
function syncAge(co) {
  const t = Math.max(co.last_sync || 0, co.last_seen || 0);
  return t ? Math.floor((Date.now() / 1000 - t) / 86400) : null;
}

/* home: sales of this month and last still waiting for an e-invoice or an e-way bill (made in Tally, not here) */
async function homePending() {
  const now = new Date(), m1 = now.toISOString().slice(0, 7);
  const p = new Date(now.getFullYear(), now.getMonth() - 1, 15).toISOString().slice(0, 7);
  let a, b;
  try { [a, b] = await Promise.all([api(cpath("einvoice", { month: m1 })), api(cpath("einvoice", { month: p }))]); } catch (e) { return; }
  const irn = [...a.need_irn, ...b.need_irn].sort((x, y) => y.date.localeCompare(x.date));
  const ewb = [...a.need_ewb, ...b.need_ewb].sort((x, y) => y.date.localeCompare(x.date));
  const badge = (id, n) => { const t = $(id); if (t && n) t.insertAdjacentHTML("afterbegin", `<span class="nb">${n > 99 ? "99+" : n}</span>`); };
  badge("#qirn", irn.length); badge("#qewb", ewb.length);
  const el = $("#pend");
  if (!el || (!irn.length && !ewb.length)) return;
  let tab = irn.length ? "irn" : "ewb";
  const draw = () => {
    const list = tab === "irn" ? irn : ewb;
    el.innerHTML = `<div class="pendtabs" role="tablist"><button role="tab" data-pt="irn" aria-selected="${tab === "irn"}">Pending eInvoices${irn.length ? ` (${irn.length})` : ""}</button>
      <button role="tab" data-pt="ewb" aria-selected="${tab === "ewb"}">Pending eWay${ewb.length ? ` (${ewb.length})` : ""}</button></div>
      ${list.slice(0, 20).map((r) => `<a class="row" href="#/voucher/${r.id}"><div class="main"><div class="meta">${fdate(r.date)}&nbsp; ${h(r.number)}</div>
        <div class="name">${h(r.party || r.vtype)}</div><div class="meta">${rupees(r.value)}</div></div><span class="btn" style="min-height:34px;padding:4px 12px">Open</span></a>`).join("") || '<div class="empty">None pending.</div>'}
      ${list.length > 20 ? `<a class="row" href="#/einvoice"><div class="main name" style="color:var(--lk-green-ink)">See all ${list.length}</div></a>` : ""}
      <p class="hint" style="margin:0;padding:6px 16px 12px">Generate them in Tally; they leave this list after the next sync.</p>`;
    el.querySelectorAll("[data-pt]").forEach((x) => x.onclick = () => { tab = x.dataset.pt; draw(); });
  };
  el.hidden = false;
  draw();
}

/* The calm money card at the top of Home: what you'll get, what you owe, today */
function homeHero(d) {
  const cell = (label, v, href, cls = "") => `<a class="hcell ${cls}" href="${href}"><span class="hl">${label}</span><span class="hv">${rupees(Math.abs(v || 0), false)}</span></a>`;
  return `<section class="mhero">
    <div class="hgrid">
      ${cell("To receive", d.receivable, "#/dues/receivable", "in")}
      ${cell("To pay", d.payable, "#/dues/payable", "out")}
    </div>
    <div class="hgrid3">
      ${cell(S.period ? "Sales" : "Sales this month", S.period ? d.sales : d.sales_month, "#/sales")}
      ${cell("Cash", d.cash, `#/group/${enc("Cash-in-Hand")}`)}
      ${cell("Bank", d.bank_total, `#/group/${enc("Bank Accounts")}`)}
    </div></section>`;
}
function homeDraw(d, early) {
  const thisMonth = new Date().toISOString().slice(0, 7);
  const scroll = window.scrollY;
  const days = syncAge(d.company);
  const srow = (label, v, href, extra = "") => `<a class="srow" href="${href}"><span class="l">${label}</span>${extra}<span class="v">₹${nf0.format(Math.abs(v || 0))}</span></a>`;
  const ex = [["sales", "Sales bill", "#/new/sales"], ["receipt", "Receipt", "#/new/receipt"], ["quote", "Quotation", "#/quote/new"], ["payment", "Payment", "#/new/payment"],
    ["journal", "Journal", "#/new/journal"], ["order", "Sales order", "#/new/order"], ["purchase", "Purchase", "#/new/purchase"], ["contra", "Contra", "#/new/contra"]]
    .filter(([k]) => k === "quote" ? can("sales") || S.me.owner : entryKinds().includes(k));
  const reps = [["#/daybook", "Day Book"], ["#/parties", "Ledger report"], ["#/analysis", "Top customers"], ["#/pl", "Profit & Loss"], ["#/vouchers", "My vouchers", "app"],
    ["#/bs", "Balance Sheet"], ["#/lost", "Inactive customers"], ["#/cashbook", "Cash and bank"], ["#/sales", "Sales by day"]];
  const syncRow = days !== null && days >= 1 ? `<a class="newver remind attnsync" href="#/check"><span class="nv-i">⟳</span><span><b>Tally not synced for ${days} day${days === 1 ? "" : "s"}.</b> Figures may be old. Open the computer that runs the sync, or tap to check</span><span class="chev"></span></a>` : "";
  view.innerHTML = `${homeHero(d)}
  <div class="qtiles">${qtile("#/einvoice", "eway", "eWay", 0, 'id="qewb"')}${qtile("#/einvoice", "einv", "eInvoice", 0, 'id="qirn"')}
    ${qtile("#/vouchers", "mine", "My Vouchers", 0, 'data-mine="1"')}${qtile("#/gstr3b", "gst", "GST")}${qtile("#/cheques", "cheque", "Cheques")}${qtile("#/brs", "brs", "Bank reco")}</div>
  <section class="attn" id="attn"><div class="attnhead">Needs attention</div>${syncRow}<div id="remhome"></div><div id="stmthome"></div><div id="crmhome"></div>${updatedCard()}</section><div id="tgthome"></div>
  <div id="deskhome" class="deskgrid"></div>
  <section class="page summary deskold">
    <div class="block-title">Summary</div>
    <div style="padding:0 16px 6px">${periodBar(d.from, d.to)}</div>
    ${srow("Sales", d.sales, "#/sales")}
    ${srow("Receivables", d.receivable, "#/dues/receivable", can("dues") ? '<span class="collectbtn">Collect</span>' : "")}
    ${srow("Purchase", d.purchase, "#/daybook")}
    ${srow("Payable", d.payable, "#/dues/payable")}
    ${srow("Receipt", d.receipts, "#/daybook")}
    <div id="smore" hidden>${srow("Payment", d.payments, "#/daybook")}${srow("Expenses", d.expenses, "#/pl")}${srow("Cash", d.cash, `#/group/${enc("Cash-in-Hand")}`)}
      ${srow("Bank", d.bank_total, `#/group/${enc("Bank Accounts")}`)}${srow("Stock", d.stock_value, "#/stock")}</div>
    <button class="more" id="smorebtn">View more ⌄</button>
  </section>
  ${ex.length ? `<section class="page deskold"><div class="block-title">Explore <a href="#/entries">My entries</a></div>
    <div class="explore">${ex.map(([k, l, href]) => `<a href="${href}"><svg viewBox="0 0 24 24"><path d="${XICON[k]}"/></svg>${l}</a>`).join("")}</div></section>` : ""}
  <section class="page deskold"><div class="block-title">Reports <a href="#/reports">View all</a></div>
    <div class="rchipgrid">${reps.map(([href, l, mine]) => `<a href="${href}" ${mine ? 'data-mine="1"' : ""}>${l}</a>`).join("")}</div></section>
  ${recentChips()}
  <section class="page deskold">
    <div class="block-title">Sales <a href="#/sales">Sales by day</a></div>
    <div class="sales-head">
      <div><div class="val">${short(d.sales)}</div><div class="label">${S.period ? "in this period" : "this financial year"}</div></div>
      <div><div class="val">${short(d.sales_month)}</div><div class="label">this month</div></div>
      <div><div class="val">${short(d.purchase)}</div><div class="label">purchases${S.period ? "" : " this year"}</div></div>
    </div>
    <div class="chart" id="chart"></div>
  </section>
  <section class="page" id="pend" hidden></section>
  <section class="page deskold">
    <div class="block-title">Latest entries <a href="#/daybook">Day Book</a></div>
    ${d.recent.map(vrow).join("") || '<div class="empty">No vouchers synced yet.</div>'}
  </section>
  ${d.company.unbalanced ? `<p class="note warn">${d.company.unbalanced} vouchers didn't add up during the last sync, so some figures may be off.</p>` : ""}`;
  wirePeriod(d.from, d.to);
  $("#smorebtn").onclick = () => { const m = $("#smore"); m.hidden = !m.hidden; $("#smorebtn").textContent = m.hidden ? "View more ⌄" : "View less ⌃"; };
  view.querySelectorAll("[data-mine]").forEach((a) => a.addEventListener("click", () => { S.vsrc = "app"; S.vflt = ""; }));
  if (!early && can("accounts")) homePending();
  drawSales($("#chart"), d.monthly_sales, thisMonth);
  wireEntryBar();
  if (early) return;                                     // the rest once the fresh figures are in
  homeCRM();
  deskHome();
  if (scroll) { window.scrollTo(0, scroll); S.keepScroll = true; }   // the reader scrolled down meanwhile: stay there
  // the Android home-screen widget gets the latest figures
  if (window.BahiAndroid && typeof BahiAndroid.widget === "function") api(`/api/widget?cid=${S.cid}`).then((w) => { try { BahiAndroid.widget(JSON.stringify(w), String(S.cid)); } catch (e) {} }).catch(() => {});
  if (can("sales")) api(cpath("target")).then((t) => { const el = $("#tgthome"); if (el) el.innerHTML = targetCard(t); }).catch(() => {});
  if (can("dues") && new Date().getDate() <= 7) api(cpath("statements")).then((r) => {
    const el = $("#stmthome"), left = r.parties.length - r.sent;
    if (el && left > 0) el.innerHTML = `<a class="newver remind" href="#/statements"><span class="nv-i">📄</span><span><b>Send month-end statements</b>: ${left} of ${r.parties.length} customer${r.parties.length === 1 ? "" : "s"} still to send</span><span class="chev"></span></a>`;
  }).catch(() => {});
  if (can("accounts")) api(cpath("cheques")).then((r) => {
    const el = $("#stmthome"), n = r.due_in + r.due_out;
    if (el && n) el.insertAdjacentHTML("beforeend", `<a class="newver remind" href="#/cheques"><span class="nv-i">🧾</span><span><b>${n} cheque${n === 1 ? "" : "s"} due this week</b>${r.due_in ? `: ${r.due_in} to deposit (${short(r.due_in_amount)})` : ""}${r.due_out ? `${r.due_in ? "," : ":"} ${r.due_out} to be presented (${short(r.due_out_amount)})` : ""}</span><span class="chev"></span></a>`);
  }).catch(() => {});
  if (S.me.owner) api(cpath("tchanges", { kind: "" })).then((r) => {
    const el = $("#stmthome");
    if (el && r.unseen) el.insertAdjacentHTML("afterbegin", `<a class="newver remind tcwarn" href="#/changes"><span class="nv-i">⚠️</span><span><b>${r.unseen} voucher${r.unseen === 1 ? "" : "s"} changed in Tally</b> since you last looked: edited, cancelled or deleted</span><span class="chev"></span></a>`);
  }).catch(() => {});
  if (S.me.owner) api("/api/renewals").then((r) => {
    const el = $("#stmthome");
    if (el && (r.due || r.expired)) el.insertAdjacentHTML("beforeend", `<a class="newver remind${r.expired ? " tcwarn" : ""}" href="#/renewals"><span class="nv-i">🗓️</span><span><b>${r.expired ? `${r.expired} license${r.expired === 1 ? "" : "s"} or renewal${r.expired === 1 ? "" : "s"} expired` : `${r.due} renewal${r.due === 1 ? "" : "s"} due soon`}</b>${r.expired && r.due ? `, ${r.due} more due soon` : ""}: ${h(r.items.filter((x) => x.state === "expired" || x.state === "due").slice(0, 2).map((x) => x.name).join(", "))}</span><span class="chev"></span></a>`);
  }).catch(() => {});
  if (can("accounts")) api(cpath("schemes", { nudges: 1 })).then((r) => {
    const el = $("#stmthome");
    if (el) r.nudges.forEach((n) => el.insertAdjacentHTML("beforeend", `<a class="newver remind" href="#/schemes/${n.id}"><span class="nv-i">🎯</span><span><b>${h(n.name)}</b>: ${n.measure === "value" ? rupees(n.need, false) : nfq3.format(n.need) + (n.unit ? " " + h(n.unit) : "")} more to buy in ${n.days_left} day${n.days_left === 1 ? "" : "s"}${n.next_reward ? ` for ${rupees(n.next_reward, false)}` : ""}</span><span class="chev"></span></a>`));
  }).catch(() => {});
  if (can("dues")) api(cpath("reminders")).then((r) => {
    const el = $("#remhome");
    if (!el || !r.todo) return;
    el.innerHTML = `<a class="newver remind" href="#/reminders"><span class="nv-i">🔔</span><span><b>${r.todo} customer${r.todo === 1 ? "" : "s"} to remind today</b>${r.new ? `, ${r.new} newly overdue` : ""}</span><span class="chev"></span></a>`;
  }).catch(() => {});
}

function vrow(v) {
  return `<a class="row${v.status ? " void" : ""}" href="#/voucher/${v.id}"><div class="main"><div class="name">${h(v.party || v.vtype)}${badge(v.status)}${appBadge(v)}</div>
    <div class="meta">${fdate(v.date)}, ${h(v.vtype)} ${h(v.number)}</div></div><div class="end">${money(v.amount)}</div><span class="chev"></span></a>`;
}

/* monthly sales — single series, so no legend; tap a bar for the figure */
function drawSales(el, rows, thisMonth) {
  if (!rows.length) { el.innerHTML = '<div class="empty">No sales in this period.</div>'; return; }
  const W = Math.max(280, el.clientWidth - 16), H = 150, padB = 22, padT = 18, gap = 2;
  const max = Math.max(...rows.map((r) => r.s), 1);
  const bw = Math.min(46, (W - gap * (rows.length - 1)) / rows.length);
  const total = bw * rows.length + gap * (rows.length - 1), x0 = (W - total) / 2;
  const bars = rows.map((r, i) => {
    const hgt = Math.max(2, (Math.max(r.s, 0) / max) * (H - padB - padT));
    const x = x0 + i * (bw + gap), y = H - padB - hgt, rad = Math.min(4, bw / 2, hgt);
    const [yy, mm] = r.m.split("-");
    const label = MON[+mm - 1];
    const cur = r.m === thisMonth;
    return `<g data-i="${i}" tabindex="0" role="img" aria-label="${label} ${yy}: ${rupees(r.s, false)}">
      <rect x="${x - gap / 2}" y="${padT}" width="${bw + gap}" height="${H - padT}" fill="transparent"/>
      <path d="M${x},${H - padB} V${y + rad} Q${x},${y} ${x + rad},${y} H${x + bw - rad} Q${x + bw},${y} ${x + bw},${y + rad} V${H - padB} Z"
        fill="var(--bar)" opacity="${cur ? 1 : 0.55}"/>
      <text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--ink-3)">${label}</text>
      ${cur ? `<text x="${x + bw / 2}" y="${y - 5}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--ink-2)">${short(r.s)}</text>` : ""}
    </g>`;
  }).join("");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-label="Sales by month">
    <line x1="0" x2="${W}" y1="${H - padB}" y2="${H - padB}" stroke="var(--rule)"/>${bars}</svg><div class="tip" hidden></div>`;
  const tip = $(".tip", el), svg = $("svg", el);
  const show = (g) => {
    const r = rows[+g.dataset.i], [yy, mm] = r.m.split("-");
    const box = g.getBBox(), sc = svg.clientWidth / W;
    tip.hidden = false; tip.textContent = `${MON[+mm - 1]} ${yy}: ${rupees(r.s, false)}`;
    tip.style.left = Math.min(Math.max((box.x + box.width / 2) * sc + 8, 70), svg.clientWidth - 60) + "px";
    tip.style.top = (padT + 6) * (svg.clientHeight / H) + "px";
  };
  svg.querySelectorAll("g[data-i]").forEach((g) => {
    g.addEventListener("pointerenter", () => show(g)); g.addEventListener("click", () => show(g));
    g.addEventListener("focus", () => show(g)); g.addEventListener("blur", () => tip.hidden = true);
  });
  svg.addEventListener("pointerleave", () => tip.hidden = true);
}

let searchTimer;
// ledgers, as in Livekeeping: chips for the common groups, favourites (kept on this phone), name/balance sort
const LCHIPS = [["all", "All"], ["recent", "Recent active"], ["fav", "Favourites"], ["Sundry Debtors", "Sundry Debtors"], ["Sundry Creditors", "Sundry Creditors"], ["Bank Accounts", "Banks"], ["Cash-in-Hand", "Cash"]];
function lfavs() { try { return JSON.parse(localStorage.getItem("lfav:" + S.cid) || "[]"); } catch (e) { return []; } }
function setLfavs(a) { try { localStorage.setItem("lfav:" + S.cid, JSON.stringify(a)); } catch (e) {} }
async function vParties(q) {
  setTitle(false);
  if (q !== undefined) S.lq = q;
  S.lchip = S.lchip || "all";
  const sort = S.lchip === "recent" ? "recent" : (S.lsort === "balance" ? "balance" : "name");
  const d = await api(cpath("ledgers", { q: S.lq || "", sort }));
  if (!$("#lsearch")) {
    view.innerHTML = `<div class="ctop"><div><div class="ctitle">Ledgers</div><div class="csub" id="lsub"></div></div></div>
      <input class="search" id="lsearch" type="search" placeholder="Search ledgers" aria-label="Search ledgers" value="${h(S.lq || "")}">
      <div class="toolbar" id="lchips"></div><div class="sorthead" id="lsortbar"></div><section class="page" id="llist"></section>`;
    $("#lsearch").oninput = (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => vParties(e.target.value).catch(fail), 200); };
  }
  const favs = lfavs();
  const inGrp = (l, g) => (l.chain || "").includes(`|${g}|`) || l.parent === g;
  const cut = iso(new Date(Date.now() - 30 * 864e5));
  const pick = (k) => k === "all" ? d.ledgers : k === "recent" ? d.ledgers.filter((l) => l.last_txn && l.last_txn >= cut)
    : k === "fav" ? d.ledgers.filter((l) => favs.includes(l.name)) : d.ledgers.filter((l) => inGrp(l, k));
  $("#lchips").innerHTML = LCHIPS.map(([k, l]) => `<button class="chip ${S.lchip === k ? "on" : ""}" data-lc="${h(k)}">${k === "fav" ? "★ " : ""}${l} <span class="cnt">${pick(k).length}</span></button>`).join("") +
    `<a class="chip" href="#/groups">All groups</a>`;
  $("#lchips").querySelectorAll("[data-lc]").forEach((b) => b.onclick = () => { S.lchip = b.dataset.lc; vParties().catch(fail); });
  const list = pick(S.lchip);
  const tot = list.reduce((a, l) => a + (l.closing || 0), 0);
  $("#lsub").innerHTML = ["Sundry Debtors", "Sundry Creditors", "Bank Accounts", "Cash-in-Hand", "fav"].includes(S.lchip) && list.length
    ? `${S.lchip === "Sundry Debtors" ? "Outstanding" : S.lchip === "Sundry Creditors" ? "Payable" : "Balance"} ₹${nf0.format(Math.abs(tot))} ${tot > 0 ? "Dr" : tot < 0 ? "Cr" : ""}`
    : `${list.length} ledger${list.length === 1 ? "" : "s"}`;
  const ar = (k) => S.lchip !== "recent" && sort === k ? `<span class="ar">${k === "name" ? "↑" : "↓"}</span>` : "";
  $("#lsortbar").innerHTML = `<button data-sort="name" class="${sort === "name" ? "on" : ""}">Name ${ar("name")}</button>
    <button data-sort="balance" class="${sort === "balance" ? "on" : ""}">${S.lchip === "recent" ? "Last entry first" : "Balance"} ${ar("balance")}</button>`;
  $("#lsortbar").querySelectorAll("[data-sort]").forEach((b) => b.onclick = () => { if (S.lchip === "recent") S.lchip = "all"; savePref("lsort", b.dataset.sort); vParties().catch(fail); });
  $("#llist").innerHTML = (list.length ? "" : `<div class="empty">${S.lchip === "fav" ? "No favourites yet. Tap ☆ on a ledger to add it here." : "No ledger matches that."}</div>`) +
    list.slice(0, 300).map((l) => {
      const v = Math.round((l.closing || 0) * 100) / 100;
      return `<div class="lrow"><button class="star ${favs.includes(l.name) ? "on" : ""}" data-fav="${h(l.name)}" aria-label="Favourite">${favs.includes(l.name) ? "★" : "☆"}</button>
      <a class="main" href="#/ledger/${enc(l.name)}"><div class="nm">${h(l.name)}</div>
        <div class="bal">₹${nf0.format(Math.abs(v))}${Math.abs(v) >= 0.005 ? `<span class="dc ${v > 0 ? "dr" : "cr"}">${v > 0 ? "Dr" : "Cr"}</span>` : ""}</div>
        <div class="lmeta">${S.lchip === l.parent ? "" : h(l.parent)}${l.last_txn ? `${S.lchip === l.parent ? "" : " · "}last ${fdate(l.last_txn).slice(0, -5)}` : ""}</div></a>
      ${ledActs(l.name)}</div>`;
    }).join("") +
    (list.length > 300 ? `<div class="note">Showing 300 of ${list.length}. Type to narrow down.</div>` : "");
  $("#llist").querySelectorAll("[data-fav]").forEach((b) => b.onclick = () => {
    const n = b.dataset.fav, f = lfavs(), i = f.indexOf(n);
    if (i >= 0) f.splice(i, 1); else f.push(n);
    setLfavs(f); vParties().catch(fail);
  });
}

// ---- customer links: a private page where a party sees their own ledger, bills and vouchers
const LINKS = {}, LINKS_UPI = {};
async function partyLink(party) {
  if (!party) return "";
  const key = S.cid + "|" + party;
  if (LINKS[key]) return LINKS[key];
  try {
    const d = await api(cpath("party_link", { party }));
    LINKS[key] = d.base ? d.url : location.origin + d.path;
    if (d.upi) LINKS_UPI[LINKS[key]] = true;
  } catch (e) { S.linksOff = /off/.test(e.message); return ""; }
  return LINKS[key];
}
// pay: add the UPI payment page (when the company has a UPI ID) for a request or reminder
function linkLine(link, pay = false) {
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  if (!link) return "";
  return (pay && LINKS_UPI[link] ? `\n\nPay by UPI (GPay, PhonePe, Paytm, any bank app): ${link}/pay` : "") +
    `\n\nSee your account with ${co} any time (ledger, bills, invoices): ${link}`;
}
// every WhatsApp message to a party carries their link
document.addEventListener("click", async (ev) => {
  const a = ev.target.closest && ev.target.closest("a[data-wa-party]");
  if (!a) return;
  ev.preventDefault();
  const link = await partyLink(a.dataset.waParty);
  const u = new URL(a.href);
  u.searchParams.set("text", (u.searchParams.get("text") || "") + linkLine(link, !!a.dataset.waPay));
  if (window.BahiAndroid || !window.open(u.href, "_blank", "noopener")) location.href = u.href;
});

async function linkDialog(party) {
  const link = await partyLink(party);
  if (!link) { toast(S.linksOff ? "Customer links are off. Turn them on in Settings → Customer links." : "Couldn't make the link."); return; }
  const local = /^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(link);
  const dlg = $("#sheet");
  dlg.innerHTML = `<h3>Customer link</h3><div style="padding:0 14px 14px">
    <p class="hint" style="margin:0 0 10px">${h(party)} can open this any time to see their own ledger, pending bills and invoices (as PDFs), and nothing else. It is sent with every ledger or voucher you share with them.</p>
    <input type="text" readonly value="${h(link)}" style="width:100%;font-size:14px" onfocus="this.select()">
    ${local ? '<p class="note od" style="border:0;padding:8px 0 0">This address only works inside your network. Set the address customers use in Settings, Customer links.</p>' : ""}
    <div class="actions" style="padding-top:12px">
      <button class="btn primary" data-a="copy">Copy</button><button class="btn" data-a="share">${ICON.share}Share</button>
      <button class="btn" data-a="open">Open</button><button class="btn" data-a="close">Close</button></div></div>`;
  dlg.showModal();
  dlg.onclick = async (ev) => {
    const a = ev.target.closest("[data-a]")?.dataset.a;
    if (!a && ev.target === dlg) { dlg.close(); dlg.onclick = null; }
    if (a === "copy") { try { await navigator.clipboard.writeText(link); toast("Link copied"); } catch (e) { toast("Select the link and copy it"); } }
    if (a === "share") { try { await navigator.share({ text: linkLine(link).trim() }); } catch (e) { if (e.name !== "AbortError") { try { await navigator.clipboard.writeText(link); toast("Link copied"); } catch (x) {} } } }
    if (a === "open") window.open(link, "_blank", "noopener");
    if (a === "close") { dlg.close(); dlg.onclick = null; }
  };
}

// ---- UPI payment request: the amount goes straight from the customer's UPI app to your UPI ID
async function payDialog(party, amount, phone) {
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  const dlg = $("#sheet");
  const draw = async (amt) => {
    const r = await api(cpath("upi", { party, amount: amt > 0 ? amt.toFixed(2) : "" }));
    if (!r.on) {
      dlg.innerHTML = `<h3>Request payment</h3><div style="padding:0 14px 14px"><p class="hint" style="margin:0">Set your UPI ID first: ${S.me.owner ? "Settings, <b>UPI payments</b>" : "ask the owner to set it in Settings"}. Then you can send ${h(party)} a link that opens their UPI app with the amount filled in, or show a QR code to scan.</p>
        <div class="actions" style="padding-top:12px">${S.me.owner ? '<a class="btn primary" href="#/settings" data-a="close">Open Settings</a>' : ""}<button class="btn" data-a="close">Close</button></div></div>`;
      return null;
    }
    const pay = r.base ? r.pay_url : location.origin + r.pay_path;
    const msg = `Dear ${party}, please pay ${amt > 0 ? rupees(amt) : "your dues"} to ${co}.\n\nPay by UPI (GPay, PhonePe, Paytm, any bank app): ${pay}`;
    dlg.innerHTML = `<h3>Request payment</h3><div style="padding:0 14px 14px">
      <form id="payf" class="form" style="padding:0"><label>Amount, ₹<input type="number" name="amt" min="1" step="0.01" inputmode="decimal" value="${amt > 0 ? amt.toFixed(2) : ""}" placeholder="Customer types it"></label></form>
      <div style="text-align:center;margin:8px 0"><div style="display:inline-block;background:#fff;padding:6px;border-radius:8px;width:200px;height:200px" class="upiqr">${r.qr}</div>
        <div class="hint">Customer at the counter? Let them scan this with any UPI app. Pays to ${h(r.vpa)}.</div>
        ${amt > 100000 ? '<div class="hint od">UPI apps usually allow up to ₹1,00,000 in one payment; ask for it in parts above that.</div>' : ""}</div>
      <div class="actions" style="padding-top:6px">
        ${phone ? `<a class="btn wa primary" href="https://wa.me/${phone}?text=${enc(msg)}" target="_blank" rel="noopener">${ICON.wa}Send on WhatsApp</a>` : ""}
        <button class="btn ${phone ? "" : "primary"}" data-a="share">${ICON.share}Share</button><button class="btn" data-a="copy">Copy link</button><button class="btn" data-a="close">Close</button></div>
      <p class="hint" style="margin:8px 0 0">The money goes straight to your bank through UPI; Bahi doesn't handle it. Enter the receipt in Tally (or in Bahi) once it arrives.</p></div>`;
    const sv = dlg.querySelector(".upiqr svg"); if (sv) { sv.setAttribute("width", "100%"); sv.setAttribute("height", "100%"); }
    dlg.querySelector("[name=amt]").onchange = (e) => draw(parseFloat(e.target.value) || 0).catch(fail);
    cur = { pay, msg };
    return cur;
  };
  let cur = null;
  await draw(Math.round(amount * 100) / 100);
  if (!dlg.open) dlg.showModal();
  dlg.onclick = async (ev) => {
    const a = ev.target.closest("[data-a]")?.dataset.a || (ev.target === dlg ? "close" : "");
    if (a === "close") { dlg.close(); dlg.onclick = null; return; }
    if (!cur) return;
    if (a === "share") { try { await navigator.share({ text: cur.msg }); } catch (e) { if (e.name !== "AbortError") { try { await navigator.clipboard.writeText(cur.msg); toast("Message copied"); } catch (x) {} } } }
    if (a === "copy") { try { await navigator.clipboard.writeText(cur.pay); toast("Payment link copied"); } catch (e) { toast(cur.pay); } }
  };
}

/* ---------------------------------------------------------------- type-ahead picker
   Any input with list="..." (customers, items, ledgers, charges) gets Bahi's own suggestion list. The browser's
   built-in <datalist> often shows nothing inside the Android app, and is slow with thousands of names. */
const PICK = { el: null, input: null, items: [], at: -1 };
function pickOptions(inp) {
  if (!inp._opts) {
    const dl = document.getElementById(inp.dataset.list || "");
    inp._opts = dl ? Array.from(dl.options, (o) => o.value).filter(Boolean) : [];
  }
  return inp._opts;
}
function pickMatches(all, q) {
  q = q.trim().toLowerCase();
  if (!q) return all.slice(0, 80);
  const words = q.split(/\s+/);
  const out = [];
  for (const name of all) {
    const n = name.toLowerCase();
    if (!words.every((w) => n.includes(w))) continue;
    out.push([n.startsWith(q) ? 0 : (" " + n).includes(" " + words[0]) ? 1 : 2, name]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.slice(0, 80).map((x) => x[1]);
}
function pickClose() {
  if (PICK.el) PICK.el.remove();
  PICK.el = null; PICK.input = null; PICK.at = -1;
}
function pickPlace() {
  const r = PICK.input.getBoundingClientRect(), vh = window.visualViewport ? window.visualViewport.height : innerHeight;
  const below = vh - r.bottom - 8, above = r.top - 8, up = below < 170 && above > below;
  Object.assign(PICK.el.style, { left: r.left + "px", width: r.width + "px", maxHeight: Math.max(120, Math.min(320, up ? above : below)) + "px",
    top: up ? "" : r.bottom + 4 + "px", bottom: up ? vh - r.top + 4 + "px" : "" });
}
function pickShow(inp) {
  const list = pickMatches(pickOptions(inp), inp.value);
  if (!PICK.el || PICK.input !== inp) {
    pickClose();
    PICK.el = document.createElement("div");
    PICK.el.className = "pick"; PICK.el.setAttribute("role", "listbox");
    (inp.closest("dialog") || document.body).appendChild(PICK.el);
    PICK.input = inp;
    PICK.el.addEventListener("pointerdown", (e) => e.preventDefault());     // keep the keyboard up
    PICK.el.addEventListener("click", (e) => { const o = e.target.closest("[data-v]"); if (o) pickChoose(o.dataset.v); });
  }
  PICK.items = list; PICK.at = -1;
  PICK.el.innerHTML = list.length ? list.map((v, i) => `<div class="po" role="option" data-v="${h(v)}" data-i="${i}">${h(v)}</div>`).join("")
    : `<div class="pnone">${inp.value.trim() ? "No match. Check the spelling; it must be as in Tally." : "Nothing to choose from."}</div>`;
  pickPlace();
}
function pickChoose(v) {
  const inp = PICK.input;
  pickClose();
  if (!inp) return;
  inp.value = v;
  inp.dispatchEvent(new Event("input", { bubbles: true }));
  inp.dispatchEvent(new Event("change", { bubbles: true }));
}
document.addEventListener("focusin", (e) => {
  const inp = e.target;
  if (!(inp instanceof HTMLInputElement)) return;
  if (inp.hasAttribute("list")) {                 // take over from the browser's own list
    inp.dataset.list = inp.getAttribute("list"); inp.removeAttribute("list"); inp.setAttribute("autocomplete", "off");
  }
  if (inp.dataset.list) pickShow(inp);
});
document.addEventListener("input", (e) => { if (e.target.dataset && e.target.dataset.list && e.isTrusted) pickShow(e.target); });
document.addEventListener("focusout", (e) => { if (PICK.input === e.target) setTimeout(() => { if (PICK.input === e.target && document.activeElement !== e.target) pickClose(); }, 150); });
document.addEventListener("keydown", (e) => {
  if (!PICK.el || e.target !== PICK.input) return;
  const n = PICK.items.length;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    PICK.at = n ? (PICK.at + (e.key === "ArrowDown" ? 1 : -1) + n) % n : -1;
    PICK.el.querySelectorAll(".po").forEach((o, i) => o.classList.toggle("on", i === PICK.at));
    const on = PICK.el.querySelector(".po.on"); if (on) on.scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter" && PICK.at >= 0) { e.preventDefault(); pickChoose(PICK.items[PICK.at]); }
  else if (e.key === "Escape" || e.key === "Tab") pickClose();
});
window.addEventListener("scroll", () => { if (PICK.el) pickPlace(); }, true);
window.addEventListener("resize", () => { if (PICK.el) pickPlace(); });
if (window.visualViewport) visualViewport.addEventListener("resize", () => { if (PICK.el) pickPlace(); });
window.addEventListener("hashchange", pickClose);

/* ---------------------------------------------------------------- due dates: bills by the day they fall due */
async function vDueDates(kind) {
  setTitle(true);
  kind = kind === "payable" ? "payable" : "receivable";
  const d = await api(cpath("duedates", { kind }));
  const rec = kind === "receivable";
  const sel = S.dueDay && d.days.some((x) => x.day === S.dueDay) ? S.dueDay : "";
  const dayName = (iso) => {
    const t = d.today, dt = new Date(iso + "T00:00:00");
    const diff = Math.round((dt - new Date(t + "T00:00:00")) / 86400000);
    return diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : dt.toLocaleDateString("en-IN", { weekday: "short" });
  };
  const strip = [];
  for (let i = 0; i < 14; i++) {
    const dt = new Date(d.today + "T00:00:00"); dt.setDate(dt.getDate() + i);
    const iso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const x = d.days.find((y) => y.day === iso);
    strip.push(`<button class="dday${x ? " has" : ""}${sel === iso ? " on" : ""}" data-day="${iso}" ${x ? "" : "disabled"}>
      <span class="dn">${dayName(iso)}</span><span class="dd">${dt.getDate()} ${MON[dt.getMonth()]}</span><span class="da">${x ? short(x.total) : "–"}</span></button>`);
  }
  const row = (r) => `<a class="row" href="#/ledger/${enc(r.party)}"><div class="main"><div class="name">${h(r.party)}</div>
      <div class="meta">${h(r.ref || "Bill")}${r.date ? `, ${fdate(r.date)}` : ""}${r.overdue ? ` · <span class="od">${r.overdue} days overdue</span>` : ` · due ${fdate(r.due)}`}${r.nodue ? " (no credit period: bill date)" : ""}</div></div>
      <div class="end">${rupees(r.amount)}</div></a>`;
  const shown = sel ? d.upcoming.filter((r) => r.due === sel) : d.upcoming;
  const groups = {};
  shown.forEach((r) => (groups[r.due] = groups[r.due] || []).push(r));
  view.innerHTML = `<h1 class="title">Due dates</h1>
    <div class="seg" role="tablist"><button data-k="receivable" aria-selected="${rec}">To receive</button><button data-k="payable" aria-selected="${!rec}">To pay</button></div>
    <div class="dstrip">${strip.join("")}</div>
    <section class="herocards">
      <div class="bold out"><div class="label">Overdue</div><div class="big">${short(d.overdue_total)}</div><div class="go" style="opacity:.85">${d.overdue.length} bills</div></div>
      <div class="bold ${rec ? "in" : "nil"}"><div class="label">Due in the next 31 days</div><div class="big">${short(d.upcoming.reduce((t, r) => t + r.amount, 0))}</div><div class="go" style="opacity:.85">${d.upcoming.length} bills</div></div>
    </section>
    ${sel ? `<p class="subtitle">${dayName(sel)}, ${fdate(sel)} · <a href="#" id="allday">show every day</a></p>` : ""}
    ${Object.keys(groups).map((day) => `<div class="setgroup">${dayName(day)}, ${fdate(day)} · ${rupees(groups[day].reduce((t, r) => t + r.amount, 0))}</div>
      <section class="page">${groups[day].map(row).join("")}</section>`).join("") || `<section class="page"><div class="empty">Nothing falls due ${sel ? "that day" : "in the next 31 days"}.</div></section>`}
    ${!sel && d.overdue.length ? `<div class="setgroup">Already overdue · ${rupees(d.overdue_total)}</div><section class="page">${d.overdue.slice(0, 100).map(row).join("")}</section>
      ${rec ? '<div class="actions" style="padding:0 0 14px"><a class="btn primary" href="#/reminders">Send reminders</a></div>' : ""}` : ""}
    <p class="hint" style="margin:0 4px 14px">Due date = bill date plus the credit period in Tally.${d.later_total > 0.5 ? ` Later than 31 days: ${rupees(d.later_total)}.` : ""}</p>`;
  view.querySelectorAll("[data-k]").forEach((b) => b.onclick = () => { location.hash = "#/duedates/" + b.dataset.k; });
  view.querySelectorAll("[data-day]").forEach((b) => b.onclick = () => { S.dueDay = S.dueDay === b.dataset.day ? "" : b.dataset.day; vDueDates(kind).catch(fail); });
  const a = $("#allday"); if (a) a.onclick = (e) => { e.preventDefault(); S.dueDay = ""; vDueDates(kind).catch(fail); };
}

/* ---------------------------------------------------------------- months */
function monthShift(m, by) { const [y, mm] = m.split("-").map(Number); const d = new Date(y, mm - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function monthName(m) { const [y, mm] = m.split("-").map(Number); return `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][mm - 1]} ${y}`; }
/* ---------------------------------------------------------------- reorder list */
async function vReorder() {
  setTitle(true);
  const d = await api(cpath("reorder"));
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  const by = {};
  d.items.forEach((r) => (by[r.supplier || ""] = by[r.supplier || ""] || []).push(r));
  const q = (n, u) => `${nfq.format(n)} ${h(u || "")}`;
  const msg = (sup, rows) => `Dear ${sup || "Sir"}, please send the following for ${co}:\n` +
    rows.map((r, i) => `${i + 1}. ${r.item}: ${nfq.format(r.order)} ${r.unit}`).join("\n") + "\nKindly confirm rate and delivery. Thank you.";
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Reorder list</h1>
    <p class="subtitle">${d.items.length ? `${d.items.length} item${d.items.length === 1 ? "" : "s"} to buy, about ${rupees(d.total)} at the last purchase rates` : ""}</p>
    ${Object.keys(by).map((sup) => {
      const rows = by[sup], ph = digits((rows[0] || {}).supplier_phone);
      return `<div class="setgroup">${sup ? h(sup) : "No purchase from a supplier yet"}</div><section class="page">
        ${rows.map((r) => `<div class="row"><div class="main"><div class="name">${h(r.item)}</div>
          <div class="meta"><span class="${r.qty <= 0 ? "od" : ""}">${q(r.qty, r.unit)} in hand</span>${r.level != null ? ` · reorder at ${q(r.level, r.unit)} (${r.level_from})` : ""}${r.per_day ? ` · sells ${nfq.format(r.per_day)}/day` : ""}</div>
          <div class="meta od">${h(r.why)}</div></div>
          <div class="end"><div><b>${q(r.order, r.unit)}</b></div><div class="meta">${r.last_rate ? `@ ${rupees(r.last_rate)}` : ""}</div></div></div>`).join("")}
        <div class="actions" style="padding:4px 14px 12px">
          <a class="btn primary wa" href="https://wa.me/${ph}?text=${enc(msg(sup, rows))}" target="_blank" rel="noopener">${ICON.wa}${ph ? "Send to " + h(sup.split(" ")[0]) : "Send on WhatsApp"}</a>
          <button class="btn" data-copy="${h(msg(sup, rows))}">Copy list</button></div></section>`;
    }).join("") || '<section class="page"><div class="empty">Nothing needs buying right now. 👍</div></section>'}
    <p class="hint" style="margin:0 4px 14px">An item is listed when it's at or below its reorder level (set on the item in Tally, or the minimum set in Bahi's Stock), or will run out within 15 days at the rate it sold over the last ${d.days} days. The quantity covers about ${d.cover} days and respects Tally's minimum order. Supplier = whoever you last bought it from.</p>`;
  view.querySelectorAll("[data-copy]").forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast("Copied."); } catch (e) { toast("Couldn't copy here."); } });
}

/* ---------------------------------------------------------------- GSTR-1 */
async function vGstr1(month) {
  setTitle(true);
  if (!month) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); month = d.toISOString().slice(0, 7); }
  const d = await api(cpath("gstr_one", { month }));
  const S1 = d.sections, H = ["IGST", "CGST", "SGST", "Cess"];
  const amt = (v) => (v || v === 0) ? rupees(v) : "";
  const figs = (x, withValue) => `${line("Taxable value", amt(x.taxable))}${H.filter((h) => Math.abs(x[h] || 0) > 0.004 || h !== "Cess").map((h) => line(h === "SGST" ? "SGST / UTGST" : h, amt(x[h]))).join("")}${withValue && x.value ? line("Invoice value", amt(x.value)) : ""}`;
  const line = (k, v, cls = "") => `<div class="g3r ${cls}"><span>${k}</span><span>${v}</span></div>`;
  const badge = (x) => !x.vs_tally ? "" : x.vs_tally.ok ? '<span class="g1ok">✓ matches Tally</span>'
    : `<span class="g1bad">✗ differs from Tally: ${x.vs_tally.diffs.map((f) => f === "vouchers" ? `vouchers ${x.vs_tally.count}` : `${f} ${rupees(x.vs_tally[f] || 0)}`).join(", ")}</span>`;
  const vrow = (r) => `<a class="row" href="#/voucher/${r.id}"><div class="main"><div class="name">${h(r.party || r.vtype)}</div>
    <div class="meta">${h(r.vtype)} ${h(r.number)}, ${fdate(r.date)}${r.gstin ? " · " + h(r.gstin) : ""}${r.pos ? " · " + h(r.pos) : ""}${r.type ? (r.type === "C" ? " · credit note" : " · debit note") : ""}${r.rcm ? " · reverse charge" : ""}</div>
    <div class="meta">${r.rates.map((x) => `${x.rate}%: ${rupees(x.taxable)}`).join(", ")}</div></div>
    <div class="end"><b>${rupees(r.value)}</b><div class="meta">${H.filter((x) => Math.abs(r[x]) > 0.004).map((x) => `${x} ${rupees(r[x])}`).join("<br>")}</div></div></a>`;
  const sec = (key, title, x, body, opts = {}) => {
    const empty = !x.count && !Math.abs(x.taxable || 0) && !body;
    return `<section class="page gsec g1 ${empty ? "g1empty" : ""}"><button class="row" data-open="${key}" aria-expanded="false" ${empty ? "disabled" : ""}>
      <div class="main"><div class="name">${title}${x.count ? ` <span class="cnt2">${x.count}</span>` : ""}</div>
      <div class="meta">${empty ? "Nothing this month" : opts.meta || `Taxable ${rupees(x.taxable || 0)}${x.tax ? ` · tax ${rupees(x.tax)}` : ""}`}</div>${badge(x)}</div>${empty ? "" : '<span class="chev"></span>'}</button>
      <div id="g_${key}" hidden><div class="g3" style="padding:0 16px 8px">${opts.noFigs ? "" : figs(x, opts.value)}</div>${body || ""}</div></section>`;
  };
  const list = (x) => (x.list || []).map(vrow).join("");
  const table = (rows, cols) => rows.length ? `<div class="tscroll"><table class="gt g1t"><tr>${cols.map(([, lab]) => `<th>${lab}</th>`).join("")}</tr>
    ${rows.map((r) => `<tr>${cols.map(([k, , f]) => `<td>${f ? f(r[k], r) : h(String(r[k] ?? ""))}</td>`).join("")}</tr>`).join("")}</table></div>` : "";
  const money = (v) => rupees(v || 0);
  const amend = (key, title) => sec(key, title, S1[key], "", { noFigs: true });
  const T = d.tally;
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">GSTR-1</h1>
    <div class="monthnav"><button class="btn ic" id="mprev" aria-label="Previous month">‹</button><b>${monthName(month)}</b><button class="btn ic" id="mnext" aria-label="Next month">›</button></div>
    <section class="herocards">
      <div class="bold nil"><div class="label">Taxable outward supplies</div><div class="big">${short(d.tax_total.taxable)}</div><div class="go">B2B, B2C, exports, less credit notes</div></div>
      <div class="bold out"><div class="label">Tax on them</div><div class="big">${short(H.reduce((a, x) => a + d.tax_total[x], 0))}</div><div class="go">${H.filter((x) => d.tax_total[x]).map((x) => `${x} ${short(d.tax_total[x])}`).join(" · ") || "no tax"}</div></div></section>
    ${T ? `<p class="hint" style="margin:0 4px 10px">Compared with Tally's GSTR-1 uploaded ${new Date(T.at * 1000).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}. Each table shows ✓ when its vouchers, taxable value and tax agree with Tally's.</p>` : ""}
    ${movedCard(d.moved, month)}
    ${sec("b2b", "B2B invoices: 4A, 4B, 4C, 6B, 6C", S1.b2b, `<div class="g3" style="padding:0 16px">${line("Taxable sales", money(S1.b2b_taxable.taxable))}${line("Reverse charge supplies", money(S1.b2b_rcm.taxable))}</div>${list(S1.b2b)}`, { value: true })}
    ${sec("b2cl", "B2C (Large) invoices: 5A, 5B", S1.b2cl, list(S1.b2cl), { value: true })}
    ${sec("exp", "Exports invoices: 6A", S1.exp, list(S1.exp), { value: true })}
    ${sec("cdnr", "Credit / debit notes (registered): 9B", S1.cdnr, list(S1.cdnr), { value: true })}
    ${sec("cdnur", "Credit / debit notes (unregistered): 9B", S1.cdnur, list(S1.cdnur), { value: true })}
    ${amend("b2ba", "Amended B2B invoices: 9A")}${amend("b2cla", "Amended B2C (Large) invoices: 9A")}${amend("expa", "Amended exports invoices: 9A")}
    ${amend("cdnra", "Amended credit / debit notes (registered): 9C")}${amend("cdnura", "Amended credit / debit notes (unregistered): 9C")}
    ${sec("b2cs", "B2C (Small) invoices: 7", S1.b2cs, table(S1.b2cs.rows, [["pos", "Place of supply"], ["rate", "Rate", (v) => v + "%"], ["taxable", "Taxable", money], ["IGST", "IGST", money], ["CGST", "CGST", money], ["SGST", "SGST", money]]))}
    ${sec("nil", "Nil rated, exempt and non-GST: 8A, 8B, 8C, 8D", S1.nil, table(S1.nil.rows, [["box", ""], ["label", "Supplies"], ["nil", "Nil rated", money], ["exempt", "Exempted", money], ["nongst", "Non-GST", money]]), { noFigs: true })}
    ${amend("b2csa", "Amendment B2C (Small): 10")}
    ${sec("at", "Tax liability (advances received): 11A(1), 11A(2)", S1.at, table(S1.at.rows, [["pos", "Place of supply"], ["rate", "Rate", (v) => v + "%"], ["taxable", "Advance", money], ["IGST", "IGST", money], ["CGST", "CGST", money], ["SGST", "SGST", money]]))}
    ${sec("atadj", "Adjustment of advances: 11B(1), 11B(2)", S1.atadj, table(S1.atadj.rows, [["pos", "Place of supply"], ["rate", "Rate", (v) => v + "%"], ["taxable", "Advance adjusted", money], ["IGST", "IGST", money], ["CGST", "CGST", money], ["SGST", "SGST", money]]))}
    ${amend("ata", "Amended tax liability (advances received): 11A")}${amend("atadja", "Amendment of adjusted advances: 11B")}
    ${["b2b", "b2c"].map((k) => sec("hsn_" + k, `HSN summary: 12 (${k === "b2b" ? "B2B" : "B2C"} supplies)`, { count: S1.hsn[k].length, taxable: S1.hsn[k].reduce((a, r) => a + r.taxable, 0), tax: S1.hsn[k].reduce((a, r) => a + H.reduce((b, x) => b + r[x], 0), 0) },
        table(S1.hsn[k], [["hsn", "HSN"], ["uqc", "UQC"], ["qty", "Qty", (v) => nfq.format(v)], ["rate", "Rate", (v) => v + "%"], ["taxable", "Taxable", money], ["IGST", "IGST", money], ["CGST", "CGST", money], ["SGST", "SGST", money]]), { noFigs: true })).join("")}
    ${sec("doc", "Document summary: 13", { count: S1.doc.reduce((a, r) => a + r.total, 0), taxable: 0 }, table(S1.doc, [["kind", "Nature"], ["from", "From"], ["to", "To"], ["total", "Total"], ["cancelled", "Cancelled"], ["net", "Net issued"]]),
      { noFigs: true, meta: `${S1.doc.reduce((a, r) => a + r.total, 0)} documents, ${S1.doc.reduce((a, r) => a + r.cancelled, 0)} cancelled, in ${S1.doc.length} series` })}
    <details class="page addq" style="padding:0 16px"><summary class="row"><b>${T ? "Compare with Tally again" : "Compare with Tally's GSTR-1"}</b></summary>
      <form class="form" id="g1f" style="padding:0 0 12px"><p class="hint" style="margin:0">In Tally open GSTR-1 for ${monthName(month)}, press Alt+E, choose XML (Data Interchange), and upload the file here. Each table then shows whether it matches Tally.</p>
      <input type="file" id="g1file" accept=".xml,.xlsx,text/xml,application/xml,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required><button class="btn primary" type="submit">Upload and compare</button>${T ? ' <button class="btn" type="button" id="g1del">Remove Tally\'s file</button>' : ""}<p class="hint" id="g1msg"></p></form></details>
    <p class="hint" style="margin:0 4px 14px">Built from your sales vouchers in Tally: tax as posted on the GST ledgers; taxable value per rate as Tally's assessable value on the GST lines, or the stock lines at their GST rate. B2C (Large) is an inter-state invoice to an unregistered buyer over ₹1 lakh. Amendments come from fresh vouchers and notes entered in Tally, so these tables stay empty. Check, then file from Tally or the GST portal.</p>`;
  view.querySelectorAll("[data-open]").forEach((b) => b.onclick = () => { const x = $("#g_" + b.dataset.open); if (!x) return; x.hidden = !x.hidden; b.setAttribute("aria-expanded", String(!x.hidden)); });
  $("#mprev").onclick = () => { location.hash = `#/gstr1/${monthShift(month, -1)}`; };
  $("#mnext").onclick = () => { location.hash = `#/gstr1/${monthShift(month, 1)}`; };
  $("#g1f").onsubmit = async (e) => {
    e.preventDefault();
    const file = $("#g1file").files[0]; if (!file) return;
    $("#g1msg").textContent = "Reading the file…";
    try {
      const r = await fetch(cpath(`gstr_one_tally/${month}`), { method: "POST", body: file, credentials: "same-origin" });
      let j = {}; try { j = await r.json(); } catch (_) { j = { error: r.status === 413 ? "The file is too big for the server to take." : `The server didn't take the file (error ${r.status}). Try again, or send me the file.` }; }
      if (!r.ok || j.error) throw new Error(j.error || "Couldn't read the file.");
      route();
    } catch (err) { $("#g1msg").textContent = err.message; }
  };
  if ($("#g1del")) $("#g1del").onclick = async () => { await api(cpath(`gstr_one_tally/${month}/delete`), { method: "POST", body: "{}" }); route(); };
}

/* vouchers Tally has in another month's GST return (or excluded), and those moved into this one */
function movedCard(m, month) {
  if (!m || (!m.out.length && !m.in.length)) return "";
  const row = (r, note) => `<a class="row" href="#/voucher/${r.id}"><div class="main"><div class="name">${h(r.party || r.vtype)}</div>
    <div class="meta">${h(r.vtype)} ${h(r.number)}, ${fdate(r.date)}</div><div class="meta">${note}</div></div><div class="end"><b>${rupees(r.value)}</b></div></a>`;
  const where = (r) => r.excluded ? "Excluded from GST returns in Tally" : r.ret_date ? `In the return for ${monthName(r.ret_date.slice(0, 7))}` : "Moved to another month's return in Tally";
  return `<section class="page gsec"><button class="row" data-open="moved" aria-expanded="false"><div class="main"><div class="name">Moved between returns <span class="cnt2">${m.out.length + m.in.length}</span></div>
    <div class="meta">${m.out.length ? `${m.out.length} dated ${monthName(month)} but in another return` : ""}${m.out.length && m.in.length ? " · " : ""}${m.in.length ? `${m.in.length} from other months included here` : ""}</div></div><span class="chev"></span></button>
    <div id="g_moved" hidden>${m.out.map((r) => row(r, where(r))).join("")}${m.in.map((r) => row(r, "Moved into this month's return in Tally")).join("")}</div></section>`;
}

/* ---------------------------------------------------------------- GSTR-3B (table 3.1 and 3.2 for now) */
async function vGstr3b(month) {
  setTitle(true);
  if (!month) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); month = d.toISOString().slice(0, 7); }
  const d = await api(cpath("gstr_three", { month }));
  const H = ["IGST", "CGST", "SGST", "Cess"], R = d.t31, T = d.tally;
  const money = (v) => rupees(v || 0);
  const line = (k, v, cls = "") => `<div class="g3r ${cls}"><span>${k}</span><span>${v}</span></div>`;
  const figs = (x, heads = H) => `${x.taxable === undefined ? "" : line("Taxable value", money(x.taxable))}${heads.filter((h) => h !== "Cess" || Math.abs(x[h] || 0) > 0.004).map((h) => line(h === "SGST" ? "SGST / UTGST" : h, money(x[h]))).join("")}`;
  const badge = (x) => !x.vs_tally ? "" : x.vs_tally.ok ? '<span class="g1ok">✓ matches Tally</span>'
    : `<span class="g1bad">✗ differs from Tally: ${x.vs_tally.diffs.map((f) => `${f} ${rupees(x.vs_tally[f] || 0)}`).join(", ")}</span>`;
  const table = (rows, cols) => rows.length ? `<div class="tscroll"><table class="gt g1t"><tr>${cols.map(([, lab]) => `<th>${lab}</th>`).join("")}</tr>
    ${rows.map((r) => `<tr>${cols.map(([k, , f]) => `<td>${f ? f(r[k], r) : h(String(r[k] ?? ""))}</td>`).join("")}</tr>`).join("")}</table></div>` : "";
  const sec = (key, title, x, body, meta) => {
    const empty = !Math.abs(x.taxable || 0) && !H.some((h) => Math.abs(x[h] || 0) > 0.004);
    return `<section class="page gsec g1 ${empty ? "g1empty" : ""}"><button class="row" data-open="${key}" aria-expanded="false" ${empty && !body ? "disabled" : ""}>
      <div class="main"><div class="name">${title}</div>
      <div class="meta">${empty ? "Nothing this month" : meta || `Taxable ${money(x.taxable)}${x.tax ? ` · tax ${money(x.tax)}` : ""}`}</div>${badge(x)}</div>${empty && !body ? "" : '<span class="chev"></span>'}</button>
      <div id="g_${key}" hidden><div class="g3" style="padding:0 16px 8px">${figs(x, x.heads || H)}</div>${body || ""}</div></section>`;
  };
  const partsOf = (x) => x.parts.length ? `<div class="setgroup" style="margin:4px 16px">Made up of</div>${table(x.parts, [["label", "From GSTR-1"], ["taxable", "Taxable", money], ["IGST", "IGST", money], ["CGST", "CGST", money], ["SGST", "SGST", money]])}
    <p class="hint" style="margin:4px 16px 10px"><a href="#/gstr1/${month}">Open GSTR-1 for ${monthName(month)}</a> to see the invoices.</p>` : "";
  const jrow = (r) => `<a class="row" href="#/voucher/${r.id}"><div class="main"><div class="name">${h(r.nature || r.vtype)}</div>
    <div class="meta">${h(r.vtype)} ${h(r.number)}, ${fdate(r.date)}${r.party ? " · " + h(r.party) : ""}</div>${r.taxable ? `<div class="meta">Taxable ${money(r.taxable)}</div>` : ""}</div>
    <div class="end"><b>${money(r.tax)}</b><div class="meta">${H.filter((x) => Math.abs(r[x]) > 0.004).map((x) => `${x} ${money(r[x])}`).join("<br>")}</div></div></a>`;
  const t32 = (k) => { const x = d.t32[k]; return sec("32" + k, x.label, { ...x, heads: ["IGST"] },
    table(x.rows, [["pos", "Place of supply"], ["taxable", "Taxable", money], ["IGST", "IGST", money]]), x.rows.length ? `Taxable ${money(x.taxable)} · IGST ${money(x.IGST)} · ${x.rows.length} state${x.rows.length === 1 ? "" : "s"}` : ""); };
  const liab = H.reduce((a, x) => a + (R.a[x] || 0) + (R.b[x] || 0) + (R.d[x] || 0), 0);
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">GSTR-3B</h1>
    <div class="monthnav"><button class="btn ic" id="mprev" aria-label="Previous month">‹</button><b>${monthName(month)}</b><button class="btn ic" id="mnext" aria-label="Next month">›</button></div>
    <section class="herocards">
      <div class="bold nil"><div class="label">3.1 Supplies</div><div class="big">${short(d.total31.taxable)}</div><div class="go">taxable value, (a) to (e)</div></div>
      <div class="bold out"><div class="label">Tax payable in 3.1</div><div class="big">${short(liab)}</div><div class="go">${H.filter((x) => d.total31[x]).map((x) => `${x} ${short(d.total31[x])}`).join(" · ") || "no tax"}</div></div></section>
    ${T ? `<p class="hint" style="margin:0 4px 10px">Compared with Tally's GSTR-3B uploaded ${new Date(T.at * 1000).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}. Each row shows ✓ when its taxable value and tax agree with Tally's.${T.detailed ? "" : " That file has only the 3.1 total: in Tally open 3.1 in detail (Alt+F5) before exporting, to compare each row."}</p>` : ""}
    ${movedCard(d.moved, month)}
    <div class="setgroup">3.1 Tax on outward and reverse charge inward supplies</div>
    <p class="hint" style="margin:0 4px 8px">${d.vs_gstr1.ok ? '<span class="g1ok">✓ tax agrees with GSTR-1</span>' : `<span class="g1bad">✗ tax differs from GSTR-1: ${H.filter((x) => d.vs_gstr1[x]).map((x) => `${x} ${money(d.vs_gstr1[x])}`).join(", ")}</span>`} (3.1(a) and (b), less advances, against the sales tables of <a href="#/gstr1/${month}">GSTR-1</a>)${d.total31.vs_tally ? ` · 3.1 in total: ${badge(d.total31)}` : ""}</p>
    ${sec("a", "(a) " + R.a.label, R.a, partsOf(R.a))}
    ${sec("b", "(b) " + R.b.label, R.b, partsOf(R.b))}
    ${sec("c", "(c) " + R.c.label, R.c, partsOf(R.c), R.c.taxable ? `Value ${money(R.c.taxable)}` : "")}
    ${sec("d", "(d) " + R.d.label, R.d, R.d.list.length ? `<div class="setgroup" style="margin:4px 16px">The tax liability journals in Tally</div>${R.d.list.map(jrow).join("")}` : "", R.d.count ? `Taxable ${money(R.d.taxable)} · tax ${money(R.d.tax)} · ${R.d.count} journal${R.d.count === 1 ? "" : "s"}` : "")}
    ${sec("e", "(e) " + R.e.label, R.e, partsOf(R.e), R.e.taxable ? `Value ${money(R.e.taxable)}` : "")}
    <div class="setgroup">3.2 Of the supplies in 3.1(a), inter-state supplies</div>
    ${t32("unreg")}${t32("comp")}${t32("uin")}
    <div class="setgroup">4 Eligible ITC</div>
    <p class="hint" style="margin:0 4px 8px">${d.vs_rcm.ok ? '<span class="g1ok">✓ 4A(3) agrees with 3.1(d)</span>' : '<span class="g1bad">✗ 4A(3) differs from 3.1(d)</span>'} (the credit taken on reverse charge purchases is the tax paid on them)</p>
    ${sec("4a", "A. ITC available (whether in full or part)", { ...d.total4a, heads: H }, "", `Credit ${money(d.total4a.tax)}`)}
    ${["1", "2", "3", "4", "5"].map((k) => { const x = d.t4a[k]; return sec("4a" + k, `(${k}) ${x.label}`, { ...x, heads: H },
      x.list.length ? x.list.map(jrow).join("") : "", x.count ? `Credit ${money(x.tax)} · ${x.count} voucher${x.count === 1 ? "" : "s"}` : ""); }).join("")}
    ${sec("4b", "B. ITC reversed", { ...d.t4.b, heads: H }, "", `Reversed ${money(d.t4.b.tax)}`)}
    ${[["b1", "(1)"], ["b2", "(2)"]].map(([k, n]) => { const x = d.t4[k]; return sec("4" + k, `${n} ${x.label}`, { ...x, heads: H },
      x.list.length ? x.list.map(jrow).join("") : "", x.count ? `Reversed ${money(x.tax)} · ${x.count} journal${x.count === 1 ? "" : "s"}` : ""); }).join("")}
    ${sec("4c", "C. Net ITC available (A) − (B)", { ...d.t4.c, heads: H }, "", `Net credit ${money(d.t4.c.tax)}`)}
    <div class="setgroup">D. Other details (for information)</div>
    ${[["d1", "(1)"], ["d2", "(2)"]].map(([k, n]) => { const x = d.t4[k]; return sec("4" + k, `${n} ${x.label}`, { ...x, heads: H },
      x.list.length ? x.list.map(jrow).join("") : "", x.count ? `${money(x.tax)} · ${x.count} journal${x.count === 1 ? "" : "s"}` : ""); }).join("")}
    <div class="setgroup">5 Exempt, nil rated and non-GST inward supplies</div>
    ${["1", "2"].map((k) => { const x = d.t5[k]; return sec("5" + k, `(${k}) ${x.label}`, { taxable: x.taxable, heads: [] },
      `<div class="g3" style="padding:0 16px 8px">${line("Inter-state supplies", money(x.inter))}${line("Intra-state supplies", money(x.intra))}</div>${x.list.map(jrow).join("")}`,
      x.count ? `Value ${money(x.taxable)} · ${x.count} bill${x.count === 1 ? "" : "s"}` : ""); }).join("")}
    <div class="setgroup">6.1 Interest, late fee, penalty and others</div>
    ${["i", "l", "p", "o"].map((k) => { const x = d.t61[k]; return sec("61" + k, x.label, { ...x, heads: H },
      (x.other ? `<div class="g3" style="padding:0 16px 8px">${line("Tax head not known (name the ledger IGST, CGST, SGST or Cess)", money(x.other))}</div>` : "") + x.list.map(jrow).join(""),
      x.count ? `Paid ${money(x.tax)} · ${x.count} voucher${x.count === 1 ? "" : "s"}` : ""); }).join("")}
    <details class="page addq" style="padding:0 16px"><summary class="row"><b>${T ? "Compare with Tally again" : "Compare with Tally's GSTR-3B"}</b></summary>
      <form class="form" id="g3f" style="padding:0 0 12px"><p class="hint" style="margin:0">In Tally open GSTR-3B for ${monthName(month)}, press Alt+F5 for the detailed view, then Alt+E, choose XML (Data Interchange), and upload the file here. Each row then shows whether it matches Tally.</p>
      <input type="file" id="g3file" accept=".xml,text/xml,application/xml" required><button class="btn primary" type="submit">Upload and compare</button>${T ? ' <button class="btn" type="button" id="g3del">Remove Tally\'s file</button>' : ""}<p class="hint" id="g3msg"></p></form></details>
    <p class="hint" style="margin:0 4px 14px">3.1(a), (b), (c), (e) and 3.2 come from the GSTR-1 tables of the month. 3.1(d) is the liability side of the Stat Adjustment journals in Tally (Increase of Tax Liability, for purchases under reverse charge or from unregistered dealers). 3.2 counts buyers by their registration type in Tally (Unregistered, Composition, UIN Holders). 4(A) is the credit taken in the month: GST on purchase bills (less purchase returns), on expenses with GST, and the input side of the Stat Adjustment journals (Increase of Input Tax Credit), under the row their Additional Details name (import of goods or services, reverse charge, ISD). 4(B) is the Stat Adjustment journals that reverse credit (Reversal / Decrease of Input Tax Credit): rules 38, 42, 43 or section 17(5) when their Additional Details say so, otherwise Others. 4(D)(1) is a journal taking back credit reversed earlier (its Additional Details say reclaim; it's in 4(A)(5) too); 4(D)(2) is journals marked section 16(4) or place of supply. Table 5 is the purchase bills without GST: from composition dealers, and exempt or nil rated items (or purchase ledgers named exempt or nil rated), and non-GST; inter-state when the supplier's state isn't yours. 6.1 is what was paid on the GST ledgers for interest, late fee, penalty and other charges. Check, then file from Tally or the GST portal.</p>`;
  view.querySelectorAll("[data-open]").forEach((b) => b.onclick = () => { const x = $("#g_" + b.dataset.open); if (!x) return; x.hidden = !x.hidden; b.setAttribute("aria-expanded", String(!x.hidden)); });
  $("#mprev").onclick = () => { location.hash = `#/gstr3b/${monthShift(month, -1)}`; };
  $("#mnext").onclick = () => { location.hash = `#/gstr3b/${monthShift(month, 1)}`; };
  $("#g3f").onsubmit = async (e) => {
    e.preventDefault();
    const file = $("#g3file").files[0]; if (!file) return;
    $("#g3msg").textContent = "Reading the file…";
    try {
      const r = await fetch(cpath(`gstr_three_tally/${month}`), { method: "POST", body: file, credentials: "same-origin" });
      let j = {}; try { j = await r.json(); } catch (_) { j = { error: `The server didn't take the file (error ${r.status}). Try again, or send me the file.` }; }
      if (!r.ok || j.error) throw new Error(j.error || "Couldn't read the file.");
      route();
    } catch (err) { $("#g3msg").textContent = err.message; }
  };
  if ($("#g3del")) $("#g3del").onclick = async () => { await api(cpath(`gstr_three_tally/${month}/delete`), { method: "POST", body: "{}" }); route(); };
}

/* ---------------------------------------------------------------- e-invoice and e-way bill status */
/* is an e-way bill / e-invoice needed for this voucher, and has it one: Bahi's own check (Tally doesn't make it) */
function gstNeedCard(n) {
  const line = (label, need, has, why) => `<div class="gneed"><span class="gtag ${has ? "ok" : need ? "bad" : "no"}">${has ? "✓ Made" : need ? "Needed" : "Not needed"}</span>
    <div><b>${label}</b><div class="meta">${h(why)}</div></div></div>`;
  return `<section class="page"><div class="block-title">e-Way Bill and e-Invoice check</div><div class="info">
    ${line("e-Way Bill", n.ewb, n.has_ewb, n.ewb_why)}${line("e-Invoice (IRN)", n.irn, n.has_irn, n.irn_why)}
    <div class="meta" style="margin-top:6px">Bahi's check by the GST rules: exempt and nil-rated goods are left out of the value, and a bill with only such goods needs neither. Make them in Tally. <a href="#/einvoice">Limits and settings</a></div></div></section>`;
}
async function vEinvoice(month) {
  setTitle(true);
  if (!month) month = new Date().toISOString().slice(0, 7);
  const d = await api(cpath("einvoice", { month }));
  const st = d.settings;
  const row = (r, note) => `<a class="row" href="#/voucher/${r.id}"><div class="main"><div class="name">${h(r.party || r.vtype)}</div>
    <div class="meta">${h(r.vtype)} ${h(r.number)}, ${fdate(r.date)}${r.gstin ? " · " + h(r.gstin) : ""}</div>${note ? `<div class="meta od">${note}</div>` : ""}</div>
    <div class="end"><b>${rupees(r.value)}</b></div></a>`;
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">E-invoice and e-way bills</h1>
    <div class="monthnav"><button class="btn ic" id="mprev" aria-label="Previous month">‹</button><b>${monthName(month)}</b><button class="btn ic" id="mnext" aria-label="Next month">›</button></div>
    <section class="herocards">
      <div class="bold ${d.need_irn.length ? "out" : "in"}"><div class="label">Need an e-invoice</div><div class="big">${d.need_irn.length}</div><div class="go">${d.uses_einvoice ? `${d.with_irn} of ${d.b2b} B2B have one` : "you don't issue e-invoices"}</div></div>
      <div class="bold ${d.need_ewb.length ? "out" : "in"}"><div class="label">Need an e-way bill</div><div class="big">${d.need_ewb.length}</div><div class="go">${d.with_ewb} have one</div></div></section>
    ${d.uses_einvoice ? `<div class="setgroup">Sales to registered buyers without an e-invoice (IRN)</div>
      <section class="page">${d.need_irn.map((r) => row(r, r.age > 25 ? `${r.age} days old: e-invoices must be made within 30 days of the invoice date (for turnover over ₹10 crore)` : "")).join("") || '<div class="empty">Every B2B sale has an e-invoice. 👍</div>'}</section>` : ""}
    <div class="setgroup">Sales that need an e-way bill and have none</div>
    <section class="page">${d.need_ewb.map((r) => row(r, `<span style="color:var(--ink-3)">${h(r.ewb_why)}</span>`)).join("") || '<div class="empty">None. 👍</div>'}</section>
    ${d.skip.length ? `<div class="setgroup">Big bills that need no e-way bill or e-invoice</div>
      <section class="page">${d.skip.map((r) => row(r, `<span style="color:var(--ink-3)">${h(r.skip_ewb ? r.ewb_why : r.irn_why)}</span>`)).join("")}</section>` : ""}
    <div class="setgroup">The rules Bahi uses</div>
    <section class="page"><form class="form" id="einvset" style="padding-top:12px">
      <p class="hint" style="margin:0"><b>e-Way bill</b>: when the goods are worth more than the limit, with tax: ${rupees(st.inter)} between states; within ${h(st.state || "your state")}, the state's own limit${(st.state || "").toLowerCase() === "rajasthan" ? " (₹1,00,000 between cities, ₹2,00,000 within one city)" : ""}. Exempt, nil-rated and non-GST goods (fresh produce, petrol, diesel, liquor and the like) are left out of the value, and a bill with only such goods needs no e-way bill at all. Services need none.</p>
      <label>Limit within the state (₹)<input name="intra" type="number" min="1000" step="1000" inputmode="numeric" value="${st.intra}" placeholder="${st.intra_default}"><span class="hint">Usual for ${h(st.state || "most states")}: ${rupees(st.intra_default)}. Raise it if your state allows more for goods that stay within your city.</span></label>
      <p class="hint" style="margin:0"><b>e-Invoice</b>: for businesses over ₹5 crore turnover, on tax invoices and notes to registered buyers and exports. A bill of supply (only exempt goods) and sales to unregistered buyers need none.</p>
      <label>My business issues e-invoices<select name="einvoice"><option value="auto" ${st.einvoice === "auto" ? "selected" : ""}>Automatic: yes if any voucher in Tally has one${d.found_irn ? " (found)" : " (none found)"}</option>
        <option value="yes" ${st.einvoice === "yes" ? "selected" : ""}>Yes</option><option value="no" ${st.einvoice === "no" ? "selected" : ""}>No</option></select></label>
      <button class="btn primary" type="submit">Save</button><div class="msg" id="einvmsg" role="status"></div>
      <p class="hint" style="margin:0">A guide by the GST rules (CGST rule 138 for e-way bills); Tally doesn't check this itself. Ask your CA if unsure.</p></form></section>`;
  $("#einvset").onsubmit = async (e) => {
    e.preventDefault();
    const r = await fetch(cpath("einv_settings"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ intra: e.target.intra.value, einvoice: e.target.einvoice.value }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { $("#einvmsg").textContent = j.error || "Couldn't save."; return; }
    toast("Saved."); vEinvoice(month).catch(fail);
  };
  $("#mprev").onclick = () => { location.hash = `#/einvoice/${monthShift(month, -1)}`; };
  $("#mnext").onclick = () => { location.hash = `#/einvoice/${monthShift(month, 1)}`; };
}

/* ---------------------------------------------------------------- TDS and TCS */
async function vTds() {
  setTitle(true);
  const d = await api(cpath("tds", S.tdsP ? { from: S.tdsP[0], to: S.tdsP[1] } : {}));
  const head = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">TDS and TCS</h1>`;
  if (d.none) { view.innerHTML = head + '<section class="page"><div class="empty">No TDS or TCS ledgers in Tally (ledgers with type of duty TDS/TCS, or with TDS or TCS in their name).</div></section>'; return; }
  const mon = (m) => monthName(m);
  view.innerHTML = head + `<p class="subtitle">${fdate(d.from)} to ${fdate(d.to)}</p>
    <section class="herocards">
      <div class="bold nil"><div class="label">Deducted / collected</div><div class="big">${short(d.total)}</div><div class="go">paid ${short(d.paid)}</div></div>
      <div class="bold ${d.balance > 1 ? "out" : "in"}"><div class="label">Still to pay now</div><div class="big">${short(Math.max(0, d.balance))}</div><div class="go">balance of the TDS/TCS ledgers</div></div></section>
    <div class="setgroup">Month by month</div><section class="page">${d.months.map((m) => `<div class="row"><div class="main"><div class="name">${mon(m.month)}</div>
      <div class="meta">${m.TDS ? `TDS ${rupees(m.TDS)}` : ""}${m.TDS && m.TCS ? " · " : ""}${m.TCS ? `TCS ${rupees(m.TCS)}` : ""}${m.paid ? ` · paid ${rupees(m.paid)}` : ""}</div>
      <div class="meta ${m.late ? "od" : ""}">Due ${fdate(m.due)}${m.left > 1 ? `, ${rupees(m.left)} not paid${m.late ? " (late: interest applies)" : ""}` : m.left < -1 ? `, ${rupees(-m.left)} paid more` : ", paid"}</div></div></div>`).join("") || '<div class="empty">Nothing deducted in this period.</div>'}</section>
    <div class="setgroup">By section (ledger)</div><section class="page">${d.ledgers.map((l) => `<a class="row" href="#/ledger/${enc(l.ledger)}"><div class="main"><div class="name">${h(l.ledger)}</div><div class="meta">${l.kind}, ${l.count} entr${l.count === 1 ? "y" : "ies"}</div></div><div class="end"><b>${rupees(l.amount)}</b></div></a>`).join("") || '<div class="empty">None.</div>'}</section>
    <div class="setgroup">By party</div><section class="page">${d.parties.slice(0, 100).map((p) => `<a class="row" href="#/ledger/${enc(p.party)}"><div class="main"><div class="name">${h(p.party || "(no party)")}</div><div class="meta">${h(p.ledger)}</div></div><div class="end"><b>${rupees(p.amount)}</b></div></a>`).join("") || '<div class="empty">None.</div>'}</section>
    ${d.receivable.length ? `<div class="setgroup">Deducted by your customers (check with Form 26AS)</div><section class="page">${d.receivable.map((p) => `<div class="row"><div class="main"><div class="name">${h(p.party)}</div><div class="meta">${p.count} entr${p.count === 1 ? "y" : "ies"}</div></div><div class="end"><b>${rupees(p.amount)}</b></div></div>`).join("")}</section>` : ""}
    <p class="hint" style="margin:0 4px 14px">From Tally's TDS and TCS ledgers. A credit to them is tax deducted or collected; a payment to them from cash or bank is tax paid to the government. Due on the 7th of the next month (30 April for March). Returns (24Q, 26Q, 27EQ) are filed separately.</p>`;
}

/* ---------------------------------------------------------------- cheque register */
async function vCheques(tab) {
  setTitle(true);
  tab = tab === "out" ? "out" : "in";
  const d = await api(cpath("cheques"));
  const rows = d.cheques.filter((c) => c.kind === tab);
  const open = rows.filter((c) => ["pending", "deposited", "bounced"].includes(c.status)), done = rows.filter((c) => !open.includes(c));
  const when = (c) => c.days === 0 ? "today" : c.days === 1 ? "tomorrow" : c.days > 0 ? `in ${c.days} days` : `${-c.days} day${c.days === -1 ? "" : "s"} ago`;
  const stat = { pending: tab === "in" ? "to deposit" : "to be presented", deposited: "deposited, not cleared", cleared: "cleared", bounced: "bounced", cancelled: "cancelled" };
  const row = (c) => `<div class="row"><div class="main"><div class="name">${h(c.party)}</div>
      <div class="meta">No. ${h(c.number)}${c.bank ? ", " + h(c.bank) : ""} · ${fdate(c.date)} <b class="${c.late || c.status === "bounced" ? "od" : c.due ? "warn-t" : ""}">${["pending", "deposited"].includes(c.status) ? when(c) : ""}</b></div>
      <div class="meta">${stat[c.status]}${c.src === "tally" ? ` · in Tally: <a href="#/voucher/${c.vid}">${h(c.vtype)} ${h(c.vno)}</a>` : " · written down in Bahi"}${c.note ? " · " + h(c.note) : ""}</div>
      ${c.src === "bahi" && c.status !== "cancelled" ? `<div class="chips">${(c.status === "pending" ? ["deposited", "cleared", "bounced"] : c.status === "deposited" ? ["cleared", "bounced"] : c.status === "bounced" ? ["pending", "cancelled"] : ["pending"]).map((st) => `<button class="chip" data-st="${st}" data-id="${c.id}">${st === "pending" ? "Not yet" : st[0].toUpperCase() + st.slice(1)}</button>`).join("")}<button class="chip" data-st="delete" data-id="${c.id}">Delete</button></div>` : ""}</div>
    <div class="end"><b>${rupees(c.amount)}</b></div></div>`;
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Cheque register</h1>
    <div class="seg" role="tablist"><button data-t="in" aria-selected="${tab === "in"}">Received</button><button data-t="out" aria-selected="${tab === "out"}">Issued</button></div>
    <section class="page">${open.map(row).join("") || `<div class="empty">No ${tab === "in" ? "cheques to deposit" : "cheques waiting to be presented"}.</div>`}</section>
    <details class="page addq" style="padding:0 16px"><summary class="row"><b>+ Write down a ${tab === "in" ? "cheque received" : "cheque issued"}</b></summary>
      <form class="form" id="chf" style="padding:0 0 12px"><label>${tab === "in" ? "From" : "To"}<input name="party" required></label>
        <div class="two"><label>Cheque no.<input name="number" required inputmode="numeric"></label><label>Cheque date<input name="date" type="date" required></label></div>
        <div class="two"><label>Amount<input name="amount" required inputmode="decimal"></label><label>Bank<input name="bank"></label></div>
        <label>Note<input name="note"></label><button class="btn primary" type="submit">Save</button>
        <p class="hint">For post-dated cheques you're holding. It's only noted in Bahi: enter the receipt or payment in Tally when the cheque is deposited.</p></form></details>
    ${done.length ? `<div class="setgroup">Cleared and closed</div><section class="page">${done.slice(0, 60).map(row).join("")}</section>` : ""}
    <p class="hint" style="margin:0 4px 14px">Cheques from Tally come from the bank details on receipts and payments (cheque number and date). They show as cleared once the bank date is set in Tally's bank reconciliation. Home reminds you of cheques due within a week.</p>`;
  view.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => { location.hash = "#/cheques/" + b.dataset.t; });
  $("#chf").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try { await api(cpath("cheques"), { method: "POST", body: JSON.stringify({ ...f, kind: tab, amount: +String(f.amount).replace(/[^\d.]/g, "") }) }); toast("Saved."); route(); }
    catch (err) { toast(err.message); }
  };
  view.querySelectorAll("[data-st]").forEach((b) => b.onclick = async () => {
    if (b.dataset.st === "delete" && !confirm("Delete this cheque from the register?")) return;
    try { await api(cpath(`cheques/${b.dataset.id}/status`), { method: "POST", body: JSON.stringify({ status: b.dataset.st }) }); route(); } catch (err) { toast(err.message); }
  });
}

/* ---------------------------------------------------------------- stock count */
async function vCounts() {
  setTitle(true);
  const d = await api(cpath("stockcounts"));
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Stock count</h1>
    <form class="form" id="ncf"><label>New count<input name="name" placeholder="e.g. Godown, 31 March"></label><button class="btn primary" type="submit">Start counting</button></form>
    <section class="page">${d.counts.map((c) => `<a class="row" href="#/count/${c.id}"><div class="main"><div class="name">${h(c.name)}</div>
      <div class="meta">${c.items} item${c.items === 1 ? "" : "s"} counted · started ${new Date(c.started * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} by ${h(c.by)} · ${c.status === "open" ? "open" : "finished"}</div></div><span class="chev"></span></a>`).join("") || '<div class="empty">No counts yet.</div>'}</section>
    <p class="hint" style="margin:0 4px 14px">Count the shelves on your phone (type the quantity or scan barcodes) and see the difference from Tally's stock, item by item, with its value. Several people can count in the same count. Tally's stock isn't changed: make the stock journal in Tally for any difference.</p>`;
  $("#ncf").onsubmit = async (e) => {
    e.preventDefault();
    try { const c = await api(cpath("stockcount"), { method: "POST", body: JSON.stringify({ name: e.target.name.value }) }); location.hash = "#/count/" + c.id; } catch (err) { toast(err.message); }
  };
}

async function vCount(id, show) {
  setTitle(true);
  show = show || "all";
  const d = await api(cpath(`stockcount/${id}`));
  const open = d.status === "open";
  const q = (S.countQ || "").toLowerCase();
  let list = d.rows.filter((r) => !q || r.item.toLowerCase().includes(q));
  if (show === "left") list = list.filter((r) => r.counted == null);
  if (show === "diff") list = list.filter((r) => r.counted != null && Math.abs(r.diff) > 0.0005);
  const row = (r) => `<div class="row cnt"><div class="main"><div class="name">${h(r.item)}</div>
      <div class="meta">Tally ${nfq.format(r.tally)} ${h(r.unit)}${r.counted != null ? ` · counted ${nfq.format(r.counted)}${Math.abs(r.diff) > 0.0005 ? ` · <b class="${r.diff < 0 ? "od" : "in"}">${r.diff > 0 ? "+" : ""}${nfq.format(r.diff)} (${r.value < 0 ? "−" : "+"}${rupees(Math.abs(r.value))})</b>` : ' · <span class="in">matches</span>'}` : ""}</div></div>
      ${open ? `<input class="cntq" type="number" inputmode="decimal" min="0" step="any" placeholder="Qty" value="${r.counted ?? ""}" data-item="${h(r.item)}" aria-label="Counted quantity of ${h(r.item)}">` : `<div class="end">${r.counted != null ? nfq.format(r.counted) : "–"}</div>`}</div>`;
  const diffs = d.rows.filter((r) => r.counted != null && Math.abs(r.diff) > 0.0005);
  const text = `Stock count: ${d.name}\n` + diffs.map((r) => `${r.item}: Tally ${nfq.format(r.tally)}, counted ${nfq.format(r.counted)} ${r.unit} (${r.diff > 0 ? "+" : ""}${nfq.format(r.diff)})`).join("\n");
  view.innerHTML = `<div class="crumbs"><a href="#/count">Stock count</a></div><h1 class="title">${h(d.name)}</h1>
    <p class="subtitle">${d.counted} of ${d.total} items counted${d.differ ? `, ${d.differ} differ` : ""}${open ? "" : " · finished"}</p>
    <section class="herocards">
      <div class="bold ${d.short_value > 0.5 ? "out" : "nil"}"><div class="label">Short</div><div class="big">${short(d.short_value)}</div><div class="go">less than Tally, at cost</div></div>
      <div class="bold nil"><div class="label">Extra</div><div class="big">${short(d.extra_value)}</div><div class="go">more than Tally, at cost</div></div></section>
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input class="search" id="cq" type="search" placeholder="Find an item" value="${h(S.countQ || "")}">${open ? '<button class="btn" id="cscan" type="button">▥ Scan</button>' : ""}</div>
    <div class="seg" role="tablist"><button data-s="all" aria-selected="${show === "all"}">All</button><button data-s="left" aria-selected="${show === "left"}">Not counted</button><button data-s="diff" aria-selected="${show === "diff"}">Differences</button></div>
    <section class="page">${list.slice(0, 300).map(row).join("") || '<div class="empty">Nothing here.</div>'}</section>
    <div class="actions" style="margin:0 0 12px">${open ? '<button class="btn primary" id="cdone">Finish count</button>' : '<button class="btn" id="copen">Open again</button>'}
      ${diffs.length ? `<button class="btn" data-copy="${h(text)}">Copy differences</button><a class="btn wa" href="https://wa.me/?text=${enc(text)}" target="_blank" rel="noopener">${ICON.wa}Share</a>` : ""}
      <button class="btn" id="cdel">Delete</button></div>
    <p class="hint" style="margin:0 4px 14px">Tally's quantity is the current closing stock. Differences are valued at Tally's stock rate. Correct the stock in Tally with a stock journal or physical stock voucher, then sync.</p>`;
  const post = (sub, body) => api(cpath(`stockcount/${id}/${sub}`), { method: "POST", body: JSON.stringify(body) });
  view.querySelectorAll(".cntq").forEach((inp) => inp.onchange = async () => {
    try { await post("item", { item: inp.dataset.item, qty: inp.value === "" ? null : +inp.value }); const y = window.scrollY; await vCount(id, show); window.scrollTo(0, y); } catch (err) { toast(err.message); }
  });
  $("#cq").oninput = (e) => { S.countQ = e.target.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => vCount(id, show).then(() => { const x = $("#cq"); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }), 250); };
  view.querySelectorAll("[data-s]").forEach((b) => b.onclick = () => { location.hash = `#/count/${id}/${b.dataset.s}`; });
  if ($("#cscan")) $("#cscan").onclick = async () => {
    const map = await barcodeMap();
    for (;;) {
      const code = await scanCode("Scan an item to count");
      if (!code) return;
      const item = map[code];
      if (!item) { toast("That barcode isn't linked to an item yet (Stock, Scan to link it)."); return; }
      const cur = d.rows.find((r) => r.item === item);
      const v = prompt(`${item}\nTally: ${nfq.format(cur?.tally || 0)} ${cur?.unit || ""}. How many are there?`, cur?.counted ?? "");
      if (v === null) break;
      try { await post("item", { item, qty: v === "" ? null : +v }); } catch (err) { toast(err.message); break; }
    }
    vCount(id, show);
  };
  if ($("#cdone")) $("#cdone").onclick = async () => { await post("status", { status: "done" }); route(); };
  if ($("#copen")) $("#copen").onclick = async () => { await post("status", { status: "open" }); route(); };
  $("#cdel").onclick = async () => { if (!confirm(`Delete the count "${d.name}"?`)) return; await post("status", { status: "delete" }); location.hash = "#/count"; };
  view.querySelectorAll("[data-copy]").forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast("Copied."); } catch (e) { toast("Couldn't copy here."); } });
}

/* ---------------------------------------------------------------- year-end checklist */
async function vYearEnd() {
  setTitle(true);
  const d = await api(cpath("yearend"));
  const icon = { ok: "✅", warn: "⚠️", info: "🔎" };
  const val = (v) => typeof v === "number" ? rupees(v) : h(v || "");
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Year-end checklist</h1>
    <p class="subtitle">The year closes on ${fdate(d.fy_end)}${d.days_left >= 0 ? `, in ${d.days_left} day${d.days_left === 1 ? "" : "s"}` : ""}. ${d.warn ? `${d.warn} to fix` : "Nothing to fix"}${d.info ? `, ${d.info} to look at` : ""}.</p>
    ${d.checks.map((c, i) => `<section class="page gsec ye ye-${c.status}"><button class="row" data-open="${i}" aria-expanded="false" ${c.rows.length ? "" : "disabled"}>
      <span class="ye-i">${icon[c.status]}</span><div class="main"><div class="name">${h(c.title)}${c.count ? ` <span class="cnt2">${c.count}</span>` : ""}</div><div class="meta">${h(c.detail)}</div></div>${c.rows.length ? '<span class="chev"></span>' : ""}</button>
      <div id="ye_${i}" hidden>${c.rows.map((r) => `<div class="row"><div class="main"><div class="name">${h(r.name)}</div>${r.note ? `<div class="meta">${h(r.note)}</div>` : ""}</div><div class="end">${val(r.value)}</div></div>`).join("")}
        ${c.count > c.rows.length ? `<div class="meta" style="padding:6px 16px">and ${c.count - c.rows.length} more</div>` : ""}
        ${c.link ? `<div class="actions" style="padding:6px 14px 12px"><a class="btn" href="${c.link}">Open</a></div>` : ""}</div></section>`).join("")}
    <p class="hint" style="margin:0 4px 14px">Bahi only reads your Tally data: make any corrections in Tally, then sync. Go through this with your CA before closing the books.</p>`;
  view.querySelectorAll("[data-open]").forEach((b) => b.onclick = () => { const x = $("#ye_" + b.dataset.open); x.hidden = !x.hidden; b.setAttribute("aria-expanded", String(!x.hidden)); });
}

/* ---------------------------------------------------------------- staff activity (owner) */
async function vActivity(who) {
  setTitle(true);
  who = who ? decodeURIComponent(who) : "";
  const d = await api("/api/activity" + (who ? "?user=" + enc(who) : ""));
  let last = "";
  const rows = d.items.map((r) => {
    const t = new Date(r.t * 1000), day = t.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    const hd = day !== last ? `</section><div class="setgroup">${day}</div><section class="page">` : "";
    last = day;
    return hd + `<div class="row"><div class="main"><div class="name">${h(r.text)}</div><div class="meta">${h(r.user)}${r.company ? " · " + h(r.company) : ""}</div></div>
      <div class="end meta">${t.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</div></div>`;
  }).join("");
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Staff activity</h1>
    <form class="form"><label>Person<select id="actwho"><option value="">Everyone</option>${d.people.map((p) => `<option ${p === who ? "selected" : ""}>${h(p)}</option>`).join("")}</select></label></form>
    <section class="page">${rows || '<div class="empty">Nothing yet. Every entry, reminder, quotation and change made in the app shows here.</div>'}</section>
    <p class="hint" style="margin:0 4px 14px">Only you, the owner, see this. Viewing reports isn't listed, only changes and logins. The newest 5,000 are kept.</p>`;
  $("#actwho").onchange = (e) => { location.hash = "#/activity" + (e.target.value ? "/" + enc(e.target.value) : ""); };
}

/* ---------------------------------------------------------------- sales target (Home card) */
function targetCard(t) {
  const set = S.me.owner ? `<button class="linkbtn" onclick="setTarget()">${t.target ? "Change" : "Set a monthly sales target"}</button>` : "";
  if (!t.target) return S.me.owner ? `<p class="hint" style="margin:-4px 4px 12px">${set}</p>` : "";
  const pct = Math.min(100, t.pct);
  return `<section class="page tgt"><div class="tgt-h"><b>Sales target</b><span>${short(t.sales)} of ${short(t.target)}</span></div>
    <div class="tgt-bar"><i style="width:${pct}%" class="${t.on_track ? "ok" : "late"}"></i><s style="left:${(t.day / t.days_in_month * 100).toFixed(1)}%"></s></div>
    <div class="tgt-f"><span>${t.pct}% done${t.pct >= 100 ? " 🎉" : t.on_track ? ", on track" : ", behind"}</span>
    <span>${t.pct >= 100 ? "" : `${short(t.need_per_day)} a day for ${t.days_left} day${t.days_left === 1 ? "" : "s"}`}</span></div>
    <div class="tgt-f">${set}</div></section>`;
}
async function setTarget() {
  const t = await api(cpath("target"));
  const v = prompt("Sales target for every month (₹). Leave empty to remove it.", t.monthly || "");
  if (v === null) return;
  try {
    await api("/api/target", { method: "POST", body: JSON.stringify({ cid: S.cid, monthly: +String(v).replace(/[^\d.]/g, "") || 0 }) });
    toast("Target saved."); route();
  } catch (e) { toast(e.message); }
}

/* ---------------------------------------------------------------- cash flow forecast */
async function vCashflow() {
  setTitle(true);
  const d = await api(cpath("cashflow"));
  const vals = d.series.map((x) => x.balance), pad = (Math.max(...vals) - Math.min(...vals)) * 0.15 || Math.abs(vals[0]) * 0.1 || 1;
  const lo = Math.min(...vals) - pad, hi = Math.max(...vals) + pad, span = hi - lo;
  const W = 320, Hh = 120, X = (i) => (i / (d.series.length - 1)) * W, Y = (v) => Hh - ((v - lo) / span) * Hh;
  const path = d.series.map((x, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(x.balance).toFixed(1)}`).join("");
  const li = d.series.findIndex((x) => x.day === d.low.day);
  const chart = `<svg viewBox="-4 -8 ${W + 8} ${Hh + 26}" class="cfchart" role="img" aria-label="Expected cash and bank balance">
    ${lo < 0 && hi > 0 ? `<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" class="zero"/><text x="${W}" y="${Y(0) - 4}" text-anchor="end">₹0</text>` : ""}
    <text x="0" y="${Y(vals[0]) - 8}">${short(vals[0])}</text><path d="${path}" class="ln"/>
    <text x="${X(li)}" y="${Y(d.low.balance) - 10}" text-anchor="${li > d.series.length * 0.7 ? "end" : "middle"}">${short(d.low.balance)}</text>
    <circle cx="${X(li)}" cy="${Y(d.low.balance)}" r="4" class="${d.low.balance < 0 ? "neg" : "lo"}"/>
    <text x="0" y="${Hh + 16}">Today</text><text x="${W}" y="${Hh + 16}" text-anchor="end">${fdate(d.series[d.series.length - 1].day)}</text></svg>`;
  const busy = d.series.filter((x) => x.in > 0.5 || x.out > 0.5);
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Cash flow forecast</h1>
    <p class="subtitle">Next ${d.days} days</p>
    <section class="herocards">
      <div class="bold nil"><div class="label">Cash and bank today</div><div class="big">${short(d.now)}</div><div class="go">${d.accounts.length} account${d.accounts.length === 1 ? "" : "s"}</div></div>
      <div class="bold ${d.low.balance < 0 ? "out" : "in"}"><div class="label">Lowest point</div><div class="big">${short(d.low.balance)}</div><div class="go">${fdate(d.low.day)}</div></div></section>
    <section class="page" style="padding:14px 12px 6px">${chart}</section>
    <section class="page g3"><div class="g3h"><b>Over the next ${d.days} days</b><span>From bills with a due date in Tally, and your usual expenses</span></div>
      <div class="g3r"><span>Customers' bills falling due</span><span class="in">+ ${rupees(d.in_total)}</span></div>
      <div class="g3r"><span>Suppliers' bills falling due</span><span class="od">− ${rupees(d.out_total)}</span></div>
      <div class="g3r"><span>Usual expenses (${rupees(d.exp_per_day)} a day)</span><span class="od">− ${rupees(d.exp_total)}</span></div>
      <div class="g3r g3t"><span>Expected on ${fdate(d.series[d.series.length - 1].day)}</span><span>${rupees(d.end)}</span></div></section>
    ${d.overdue_in > 0.5 || d.overdue_out > 0.5 ? `<section class="page g3"><div class="g3h"><b>Already overdue (not counted above)</b><span>These may come in or go out at any time</span></div>
      ${d.overdue_in > 0.5 ? `<a class="g3r" href="#/collect"><span>To receive, ${d.overdue_in_n} bill${d.overdue_in_n === 1 ? "" : "s"}</span><span class="in">+ ${rupees(d.overdue_in)}</span></a>` : ""}
      ${d.overdue_out > 0.5 ? `<a class="g3r" href="#/dues/payable"><span>To pay, ${d.overdue_out_n} bill${d.overdue_out_n === 1 ? "" : "s"}</span><span class="od">− ${rupees(d.overdue_out)}</span></a>` : ""}</section>` : ""}
    ${busy.length ? `<div class="setgroup">Day by day</div><section class="page">${busy.map((x) => `<div class="row"><div class="main"><div class="name">${fdate(x.day)}</div>
      <div class="meta">${x.in > 0.5 ? `<span class="in">+${short(x.in)} in</span> ` : ""}${x.out > 0.5 ? `<span class="od">−${short(x.out)} out</span>` : ""}</div></div>
      <div class="end"><div class="${x.balance < 0 ? "od" : ""}"><b>${short(x.balance)}</b></div><div class="meta">balance</div></div></div>`).join("")}</section>` : ""}
    <p class="hint" style="margin:0 4px 14px">A guide, not a promise. It starts from your cash and bank balances in Tally, adds customers' bills on their due dates, takes away suppliers' bills on theirs, and takes away your average daily spending of the last 90 days (payments other than to suppliers). Bills without a credit period count on their bill date.</p>`;
}

/* ---------------------------------------------------------------- customers who stopped buying */
async function vLost() {
  setTitle(true);
  const d = await api(cpath("lostcust"));
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Customers who stopped buying</h1>
    <p class="subtitle">${d.customers.length ? `${d.customers.length} customer${d.customers.length === 1 ? "" : "s"}, ${short(d.total)} of sales in the last year` : ""}</p>
    <section class="page">${d.customers.map((r) => {
      const ph = digits(r.phone), msg = `Namaste ${r.party}, it's been a while since your last order with ${co}. We have fresh stock and would be glad to serve you again. Please let us know what you need.`;
      return `<div class="row"><a class="main" href="#/ledger/${enc(r.party)}"><div class="name">${h(r.party)}</div>
        <div class="meta">Last bought ${fdate(r.last)}, <b class="od">${r.days} days ago</b>. Usually every ${r.usual} day${r.usual === 1 ? "" : "s"}</div>
        <div class="meta">${r.bills} bills, ${short(r.value)} in the last year${r.balance > 0.5 ? `, owes ${short(r.balance)}` : ""}</div></a>
        <div class="end"><a class="btn small wa" href="https://wa.me/${ph}?text=${enc(msg)}" target="_blank" rel="noopener" aria-label="WhatsApp">${ICON.wa}</a>
          ${ph ? `<a class="btn small" href="tel:+${ph}" aria-label="Call">📞</a>` : ""}</div></div>`;
    }).join("") || '<div class="empty">Every regular customer has bought recently. 👍</div>'}</section>
    <p class="hint" style="margin:0 4px 14px">Customers with 3 or more bills in the last year who haven't bought for more than twice their usual gap between bills, and at least 30 days. Biggest buyers first.</p>`;
}

/* ---------------------------------------------------------------- month-end statements */
async function vStatements() {
  setTitle(true);
  const d = await api(cpath("statements"));
  const mon = new Date(d.month + "-01T00:00").toLocaleString("en-IN", { month: "long", year: "numeric" });
  const msg = (r) => `Dear ${r.party},\nYour account with ${d.company} shows ${rupees(r.balance)} due as on ${fdate(new Date().toISOString().slice(0, 10))}.${r.url ? `\nSee your full statement and bills here: ${r.url}` : ""}\nPlease ignore if already paid. Thank you.`;
  const left = d.parties.length - d.sent;
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Month-end statements</h1>
    <p class="subtitle">${mon}: ${d.sent} of ${d.parties.length} sent</p>
    <div class="tgt-bar" style="margin:0 4px 14px"><i class="ok" style="width:${d.parties.length ? d.sent / d.parties.length * 100 : 0}%"></i></div>
    <section class="page">${d.parties.map((r, i) => {
      const ph = digits(r.phone);
      return `<div class="row"><a class="main" href="#/ledger/${enc(r.party)}"><div class="name">${h(r.party)}</div>
        <div class="meta">${rupees(r.balance)} due${r.sent ? ` · <span class="in">sent${r.sent.by ? " by " + h(r.sent.by) : ""}</span>` : ph ? "" : " · no phone number in Tally"}</div></a>
        <div class="end"><a class="btn small ${r.sent ? "" : "primary"} wa" data-i="${i}" href="https://wa.me/${ph}?text=${enc(msg(r))}" target="_blank" rel="noopener">${ICON.wa}${r.sent ? "Again" : "Send"}</a></div></div>`;
    }).join("") || '<div class="empty">No customer owes you money right now.</div>'}</section>
    <p class="hint" style="margin:0 4px 14px">${left ? "Tap Send for each customer: WhatsApp opens with the message ready. " : "All sent for this month. "}The link opens their own statement, bills and a pay button, always up to date. Sends are marked for the month, so you or your staff can carry on from another phone. Home reminds you in the first week of each month.</p>`;
  view.querySelectorAll("a[data-i]").forEach((a) => a.addEventListener("click", () => {
    const r = d.parties[+a.dataset.i];
    api("/api/statement_sent", { method: "POST", body: JSON.stringify({ cid: S.cid, party: r.party }) }).then(() => setTimeout(route, 800)).catch(() => {});
  }));
}

/* ---------------------------------------------------------------- price list */
async function vPriceList() {
  setTitle(true);
  const st = (S.pl = S.pl || { group: "", gst: false, stock: true });
  const prm = { group: st.group, gst: st.gst ? "1" : "", stock: st.stock ? "1" : "" };
  const d = await api(cpath("pricelist", prm));
  const pdfUrl = cpath("pricelist_pdf", prm);
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Price list</h1>
    <form class="form" id="plf"><label>Items<select id="plg"><option value="">All stock groups</option>${d.all_groups.map((g) => `<option ${g === st.group ? "selected" : ""}>${h(g)}</option>`).join("")}</select></label>
      <label><span><input type="checkbox" id="plgst" ${st.gst ? "checked" : ""}> Rates including GST</span></label>
      <label><span><input type="checkbox" id="plstock" ${st.stock ? "checked" : ""}> Only items in stock</span></label></form>
    <div class="actions" style="margin:0 0 14px"><button class="btn primary" id="plshare">${ICON.share}Share PDF</button><button class="btn" id="plprint">${ICON.print}Print</button>
      <a class="btn" href="${pdfUrl}" target="_blank" rel="noopener">${ICON.view}View PDF</a></div>
    ${d.groups.map((g) => `<div class="setgroup">${h(g.name || "Other items")}</div><section class="page">${g.items.map((i) => `<div class="row"><div class="main"><div class="name">${h(i.name)}</div>
      <div class="meta">${i.hsn ? "HSN " + h(i.hsn) : ""}${i.gst != null ? ` · GST ${i.gst}%` : ""}</div></div><div class="end"><b>${rupees(i.rate)}</b><div class="meta">per ${h(i.unit)}</div></div></div>`).join("")}</section>`).join("")
      || '<section class="page"><div class="empty">No items with a selling rate here.</div></section>'}
    <p class="hint" style="margin:0 4px 14px">${d.count} items. The rate is the last one each item was sold at in Tally (Tally's stock rate if never sold)${st.gst ? ", plus the item's GST" : ""}.</p>`;
  $("#plg").onchange = (e) => { st.group = e.target.value; route(); };
  $("#plgst").onchange = (e) => { st.gst = e.target.checked; route(); };
  $("#plstock").onchange = (e) => { st.stock = e.target.checked; route(); };
  $("#plshare").onclick = () => sharePdf(pdfUrl, `Price list ${co}`);
  $("#plprint").onclick = () => printPdf(pdfUrl, `Price list ${co}`);
}

/* ---------------------------------------------------------------- item profit */
async function vProfit(tab) {
  setTitle(true);
  tab = tab === "customers" ? "customers" : "items";
  const d = await api(cpath("profit", periodParams()));
  const m = (x) => x == null ? "–" : `${x}%`;
  const rows = tab === "items"
    ? d.items.map((r) => `<div class="row"><div class="main"><div class="name">${h(r.item)}</div><div class="meta">${nfq.format(r.qty)} ${h(r.unit || "")} sold @ ${rupees(r.rate)}${r.buy_rate ? `, cost ${rupees(r.buy_rate)}` : ", no purchase cost"}</div></div>
        <div class="end"><div class="${(r.profit || 0) < 0 ? "od" : ""}"><b>${r.profit == null ? "–" : rupees(r.profit)}</b></div><div class="meta">${m(r.margin)} on ${short(r.sales)}</div></div></div>`)
    : d.customers.map((r) => `<a class="row" href="#/ledger/${enc(r.party)}"><div class="main"><div class="name">${h(r.party)}</div><div class="meta">Sales ${short(r.sales)}${r.no_cost > 0.5 ? `, ${short(r.no_cost)} without a cost` : ""}</div></div>
        <div class="end"><div class="${r.profit < 0 ? "od" : ""}"><b>${rupees(r.profit)}</b></div><div class="meta">${m(r.margin)}</div></div></a>`);
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Item profit</h1>${periodBar(d.from, d.to)}
    <section class="herocards">
      <div class="bold in"><div class="label">Profit on goods sold</div><div class="big">${short(d.profit)}</div><div class="go">${d.margin == null ? "" : d.margin + "% margin"}</div></div>
      <div class="bold nil"><div class="label">Sales of stock items</div><div class="big">${short(d.sales)}</div><div class="go">${d.items.length} items</div></div></section>
    <div class="seg" role="tablist"><button data-t="items" aria-selected="${tab === "items"}">By item</button><button data-t="customers" aria-selected="${tab === "customers"}">By customer</button></div>
    <section class="page">${rows.join("") || '<div class="empty">No items sold in this period.</div>'}</section>
    <p class="hint" style="margin:0 4px 14px">Selling value before tax, less the cost of what was sold. Cost is the item's average purchase rate in your Tally purchases (Tally's stock rate when it was never bought). Expenses like rent and salaries aren't included: see Profit &amp; Loss for those.${d.no_cost.length ? ` No cost for: ${d.no_cost.map(h).join(", ")}.` : ""}</p>`;
  wirePeriod(d.from, d.to);
  view.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => { location.hash = "#/profit/" + b.dataset.t; });
}

/* ---------------------------------------------------------------- quotations */
const QSTATUS = { open: "Open", ordered: "Ordered", lost: "Lost" };
async function vQuotes() {
  setTitle(true);
  const d = await api(cpath("quotes"));
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Quotations</h1>
    <div class="newrow" style="margin-bottom:14px"><a class="btn primary big" href="#/quote/new">${ICON.plus}New quotation</a></div>
    <section class="page">${d.quotes.map((q) => `<a class="row" href="#/quote/${q.id}"><div class="main"><div class="name">${h(q.party)}</div>
      <div class="meta">${h(q.number)}, ${fdate(q.date)} · <span class="qst ${q.status}">${QSTATUS[q.status] || q.status}</span>${q.status === "open" && q.valid < iso(new Date()) ? ' · <span class="od">expired</span>' : ""}</div></div>
      <div class="end">${rupees(q.total)}</div><span class="chev"></span></a>`).join("") || '<div class="empty">No quotations yet.</div>'}</section>
    <p class="hint" style="margin:0 4px 14px">Quotations stay in Bahi; nothing goes into Tally until you turn one into a sales order.</p>`;
}

async function vQuote(id) {
  setTitle(true);
  const q = await api(cpath("quote", {}).replace(/\?$/, "") + "/" + id);
  const url = `/api/c/${S.cid}/quote_pdf/${id}`;
  view.innerHTML = `<div class="crumbs"><a href="#/quotes">Quotations</a></div><h1 class="title">${h(q.number)}</h1>
    <p class="subtitle">${h(q.party)} · ${fdate(q.date)} · valid till ${fdate(q.valid)} · <span class="qst ${q.status}">${QSTATUS[q.status]}</span></p>
    <section class="bold in" style="margin-bottom:12px"><div class="label">Total</div><div class="big">${rupees(q.total)}</div><div class="go" style="opacity:.85">${rupees(q.taxable)} + GST ${rupees(q.tax)}${q.igst ? " (IGST)" : ""}</div></section>
    <div class="actions top"><button class="btn primary" id="qshare">${ICON.share}Share</button><button class="btn" id="qprint">${ICON.print}Print</button><a class="btn" href="#/quote/${id}/edit">Edit</a></div>
    <section class="page">${q.items.map((i) => `<div class="row"><div class="main"><div class="name">${h(i.item)}</div><div class="meta">${nfq.format(i.qty)} ${h(i.unit)} @ ${rupees(i.rate)} · GST ${i.gst}%</div></div><div class="end">${rupees(i.amount)}</div></div>`).join("")}
      ${q.notes ? `<div class="row"><div class="main meta">${h(q.notes)}</div></div>` : ""}</section>
    <div class="actions" style="padding:0 0 14px">
      ${q.status !== "ordered" && can("e_order") ? '<button class="btn primary" id="qorder">Make sales order</button>' : ""}
      ${q.status === "open" ? '<button class="btn" id="qlost">Mark lost</button>' : q.status === "lost" ? '<button class="btn" id="qopen">Reopen</button>' : ""}
      <button class="btn" id="qdel"><span class="od">Delete</span></button></div>`;
  const status = (st) => fetch(`/api/c/${S.cid}/quotes/${id}/status`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: st }) });
  $("#qshare").onclick = () => sharePdf(url, `Quotation ${q.number} ${q.party}`, q.party, false);
  $("#qprint").onclick = () => printPdf(url, `Quotation ${q.number}`);
  const o = $("#qorder"); if (o) o.onclick = async () => {
    await status("ordered");
    S.prefill = { kind: "order", party: q.party, items: q.items.map((i) => ({ item: i.item, qty: i.qty, rate: i.rate })), note: `Against quotation ${q.number}` };
    location.hash = "#/new/order";
  };
  const l = $("#qlost"); if (l) l.onclick = async () => { await status("lost"); vQuote(id).catch(fail); };
  const r = $("#qopen"); if (r) r.onclick = async () => { await status("open"); vQuote(id).catch(fail); };
  $("#qdel").onclick = async () => {
    if (!confirm(`Delete quotation ${q.number}?`)) return;
    await fetch(`/api/c/${S.cid}/quotes/${id}/delete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    location.hash = "#/quotes";
  };
}

const dlist = (id, arr) => `<datalist id="${id}">${arr.map((x) => `<option value="${h(x)}">`).join("")}</datalist>`;
async function vQuoteForm(id) {
  setTitle(true);
  const [f, q] = await Promise.all([api(cpath("quote_form")), id ? api(cpath("quote", {}).replace(/\?$/, "") + "/" + id) : null]);
  const items = Object.fromEntries(f.items.map((i) => [i.name, i]));
  const plus15 = new Date(); plus15.setDate(plus15.getDate() + 15);
  view.innerHTML = `<div class="crumbs"><a href="#/quotes">Quotations</a></div><h1 class="title">${q ? "Edit " + h(q.number) : "New quotation"}</h1>
    <section class="page"><form class="form" id="qf" style="padding-top:14px" autocomplete="off">
      <label>Customer<input name="party" list="qplist" required placeholder="A Tally customer, or type any name" value="${h(q ? q.party : "")}">${dlist("qplist", f.parties)}</label>
      <div class="two"><label>Date<input type="date" name="date" value="${q ? q.date : f.today}" required></label><label>Valid till<input type="date" name="valid" value="${q ? q.valid : iso(plus15)}" required></label></div>
      <label><span><input type="checkbox" name="igst" ${q && q.igst ? "checked" : ""}> Customer is in another state (IGST)</span></label>
      <div id="items"></div><button class="btn" type="button" id="additem">+ Add item</button>${dlist("qilist", f.items.map((i) => i.name))}
      <div class="qtotal" id="qtot"></div>
      <label>Notes (terms, delivery, payment)<textarea name="notes" rows="2">${h(q ? q.notes : "")}</textarea></label>
      <button class="btn primary" type="submit">Save quotation</button><p class="hint" id="qmsg"></p></form></section>`;
  const form = $("#qf");
  const add = (pre) => {
    const row = document.createElement("div"); row.className = "irow";
    row.innerHTML = `<label>Item<input name="item" list="qilist" placeholder="Start typing an item"></label>
      <div class="three"><label>Qty<input name="qty" type="number" min="0" step="any" inputmode="decimal"></label><label>Rate<input name="rate" type="number" min="0" step="0.01" inputmode="decimal"></label><label>GST %<input name="gst" type="number" min="0" max="40" step="0.01" inputmode="decimal"></label></div>`;
    $("#items").appendChild(row);
    const it = row.querySelector("[name=item]");
    it.onchange = () => { const x = items[it.value]; if (x) { if (!row.querySelector("[name=rate]").value) row.querySelector("[name=rate]").value = x.rate || ""; if (row.querySelector("[name=gst]").value === "") row.querySelector("[name=gst]").value = x.gst ?? ""; } tot(); };
    row.oninput = tot;
    if (pre) { it.value = pre.item; row.querySelector("[name=qty]").value = pre.qty; row.querySelector("[name=rate]").value = pre.rate; row.querySelector("[name=gst]").value = pre.gst; }
  };
  const rowsData = () => Array.from($("#items").querySelectorAll(".irow")).map((r) => ({ item: r.querySelector("[name=item]").value.trim(), qty: r.querySelector("[name=qty]").value, rate: r.querySelector("[name=rate]").value, gst: r.querySelector("[name=gst]").value })).filter((r) => r.item);
  const tot = () => {
    let t = 0, tx = 0;
    rowsData().forEach((r) => { const a = (+r.qty || 0) * (+r.rate || 0); t += a; tx += a * (+r.gst || 0) / 100; });
    $("#qtot").innerHTML = `Before tax <b>${rupees(t)}</b> · GST <b>${rupees(tx)}</b> · Total <b>${rupees(t + tx)}</b>`;
  };
  form.party.addEventListener("change", () => { const p = f.party_info[form.party.value] || {}; if (p.state && f.company_state) form.igst.checked = p.state.toLowerCase() !== f.company_state.toLowerCase(); });
  $("#additem").onclick = () => add();
  if (q) q.items.forEach(add); else add();
  tot();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = { party: form.party.value.trim(), date: form.date.value, valid: form.valid.value, igst: form.igst.checked, notes: form.notes.value, items: rowsData() };
    const r = await fetch(`/api/c/${S.cid}/quotes${id ? "/" + id : ""}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { $("#qmsg").innerHTML = `<span class="od">${h(j.error || "Couldn't save.")}</span>`; return; }
    toast(`Saved ${j.number}.`); location.hash = `#/quote/${j.id}`;
  };
}

/* ---------------------------------------------------------------- compare periods */
async function vCompare(mode, at) {
  setTitle(true);
  mode = ["month", "quarter", "year"].includes(mode) ? mode : "month";
  const d = await api(cpath("compare", { mode, at: at || "" }));
  const P = d.periods;
  const pct = (a, b) => (!b ? (a ? "new" : "") : `${a >= b ? "▲" : "▼"} ${Math.abs(Math.round((a - b) / Math.abs(b) * 100))}%`);
  const goodUp = { sales: 1, receipts: 1, income: 1, bills: 1, avg_bill: 1, customers: 1, purchases: 0, direct_exp: -1, indirect_exp: -1, payments: 0 };
  const M = [["sales", "Sales"], ["purchases", "Purchases"], ["direct_exp", "Direct expenses"], ["indirect_exp", "Indirect expenses"], ["income", "Other income"],
    ["receipts", "Money received"], ["payments", "Money paid out"], ["bills", "Sales bills", 1], ["avg_bill", "Average bill"], ["customers", "Customers billed", 1]];
  const cell = (k, v, isCount) => isCount ? String(v) : short(v);
  const tone = (k, a, b) => { const g = goodUp[k]; if (!g || a === b || !b) return ""; return (a > b) === (g > 0) ? "up" : "dn"; };
  const step = (by) => { const a = new Date(P[0].from + "T00:00:00"); if (mode === "year") a.setFullYear(a.getFullYear() + by); else a.setMonth(a.getMonth() + by * (mode === "quarter" ? 3 : 1)); return iso(a); };
  const mover = (r) => `<div class="mv"><span>${h(r.name)}</span><b class="${r.change > 0 ? "okc" : "od"}">${r.change > 0 ? "+" : "−"}${short(Math.abs(r.change))}</b></div>`;
  view.innerHTML = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">Compare periods</h1>
    <div class="seg" role="tablist">${[["month", "Month"], ["quarter", "Quarter"], ["year", "Year"]].map(([k, l]) => `<button data-m="${k}" aria-selected="${k === mode}">${l}</button>`).join("")}</div>
    <div class="monthnav"><button class="btn ic" id="cprev" aria-label="Earlier">‹</button><b>${h(P[0].label)}</b><button class="btn ic" id="cnext" aria-label="Later">›</button></div>
    ${P[0].partial ? `<p class="hint" style="margin:-4px 4px 10px">${h(P[0].label)} isn't over yet: ${P[0].days_done} of ${P[0].days} days so far.</p>` : ""}
    <section class="page"><div class="tscroll"><table class="gt cmp"><tr><th></th>${P.map((p, i) => `<th>${h(p.label)}${i ? "" : " ●"}</th>`).join("")}<th>vs ${h(P[1].label)}</th></tr>
      ${M.map(([k, l, isCount]) => `<tr><th>${l}</th>${P.map((p) => `<td>${cell(k, p[k], isCount)}</td>`).join("")}<td class="${tone(k, P[0][k], P[1][k])}">${pct(P[0][k], P[1][k])}</td></tr>`).join("")}</table></div></section>
    <div class="two-col">
      <section class="page"><div class="block-title">Customers: biggest changes</div><div class="movers">${[...d.moves.customers.up, ...d.moves.customers.down].map(mover).join("") || '<div class="empty">No sales in either period.</div>'}</div></section>
      <section class="page"><div class="block-title">Items: biggest changes</div><div class="movers">${[...d.moves.items.up, ...d.moves.items.down].map(mover).join("") || '<div class="empty">No item sales in either period.</div>'}</div></section>
    </div>
    <p class="hint" style="margin:0 4px 14px">From the vouchers synced from Tally. Changes are against ${h(P[1].label)}.</p>`;
  view.querySelectorAll("[data-m]").forEach((b) => b.onclick = () => { location.hash = `#/compare/${b.dataset.m}`; });
  $("#cprev").onclick = () => { location.hash = `#/compare/${mode}/${step(-1)}`; };
  $("#cnext").onclick = () => { location.hash = `#/compare/${mode}/${step(1)}`; };
}

/* ---------------------------------------------------------------- morning reminders */
async function vReminders() {
  setTitle(true);
  const d = await api(cpath("reminders"));
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  const card = (p) => {
    const ph = digits(p.phone);
    const text = reminderText(p.party, co, p.balance, p.bills, p.interest, S.irate || 0);
    return `<section class="page remcard${p.sent ? " sent" : ""}"><div class="row" style="border:0">
      <div class="main"><div class="name">${h(p.party)} ${p.new ? '<span class="tagnew">New today</span>' : ""}</div>
        <div class="meta"><span class="od">${rupees(p.overdue_amount)} overdue</span> in ${p.bills.length} bill${p.bills.length === 1 ? "" : "s"}, oldest ${p.oldest} days${p.sent ? ` · <b class="okc">✓ Reminded ${ago(p.sent.t)}${p.sent.by ? " by " + h(p.sent.by) : ""}</b>` : ""}</div></div>
      <div class="end">${rupees(p.balance)}</div></div>
      <div class="actions" style="padding:0 14px 12px">
        ${ph ? `<a class="btn ${p.sent ? "" : "primary"} wa" data-wa-party="${h(p.party)}" data-wa-pay="1" data-remind="${h(p.party)}" href="https://wa.me/${ph}?text=${enc(text)}" target="_blank" rel="noopener">${ICON.wa}${p.sent ? "Remind again" : "Send reminder"}</a>
          <a class="btn ic" href="tel:+${ph}" aria-label="Call">${ICON.call}<span class="bl">Call</span></a>` : '<span class="hint">No mobile number in Tally</span>'}
        <a class="btn" href="#/ledger/${enc(p.party)}">Ledger</a></div></section>`;
  };
  view.innerHTML = `<h1 class="title">Reminders</h1>
    <p class="subtitle">${d.todo ? `${d.todo} customer${d.todo === 1 ? "" : "s"} to remind${d.new ? `, ${d.new} newly overdue` : ""}` : "Everyone with overdue bills has been reminded in the last 7 days."}</p>
    ${d.parties.map(card).join("") || '<section class="page"><div class="empty">Nobody has overdue bills. 🎉</div></section>'}
    <p class="hint" style="margin:0 4px 14px">Each message lists the overdue bills and adds the customer's own link and UPI payment, when set up. A reminder counts as sent for 7 days.</p>`;
  view.querySelectorAll("[data-remind]").forEach((a) => a.addEventListener("click", () => {
    fetch("/api/reminded", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cid: S.cid, party: a.dataset.remind }) })
      .then(() => setTimeout(() => vReminders().catch(() => {}), 1500)).catch(() => {});
  }));
}

/* ---------------------------------------------------------------- what's new */
function seenVersion() { try { return localStorage.getItem("seenVersion") || ""; } catch (e) { return ""; } }
function markSeen() { try { localStorage.setItem("seenVersion", S.me.version || ""); } catch (e) {} }
function updatedCard() {
  if (!S.me.version || seenVersion() === S.me.version) return "";
  return `<a class="newver" href="#/whatsnew"><span class="nv-i">✨</span><span><b>Bahi has been updated</b> to version ${h(S.me.version)}. See what's new</span><span class="chev"></span></a>`;
}
/* CHANGELOG.md as a page: each version a card, newest first */
function mdInline(t) {
  return h(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, "$1<i>$2</i>")
    .replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function mdBlocks(lines) {
  let out = "", cur = -1;
  const close = (to) => { while (cur > to) { out += "</li></ul>"; cur--; } };
  for (const raw of lines) {
    const m = raw.match(/^(\s*)- (.*)$/);
    if (m) {
      const d = Math.floor(m[1].length / 2);
      if (d > cur) { while (cur < d) { out += "<ul><li>"; cur++; } }
      else { close(d); out += "</li><li>"; }
      out += mdInline(m[2]);
    } else if (raw.trim()) {
      close(-1);
      out += "<p>" + mdInline(raw.trim()) + "</p>";
    }
  }
  close(-1);
  return out;
}
async function vWhatsNew() {
  setTitle(true);
  const d = await api("/api/whatsnew");
  const parts = (d.text || "").split(/^## /m).slice(1);
  markSeen();
  const card = (p, i) => {
    const [head, ...rest] = p.split("\n");
    const m = head.match(/^(.*?)\s*\((.*)\)\s*$/);
    const ver = m ? m[1] : head, when = m ? m[2] : "";
    return `<section class="page wn${i >= 8 ? " older" : ""}"${i >= 8 ? " hidden" : ""}><div class="wn-head"><span class="wn-v">${i === 0 ? '<span class="wn-new">Latest</span>' : ""}Version ${h(ver)}</span><span class="wn-d">${h(when)}</span></div>
      <div class="wn-body">${mdBlocks(rest)}</div></section>`;
  };
  view.innerHTML = `<h1 class="title">What's new</h1>
    <p class="subtitle">You have version ${h(d.version)}${window.BahiAndroid && BahiAndroid.version ? `, Android app ${h(BahiAndroid.version())}` : ""}. Newest changes first.</p>
    ${parts.map(card).join("") || '<div class="page"><div class="empty">No list of changes on this server.</div></div>'}
    ${parts.length > 8 ? '<button class="btn" id="wnolder" style="width:100%;justify-content:center;margin-bottom:14px">Show older versions</button>' : ""}`;
  const b = $("#wnolder");
  if (b) b.onclick = () => { view.querySelectorAll(".wn.older").forEach((x) => x.hidden = false); b.remove(); };
}

/* Android app out of date: a bar under the header until it's updated */
window.bahiUpdateReady = (v) => {
  if (!v) return;
  let bar = $("#appupdate");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "appupdate"; bar.className = "appupdate";
    $("#cover").appendChild(bar);
  }
  bar.innerHTML = `<span><b>New Bahi app ready</b> (1.${+v}). Update for better speed and fixes.</span><button class="btn primary" id="appupd">Update</button>`;
  $("#appupd").onclick = () => BahiAndroid.checkUpdate();
};
function checkAppUpdate() {
  try { if (window.BahiAndroid && typeof BahiAndroid.updateReady === "function") window.bahiUpdateReady(BahiAndroid.updateReady()); } catch (e) {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkAppUpdate(); });
setTimeout(checkAppUpdate, 1500);

/* Print a PDF: the Android app hands it to the phone's printing; a computer prints it straight from the page */
function printPdf(url, name) {
  const abs = new URL(url, location.origin).href;
  if (window.BahiAndroid) {
    if (typeof BahiAndroid.print === "function") BahiAndroid.print(abs, name.replace(/[^\w .-]+/g, "").slice(0, 80) + ".pdf");
    else { toast("Update the Bahi app to print from it (Reports, Update app). Opening the PDF instead."); BahiAndroid.open(abs, ""); }
    return;
  }
  if (matchMedia("(pointer: fine)").matches) {
    toast("Preparing to print");
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0";
    f.src = abs;
    f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { window.open(abs, "_blank"); } setTimeout(() => f.remove(), 60000); };
    document.body.appendChild(f);
    return;
  }
  window.open(abs, "_blank");      // a phone browser: the PDF opens, print it from there (menu, Print)
}

async function sharePdf(url, name, party, pay = false) {
  const text = party ? linkLine(await partyLink(party), pay).trim() : "";
  if (window.BahiAndroid) {      // the Android app downloads it and opens the phone's share sheet (WhatsApp, email...)
    const file = name.replace(/[^\w .-]+/g, "").slice(0, 80) + ".pdf";
    if (text && BahiAndroid.shareWithText) BahiAndroid.shareWithText(new URL(url, location.origin).href, file, text);
    else BahiAndroid.share(new URL(url, location.origin).href, file);
    return;
  }
  toast("Preparing PDF");
  let blob;
  try {
    const r = await fetch(url, { credentials: "same-origin" });
    if (!r.ok) throw new Error();
    blob = await r.blob();
  } catch (e) { toast("Couldn't make the PDF. Check your connection."); return; }
  const file = new File([blob], name.replace(/[^\w .-]+/g, "").slice(0, 80) + ".pdf", { type: "application/pdf" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name, ...(text ? { text } : {}) }); return; }
  } catch (e) { if (e.name === "AbortError") return; }
  const u = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = u; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}

function billRows(bills, rec = true) {
  return bills.map((b) => {
    const od = b.overdue > 0 ? `<span class="od">${b.overdue} days overdue${b.interest > 0.5 ? `, interest ${rupees(b.interest, false)}` : ""}</span>` :
      b.age !== null && b.age !== undefined ? `${b.age} days old` : "";
    const inner = `<div><div class="ref">${h(b.ref)}</div><div class="meta">${b.date ? fdate(b.date) : "No bill date"}${b.due ? `, due ${fdate(b.due)}` : ""}</div></div>
      <div class="end">${money(b.amount, b.amount < 0 ? "cr" : "")}<div class="meta">${od}</div></div>${b.vid ? '<span class="chev"></span>' : ""}`;
    return b.vid ? `<a class="bill" href="#/voucher/${b.vid}">${inner}</a>` : `<div class="bill">${inner}</div>`;
  }).join("");
}

function sortEntries(list) {
  const e = list.slice();
  if (S.esort === "new") e.reverse();
  else if (S.esort === "amount") e.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  return e;
}

// ---- figures by month (a year), by week (a quarter) or by day (a month): picked from the period's length
function grainOf(from, to) {
  const days = Math.round((new Date(to + "T00:00:00") - new Date(from + "T00:00:00")) / 864e5) + 1;
  return days > 120 ? "month" : days > 45 ? "week" : "day";
}
const GRAIN_WORD = { month: "Monthly", week: "Weekly", day: "Daily" };
function iso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function bucketOf(date, grain) {
  if (grain === "month") return date.slice(0, 7);
  if (grain === "day") return date;
  const d = new Date(date + "T00:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));          // weeks run Monday to Sunday
  return iso(d);
}
function bucketLabel(key, grain, from, to) {
  if (grain === "month") { const [y, m] = key.split("-"); return `${MON[+m - 1]} ${y}`; }
  if (grain === "day") return `${new Date(key + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short" })}, ${fdate(key)}`;
  const end = new Date(key + "T00:00:00"); end.setDate(end.getDate() + 6);
  const a = key < from ? from : key, b = iso(end) > to ? to : iso(end);
  return a === b ? fdate(a) : `${fdate(a)} to ${fdate(b)}`;
}
function groupBy(list, grain, dateOf) {
  const out = [], at = {};
  for (const x of list) {
    const k = bucketOf(dateOf(x), grain);
    if (!(k in at)) { at[k] = out.length; out.push({ key: k, items: [] }); }
    out[at[k]].items.push(x);
  }
  return out;
}

async function vLedger(name) {
  setTitle(true);
  remember("ledger", name);
  S.lperiodNow = null;
  let d = await api(cpath("ledger", { name, ...ledgerParams() }));
  if (!S.lperiod && !d.entries.length) {    // nothing this year: show its whole statement instead of an empty one
    const all = await api(cpath("ledger", { name, from: "2000-01-01", to: "2099-12-31" })).catch(() => null);
    if (all && all.entries.length) { d = all; S.lperiodNow = "all"; }
  }
  const L = d.ledger, phone = digits(L.mobile || L.phone);
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  const isParty = /\|Sundry (Debtors|Creditors)\|/.test(d.ledger.chain || "");
  const isDebtor = d.closing > 0.5 && d.bill_kind === "receivable";
  const overdue = (d.bills || []).filter((b) => b.overdue > 0 && b.amount > 0);
  const waText = isDebtor ? reminderText(L.name, co, d.closing, overdue, d.interest, d.interest_rate) : `Dear ${L.name}, greetings from ${co}.`;
  const pdfUrl = cpath("ledger_pdf", { name, from: d.from, to: d.to });
  const pending = (d.bills || []).filter((b) => Math.abs(b.amount) > 0.5);
  const grain = grainOf(d.from, d.to);
  const groups = groupBy(d.entries, grain, (e) => e.date);
  const entryRow = (e) => `<a class="entry" href="#/voucher/${e.id}">
          <span class="d">${fdate(e.date)}</span>
          <span class="p">${h(e.against || e.vtype)}</span>${drcr(e.amount)}
          <span class="v">${h(e.vtype)} ${h(e.number)}</span><span class="bal">Bal ${drcr(e.balance)}</span>
        </a>`;
  const flip = isCashBank(L.chain, L.parent);
  const cl = d.closing;
  // the balance in plain words: what it means for you
  const word = flip ? (cl > 0.5 ? "Balance" : cl < -0.5 ? "Overdrawn" : "Nil balance")
    : cl > 0.5 ? (d.bill_kind === "payable" ? "Advance paid to them" : "You will receive") : cl < -0.5 ? (d.bill_kind === "receivable" ? "Advance from them" : "You owe") : "Settled, nothing due";
  const tone = flip ? (cl < -0.5 ? "out" : "in") : cl > 0.5 ? "in" : cl < -0.5 ? "out" : "nil";
  const crmOn = isParty && can("crm");
  const tab = pending.length && S.ltab === "bills" ? "bills" : isParty && S.ltab === "int" ? "int" : crmOn && S.ltab === "crm" ? "crm" : "stmt";
  view.classList.toggle("flip", flip);
  view.innerHTML = `
    <div class="crumbs"><a href="#/group/${enc(L.parent)}">${h(L.parent)}</a></div>
    <h1 class="title">${h(L.name)}</h1>
    ${L.gstin || L.mobile || L.phone ? `<p class="subtitle">${[L.gstin ? "GSTIN " + h(L.gstin) : "", h(L.mobile || L.phone || "")].filter(Boolean).join(" · ")}</p>` : ""}
    ${d.difference ? `<p class="note od" style="border:0">Tally's closing on ${fdate(d.to)} is ${rupees(d.tally_closing)} ${d.tally_closing < 0 ? "Cr" : "Dr"}; the entries listed here add up to ${rupees(d.entries_total)} ${d.entries_total < 0 ? "Cr" : "Dr"}. The difference, ${nf2.format(Math.abs(d.difference))}, is entries in Tally that haven't reached Bahi yet; nothing has been adjusted. Bahi fetches them again by itself. <a href="#/check">Sync check</a></p>` : ""}
    <section class="bold balcard ${tone}">
      <div class="label">${word} <span class="balasof">on ${fdate(d.to > iso(new Date()) ? iso(new Date()) : d.to)}</span></div>
      <div class="big">${rupees(cl)}<span class="side">${cl > 0.005 ? "Dr" : cl < -0.005 ? "Cr" : ""}</span></div>
      <div class="mini3">
        <div><span>Opening</span>${drcr(d.opening)}</div>
        <div><span>${flip ? "Money in" : "Debit"}</span><b>${rupees(d.debit || 0)}</b></div>
        <div><span>${flip ? "Money out" : "Credit"}</span><b>${rupees(d.credit || 0)}</b></div>
      </div>
      ${overdue.length ? `<div class="odline">${overdue.length} bill${overdue.length === 1 ? "" : "s"} overdue${d.interest > 0.5 ? `, interest ${rupees(d.interest, false)}` : ""}</div>` : ""}
    </section>
    <div class="actions top">
      <button class="btn primary" id="sharepdf">${ICON.share}Share</button>
      <button class="btn" id="printpdf">${ICON.print}Print</button>
      ${phone ? `<a class="btn wa" data-wa-party="${h(L.name)}" ${isDebtor ? 'data-wa-pay="1"' : ""} href="https://wa.me/${phone}?text=${enc(waText)}" target="_blank" rel="noopener">${ICON.wa}${isDebtor ? "Remind" : "WhatsApp"}</a><a class="btn ic" href="tel:+${phone}" aria-label="Call">${ICON.call}<span class="bl">Call</span></a>` : ""}
      <button class="btn ${phone ? "ic" : ""}" id="lmore" aria-label="More">${ICON.more}<span class="bl">More</span></button>
    </div>
    ${pending.length || isParty ? `<div class="seg" role="tablist">
        <button role="tab" data-ltab="stmt" aria-selected="${tab === "stmt"}">Statement</button>
        ${pending.length ? `<button role="tab" data-ltab="bills" aria-selected="${tab === "bills"}">Pending bills <span class="cnt">${pending.length}</span>${overdue.length ? '<span class="dotred" title="overdue"></span>' : ""}</button>` : ""}
        ${isParty ? `<button role="tab" data-ltab="int" aria-selected="${tab === "int"}">Interest${d.interest_calc && d.interest_calc.settings.on ? ' <span class="cnt">On</span>' : ""}</button>` : ""}
        ${crmOn ? `<button role="tab" data-ltab="crm" aria-selected="${tab === "crm"}">Timeline</button>` : ""}</div>` : ""}
    ${tab === "crm" ? '<div id="crmtl"><div class="empty">Loading…</div></div>' : tab === "int" ? interestTab(d) : tab === "bills" ? `<section class="page billsec">${billRows(pending)}</section>
      <p class="hint" style="margin:0 4px 12px">Bills not yet settled, as on today. Tap one to open it.</p>` : `
    ${periodBar(d.from, d.to, "ledger")}
    ${d.entries.length > 1 ? `<div class="toolbar" role="group" aria-label="Show">
        <button class="chip ${S.lview !== "all" ? "on" : ""}" data-lview="grouped">${GRAIN_WORD[grain]} figures</button>
        <button class="chip ${S.lview === "all" ? "on" : ""}" data-lview="all">All entries</button>
        ${S.lview === "all" ? `<label class="pselect small"><span class="sr">Sort</span><select id="esort" aria-label="Sort">${[["old", "Oldest first"], ["new", "Newest first"], ["amount", "Largest amount"]].map(([k, l]) => `<option value="${k}" ${k === S.esort ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}</div>` : ""}
    <section class="page ruled stmt">
      <div class="carry"><span>Opening balance</span>${drcr(d.opening)}</div>
      ${!d.entries.length ? '<div class="empty">No entries in this period.</div>' : S.lview === "all" || d.entries.length < 2 ? sortEntries(d.entries).map(entryRow).join("") :
        groups.map((g, i) => {
          const dr = g.items.reduce((t, e) => t + (e.amount > 0 ? e.amount : 0), 0), cr = g.items.reduce((t, e) => t + (e.amount < 0 ? -e.amount : 0), 0);
          return `<button class="entry grp" data-g="${i}" aria-expanded="false">
              <span class="d">${g.items.length} entr${g.items.length === 1 ? "y" : "ies"}</span>
              <span class="p">${h(bucketLabel(g.key, grain, d.from, d.to))}</span><span class="gdc">${dr ? `<span class="gdr">${rupees(dr)} Dr</span>` : ""}${cr ? `<span class="crt">${rupees(cr)} Cr</span>` : ""}</span>
              <span class="v">tap to see the entries</span><span class="bal">Bal ${drcr(g.items[g.items.length - 1].balance)}</span></button>
            <div class="gitems" id="g${i}" hidden>${g.items.map(entryRow).join("")}</div>`; }).join("")}
      <div class="closing"><span>Closing balance</span>${drcr(d.closing)}</div>
    </section>`}`;
  if (tab === "stmt" || tab === "int") wirePeriod(d.from, d.to, "ledger");
  if (tab === "int") wireInterest(d, name);
  if (tab === "crm") crmTimeline($("#crmtl"), L.name).catch((e) => { $("#crmtl").innerHTML = `<div class="empty">${h(e.message)}</div>`; });
  const again = () => { const y = window.scrollY; vLedger(name).then(() => window.scrollTo(0, y)).catch(fail); };
  view.querySelectorAll("[data-ltab]").forEach((b) => b.onclick = () => { S.ltab = b.dataset.ltab; again(); });
  $("#sharepdf").onclick = () => sharePdf(pdfUrl, `${L.name} statement`, L.name, d.closing > 0.5);
  $("#printpdf").onclick = () => printPdf(pdfUrl, `${L.name} statement`);
  $("#lmore").onclick = () => moreSheet(L.name, [
    { label: "View statement PDF", icon: ICON.view, href: pdfUrl, blank: true },
    { label: "Download Excel", icon: ICON.xl, href: cpath("export", { what: "ledger", name, from: d.from, to: d.to }), download: true },
    { label: "Customer link", icon: ICON.link, run: () => linkDialog(L.name).catch(fail) },
    { label: "Request payment (UPI)", icon: ICON.rupee, run: () => payDialog(L.name, d.closing > 0.5 ? d.closing : 0, phone).catch(fail) },
    { label: "Email statement", icon: RICON.mail, run: () => emailReport(L.name, "statement", { from: d.from, to: d.to }).catch(fail) },
    ...(pending.length && d.bill_kind ? [{ label: "Email pending bills", icon: RICON.mail, run: () => emailReport(L.name, "outstanding", { side: d.bill_kind }).catch(fail) }] : []),
  ]);
  view.querySelectorAll("[data-lview]").forEach((b) => b.onclick = () => { savePref("lview", b.dataset.lview); again(); });
  view.querySelectorAll("button.grp").forEach((b) => b.onclick = () => {
    const box = $("#g" + b.dataset.g), open = box.hidden;
    box.hidden = !open; b.setAttribute("aria-expanded", String(open));
  });
  const es = $("#esort");
  if (es) es.onchange = () => { savePref("esort", es.value); again(); };
}

/* ---------------------------------------------------------------- interest on a party ledger, as Tally works it out */
const IPER = [["365", "365-day year"], ["cyear", "Calendar year"], ["30", "30-day month"], ["cmonth", "Calendar month"]];
const IBAL = [["dr", "Debit balances only"], ["cr", "Credit balances only"], ["all", "All balances"]];
const IFROM = [["applicability", "Date of applicability"], ["due", "Due date of invoice/ref"], ["txn", "Effective date of transaction"]];
const IROUND = [["none", "Not applicable"], ["normal", "Normal (nearest rupee)"], ["up", "Upward"], ["down", "Downward"]];
const opt = (list, v) => list.map(([k, l]) => `<option value="${k}" ${String(v) === k ? "selected" : ""}>${l}</option>`).join("");
function interestWords(s) {
  const per = (IPER.find((x) => x[0] === s.per) || IPER[0])[1].toLowerCase();
  return `${s.rate}% per ${per}, on ${(IBAL.find((x) => x[0] === s.bal) || IBAL[0])[1].toLowerCase()}, ${s.mode === "balance" ? "on the running balance" :
    `transaction by transaction, ${s.applic === "always" ? "always" : `past due date${s.grace ? ` + ${s.grace} days` : ""}`}, from the ${(IFROM.find((x) => x[0] === s.calc_from) || IFROM[0])[1].toLowerCase()}`}`;
}
function interestTab(d) {
  const ic = d.interest_calc, s = ic.settings, own = S.me.owner;
  const dc = (n) => `${rupees(Math.abs(n))} ${n > 0 ? "Dr" : n < 0 ? "Cr" : ""}`;
  const rows = ic.rows;
  return `<section class="page intsec">
    <div class="intoggle"><div><b>Calculate interest</b><div class="meta">${s.on ? h(interestWords(s)) : "Off for this ledger."}${s.own ? "" : " <i>(the general setting)</i>"}</div></div>
      <label class="switch"><input type="checkbox" id="ion" ${s.on ? "checked" : ""} ${own ? "" : "disabled"} aria-label="Calculate interest"><span></span></label></div>
    ${own ? `<details class="iset" ${s.on && !s.own ? "" : ""}><summary>Interest parameters</summary><form class="form" id="iform">
      <label>Calculate interest<select name="mode"><option value="txn" ${s.mode !== "balance" ? "selected" : ""}>Transaction by transaction (bill-wise)</option><option value="balance" ${s.mode === "balance" ? "selected" : ""}>On the balance (simple)</option></select></label>
      <div class="two"><label>Rate (%)<input name="rate" type="number" min="0" max="100" step="0.01" inputmode="decimal" value="${s.rate}"></label><label>Per<select name="per">${opt(IPER, s.per)}</select></label></div>
      <label>On<select name="bal">${opt(IBAL, s.bal)}</select></label>
      <div class="txnonly"><div class="two"><label>Applicability<select name="applic"><option value="always" ${s.applic === "always" ? "selected" : ""}>Always</option><option value="past_due" ${s.applic !== "always" ? "selected" : ""}>Past due date</option></select></label>
        <label>Days after due date<input name="grace" type="number" min="0" max="3650" inputmode="numeric" value="${s.grace}"></label></div>
      <label>Calculate from<select name="calc_from">${opt(IFROM, s.calc_from)}</select></label></div>
      <div class="block-title" style="padding:6px 0 0">Include transaction date for interest calculation</div>
      <label><span><input type="checkbox" name="incl_added" ${s.incl_added ? "checked" : ""}> For amounts added</span></label>
      <label><span><input type="checkbox" name="incl_deducted" ${s.incl_deducted ? "checked" : ""}> For amounts deducted</span></label>
      <label>Rounding<select name="rounding">${opt(IROUND, s.rounding)}</select></label>
      <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save for this ledger</button>${s.own ? '<button class="btn" type="button" id="ireset">Use the general setting</button>' : ""}</div>
      <p class="hint" style="margin:0">Due dates come from the credit days on each bill in Tally. "Date specified during entry" isn't offered: Tally doesn't send that date. Nothing is posted in Tally; post the interest there with a debit (or credit) note when you decide to charge it.</p>
    </form></details>` : ""}</section>
    ${s.on ? `${periodBar(d.from, d.to, "ledger")}
    <section class="page intres"><div class="inttot"><span>Interest ${ic.total > 0 ? "receivable from" : ic.total < 0 ? "payable to" : "for"} ${h(d.ledger.name)}<br><small>${fdate(ic.from)} to ${fdate(ic.to)}</small></span><b>${dc(ic.total)}</b></div>
      ${rows.length ? `<div class="ihead"><span>${s.mode === "balance" ? "Balance" : "Transaction"}</span><span>Days</span><span>Interest</span></div>` +
        rows.map((r, i) => `<button class="irow2" data-ir="${i}"><span class="t"><b>${h(s.mode === "balance" ? dc(r.amount) : r.label)}</b>
          <small>${s.mode === "balance" ? "" : `${dc(r.amount)} · ${fdate(r.date)}${r.due !== r.date ? `, due ${fdate(r.due)}` : ""} · `}${fdate(r.from)} to ${fdate(r.to)}</small></span>
          <span class="n">${r.days}</span><span class="n">${dc(r.interest)}</span></button>
          ${r.pieces && r.pieces.length > 1 ? `<div class="ipieces" id="ip${i}" hidden>${r.pieces.map((p) => `<div><span>${dc(p.amount)} outstanding, ${fdate(p.from)} to ${fdate(p.to)}</span><span class="n">${p.days}</span><span class="n">${dc(p.interest)}</span></div>`).join("")}</div>` : ""}`).join("")
        : '<div class="empty">No interest in this period with these parameters.</div>'}</section>
    <p class="hint" style="margin:0 4px 14px">Worked out from the vouchers synced from Tally${s.mode === "balance" ? ", on the balance at the end of each day" : ", bill by bill: each bill earns interest on what's still unpaid against it; entries without a bill reference count on their own, and payments for bills from before the synced period reduce the opening balance"}. Tap a row to see its parts.</p>` : ""}`;
}
function wireInterest(d, name) {
  const send = async (body) => {
    const r = await fetch(cpath("party_interest"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, from: d.from, to: d.to, ...body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error || "Couldn't save."); return false; }
    return true;
  };
  const form = $("#iform");
  const vals = () => {
    const o = { ...d.interest_calc.settings };
    if (form) ["mode", "rate", "per", "bal", "applic", "grace", "calc_from", "rounding"].forEach((k) => o[k] = form[k].value);
    if (form) ["incl_added", "incl_deducted"].forEach((k) => o[k] = form[k].checked);
    return o;
  };
  const redo = () => { const y = window.scrollY; vLedger(name).then(() => window.scrollTo(0, y)).catch(fail); };
  const txnOnly = () => { if (form) form.querySelector(".txnonly").hidden = form.mode.value === "balance"; };
  if (form) { form.mode.onchange = txnOnly; txnOnly(); }
  const on = $("#ion");
  if (on) on.onchange = async () => { if (await send({ ...vals(), on: on.checked })) { toast(on.checked ? "Interest is calculated for this ledger." : "Interest is off for this ledger."); redo(); } else on.checked = !on.checked; };
  if (form) form.onsubmit = async (e) => { e.preventDefault(); if (await send({ ...vals(), on: true })) { toast("Saved."); redo(); } };
  const rs = $("#ireset");
  if (rs) rs.onclick = async () => { if (await send({ reset: true })) { toast("Back to the general setting."); redo(); } };
  view.querySelectorAll("[data-ir]").forEach((b) => b.onclick = () => { const el = $(`#ip${b.dataset.ir}`); if (el) el.hidden = !el.hidden; });
}

function reminderText(name, co, total, overdue, interest = 0, rate = 0) {
  let t = `Dear ${name}, your balance with ${co} is ${rupees(total)}.`;
  if (overdue && overdue.length) {
    const top = overdue.slice().sort((a, b) => b.overdue - a.overdue).slice(0, 5);
    t += ` Overdue bills: ` + top.map((b) => `${b.ref} dated ${fdate(b.date)} for ${rupees(b.amount)} (${b.overdue} days overdue)`).join("; ") +
      (overdue.length > 5 ? ` and ${overdue.length - 5} more` : "") + ".";
  }
  if (interest > 0.5 && rate) t += ` Interest at ${rate}% p.a. on the overdue bills comes to ${rupees(interest)} up to today.`;
  return t + " Kindly arrange the payment. Thank you.";
}

async function vGroup(name) {
  setTitle(true);
  const d = await api(cpath("group", { name }));
  view.classList.toggle("flip", !!name && isCashBank("", name, ...(d.path || [])));
  view.innerHTML = `
    ${name ? `<div class="crumbs"><a href="#/groups">All groups</a>${d.path.map((p) => ` / <a href="#/group/${enc(p)}">${h(p)}</a>`).join("")}</div>` : ""}
    <h1 class="title">${name ? h(name) : "Group summary"}</h1>
    <p class="subtitle">Closing balances as per Tally${name ? `. Total ₹${nf2.format(Math.abs(d.total))} ${d.total >= 0 ? "Dr" : "Cr"}` : ""}</p>
    ${d.groups.length ? `<section class="page">${d.groups.map((g) => `<a class="row" href="#/group/${enc(g.name)}"><div class="main"><div class="name">${h(g.name)}</div><div class="meta">${g.count} ledgers</div></div><div class="end">${drcr(g.closing)}</div><span class="chev"></span></a>`).join("")}</section>` : ""}
    ${d.ledgers.length ? `<section class="page">${d.ledgers.map((l) => `<a class="row" href="#/ledger/${enc(l.name)}"><div class="main name">${h(l.name)}</div><div class="end">${drcr(l.closing)}</div></a>`).join("")}</section>` : ""}
    ${!d.groups.length && !d.ledgers.length ? '<div class="empty">Every ledger in this group has a zero balance.</div>' : ""}`;
}

/* ageing: one stacked bar, light to dark red as bills get older; amounts listed beside each step */
function ageingBar(buckets, total) {
  const order = ["0-30 days", "31-60 days", "61-90 days", "Over 90 days", "No bill date"];
  const shade = { "0-30 days": "var(--age1)", "31-60 days": "var(--age2)", "61-90 days": "var(--age3)", "Over 90 days": "var(--age4)", "No bill date": "var(--age0)" };
  const bs = order.map((k) => buckets.find((b) => b.label === k)).filter((b) => b && b.amount > 0.5);
  const sum = bs.reduce((a, b) => a + b.amount, 0) || 1;
  return `<div class="age-bar" role="img" aria-label="Dues by age">${bs.map((b) =>
    `<span style="flex:${b.amount / sum};background:${shade[b.label]}" title="${b.label}: ${rupees(b.amount, false)}"></span>`).join("")}</div>
    <div class="age-legend">${bs.map((b) => `<div><span class="sw" style="background:${shade[b.label]}"></span><span class="lbl">${b.label}</span><span class="amt">${short(b.amount)}</span></div>`).join("")}</div>`;
}

/* Collect: receivables (or payables) by party or by bill, with ageing chips, reminders and PDFs, as in Livekeeping */
function creditDays(bills) {
  const n = {};
  bills.forEach((b) => { if (b.date && b.due && b.due > b.date) { const d = Math.round((new Date(b.due) - new Date(b.date)) / 864e5); n[d] = (n[d] || 0) + 1; } });
  const best = Object.entries(n).sort((x, y) => y[1] - x[1])[0];
  return best ? +best[0] : 0;
}
const AGES = [["all", "All"], ["a30", "0-30", (g) => g <= 30], ["a60", "30-60", (g) => g > 30 && g <= 60], ["a60p", "60+", (g) => g > 60]];
async function vDues(kind) {
  setTitle(false);
  S.dueKind = kind || S.dueKind;
  const rec = S.dueKind === "receivable";
  const d = await api(cpath("outstanding", { kind: S.dueKind }));
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  S.cmode = S.cmode || "l"; S.cage = S.cage || "all"; S.cbill = S.cbill || "all"; S.csort = S.csort || "amt";
  const bucketOf = (age) => age === null || age === undefined ? null : AGES.find(([k, , f]) => f && f(age))?.[0];
  const sumAge = (k) => d.parties.reduce((a, p) => a + p.bills.filter((b) => b.amount > 0 && (k === "all" || bucketOf(b.age) === k)).reduce((x, b) => x + b.amount, 0), 0);
  const allBills = d.parties.flatMap((p) => p.bills.map((b) => ({ ...b, party: p.name, mobile: p.mobile || p.phone })));
  const bst = (b) => b.overdue > 0 ? "over" : b.due ? "due" : "nodate";
  view.innerHTML = `<div class="ctop"><div><div class="ctitle">${rec ? "Receivables" : "Payables"}</div><div class="csub">₹${nf0.format(d.total)}</div></div>
      <div class="seg" role="tablist" id="cmode"><button role="tab" data-cm="l" aria-selected="${S.cmode === "l"}">Ledgers</button><button role="tab" data-cm="b" aria-selected="${S.cmode === "b"}">Bills</button></div>
      <a class="ra pdf rowacts" style="display:grid" href="${cpath("export", { what: "outstanding", kind: S.dueKind })}" aria-label="Download">${RICON.pdf}</a></div>
    <div class="utabs"><a class="ut ${rec ? "on" : ""}" href="#/dues/receivable">Receivables</a><a class="ut ${!rec ? "on" : ""}" href="#/dues/payable">Payables</a>
      <a class="ut" href="#/collect">Follow-up</a><a class="ut" href="#/duedates/${S.dueKind}">Due dates</a>${rec ? '<a class="ut" href="#/reminders">Reminders</a>' : ""}</div>
    <input class="search" id="csearch" type="search" placeholder="${S.cmode === "l" ? "Search party" : "Search bills"}" value="${h(S.cq || "")}">
    <div class="toolbar" id="cchips"></div>
    <section class="page" id="clist"></section>
    <p class="note" style="border:0;margin-bottom:70px">${d.source === "tally" ? "Bills as calculated by Tally's outstanding report." : "Bills worked out from the bill references in your vouchers."} Ages count from the bill date.</p>
    ${rec && can("dues") ? `<a class="bulkbtn" href="#/reminders">🔔 BULK REMINDERS</a>` : ""}`;
  const draw = () => {
    const q = (S.cq || "").toLowerCase();
    if (S.cmode === "l") {
      $("#cchips").innerHTML = `<button class="chip" id="csort" aria-label="Sort">⇅ ${{ amt: "Amount", old: "Oldest", name: "Name" }[S.csort]}</button>` +
        AGES.map(([k, l]) => `<button class="chip ${S.cage === k ? "on" : ""}" data-age="${k}">${l} <span class="cnt">${short(sumAge(k))}</span></button>`).join("");
      let ps = d.parties.filter((p) => (!q || p.name.toLowerCase().includes(q)) && (S.cage === "all" || p.bills.some((b) => b.amount > 0 && bucketOf(b.age) === S.cage)));
      ps = ps.slice().sort((x, y) => S.csort === "name" ? x.name.localeCompare(y.name) : S.csort === "old" ? (y.oldest_days || 0) - (x.oldest_days || 0) : y.amount - x.amount);
      $("#clist").innerHTML = ps.map((p) => {
        const cd = creditDays(p.bills), od = p.bills.filter((b) => b.overdue > 0 && b.amount > 0);
        const ag = (k) => p.bills.filter((b) => b.amount > 0 && bucketOf(b.age) === k).reduce((a, b) => a + b.amount, 0);
        const ph = digits(p.mobile || p.phone);
        const text = reminderText(p.name, co, p.amount, od, p.interest, d.interest_rate);
        return `<div class="pcard"><div class="top"><a class="nm" href="#/ledger/${enc(p.name)}">${h(p.name)}</a><span class="amt">${rupees(p.amount, false)}</span></div>
          <div class="sub"><span>${cd ? `${cd} day credit` : "No credit period"}</span>${p.overdue_amount > 0.5 ? `<span>Overdue <span class="od">${rupees(p.overdue_amount, false)}</span></span>` : "<span>Not overdue</span>"}</div>
          <div class="bot"><div class="ages"><div>30-60<b>${short(ag("a60"))}</b></div><div>60+<b>${short(ag("a60p"))}</b></div></div>
          ${rec ? `<a class="rmd" data-wa-party="${h(p.name)}" data-wa-pay="1" data-remind="${h(p.name)}" href="https://wa.me/${ph}?text=${enc(text)}" target="_blank" rel="noopener">${RICON.bell}Remind</a>` : ""}
          ${ledActs(p.name)}</div></div>`;
      }).join("") || `<div class="empty">${rec ? "Nobody owes you money here." : "You don't owe anyone here."}</div>`;
    } else {
      const counts = { all: allBills.filter((b) => b.amount > 0), over: [], due: [], nodate: [] };
      counts.all.forEach((b) => counts[bst(b)].push(b));
      const tot = (l) => short(l.reduce((a, b) => a + b.amount, 0));
      $("#cchips").innerHTML = [["all", "All"], ["over", "Overdue"], ["due", "Not due yet"], ["nodate", "No due date"]].filter(([k]) => k === "all" || counts[k].length)
        .map(([k, l]) => `<button class="chip ${S.cbill === k ? "on" : ""}" data-bill="${k}">${l} <span class="cnt">${tot(counts[k])}</span></button>`).join("");
      const list = (S.cbill === "all" ? counts.all : counts[S.cbill] || []).filter((b) => !q || (b.party + " " + b.ref).toLowerCase().includes(q))
        .sort((x, y) => (y.overdue || 0) - (x.overdue || 0) || y.amount - x.amount);
      $("#clist").innerHTML = list.slice(0, 400).map((b) => `<div class="pcard"><div class="top"><a class="nm" href="#/ledger/${enc(b.party)}">${h(b.party)}</a><span class="amt">${rupees(b.amount, false)}</span></div>
          <div class="sub"><span>#${h(b.ref)}${b.date ? ` · ${fdate(b.date)}` : ""}</span></div>
          <div class="bot"><div class="ages"><div style="font-size:13.5px">${b.due ? `Due ${fdate(b.due).slice(0, -5)}` : "No due date"}</div>
            <div><span class="billst ${b.overdue > 0 ? "" : "ok"}">${b.overdue > 0 ? `Overdue ${b.overdue} day${b.overdue === 1 ? "" : "s"}` : b.due ? "Not due yet" : `${b.age ?? ""}${b.age !== null && b.age !== undefined ? " days old" : ""}`}</span></div></div>
          ${b.vid ? vActs({ id: b.vid, party: b.party, vtype: "Bill", number: b.ref }) : ""}</div></div>`).join("") || '<div class="empty">No bills here.</div>';
    }
    view.querySelectorAll("[data-age]").forEach((x) => x.onclick = () => { S.cage = x.dataset.age; draw(); });
    view.querySelectorAll("[data-bill]").forEach((x) => x.onclick = () => { S.cbill = x.dataset.bill; draw(); });
    const so = $("#csort"); if (so) so.onclick = () => { S.csort = { amt: "old", old: "name", name: "amt" }[S.csort]; draw(); };
  };
  draw();
  $("#csearch").oninput = (e) => { S.cq = e.target.value; draw(); };
  $("#cmode").querySelectorAll("[data-cm]").forEach((x) => x.onclick = () => { S.cmode = x.dataset.cm; vDues().catch(fail); });
  view.querySelectorAll("[data-remind]").forEach((a) => a.addEventListener("click", () => {
    fetch("/api/reminded", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cid: S.cid, party: a.dataset.remind }) }).catch(() => {});
  }));
}

// ---- barcodes: scan with the Android app's scanner, the browser's camera, or type / use a USB scanner
let scanSeq = 0;
const scanWaiting = {};
window.bahiScanned = (id, code, err) => { const f = scanWaiting[id]; delete scanWaiting[id]; if (f) f(code, err); };
// a short beep for each barcode read (the Android app beeps by itself)
let beepCtx = null;
function beep() {
  try {
    beepCtx = beepCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (beepCtx.state === "suspended") beepCtx.resume();
    const o = beepCtx.createOscillator(), g = beepCtx.createGain();
    o.type = "square"; o.frequency.value = 1800; g.gain.value = 0.08;
    o.connect(g); g.connect(beepCtx.destination);
    o.start(); o.stop(beepCtx.currentTime + 0.12);
  } catch (e) { /* no sound here */ }
  try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {}
}
// after each scan: say what happened and wait - scan the next one only when asked
function scanNext(message, ok = true) {
  return new Promise((res) => {
    const dlg = $("#sheet");
    dlg.innerHTML = `<h3>${ok ? "✓ Scanned" : "Not added"}</h3><div style="padding:0 14px 14px">
      <p style="margin:0 0 12px;font-size:17px">${message}</p>
      <div class="actions" style="padding:0"><button class="btn primary" data-a="next">▥ Scan next</button><button class="btn" data-a="done">Done</button></div></div>`;
    const finish = (v) => { dlg.close(); dlg.onclick = null; dlg.oncancel = null; res(v); };
    dlg.onclick = (e) => { const a = e.target.closest("[data-a]")?.dataset.a; if (a) finish(a === "next"); else if (e.target === dlg) finish(false); };
    dlg.oncancel = () => finish(false);
    if (!dlg.open) dlg.showModal();
  });
}
function scanCode(title = "Scan a barcode") {
  if (window.BahiAndroid && BahiAndroid.scan) {
    return new Promise((res) => { const id = "s" + (++scanSeq); scanWaiting[id] = (c, err) => { if (err) toast("Scanner: " + err); res(c || null); }; BahiAndroid.scan(id); });
  }
  return new Promise((res) => {
    const dlg = $("#sheet");
    const cam = "BarcodeDetector" in window && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    dlg.innerHTML = `<h3>${h(title)}</h3><div style="padding:0 14px 14px">
      ${cam ? '<video id="scvid" playsinline muted style="width:100%;border-radius:8px;background:#000;max-height:50vh"></video><p class="hint">Point the camera at the barcode.</p>' : ""}
      <form id="scf" class="form" style="padding:0"><label>${cam ? "Or type it" : "Type the barcode, or scan it with a barcode scanner"}<input name="code" autocomplete="off" autocapitalize="off" inputmode="text" ${cam ? "" : "autofocus"}></label>
      <div class="actions"><button class="btn primary" type="submit">OK</button><button class="btn" type="button" data-x>Cancel</button></div></form></div>`;
    let stream = null, done = false;
    const finish = (v) => { if (done) return; done = true; if (stream) stream.getTracks().forEach((t) => t.stop()); dlg.close(); dlg.onclick = null; res(v); };
    dlg.showModal();
    dlg.querySelector("[data-x]").onclick = () => finish(null);
    dlg.onclick = (e) => { if (e.target === dlg) finish(null); };
    dlg.oncancel = () => finish(null);
    $("#scf").onsubmit = (e) => { e.preventDefault(); const v = e.target.code.value.trim(); if (v) beep(); finish(v || null); };
    if (!cam) { setTimeout(() => { const f = $("#scf"); if (f) f.code.focus(); }, 50); return; }
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const v = $("#scvid"); v.srcObject = stream; await v.play();
        const det = new BarcodeDetector();
        while (!done) {
          const found = await det.detect(v).catch(() => []);
          if (found.length) { beep(); finish(found[0].rawValue); break; }
          await new Promise((r) => setTimeout(r, 200));
        }
      } catch (e) { const vd = $("#scvid"); if (vd) vd.replaceWith(Object.assign(document.createElement("p"), { className: "hint", textContent: "The camera isn't available here; type the barcode instead." })); }
    })();
  });
}
async function barcodeMap() {
  const d = await api(cpath("barcodes"));
  S.bcodes = d.codes || {};
  return S.bcodes;
}
// a barcode no item has yet: pick the item for it (users who can see stock)
async function assignBarcode(code, items, preset = "") {
  if (!can("stock")) { toast(`Barcode ${code} isn't set on any item.`); return null; }
  return new Promise((res) => {
    const dlg = $("#sheet");
    dlg.innerHTML = `<h3>New barcode</h3><div style="padding:0 14px 14px">
      <p class="hint" style="margin:0 0 8px">Barcode <b>${h(code)}</b> isn't on any item yet. Which item is it?</p>
      <form id="baf" class="form" style="padding:0"><label>Item<input name="item" list="balist" value="${h(preset)}" placeholder="Start typing an item" required></label>
      <datalist id="balist">${items.map((x) => `<option value="${h(x)}">`).join("")}</datalist>
      <div class="actions"><button class="btn primary" type="submit">Save barcode</button><button class="btn" type="button" data-x>Skip</button></div><div class="msg" role="status"></div></form>
      ${can("e_item") ? `<p class="hint" style="margin:10px 0 0">A product you don't have in Tally yet? <a href="#/new/stockitem" data-new>Make a new stock item</a> with this barcode.</p>` : ""}</div>`;
    const finish = (v) => { dlg.close(); res(v); };
    dlg.showModal();
    dlg.querySelector("[data-x]").onclick = () => finish(null);
    dlg.oncancel = () => finish(null);
    const nw = dlg.querySelector("[data-new]");
    if (nw) nw.onclick = (e) => { e.preventDefault(); S.newBarcode = code; finish(null); location.hash = "#/new/stockitem"; };
    $("#baf").onsubmit = async (e) => {
      e.preventDefault();
      const item = e.target.item.value;
      if (!items.includes(item)) { dlg.querySelector(".msg").textContent = "Pick an item from the list."; return; }
      const r = await fetch(cpath("barcodes"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, item }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { dlg.querySelector(".msg").textContent = j.error || "Couldn't save."; return; }
      if (S.bcodes) S.bcodes[code] = item;
      finish(item);
    };
    setTimeout(() => { const f = $("#baf"); if (f) f.item.focus(); }, 50);
  });
}

// items, as in Livekeeping: Summary / List / Groups, stock chips, and a bell on each item to set its minimum
const SCHIPS = [["all", "All"], ["in", "In stock"], ["low", "Low stock"], ["zero", "No stock"], ["neg", "Negative"]];
const sState = (i) => i.close_qty < -1e-9 ? "neg" : Math.abs(i.close_qty) < 1e-9 ? "zero" : "in";
async function vStock(q) {
  setTitle(false);
  if (q !== undefined) S.sq = q;
  S.stab = S.stab || "list"; S.schip = S.schip || "all";
  const d = await api(cpath("stock", { q: S.sq || "", ...periodParams() }));
  if (!$("#ssearch")) {
    view.innerHTML = `<div class="ctop"><div><div class="ctitle">Items</div><div class="csub" id="ssub"></div></div>
        <button class="btn" id="sscan" type="button" title="Scan a barcode">▥ Scan</button></div>
      <div class="utabs" id="stabs"></div><div id="speriod"></div>
      <input class="search" id="ssearch" type="search" placeholder="Search items" aria-label="Search stock items" value="${h(S.sq || "")}">
      <div id="slist"></div>`;
    $("#ssearch").oninput = (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => vStock(e.target.value).catch(fail), 200); };
    // scan: a known barcode opens its item; a new one is given to an item (then scan the next)
    $("#sscan").onclick = async () => {
      const map = await barcodeMap();
      const names = S.stockNames && S.stockNames.length ? S.stockNames : d.items.map((i) => i.name);
      for (;;) {
        const code = await scanCode("Scan a barcode");
        if (!code) return;
        if (map[code]) { location.hash = `#/item/${enc(map[code])}`; return; }
        const it = await assignBarcode(code, names);
        if (!it) return;
        if (!(await scanNext(`Barcode <b>${h(code)}</b> is now <b>${h(it)}</b>.`))) return;
      }
    };
  }
  $("#stabs").innerHTML = [["sum", "Summary"], ["list", "List"], ["grp", "Groups"]].map(([k, l]) => `<a class="ut ${S.stab === k ? "on" : ""}" href="" data-st="${k}">${l}</a>`).join("") +
    `<a class="ut" href="#/godowns">Godown</a>`;
  $("#stabs").querySelectorAll("[data-st]").forEach((a) => a.onclick = (e) => { e.preventDefault(); S.stab = a.dataset.st; vStock().catch(fail); });
  $("#speriod").innerHTML = periodBar(d.from, d.to);
  wirePeriod(d.from, d.to);
  if (!S.sq) S.stockNames = d.items.map((i) => i.name);
  $("#ssub").textContent = `${d.close_exact ? "" : "≈ "}₹${nf0.format(d.total)} · ${d.items.length} items`;
  const pick = (k, items = d.items) => k === "all" ? items : k === "low" ? items.filter((i) => i.flag === "low") : items.filter((i) => sState(i) === k);
  const tools = `<div class="actions" style="padding:0 0 4px">${can("e_item") ? '<a class="btn primary" href="#/new/stockitem">+ New item</a>' : ""}<a class="btn" href="#/reorder">Reorder list</a><a class="btn" href="#/count">Stock count</a>${excelBtn("stock", periodParams())}</div>`;
  if (S.stab === "sum") {
    const inV = d.items.reduce((a, i) => a + (i.in_value || 0), 0), soldV = d.items.reduce((a, i) => a + (i.sold_value || 0), 0);
    $("#slist").innerHTML = `<section class="page summary">
        <div class="srow"><span class="l">Opening stock, ${fdate(d.from)}</span><b class="v">${d.open_exact ? "" : "≈ "}₹${nf0.format(d.open_total)}</b></div>
        <div class="srow"><span class="l">Purchased (value)</span><b class="v">₹${nf0.format(inV)}</b></div>
        <div class="srow"><span class="l">Sold (value)</span><b class="v">₹${nf0.format(soldV)}</b></div>
        <div class="srow"><span class="l">Closing stock, ${fdate(d.to < iso(new Date()) ? d.to : iso(new Date()))}</span><b class="v">${d.close_exact ? "" : "≈ "}₹${nf0.format(d.total)}</b></div></section>
      <section class="page summary">${SCHIPS.slice(1).map(([k, l]) => `<a class="srow" href="" data-go="${k}"><span class="l">${l}</span><b class="v">${pick(k).length} items ›</b></a>`).join("")}</section>
      ${tools}
      <p class="note" style="border:0">Opening and closing are Tally's own figures for whole months, quarters and years, across all godowns. For other dates Bahi works them out from the nearest month-end and marks them ≈.</p>`;
    $("#slist").querySelectorAll("[data-go]").forEach((a) => a.onclick = (e) => { e.preventDefault(); S.stab = "list"; S.schip = a.dataset.go; vStock().catch(fail); });
    return;
  }
  if (S.stab === "grp") {
    const g = {};
    d.items.forEach((i) => { const k = i.parent || "(no group)"; (g[k] = g[k] || { n: 0, v: 0, s: 0 }); g[k].n++; g[k].v += i.close_value || 0; g[k].s += i.sold_value || 0; });
    const ks = Object.keys(g).sort((x, y) => g[y].v - g[x].v);
    $("#slist").innerHTML = `<section class="page">${ks.map((k) => `<a class="lrow" href="" data-g="${h(k)}"><div class="main"><div class="nm">${h(k)}</div>
        <div class="bal meta">${g[k].n} item${g[k].n === 1 ? "" : "s"} · sold ₹${nf0.format(g[k].s)}</div></div><b>₹${nf0.format(g[k].v)}</b></a>`).join("") || '<div class="empty">No items.</div>'}</section>${tools}`;
    $("#slist").querySelectorAll("[data-g]").forEach((a) => a.onclick = (e) => { e.preventDefault(); S.sgrp = a.dataset.g; S.stab = "list"; vStock().catch(fail); });
    return;
  }
  const base = S.sgrp ? d.items.filter((i) => (i.parent || "(no group)") === S.sgrp) : d.items;
  const shown = pick(S.schip, base);
  $("#slist").innerHTML = `<div class="toolbar">${S.sgrp ? `<button class="chip on" id="sgrpx">${h(S.sgrp)} ✕</button>` : ""}${SCHIPS.map(([k, l]) => `<button class="chip ${S.schip === k ? "on" : ""}" data-sc="${k}">${l} <span class="cnt">${pick(k, base).length}</span></button>`).join("")}</div>
    <section class="page">${shown.slice(0, 400).map((i) => `<div class="icard"><div class="top"><a class="nm" href="#/item/${enc(i.name)}">${h(i.name)}</a><span class="val">${i.close_exact ? "" : "≈ "}₹${nf0.format(i.close_value)}</span></div>
        <div class="grid"><div>HSN<b>${h(i.hsn || "–")}</b></div><div>Avg buy<b>${i.avg_purchase ? "₹" + nf2.format(i.avg_purchase) : "–"}</b></div><div>Sold value<b>₹${nf0.format(i.sold_value || 0)}</b></div>
        <span class="qtybox ${sState(i) === "neg" ? "neg" : i.flag === "low" ? "low" : ""}">${qty(i.close_qty, i.unit)}${can("stock") ? `<button class="bell" data-min="${h(i.name)}" data-unit="${h(i.unit || "")}" data-cur="${i.min ?? ""}" aria-label="Minimum stock alert">${RICON.bell}</button>` : ""}</span></div></div>`).join("")
      || '<div class="empty">No item here.</div>'}
      ${shown.length > 400 ? `<div class="note">Showing 400 of ${shown.length}. Type to narrow down.</div>` : ""}</section>${tools}
    <p class="note" style="border:0">Tap the bell to be told on Telegram when an item runs low. Sold value is for the period above; quantity is at its end.</p>`;
  $("#slist").querySelectorAll("[data-sc]").forEach((b) => b.onclick = () => { S.schip = b.dataset.sc; vStock().catch(fail); });
  const onChip = $("#slist .toolbar .chip.on:not(#sgrpx)"); if (onChip && onChip.parentNode.scrollTo) onChip.parentNode.scrollLeft = onChip.offsetLeft - 16;
  const gx = $("#sgrpx"); if (gx) gx.onclick = () => { S.sgrp = ""; vStock().catch(fail); };
  $("#slist").querySelectorAll("[data-min]").forEach((b) => b.onclick = () => minDialog(b.dataset.min, b.dataset.unit, b.dataset.cur));
}
function minDialog(name, unit, cur) {
  const dlg = $("#sheet");
  dlg.innerHTML = `<h3>Low stock alert</h3><form class="form" id="mind" style="padding:0 14px 14px">
    <p class="hint" style="margin:0 0 8px">Tell me on Telegram when <b>${h(name)}</b> falls below${unit ? ` (${h(unit)})` : ""}</p>
    <input type="number" name="min" min="0" step="any" value="${h(cur)}" placeholder="${unit ? h(unit) + ", " : ""}empty for no minimum" aria-label="Minimum" style="width:100%;box-sizing:border-box" autofocus>
    <div class="actions" style="padding-top:12px"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-x>Cancel</button></div></form>`;
  dlg.showModal();
  dlg.querySelector("[data-x]").onclick = () => dlg.close();
  $("#mind").onsubmit = async (e) => {
    e.preventDefault();
    const v = e.target.min.value;
    const r = await fetch(cpath("stockmin"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item: name, min: v }) });
    dlg.close();
    toast(r.ok ? (v ? `You'll be told when ${name} falls below ${v}.` : "Minimum removed.") : "Couldn't save.");
    if (r.ok) vStock().catch(fail);
  };
}

async function vItem(name) {
  setTitle(true);
  remember("item", name);
  const d = await api(cpath("stock_item", { name, ...periodParams() }));
  const I = d.item;
  view.innerHTML = `
    <div class="crumbs">${h(I.parent || "Stock")}</div>
    <h1 class="title">${h(I.name)}</h1>
    ${periodBar(d.from, d.to)}
    <section class="page"><div class="totals">
      <div><div class="label">Opening, ${fdate(d.from)}</div><span class="amt">${qty(d.period.open_qty, I.unit)}</span><div class="meta">${d.period.open_exact ? "" : "≈ "}${money(d.period.open_value)}</div></div>
      <div><div class="label">Closing${d.period.close_exact ? " (in hand now)" : `, ${fdate(d.to)}`}</div><span class="amt">${qty(d.period.close_qty, I.unit)}</span><div class="meta">${d.period.close_exact ? "" : "≈ "}${money(d.period.close_value)}</div></div>
      <div><div class="label">Came in</div><span class="amt">${qty(d.inward, I.unit)}</span></div>
      <div><div class="label">Went out</div><span class="amt">${qty(d.outward, I.unit)}</span></div>
    </div></section>
    ${can("stock") ? `<section class="page"><form class="form" id="minf" style="padding-top:12px">
      <label>Alert me on Telegram when stock falls below<span style="display:flex;gap:8px;align-items:center"><input type="number" name="min" min="0" step="any" value="${d.period.min ?? ""}" placeholder="no minimum" style="flex:1"> ${h(I.unit || "")}</span></label>
      <button class="btn" type="submit">Save minimum</button></form></section>` : ""}
    <section class="page" id="bcsec"></section>
    ${d.godowns && d.godowns.length ? `<section class="page"><div class="block-title">In each godown now</div>
      ${d.godowns.map((g) => `<div class="row"><div class="main"><div class="name">${h(g.godown)}</div></div>
        <div class="end"><span class="amt${g.qty < 0 ? " down" : ""}">${qty(g.qty, I.unit)}</span></div></div>`).join("")}
      <div class="row"><div class="main"><div class="name"><b>All godowns</b></div></div><div class="end"><b class="amt">${qty(I.closing_qty, I.unit)}</b></div></div>
    </section>` : ""}
    <section class="page"><div class="block-title">Movements</div>
      ${d.moves.map((m) => `<a class="row" href="#/voucher/${m.id}"><div class="main"><div class="name">${h(m.party || m.vtype)}</div>
        <div class="meta">${fdate(m.date)}, ${h(m.vtype)} ${h(m.number)}${m.rate ? `, ₹${nf2.format(m.rate)}` : ""}</div></div>
        <div class="end">${m.transfer ? `<span class="meta">moved between godowns</span>` : m.tracked ? `<span class="meta">${qty(Math.abs(m.qty), I.unit)}, counted on the delivery note</span>` :
          `<span class="amt ${m.qty < 0 ? "down" : "up"}">${m.qty > 0 ? "+" : "−"}${qty(Math.abs(m.qty), I.unit)}</span>`}</div></a>`).join("")
        || '<div class="empty">No movement in this period.</div>'}
    </section>`;
  wirePeriod(d.from, d.to);
  const showCodes = async () => {
    const map = await barcodeMap();
    const mine = Object.keys(map).filter((c) => map[c] === name).sort();
    $("#bcsec").innerHTML = `<div class="block-title">Barcodes <span>${mine.length || "none yet"}</span></div>
      ${mine.map((c) => `<div class="row" style="cursor:default"><div class="main"><div class="name" style="font-family:ui-monospace,monospace">${h(c)}</div></div>
        ${can("stock") ? `<button class="chip" data-rmc="${h(c)}">Remove</button>` : ""}</div>`).join("")}
      ${can("stock") ? `<div class="actions"><button class="btn primary" id="bcadd">▥ Scan a barcode for this item</button></div>
      <p class="hint" style="padding:0 14px 12px">Kept in Bahi (Tally isn't changed). Scan these when making a sales or purchase entry to add the item.</p>` : ""}`;
    const add = $("#bcadd");
    if (add) add.onclick = async () => {
      for (;;) {
        const code = await scanCode(`Barcode for ${name}`);
        if (!code) break;
        const r = await fetch(cpath("barcodes"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, item: name }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { toast(j.error || "Couldn't save."); break; }
        await showCodes();
        if (!(await scanNext(j.moved_from ? `<b>${h(code)}</b> moved here from ${h(j.moved_from)}.` : `<b>${h(code)}</b> added to ${h(name)}.`))) break;
      }
    };
    $("#bcsec").querySelectorAll("[data-rmc]").forEach((b) => b.onclick = async () => {
      if (!confirm(`Remove barcode ${b.dataset.rmc} from ${name}?`)) return;
      await fetch(cpath("barcodes"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: b.dataset.rmc, remove: true }) });
      showCodes().catch(fail);
    });
  };
  showCodes().catch(() => { $("#bcsec").remove(); });
  const mf = $("#minf");
  if (mf) mf.onsubmit = async (e) => {
    e.preventDefault();
    const r = await fetch(cpath("stockmin"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item: name, min: mf.min.value }) });
    toast(r.ok ? (mf.min.value ? `You'll get a Telegram message when ${name} falls below ${mf.min.value}.` : "Minimum removed.") : "Couldn't save.");
  };
}

async function vGodowns(g) {
  setTitle(true);
  const d = await api(cpath("godowns"));
  if (!d.split) {
    view.innerHTML = `<h1 class="title">Stock by godown</h1><div class="empty">Your stock isn't split into godowns in Tally, or the Tally PC hasn't sent godown details yet (they come with the next full sync).</div>`;
    return;
  }
  const rows = g ? d.rows.filter((r) => r.godown === g) : [];
  view.innerHTML = `<h1 class="title">${g ? h(g) : "Stock by godown"}</h1>
    ${g ? `<section class="page">${rows.map((r) => `<a class="row" href="#/item/${enc(r.item)}"><div class="main"><div class="name">${h(r.item)}${r.qty < 0 ? ' <span class="badge negative">negative here</span>' : ""}</div><div class="meta">${h(r.parent || "")}</div></div>
        <div class="end"><span class="amt${r.qty < 0 ? " down" : ""}">${qty(r.qty, r.unit)}</span><div class="meta">${money(r.value)}</div></div></a>`).join("") || '<div class="empty">Nothing here.</div>'}</section>`
    : `<section class="page">${d.godowns.map((x) => `<a class="row" href="#/godowns/${enc(x.godown)}"><div class="main"><div class="name">${h(x.godown)}</div>
        <div class="meta">${x.items} item${x.items === 1 ? "" : "s"}${x.negative ? `, <span class="down">${x.negative} negative</span>` : ""}</div></div><div class="end"><span class="amt">${money(x.value)}</span></div></a>`).join("")}</section>`}
    <p class="note" style="border:0">Godown figures are each item's opening in that godown plus the vouchers Bahi has. A godown can show negative when a transfer was entered late; the total of all godowns is always Tally's closing, and that is what the Stock page and alerts use.${d.godowns.some((x) => x.godown === "Not split by godown") ? " “Not split by godown” is stock Tally counts in the total but Bahi couldn't place, for example from vouchers older than the sync start." : ""}</p>`;
}

async function vBRS(ledger) {
  setTitle(true);
  if (S.brsLed !== ledger) { S.brsLed = ledger; S.brsFrom = S.brsTo = ""; S.brsTab = "tally"; }
  const d = await api(cpath("brs", { ledger: ledger || "", from: S.brsFrom || "", to: S.brsTo || "" }));
  if (!ledger) {
    if (d.ledgers.length === 1) { location.replace("#/brs/" + enc(d.ledgers[0].name)); return; }
    view.innerHTML = `<h1 class="title">Bank reconciliation</h1><section class="page">${d.ledgers.map((l) => `<a class="row" href="#/brs/${enc(l.name)}"><div class="main"><div class="name">${h(l.name)}</div><div class="meta">${l.saved ? "Statement uploaded" : "No statement yet"}</div></div><span class="chev"></span></a>`).join("") || '<div class="empty">No bank ledgers found in Tally (ledgers under Bank Accounts or Bank OD A/c).</div>'}</section>`;
    return;
  }
  const amt = (a) => `<span class="amt ${a < 0 ? "down" : "up"}">${a < 0 ? "−" : "+"}${nf2.format(Math.abs(a))}</span>`;
  const vrow = (v) => `<a class="row" href="#/voucher/${v.id}"><div class="main"><div class="name">${h(v.party || v.vtype)}</div><div class="meta">${fdate(v.date)}, ${h(v.vtype)} ${h(v.number)}${v.narration ? ", " + h(v.narration.slice(0, 80)) : ""}</div></div><div class="end">${amt(v.amount)}</div></a>`;
  const brow = (b, extra = "") => `<div class="row"><div class="main"><div class="name">${h(b.desc || "(no description)")}</div><div class="meta">${fdate(b.date)}${b.ref ? ", ref " + h(b.ref) : ""}</div>${extra}</div><div class="end">${amt(b.amount)}</div></div>`;
  const upload = `<form class="form" id="brsf"><label>${d.matched ? "Add another statement" : "Bank statement"}<input type="file" id="brsfile" accept=".xlsx,.xls,.csv,.txt,.htm,.html" required></label>
      <button class="btn" type="submit">Upload and match</button><p class="meta" id="brsmsg" role="status"></p></form>`;
  if (!d.matched) {
    view.innerHTML = `<h1 class="title">${h(ledger)}</h1><section class="page"><div class="info">
      <div><b>1.</b> In net banking, download the account statement for the period as Excel (or CSV).</div>
      <div><b>2.</b> Choose that file here. Bahi matches every line with the entries on this ledger in Tally.</div></div>${upload}</section>`;
  } else {
    const s = d.summary, tab = S.brsTab || "tally";
    const notBank = [...d.pending, ...d.tally_only];
    const list = tab === "tally" ? (notBank.map(vrow).join("") || '<div class="empty">Everything in Tally shows in the bank.</div>')
      : tab === "bank" ? (d.bank_only.map((b) => brow(b, (d.candidates[b.n] || []).length ? `<button class="linkbtn" data-pair="${b.n}">Pair with a Tally entry</button>` : "")).join("") || '<div class="empty">Every bank entry is in Tally.</div>')
      : d.matched.map((m) => `<a class="row" href="#/voucher/${m.tally.id}"><div class="main"><div class="name">${h(m.tally.party || m.tally.vtype)}</div><div class="meta">Tally ${fdate(m.tally.date)} ${h(m.tally.vtype)} ${h(m.tally.number)} · Bank ${fdate(m.bank.date)}${m.days ? ` (${m.days > 0 ? "+" : ""}${m.days} days)` : ""}${m.manual ? " · paired by you" : ""}</div><div class="meta">${h(m.bank.desc)}</div></div><div class="end">${amt(m.bank.amount)}</div></a>`).join("");
    const line = (l, v, cls = "") => `<div class="row"><div class="main">${l}</div><div class="end"><span class="amt ${cls}">${v === null || v === undefined ? "–" : nf2.format(v)}</span></div></div>`;
    view.innerHTML = `<h1 class="title">${h(ledger)}</h1>
      <div class="dates" style="margin:6px 0 10px"><input type="date" id="bf" value="${d.from}" min="${d.first}" max="${d.last}" aria-label="From date"> to <input type="date" id="bt" value="${d.to}" min="${d.first}" max="${d.last}" aria-label="To date"> <button class="chip" id="bapply">Show</button></div>
      <section class="page"><div class="block-title">Reconciliation on ${fdate(d.to)}</div>
        ${line("Balance as per Tally", s.tally)}
        ${line("Add: cheques issued, not yet in the bank", s.unpresented)}
        ${line("Less: deposits not yet credited by the bank", s.uncleared)}
        ${line("Add: credits in the bank, not in Tally", s.bank_cr)}
        ${line("Less: debits in the bank, not in Tally", s.bank_dr)}
        ${line("<b>Balance as per bank (worked out)</b>", s.expected)}
        ${s.statement !== null ? line("Balance shown on the statement", s.statement) : ""}
        ${s.diff !== null ? (Math.abs(s.diff) < 0.5 ? `<p class="note" style="border:0">The statement balance agrees.</p>` : `<p class="note od" style="border:0">Differs from the statement by ${nf2.format(s.diff)}. Usually an entry dated before ${fdate(d.from)} is still pending, or the statement doesn't start where the Tally balance does.</p>`) : ""}
      </section>
      <div class="toolbar" role="group" aria-label="Show">
        <button class="chip ${tab === "tally" ? "on" : ""}" data-tab="tally">Not in bank yet <span class="cnt">${notBank.length}</span></button>
        <button class="chip ${tab === "bank" ? "on" : ""}" data-tab="bank">Not in Tally <span class="cnt">${d.bank_only.length}</span></button>
        <button class="chip ${tab === "matched" ? "on" : ""}" data-tab="matched">Matched <span class="cnt">${d.matched.length}</span></button></div>
      <section class="page">${list}</section>
      ${tab === "bank" && d.bank_only.length ? '<p class="note" style="border:0">Bank charges, interest and direct transfers usually show here. Enter them in Tally; after the next sync they move to Matched.</p>' : ""}
      <section class="page">${upload}</section>
      <p class="note" style="border:0">Statement ${fdate(d.first)} to ${fdate(d.last)}${d.file ? `, last file ${h(d.file)}` : ""}. Uploading the next month's statement adds to this one. <button class="linkbtn" id="brsclear">Remove statement</button></p>`;
    view.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { S.brsTab = b.dataset.tab; vBRS(ledger).catch(fail); });
    $("#bapply").onclick = () => { S.brsFrom = $("#bf").value; S.brsTo = $("#bt").value; vBRS(ledger).catch(fail); };
    $("#brsclear").onclick = async () => {
      if (!confirm("Remove the uploaded statement for " + ledger + "?")) return;
      await fetch(cpath("brs", { ledger, action: "clear" }), { method: "POST" }); S.brsFrom = S.brsTo = ""; vBRS(ledger).catch(fail);
    };
    view.querySelectorAll("[data-pair]").forEach((b) => b.onclick = () => {
      const n = +b.dataset.pair, bl = d.bank_only.find((x) => x.n === n);
      const ids = d.candidates[n] || [], all = [...d.pending, ...d.tally_only];
      const opts = ids.map((id) => all.find((v) => v.id === id)).filter(Boolean);
      const dlg = $("#sheet");
      dlg.innerHTML = `<h3>Pair ${nf2.format(Math.abs(bl.amount))} on ${fdate(bl.date)}</h3>${opts.map((v) => `<button class="row" data-v="${v.id}"><div class="main"><div class="name">${h(v.party || v.vtype)}</div><div class="meta">${fdate(v.date)}, ${h(v.vtype)} ${h(v.number)}</div></div></button>`).join("") || '<div class="empty">No Tally entry with this amount is left unmatched.</div>'}
        <div class="actions" style="padding-top:12px"><button class="btn" id="dclose">Close</button></div>`;
      dlg.querySelectorAll("[data-v]").forEach((x) => x.onclick = async () => {
        await fetch(cpath("brs", { ledger, action: "pair" }), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n, vid: +x.dataset.v }) });
        dlg.close(); vBRS(ledger).catch(fail);
      });
      $("#dclose").onclick = () => dlg.close();
      dlg.showModal();
    });
  }
  $("#brsf").onsubmit = async (e) => {
    e.preventDefault();
    const file = $("#brsfile").files[0]; if (!file) return;
    $("#brsmsg").textContent = "Reading the statement";
    const r = await fetch(cpath("brs", { ledger }), { method: "POST", headers: { "X-Filename": encodeURIComponent(file.name) }, body: file });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { $("#brsmsg").textContent = j.error || "Couldn't read that file."; return; }
    S.brsFrom = j.from; S.brsTo = j.to; S.brsTab = "tally";
    toast(`${j.added} new bank entries read. ${j.matched.length} matched with Tally.`);
    vBRS(ledger).catch(fail);
  };
}

let syncPoll = null;
async function syncNow() {
  const r = await fetch("/api/sync/now", { method: "POST" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { toast(j.error || "Couldn't ask for a sync."); return; }
  const c0 = S.companies.find((x) => x.id === S.cid), before = c0 ? c0.last_sync : 0, t0 = Date.now();
  toast("Asked the Tally PC to sync. It starts within 2 minutes.");
  clearInterval(syncPoll);
  syncPoll = setInterval(async () => {
    try { await loadCompanies(); } catch (e) { return; }
    const c = S.companies.find((x) => x.id === S.cid);
    const picked = S.sync.last_run * 1000 >= t0 - 1000;
    if ((c && c.last_sync > before) || (picked && c && c.last_seen * 1000 > t0)) {
      clearInterval(syncPoll); syncPoll = null; toast(c && c.last_sync > before ? "Sync finished. Showing the latest figures." : "Synced. Nothing had changed in Tally."); route();
    } else if (Date.now() - t0 > 5 * 60000) {
      clearInterval(syncPoll); syncPoll = null; toast("The Tally PC didn't respond. Is it on, with Tally open?");
    }
  }, 10000);
}

/* every screen under Reports that this login may open: [link, name, what it shows] */
function reportItems() {
  return [
    ["#/entries", "Entries from phone", "Receipts, payments and orders made in the app, and their status", entryKinds().length || S.me.owner],
    ["#/vouchers", "Vouchers", "Search and open any voucher", can("vouchers")],
    ["#/daybook", "Day Book", "Every voucher by date", can("vouchers")],
    ["#/analysis", "Sales analysis", "Top customers and items, margins, this year against last, slow stock", can("accounts")],
    ["#/pl", "Profit &amp; Loss", "Sales, purchases, expenses and profit", can("accounts")],
    ["#/bs", "Balance Sheet", "What the business owns and owes, as on today", can("accounts")],
    ["#/cashbook", "Cash and bank book", "Money in and out each day, with opening and closing balances", can("accounts")],
    ["#/brs", "Bank reconciliation", "Match your bank statement with the bank ledger in Tally", can("accounts")],
    ["#/collect", "Follow-up list", "Who should pay you: overdue, due this week, promises", can("dues")],
    ["#/compare", "Compare periods", "This month, quarter or year against the last one and a year ago", can("accounts")],
    ["#/profit", "Item profit", "Profit on each item and each customer, at Tally's purchase cost", can("accounts")],
    ["#/reorder", "Reorder list", "Items to buy now, by supplier, ready to send", can("stock")],
    ["#/cashflow", "Cash flow forecast", "Cash and bank over the next 30 days, from bills falling due and usual expenses", can("accounts")],
    ["#/lost", "Customers who stopped buying", "Regular buyers who haven't bought for a while, to call back", can("dues")],
    ["#/statements", "Month-end statements", "Send every customer their statement on WhatsApp, one tap each", can("dues")],
    ["#/pricelist", "Price list", "Your items and rates as a PDF to share", can("stock")],
    ["#/gstr1", "GSTR-1", "Sales return, table by table as in Tally and on the GST portal: B2B, B2C, notes, nil-rated, advances, HSN and documents", can("accounts")],
    ["#/gstr3b", "GSTR-3B", "Monthly return, table by table as in Tally: 3.1 outward and reverse charge supplies, 3.2 inter-state supplies, 4 ITC, 5 exempt inward supplies, 6.1 interest and late fee", can("accounts")],
    ["#/einvoice", "E-invoice and e-way bills", "Sales that seem to need an e-invoice or e-way bill but have none", can("accounts")],
    ["#/tds", "TDS and TCS", "Deducted each month by section and party, paid, and due dates", can("accounts")],
    ["#/cheques", "Cheque register", "Post-dated and uncleared cheques, received and issued, with reminders", can("accounts")],
    ["#/count", "Stock count", "Count stock on the phone and compare with Tally", can("stock")],
    ["#/yearend", "Year-end checklist", "What to tidy in Tally before closing the year", can("accounts")],
    ["#/activity", "Staff activity", "Who made which entry, reminder or change in the app, and when", S.me.owner],
    ["#/quotes", "Quotations", "Make and share quotations; turn one into a sales order", can("e_sales") || can("e_order")],
    ["#/groups", "Group summary", "Balances by Tally group", can("accounts")],
    ["#/dues/receivable", "Outstanding", "Bill-wise dues with ageing", can("dues")],
    ["#/stock", "Stock summary", "Quantity and value of every item", can("stock")],
    ["#/dash", "Analysis", "Sales, dues, profit, expenses, parties and stock on one screen", can("accounts")],
    ["#/tb", "Trial Balance", "Closing balance of every group, Dr and Cr, as in Tally", can("accounts")],
    ["#/expenses", "Expenses", "Direct and indirect expenses by month and by ledger", can("accounts")],
    ["#/so/month", "Sales overview", "Sales by month, bill, ledger, item, voucher type, ledger group or stock group", can("accounts")],
    ["#/top/sales/value", "Top items", "Items sold or purchased, by value or by quantity", can("accounts")],
  ].filter((r) => r[3] && S.cid);
}

/* ---------------------------------------------------------------- Reports hub, as in Livekeeping
   Categories down the left, their reports on the right; ★ a report to keep it under Favourites (per phone). */
const RCATS = [["fav", "Favourites", "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"],
  ["acc", "Accounting Reports", "M5 3h14v18H5z M8 7h8 M8 11h8 M8 15h5"], ["mine", "My Entries", "M9 11l2 2 4-4 M5 3h14v18H5z"],
  ["fin", "Financial Reports", "M4 20V10 M10 20V4 M16 20v-7 M22 20H2"], ["top", "Top Reports", "M8 21h8 M12 17v4 M7 4h10v5a5 5 0 0 1-10 0z M17 6h3v2a3 3 0 0 1-3 3 M7 6H4v2a3 3 0 0 0 3 3"],
  ["sales", "Sales Overview", "M3 17l6-6 4 4 8-8 M15 7h6v6"], ["stock", "Stock Reports", "M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8"],
  ["gst", "GST Reports", "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6"], ["more", "More", "M5 12h.01 M12 12h.01 M19 12h.01"]];
function reportCatalog() {
  const A = can("accounts"), D = can("dues"), V = can("vouchers"), K = can("stock");
  return [
    ["daybook", "acc", "Day Book", "#/daybook", V], ["changes", "acc", "Changed in Tally", "#/changes", S.me.owner], ["ledger", "acc", "Ledger Report", "#/parties", canLedgers()], ["expenses", "acc", "Expenses", "#/expenses", A],
    ["lost", "acc", "Inactive Customers", "#/lost", D], ["slow", "acc", "Inactive Items", "#/analysis/slow", A], ["cashbook", "acc", "Cash and Bank Book", "#/cashbook", A],
    ["groups", "acc", "Group Summary", "#/groups", A], ["outstanding", "acc", "Outstanding", "#/dues/receivable", D], ["brs", "acc", "Bank Reconciliation", "#/brs", A],
    ["cheques", "acc", "Cheque Register", "#/cheques", A], ["cashflow", "acc", "Cash Flow Forecast", "#/cashflow", A], ["tds", "acc", "TDS and TCS", "#/tds", A],
    ["myv", "mine", "My Vouchers", "#/vouchers", V, "app"], ["entries", "mine", "Entries from Phone", "#/entries", entryKinds().length || S.me.owner],
    ["quotes", "mine", "My Quotations", "#/quotes", can("e_sales") || can("e_order")], ["myewb", "mine", "My eWay Bills", "#/vouchers", V, "ewb"],
    ["myirn", "mine", "My eInvoices", "#/einvoice", A], ["activity", "mine", "Staff Activity", "#/activity", S.me.owner],
    ["bs", "fin", "Balance Sheet", "#/bs", A], ["pl", "fin", "Profit & Loss", "#/pl", A], ["tb", "fin", "Trial Balance", "#/tb", A],
    ["compare", "fin", "Compare Periods", "#/compare", A], ["yearend", "fin", "Year-end Checklist", "#/yearend", A],
    ["topcust", "top", "Top Customers", "#/analysis/parties", A, "sales"], ["topsup", "top", "Top Suppliers", "#/analysis/parties", A, "purchase"],
    ["sv", "top", "Items Sold by Value", "#/top/sales/value", A], ["pv", "top", "Items Purchased by Value", "#/top/purchase/value", A],
    ["sq", "top", "Items Sold by Qty", "#/top/sales/qty", A], ["pq", "top", "Items Purchased by Qty", "#/top/purchase/qty", A], ["iprofit", "top", "Item Profit", "#/profit", A],
    ["so_month", "sales", "By Month", "#/so/month", A], ["so_bill", "sales", "By Bills", "#/so/bill", A], ["so_ledger", "sales", "By Ledger", "#/so/ledger", A],
    ["so_item", "sales", "By Stock Item", "#/so/item", A], ["so_vtype", "sales", "By Voucher Type", "#/so/vtype", A], ["so_lgroup", "sales", "By Ledger Group", "#/so/lgroup", A],
    ["so_sgroup", "sales", "By Stock Group", "#/so/sgroup", A], ["salesday", "sales", "Sales by Day", "#/sales", can("sales")], ["years", "sales", "This Year vs Last", "#/analysis/years", A],
    ["instock", "stock", "In Stock", "#/stockf/in", K], ["nostock", "stock", "Not in Stock", "#/stockf/zero", K], ["negstock", "stock", "Negative Stock", "#/stockf/neg", K],
    ["lowstock", "stock", "Low Stock", "#/stockf/low", K], ["sgroups", "stock", "Stock Groups", "#/stockf/grp", K], ["stocksum", "stock", "Stock Summary", "#/stockf/sum", K],
    ["godowns", "stock", "Stock by Godown", "#/godowns", K], ["reorder", "stock", "Reorder List", "#/reorder", K], ["count", "stock", "Stock Count", "#/count", K], ["pricelist", "stock", "Price List", "#/pricelist", K], ["labels", "stock", "Barcode and Price Labels", "#/labels", K],
    ["gstr1", "gst", "GSTR-1", "#/gstr1", A], ["gstr3b", "gst", "GSTR-3B", "#/gstr3b", A], ["einv", "gst", "e-Invoice and e-Way Bills", "#/einvoice", A],
    ["crm", "more", "CRM: Follow-ups and Enquiries", "#/crm/tasks", can("crm")], ["wainbox", "more", "WhatsApp Inbox", "#/crm/wa", can("wa_inbox")], ["greet", "more", "Festival Greetings", "#/crm/greet", can("crm")],
    ["followup", "more", "Follow-up List", "#/collect", D], ["statements", "more", "Month-end Statements", "#/statements", D], ["duedates", "more", "Due Dates", "#/duedates", D],
    ["schemes", "more", "Supplier Schemes", "#/schemes", A], ["renewals", "more", "Licenses and Renewals", "#/renewals", S.me.owner],
    ["check", "more", "Sync Check", "#/check", S.me.owner], ["whatsnew", "more", "What's New", "#/whatsnew", true], ["settings", "more", "Settings", "#/settings", true],
  ].filter((r) => r[4] && (S.cid || r[1] === "more"));
}
function rfavs() { try { const v = JSON.parse(localStorage.getItem("rfav") || "null"); if (Array.isArray(v)) return v; } catch (e) {} return ["daybook", "ledger", "topcust", "pl", "myv"]; }
function vReports() {
  setTitle(false);
  const all = reportCatalog(), favs = rfavs();
  const has = (k) => k === "fav" || all.some((r) => r[1] === k);
  S.rcat = S.rcat && has(S.rcat) ? S.rcat : "fav";
  const c = S.companies.find((x) => x.id === S.cid);
  const draw = () => {
    const favsNow = rfavs();
    const list = S.rcat === "fav" ? favsNow.map((k) => all.find((r) => r[0] === k)).filter(Boolean) : all.filter((r) => r[1] === S.rcat);
    view.innerHTML = `<div class="rhead"><h1 class="title" style="margin:0">Reports</h1>${can("accounts") ? '<a class="rtoggle" href="#/dash"><svg viewBox="0 0 24 24"><path d="M4 20V10 M10 20V4 M16 20v-7"/></svg>Analysis</a>' : ""}</div>
      ${S.sync.mode !== "paused" && S.cid ? `<button class="syncbar" id="syncrow">⟳ Sync now<span>${S.sync.mode === "manual" ? "Sync is manual. " : ""}Get the latest from Tally</span></button>` : ""}
      ${S.cid ? "" : '<section class="page"><div class="empty">No Tally data yet. Reports appear after the first sync from the Tally PC. Settings work already.</div></section>'}
      <div class="rhub"><nav class="rrail">${RCATS.filter(([k]) => has(k)).map(([k, l, ic]) => `<button class="${S.rcat === k ? "on" : ""}" data-rc="${k}"><span class="ri"><svg viewBox="0 0 24 24"><path d="${ic}"/></svg></span>${l}</button>`).join("")}</nav>
      <div class="rlist">${list.map(([k, , l, href, , extra]) => `<div class="rrow"><button class="star ${favsNow.includes(k) ? "on" : ""}" data-fav="${k}" aria-label="Favourite">${favsNow.includes(k) ? "★" : "☆"}</button>
        <a href="${href}" ${extra ? `data-x="${extra}" data-k="${k}"` : ""}>${l}${k === "entries" && S.me.owner && S.approvals ? ` <span class="badge">${S.approvals}</span>` : ""}<span class="chev"></span></a></div>`).join("")
        || `<div class="empty" style="padding:20px 12px">Tap ☆ next to any report to keep it here.</div>`}</div></div>
      ${c && S.me.owner ? `<p class="note" style="border:0">Data from ${fdate(c.from_date)} to ${fdate(c.to_date)} · ${c.ledgers} ledgers, ${c.vouchers} vouchers · as of ${asOf(c.data_at || c.last_sync)} · app ${h(S.me.version || APP_VERSION)}</p>` : ""}
      <div class="actions" style="padding:0 0 14px"><button class="btn" id="theme">Switch light/dark</button><button class="btn" id="logout">Log out</button></div>`;
    view.querySelectorAll("[data-rc]").forEach((b) => b.onclick = () => { S.rcat = b.dataset.rc; draw(); });
    view.querySelectorAll("[data-fav]").forEach((b) => b.onclick = () => {
      const f = rfavs(), i = f.indexOf(b.dataset.fav);
      if (i >= 0) f.splice(i, 1); else f.push(b.dataset.fav);
      try { localStorage.setItem("rfav", JSON.stringify(f)); } catch (e) {}
      draw();
    });
    view.querySelectorAll("a[data-x]").forEach((a) => a.addEventListener("click", () => {
      const x = a.dataset.x;
      if (a.dataset.k === "myv") S.vsrc = "app";
      else if (a.dataset.k === "myewb") { S.vflt = "ewb"; S.vsrc = ""; }
      else S.akind = x;
    }));
    if ($("#syncrow")) $("#syncrow").onclick = () => syncNow();
    $("#logout").onclick = logOut;
    $("#theme").onclick = toggleTheme;
  };
  draw();
}

/* ---------------------------------------------------------------- small charts drawn with plain HTML */
function barsV(rows, fmt = short) {        // rows [{label, value}] as columns
  const top = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return `<div class="vbars">${rows.map((r) => `<div class="vb" title="${h(r.label)}: ${fmt(r.value)}"><span class="v">${r.value ? fmt(r.value) : ""}</span>
    <span class="b" style="height:${Math.max(r.value ? 3 : 0, Math.abs(r.value) / top * 100)}%"></span><span class="l">${h(r.label)}</span></div>`).join("")}</div>`;
}
function barsH(rows, fmt = short) {        // rows [{label, value, href}] as bars across
  const top = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return `<div class="hbars">${rows.map((r) => `<${r.href ? `a href="${r.href}"` : "div"} class="hb"><span class="l">${h(r.label)}</span>
    <span class="t"><span class="b" style="width:${Math.max(1, Math.abs(r.value) / top * 100)}%"></span><span class="v">${fmt(r.value)}</span></span></${r.href ? "a" : "div"}>`).join("")}</div>`;
}
const DCOL = ["#4caf1d", "#f4b740", "#3b82f6", "#ef6c3a", "#9aa3ad", "#8b5cf6"];
function donut(parts, fmt = short) {        // parts [{label, value}]
  const tot = parts.reduce((a, p) => a + Math.max(0, p.value), 0) || 1;
  let at = 0;
  const stops = parts.map((p, i) => { const a = at; at += Math.max(0, p.value) / tot * 100; return `${DCOL[i % DCOL.length]} ${a}% ${at}%`; }).join(",");
  return `<div class="donut"><div class="ring" style="background:conic-gradient(${stops || "#e7e9ee 0 100%"})"></div>
    <div class="legend">${parts.map((p, i) => `<div><i style="background:${DCOL[i % DCOL.length]}"></i>${h(p.label)}: <b>${fmt(p.value)}</b></div>`).join("")}</div></div>`;
}
const kpis = (arr) => `<div class="kpis">${arr.map(([l, v, cls]) => `<div class="kpi ${cls || ""}"><span>${l}</span><b>${v}</b></div>`).join("")}</div>`;
const monLabel = (m) => `${MON[+m.slice(5, 7) - 1]}${m.slice(2, 4)}`;

/* ---------------------------------------------------------------- Analysis: the whole business on one screen */
const DSECT = [["sales", "Sales"], ["rec", "Receivables"], ["pl", "Profit & Loss"], ["exp", "Expenses"], ["bs", "Balance Sheet"], ["parties", "Parties"], ["stock", "Stock Items"], ["pay", "Payables"], ["mine", "My Vouchers"]];
async function vDash() {
  setTitle(true);
  const d = await api(cpath("lkdash", periodParams()));
  const due = (x, href) => kpis([["Total due", short(x.total)], ["Overdue", short(x.overdue), "od"], ["Pending bills", nf0.format(x.bills)]]) +
    donut(x.buckets.map((b) => ({ label: b.label, value: b.amount }))) + `<a class="dlink" href="${href}">Open ›</a>`;
  const sec = (id, title, body) => `<section class="page dsec" id="ds-${id}"><div class="block-title">${title}</div><div class="dbody">${body}</div></section>`;
  view.innerHTML = `<div class="rhead"><h1 class="title" style="margin:0">Analysis</h1><a class="rtoggle off" href="#/reports">Reports</a></div>
    <div class="qtiles">${qtile("#/daybook", "mine", "Day Book")}${qtile("#/parties", "brs", "Ledger Report")}${qtile("#/analysis/parties", "gst", "Top Customer")}${qtile("#/pl", "einv", "Profit & Loss")}</div>
    ${periodBar(d.from, d.to)}
    <div class="toolbar dchips">${DSECT.map(([k, l]) => `<button class="chip" data-go="${k}">${l}</button>`).join("")}</div>
    ${sec("sales", "Sales Overview", kpis([["Total sales", short(d.sales.total)], ["Avg bill value", short(d.sales.avg)], ["Repeat customers", d.sales.repeat + "%"]]) +
      barsV(d.sales.months.map((m) => ({ label: monLabel(m.month), value: m.value }))) +
      `<div class="dlinks"><a href="#/daybook">Day Book</a><a href="#/so/bill">Bill wise</a><a href="#/so/item">Item wise</a><a href="#/so/ledger">Party wise</a></div>`)}
    ${sec("rec", "Receivables", due(d.receivable, "#/dues/receivable"))}
    ${sec("pl", "Profit & Loss", kpis([["Revenue", short(d.pl.revenue)], ["Gross profit", short(d.pl.gross)], ["Net profit", short(d.pl.net), d.pl.net < 0 ? "od" : "ok"]]) + `<a class="dlink" href="#/pl">Open ›</a>`)}
    ${sec("exp", "Expenses", kpis([["Total", short(d.expenses.total)], ["Direct", short(d.expenses.direct)], ["Indirect", short(d.expenses.indirect)]]) +
      barsV(d.expenses.months.map((m) => ({ label: monLabel(m.month), value: m.direct + m.indirect }))) + `<a class="dlink" href="#/expenses">Open ›</a>`)}
    ${sec("bs", "Balance Sheet", `<div class="bsl">${d.bs.assets.map((x) => `<a href="#/bs"><span>${h(x.name)}</span><b>${rupees(x.amount)}</b></a>`).join("")}
      <div class="tot"><span>Total assets</span><b>${rupees(d.bs.total)}</b></div>${d.bs.liabilities.map((x) => `<a href="#/bs"><span>${h(x.name)}</span><b>${rupees(x.amount)}</b></a>`).join("")}
      <div class="tot"><span>Total liabilities</span><b>${rupees(d.bs.liabilities.reduce((a, x) => a + x.amount, 0))}</b></div></div>`)}
    ${sec("parties", "Parties", kpis([["Customers", nf0.format(d.parties.total)], ["Top 5 customers", short(d.parties.top5)], ["Inactive", nf0.format(d.parties.inactive), "od"]]) +
      barsH(d.parties.top.map((p) => ({ label: p.name, value: p.value, href: `#/ledger/${enc(p.name)}` }))) +
      `<div class="dlinks"><a href="#/lost">Inactive customers</a><a href="#/analysis/parties">Top customers</a><a href="#/dues/receivable">Outstanding</a></div>`)}
    ${sec("stock", "Stock Items", kpis([["In stock", d.stock.in], ["Not in stock", d.stock.none], ["Negative", d.stock.negative, "od"], ["Inactive", d.stock.inactive]]) +
      `<div class="block-title" style="padding:6px 0 0">Highest sales</div>` + barsH(d.stock.top.map((p) => ({ label: p.name, value: p.value, href: `#/item/${enc(p.name)}` }))) +
      `<div class="dlinks"><a href="#/top/sales/value">Sold by value</a><a href="#/top/purchase/value">Purchased by value</a><a href="#/top/sales/qty">Sold by qty</a><a href="#/top/purchase/qty">Purchased by qty</a></div>`)}
    ${sec("pay", "Payables", due(d.payable, "#/dues/payable"))}
    ${sec("mine", "My Created Vouchers", d.mine.length ? barsH(d.mine.map((m) => ({ label: m.base, value: m.n })), (n) => nf0.format(n)) + `<a class="dlink" href="#/vouchers" onclick="S.vsrc='app'">Open ›</a>` : '<div class="empty">No vouchers made in the app in this period.</div>')}`;
  wirePeriod(d.from, d.to);
  view.querySelectorAll("[data-go]").forEach((b) => b.onclick = () => { const el = $(`#ds-${b.dataset.go}`); window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 70, behavior: "smooth" }); });
}

/* ---------------------------------------------------------------- vouchers changed in Tally after Bahi had them */
const TCK = [["", "All"], ["edited", "Edited"], ["deleted", "Deleted"], ["cancelled", "Cancelled"]];
async function vChanges() {
  setTitle(true);
  S.tck = S.tck || "";
  const d = await api(cpath("tchanges", { kind: S.tck }));
  const total = Object.values(d.counts).reduce((a, n) => a + n, 0);
  const tag = { edited: ["Edited", "amb"], deleted: ["Deleted", "bad"], cancelled: ["Cancelled", "no"], bulk: ["Removed", "bad"] };
  const when = (r) => `${r.prev_sync ? `between ${asOf(r.prev_sync)} and ` : "by "}${asOf(r.at)}`;
  view.innerHTML = `<h1 class="title">Changed in Tally</h1>
    <p class="subtitle">Vouchers edited, cancelled or deleted in Tally after Bahi had synced them, with what changed. Tally doesn't say who did it; the time is between two syncs.</p>
    <div class="toolbar">${TCK.map(([k, l]) => `<button class="chip ${S.tck === k ? "on" : ""}" data-tk="${k}">${l} <span class="cnt">${k ? d.counts[k] || 0 : total}</span></button>`).join("")}
      ${d.unseen ? `<button class="chip" id="tcseen">Mark ${d.unseen} as seen</button>` : ""}</div>
    ${d.changes.map((r) => {
      const [t, cls] = tag[r.kind] || [r.kind, "no"];
      const head = `<div class="tchead"><span class="gtag ${cls}">${t}</span>${r.seen ? "" : '<span class="newdot" title="New"></span>'}<b>${h(r.vtype)} ${h(r.number)}</b><span class="amt">${rupees(r.amount)}</span></div>
        <div class="meta">${h(r.party)}${r.date ? ` · dated ${fdate(r.date)}` : ""}</div><div class="meta">Found ${when(r)}</div>`;
      const diff = r.diff.length ? `<div class="tcdiff">${r.diff.map(([what, a, b]) => `<div class="tcl"><span class="w">${h(what)}</span><span>${b !== "" || r.kind !== "deleted" ? `<s>${h(a)}</s> → <b>${h(b)}</b>` : h(a)}</span></div>`).join("")}</div>` : "";
      return `<section class="page tcard">${r.vid ? `<a href="#/voucher/${r.vid}" class="tclink">${head}</a>` : head}${diff}</section>`;
    }).join("") || `<section class="page"><div class="empty">${total ? "Nothing of this kind." : "Nothing changed in Tally since Bahi started watching. Edits and deletions of synced vouchers will show here."}</div></section>`}`;
  view.querySelectorAll("[data-tk]").forEach((b) => b.onclick = () => { S.tck = b.dataset.tk; vChanges().catch(fail); });
  if ($("#tcseen")) $("#tcseen").onclick = async () => { await fetch(cpath("tchanges_seen"), { method: "POST" }); vChanges().catch(fail); };
}

/* ---------------------------------------------------------------- Trial Balance */
async function vTB() {
  setTitle(true);
  const d = await api(cpath("tb"));
  const cell = (n) => n ? nf2.format(n) : "";
  view.innerHTML = `<h1 class="title">Trial Balance</h1><p class="subtitle">Closing balances as on ${fdate(d.as_at)}, as in Tally. Tap a group to see what's in it.</p>
    <section class="page tb"><div class="tbh"><span>Particulars</span><span>Debit</span><span>Credit</span></div>
    ${d.rows.map((r, i) => `<button class="tbr" data-tb="${i}"><span class="n">${h(r.name)}</span><span>${cell(r.dr)}</span><span>${cell(r.cr)}</span></button>
      <div class="tbd" id="tbd${i}" hidden>${r.lines.map((l) => `<a class="tbr sub" href="${l.group ? `#/group/${enc(l.name)}` : `#/ledger/${enc(l.name)}`}"><span class="n">${h(l.name)}</span><span>${cell(l.amount > 0 ? l.amount : 0)}</span><span>${cell(l.amount < 0 ? -l.amount : 0)}</span></a>`).join("")}</div>`).join("")}
    ${Math.abs(d.diff) > 0.005 ? `<div class="tbr"><span class="n od">Difference in opening balances</span><span>${cell(d.diff < 0 ? -d.diff : 0)}</span><span>${cell(d.diff > 0 ? d.diff : 0)}</span></div>` : ""}
    <div class="tbr tot"><span class="n">Grand Total</span><span>${nf2.format(Math.max(d.dr, d.cr))}</span><span>${nf2.format(Math.max(d.dr, d.cr))}</span></div></section>
    ${Math.abs(d.diff) > 0.005 ? `<p class="note" style="border:0">Debits and credits differ by ${rupees(Math.abs(d.diff))}: Tally shows this as a difference in opening balances, or a voucher didn't add up (see Sync check).</p>` : ""}`;
  view.querySelectorAll("[data-tb]").forEach((b) => b.onclick = () => { const el = $(`#tbd${b.dataset.tb}`); el.hidden = !el.hidden; b.classList.toggle("open", !el.hidden); });
}

/* ---------------------------------------------------------------- Expenses */
async function vExpenses() {
  setTitle(true);
  const d = await api(cpath("expenses", periodParams()));
  view.innerHTML = `<h1 class="title">Expenses</h1>${periodBar(d.from, d.to)}
    <section class="page"><div class="dbody">${kpis([["Total", short(d.total)], ["Direct", short(d.direct)], ["Indirect", short(d.indirect)]])}
      ${barsV(d.months.map((m) => ({ label: monLabel(m.month), value: m.direct + m.indirect })))}</div></section>
    <section class="page">${d.ledgers.map((l) => `<a class="lrow" href="#/ledger/${enc(l.ledger)}"><div class="main"><div class="nm">${h(l.ledger)}</div><div class="lmeta">${l.direct ? "Direct" : "Indirect"} expense · ${d.total ? Math.round(l.amount / d.total * 100) : 0}%</div></div><b>${rupees(l.amount)}</b></a>`).join("") || '<div class="empty">No expenses in this period.</div>'}</section>`;
  wirePeriod(d.from, d.to);
}

/* ---------------------------------------------------------------- top items */
async function vTop(kind, by) {
  setTitle(true);
  kind = kind === "purchase" ? "purchase" : "sales"; by = by === "qty" ? "qty" : "value";
  const d = await api(cpath("topitems", { kind, by, ...periodParams() }));
  view.innerHTML = `<h1 class="title">Items ${kind === "sales" ? "sold" : "purchased"} by ${by === "qty" ? "quantity" : "value"}</h1>
    <div class="toolbar">${[["sales", "value", "Sold · value"], ["sales", "qty", "Sold · qty"], ["purchase", "value", "Purchased · value"], ["purchase", "qty", "Purchased · qty"]].map(([k, b, l]) =>
      `<a class="chip ${k === kind && b === by ? "on" : ""}" href="#/top/${k}/${b}">${l}</a>`).join("")}</div>${periodBar(d.from, d.to)}
    <section class="page"><div class="dbody">${kpis([["Total value (before tax)", short(d.total)], ["Items", nf0.format(d.items.length)]])}</div>
    ${d.items.map((r, i) => `<a class="lrow" href="#/item/${enc(r.item)}"><div class="main"><div class="nm">${i + 1}. ${h(r.item)}</div>
      <div class="lmeta">${qty(r.qty, r.unit)} · avg ₹${nf2.format(r.rate)} · ${r.bills} bills</div><div class="daybar"><span style="width:${Math.max(1, r.bar)}%"></span></div></div>
      <b>${by === "qty" ? qty(r.qty, r.unit) : rupees(r.value)}</b></a>`).join("") || '<div class="empty">Nothing in this period.</div>'}</section>`;
  wirePeriod(d.from, d.to);
}

/* ---------------------------------------------------------------- sales overview */
const SOBY = [["month", "Month"], ["bill", "Bills"], ["ledger", "Ledger"], ["item", "Stock item"], ["vtype", "Voucher type"], ["lgroup", "Ledger group"], ["sgroup", "Stock group"]];
async function vOverview(by) {
  setTitle(true);
  by = SOBY.some(([k]) => k === by) ? by : "month";
  S.sokind = S.sokind || "sales";
  const d = await api(cpath("overview", { by, kind: S.sokind, ...periodParams() }));
  const link = (r) => by === "bill" ? `#/voucher/${r.id}` : by === "ledger" ? `#/ledger/${enc(r.name)}` : by === "item" ? `#/item/${enc(r.name)}` : by === "lgroup" ? `#/group/${enc(r.name)}` : "";
  view.innerHTML = `<h1 class="title">${S.sokind === "sales" ? "Sales" : "Purchase"} overview</h1>
    <div class="toolbar"><button class="chip ${S.sokind === "sales" ? "on" : ""}" data-sk="sales">Sales</button><button class="chip ${S.sokind === "purchase" ? "on" : ""}" data-sk="purchase">Purchase</button></div>
    <div class="toolbar">${SOBY.map(([k, l]) => `<a class="chip ${k === by ? "on" : ""}" href="#/so/${k}">By ${l.toLowerCase()}</a>`).join("")}</div>
    ${periodBar(d.from, d.to)}
    <section class="page"><div class="dbody">${kpis([[["item", "sgroup"].includes(by) ? "Total before tax" : "Total with tax", short(d.total)], [by === "bill" ? "Bills" : "Rows", nf0.format(d.rows.length)]])}
      ${by === "month" ? barsV(d.rows.map((r) => ({ label: monLabel(r.name), value: r.value }))) : ""}</div>
    ${d.rows.map((r) => { const href = link(r); const inner = `<div class="main"><div class="nm">${h(by === "month" ? `${MON[+r.name.slice(5, 7) - 1]} ${r.name.slice(0, 4)}` : r.name || "(none)")}</div>
      <div class="lmeta">${by === "bill" ? `${h(r.sub || "")} · ${fdate(r.date)}` : `${nf0.format(r.n)} ${by === "item" ? `bills · ${qty(r.qty, r.unit)}` : "bills"}`}</div>
      ${by === "bill" ? "" : `<div class="daybar"><span style="width:${Math.max(1, r.bar)}%"></span></div>`}</div><b>${rupees(r.value)}</b>`;
      return href ? `<a class="lrow" href="${href}">${inner}</a>` : `<div class="lrow">${inner}</div>`; }).join("") || '<div class="empty">Nothing in this period.</div>'}</section>`;
  view.querySelectorAll("[data-sk]").forEach((b) => b.onclick = () => { S.sokind = b.dataset.sk; vOverview(by).catch(fail); });
  wirePeriod(d.from, d.to);
}

function toggleTheme() {
  const next = (document.documentElement.dataset.theme || "light") === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch (e) {}
}

function voucherRows(rows, narr) {
  return rows.map((v) => {
    const by = appBy(v), nt = cleanNarr(v.narration);
    return `<div class="vrow${v.status ? " void" : ""}"><a class="main" href="#/voucher/${v.id}">
        <div class="nm">${h(v.party || v.vtype)}${badge(v.status)}${appBadge(v)} <span class="dt">${fdate(v.date).replace(/ (\d{2})(\d{2})$/, " $2")}</span></div>
        <div class="meta">#${h(v.number)} · ${h(v.vtype)}${by ? ` · by ${h(by)}` : ""}${narr && nt ? ` · ${h(nt.replace(/\s+/g, " ").slice(0, 50))}` : ""}</div></a>
      <div class="rt"><div class="amt">₹${nf0.format(Math.abs(v.amount || 0))}</div>${vActs(v)}</div></div>`;
  }).join("");
}

/* fills `el` with a voucher list from `what`, 200 at a time, with a Load more button */
async function pagedVouchers(el, what, params, first, emptyMsg) {
  let rows = first.vouchers.slice(), total = first.total;
  const draw = () => {
    el.innerHTML = (rows.length ? `<div class="count">${total === rows.length ? `${total} voucher${total === 1 ? "" : "s"}` : `Showing ${rows.length} of ${total} vouchers`}</div>` : "") +
      (voucherRows(rows, what === "vouchers") || `<div class="empty">${emptyMsg}</div>`) +
      (rows.length < total ? `<button class="row more" id="more">Load ${Math.min(200, total - rows.length)} more</button>` : "");
    const mb = $("#more", el);
    if (mb) mb.onclick = async () => {
      mb.disabled = true; mb.textContent = "Loading";
      try {
        const d = await api(cpath(what, { ...params, offset: rows.length }));
        rows = rows.concat(d.vouchers); total = d.total; draw();
      } catch (e) { mb.disabled = false; mb.textContent = "Couldn't load. Tap to try again"; }
    };
  };
  draw();
}

/* Main voucher types (Sales, Receipt...) combine all of the company's own types under them.
   Pick a main type, then optionally one of its own types (e.g. GST Sales) from the second row. */
function typeChips(types, base, sub) {
  const top = `<div class="toolbar" role="group" aria-label="Voucher type"><button class="chip ${!base ? "on" : ""}" data-t="">All</button>${types.map((t) =>
    `<button class="chip ${t.base === base ? "on" : ""}" data-t="${h(t.base)}">${h(t.base)}${t.subs.length > 1 ? ` <span class="cnt">${t.subs.length} types</span>` : ""}</button>`).join("")}</div>`;
  const cur = types.find((t) => t.base === base);
  const subs = cur && cur.subs.length ? `<div class="toolbar subtypes" role="group" aria-label="${h(base)} types"><span class="sublbl">${h(base)} types:</span>
    <button class="chip ${!sub ? "on" : ""}" data-st="">All combined</button>${cur.subs.map((x) =>
      `<button class="chip ${x.name === sub ? "on" : ""}" data-st="${h(x.name)}">${h(x.name)} <span class="cnt">${nf0.format(x.n)}</span></button>`).join("")}</div>` : "";
  return top + subs;
}
function wireTypeChips(el, onBase, onSub) {
  el.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => onBase(b.dataset.t));
  el.querySelectorAll("[data-st]").forEach((b) => b.onclick = () => onSub(b.dataset.st));
}

async function vDaybook(type) {
  setTitle(true);
  if (type !== undefined && type !== S.dayType) { S.dayType = type; S.daySub = ""; }
  const params = { ...periodParams(), type: S.dayType, sub: S.daySub || "" };
  const d = await api(cpath("daybook", params));
  view.innerHTML = `<h1 class="title">Day Book</h1>${periodBar(d.from, d.to)}
    <div id="dbtypes">${typeChips(d.types, S.dayType, S.daySub)}</div>
    <section class="page" id="dblist"></section>`;
  pagedVouchers($("#dblist"), "daybook", params, d, "No vouchers in this period.");
  wirePeriod(d.from, d.to);
  wireTypeChips($("#dbtypes"), (t) => vDaybook(t).catch(fail), (st) => { S.daySub = st; vDaybook().catch(fail); });
}

let vSearchT;
const VBASES = ["Sales", "Purchase", "Receipt", "Payment", "Journal", "Contra", "Credit Note", "Debit Note", "Sales Order", "Purchase Order"];
function mon2(m) { const [y, mo] = m.split("-"); return `${MON[+mo - 1]}'${y.slice(2)}`; }
async function vVouchers() {
  setTitle(false);
  if (S.vq === undefined) S.vq = "";
  S.vmode = S.vmode || "v";
  const per = S.vmonth ? { from: `${S.vmonth}-01`, to: `${S.vmonth}-${new Date(+S.vmonth.slice(0, 4), +S.vmonth.slice(5), 0).getDate()}` } : periodParams();
  const flt = S.vsrc === "app" ? { src: "app" } : S.vsrc === "tally" ? { src: "tally" } : S.vflt ? { flt: S.vflt } : {};
  const params = { q: S.vq, type: S.vtype || "", ...per, ...flt };
  const [d, mo] = await Promise.all([
    S.vmode === "l" ? api(cpath("vparties", { type: S.vtype || "", q: S.vq, ...per })) : api(cpath("vouchers", params)),
    api(cpath("vmonths", { type: S.vtype || "", ...periodParams() }))]);
  if (!$("#vsearch")) {
    view.innerHTML = `<div class="vtop"><div class="seg" role="tablist" id="vmode"></div>
        <input class="search" id="vsearch" type="search" inputmode="search" aria-label="Search" value="${h(S.vq)}"></div>
      <div class="utabs" role="tablist" id="vtabs"></div><div class="mchips" id="vmonths"></div><div class="toolbar" id="vflt"></div>
      <div id="vsum"></div><section class="page" id="vlist"></section><div class="actions" id="vxl" style="padding:0 0 12px"></div>`;
    $("#vsearch").oninput = (e) => { clearTimeout(vSearchT); vSearchT = setTimeout(() => { S.vq = e.target.value; vVouchers().catch(fail); }, 250); };
  }
  $("#vsearch").placeholder = S.vmode === "l" ? "Search ledgers…" : "Search vouchers…";
  $("#vmode").innerHTML = [["v", "Vouchers"], ["l", "Ledgers"]].map(([k, l]) => `<button role="tab" aria-selected="${S.vmode === k}" data-vm="${k}">${l}</button>`).join("");
  const have = new Set((d.types || S.vtypesSeen || []).map((t) => t.base));
  if (d.types) S.vtypesSeen = d.types;
  const bases = ["", ...VBASES.filter((b) => have.has(b) || b === S.vtype)];
  $("#vtabs").innerHTML = bases.map((b) => `<button role="tab" aria-selected="${(S.vtype || "") === b}" data-vt="${h(b)}">${b || "All"}</button>`).join("");
  const fyl = (() => { const f = mo.from.slice(2, 4), t = mo.to.slice(2, 4); return f === t ? mon2(mo.from.slice(0, 7)) : `FY ${f}-${t}`; })();
  // money only for one kind of voucher (Sales, Receipt…): under All, sales, receipts, payments and journals added
  // together mean nothing, so the count of vouchers is shown instead
  const mval = (m) => S.vtype ? short(m.v) : `${nf0.format(m.n)} vch`;
  $("#vmonths").innerHTML = `<button class="mchip ${!S.vmonth ? "on" : ""}" data-vmo=""><div class="m">${S.period ? "Period" : fyl}</div><div class="v">${mval(mo)}</div></button>` +
    mo.months.map((m) => `<button class="mchip ${S.vmonth === m.m ? "on" : ""}" data-vmo="${m.m}"><div class="m">${mon2(m.m)}</div><div class="v">${mval(m)}</div></button>`).join("");
  const fl = [["", "All"], ["app", "My vouchers"], ["tally", "From Tally"], ["irn", "Pending eInvoice"], ["ewb", "eWay"]];
  const cur = S.vsrc || S.vflt || "";
  $("#vflt").innerHTML = S.vmode === "l" ? "" : fl.map(([k, l]) => `<button class="chip ${cur === k ? "on" : ""}" data-vf="${k}">${l}${k === "app" && d.counts ? ` <span class="cnt">${d.counts.app}</span>` : ""}</button>`).join("");
  if (S.vmode === "l") {
    const tot = d.parties.reduce((a, p) => a + p.v, 0);
    $("#vsum").innerHTML = `<div class="vsum"><span>${d.parties.length} ledger${d.parties.length === 1 ? "" : "s"}</span><span>₹${nf0.format(tot)} in ${d.parties.reduce((a, p) => a + p.n, 0)} vouchers</span></div>`;
    $("#vlist").innerHTML = d.parties.map((p) => `<div class="lrow"><a class="main" href="#/ledger/${enc(p.party)}"><div class="nm">${h(p.party)}</div>
        <div class="bal">${S.vtype ? `₹${nf0.format(p.v)} ` : ""}<span class="meta" style="color:var(--ink-3);font-size:13px">${S.vtype ? "· " : ""}${p.n} voucher${p.n === 1 ? "" : "s"}</span></div>
        ${p.closing !== null && Math.abs(p.closing) > 0.5 ? `<div class="bal" style="font-size:13.5px;color:var(--ink-3)">Balance ₹${nf0.format(Math.abs(p.closing))}<span class="dc ${p.closing > 0 ? "dr" : "cr"}">${p.closing > 0 ? "Dr" : "Cr"}</span></div>` : ""}</a>
        ${ledActs(p.party)}</div>`).join("") || '<div class="empty">No vouchers in this period.</div>';
    $("#vxl").innerHTML = "";
  } else {
    $("#vsum").innerHTML = "";
    $("#vxl").innerHTML = excelBtn("vouchers", params);
    pagedVouchers($("#vlist"), "vouchers", params, d,
      S.vq ? "No voucher matches that search here. Try another month." : cur === "app" ? "No vouchers made in the app here. Entries made in the app show once the Tally PC has put them into Tally." : cur === "irn" ? "No sales waiting for an e-invoice." : "No vouchers here.");
  }
  $("#vmode").querySelectorAll("[data-vm]").forEach((b) => b.onclick = () => { S.vmode = b.dataset.vm; vVouchers().catch(fail); });
  $("#vtabs").querySelectorAll("[data-vt]").forEach((b) => b.onclick = () => { S.vtype = b.dataset.vt; S.vsub = ""; vVouchers().catch(fail); });
  $("#vmonths").querySelectorAll("[data-vmo]").forEach((b) => b.onclick = () => { S.vmonth = b.dataset.vmo; vVouchers().catch(fail); });
  $("#vflt").querySelectorAll("[data-vf]").forEach((b) => b.onclick = () => {
    const k = b.dataset.vf; S.vsrc = ["app", "tally"].includes(k) ? k : ""; S.vflt = ["irn", "ewb"].includes(k) ? k : ""; vVouchers().catch(fail); });
}

async function vVoucher(id) {
  setTitle(true);
  const d = await api(`/api/c/${S.cid}/voucher/${id}`);
  const V = d.voucher, P = d.party;
  const order = { party: 0, sales: 1, other: 2, tax: 3 };
  const lines = d.lines.slice().sort((a, b) => order[a.kind] - order[b.kind]);
  const taxable = d.items.reduce((a, i) => a + i.amount, 0);
  const tax = d.lines.filter((l) => l.kind === "tax").reduce((a, l) => a + Math.abs(l.amount), 0);
  const gstin = V.party_gstin || P?.gstin;
  view.innerHTML = `
    ${V.status ? `<p class="note warn" style="border:0;padding:0 4px 10px">This voucher is ${V.status === "cancelled" ? "cancelled" : "optional"} in Tally, so it doesn't count in balances, stock or reports.</p>` : ""}
    ${appBy(V) ? `<p class="note" style="border:0;padding:0 4px 10px"><span class="badge appb" style="margin:0 6px 0 0">App</span>Made in the Bahi app by ${h(appBy(V))}, then put into Tally by the Tally PC.</p>` : ""}
    <section class="page vhead">
      <div class="vtype">${h(V.vtype)}${badge(V.status)}</div>
      <div class="vno">No. ${h(V.number)}</div>
      <div class="meta">${fdate(V.date)}${V.reference ? `, ref. ${h(V.reference)}` : ""}</div>
      ${V.party ? `<a class="vparty" href="#/ledger/${enc(V.party)}"><div class="name">${h(V.party)}</div>${gstin ? `<div class="meta">GSTIN ${h(gstin)}</div>` : ""}</a>` : ""}
      <div class="vtotal">${rupees(V.amount)}</div>
      <div class="actions" style="padding:12px 0 0"><button class="btn primary" id="vpdf">${ICON.share}Share PDF</button>
        <button class="btn" id="vprint">${ICON.print}Print</button>
        <a class="btn" href="/api/c/${S.cid}/voucher_pdf/${id}" target="_blank" rel="noopener">${ICON.view}View PDF</a>
        ${["Sales", "Credit Note", "Sales Order", "Delivery Note"].includes(V.base) ? `<button class="btn" id="vfmt">${ICON.print}Other format</button>` : ""}
        ${V.party ? `<a class="btn" href="#/ledger/${enc(V.party)}">Party ledger</a>` : ""}
        ${d.email && d.email.ready && !V.status ? `<button class="btn" id="vmail">${ICON.mail}Email</button>` : ""}
        ${V.base === "Receipt" && V.party ? `<a class="btn wa" href="https://wa.me/${digits(P?.mobile || P?.phone)}?text=${enc(`Dear ${V.party}, we have received your payment of ${rupees(Math.abs(V.amount))} on ${fdate(V.date)} (receipt no. ${V.number}). Thank you!\n${S.companies.find((c) => c.id === S.cid)?.name || ""}`)}" target="_blank" rel="noopener">${ICON.wa}Say thank you</a>` : ""}</div>
    </section>
    ${d.items.length ? `<section class="page"><div class="block-title"><span>Items</span><span>Amount</span></div>
      ${d.items.map((i) => `<a class="row" href="#/item/${enc(i.item)}"><div class="main"><div class="name">${h(i.item)}</div>
        <div class="meta">${qty(Math.abs(i.qty), i.unit)}${i.rate ? ` at ₹${nf2.format(i.rate)}` : ""}</div></div><div class="end">${money(i.amount)}</div></a>`).join("")}
      ${tax > 0.005 ? `<div class="sumline"><span>Taxable value</span>${money(taxable)}</div><div class="sumline"><span>GST</span>${money(tax)}</div>` : ""}
      </section>` : ""}
    <section class="page"><div class="block-title"><span>Accounts</span><span>Dr / Cr</span></div>
      ${lines.map((l) => `<a class="row${l.cashbank || isCashBank(l.chain) ? " flip" : ""}" href="#/ledger/${enc(l.ledger)}"><div class="main"><div class="name">${h(l.ledger)}</div>${l.kind === "tax" ? '<div class="meta">GST</div>' : ""}</div><div class="end">${drcr(l.amount)}</div></a>`).join("")}
    </section>
    ${d.bills.length ? `<section class="page"><div class="block-title">Bill references</div>
      ${d.bills.map((b) => { const inner = `<div class="main"><div class="name">${h(b.name || b.btype)}</div><div class="meta">${h(b.btype)}${b.days ? `, ${b.days} days credit` : ""}${b.vid ? ", tap to open the bill" : ""}</div></div><div class="end">${drcr(b.amount)}</div>${b.vid ? '<span class="chev"></span>' : ""}`;
        return b.vid ? `<a class="row" href="#/voucher/${b.vid}">${inner}</a>` : `<div class="row" style="cursor:default">${inner}</div>`; }).join("")}</section>` : ""}
    ${(() => { const E = V.extra || {};
      const rows = [["IRN", E.irn], ["Ack No.", E.ack_no], ["Ack Date", E.ack_date && fdate(E.ack_date)], ["e-Way Bill No.", E.ewb_no],
        ["e-Way Bill date", E.ewb_date && fdate(E.ewb_date)], ["Valid up to", E.ewb_valid], ["Vehicle", E.ewb_vehicle],
        ["Mode", E.ewb_mode], ["Distance", E.ewb_distance && E.ewb_distance + " km"], ["Transporter", E.ewb_transporter]].filter((r) => r[1]);
      return rows.length ? `<section class="page"><div class="block-title">${E.irn ? "e-Invoice" : ""}${E.irn && E.ewb_no ? " and " : ""}${E.ewb_no ? "e-Way Bill" : ""}</div>
        <div class="info">${rows.map(([k, v]) => `<div><span style="color:var(--ink-3)">${k}:</span> <b style="overflow-wrap:anywhere">${h(v)}</b></div>`).join("")}
        <div style="color:var(--ink-3)">${E.ewb_no ? "The PDF has the e-Way Bill as page 2." : ""}${E.qr ? " The PDF prints the signed QR code." : ""}</div></div></section>` : ""; })()}
    ${d.gst_need ? gstNeedCard(d.gst_need) : ""}
    ${V.narration ? `<section class="page"><div class="block-title">Narration</div><div class="info" style="white-space:pre-line">${h(V.narration)}</div></section>` : ""}
    ${!V.balanced ? '<p class="note warn">This voucher\'s debits and credits did not match when it was synced.</p>' : ""}`;
  $("#vpdf").onclick = () => sharePdf(`/api/c/${S.cid}/voucher_pdf/${id}`, `${V.vtype} ${V.number}`, V.party, V.base === "Sales");
  $("#vprint").onclick = () => printPdf(`/api/c/${S.cid}/voucher_pdf/${id}`, `${V.vtype} ${V.number}`);
  if ($("#vfmt")) $("#vfmt").onclick = () => moreSheet("Open the PDF as", [["a4", "A4 page"], ["80", "3 inch thermal (80 mm roll)"], ["58", "2 inch thermal (58 mm roll)"]].map(([f, l]) =>
    ({ label: l, icon: ICON.print, href: `/api/c/${S.cid}/voucher_pdf/${id}?fmt=${f}`, blank: true })));
  const vm = $("#vmail");
  if (vm) vm.onclick = async () => {
    // to the party's address (from their customer link or Tally); without one, ask and keep it for next time
    let to = "", save = false;
    const have = d.email.to || [];
    if (!have.length) {
      to = (prompt(`Email address for ${V.party}? It's kept for their next receipts and invoices.`) || "").trim();
      if (!to) return;
      save = true;
    } else if (!confirm(`Email this ${V.base === "Sales" ? "invoice" : "receipt"} to ${have.join(", ")}${d.email.sender ? `\nfrom ${d.email.sender}` : ""}?`)) return;
    vm.disabled = true;
    try {
      const r = await api(cpath("email_voucher"), { method: "POST", body: JSON.stringify({ vid: id, to, save }) });
      toast(`Emailed to ${r.to.join(", ")}.`);
      if (save) d.email.to = r.to;
    } catch (e) { toast(e.message); }
    vm.disabled = false;
  };
}

async function vSales(kind) {
  setTitle(false);
  if ((kind || S.skind || "sales") !== S.skind) S.ssub = "";
  S.skind = kind || S.skind || "sales";
  const sales = S.skind === "sales";
  const sp = { kind: S.skind, sub: S.ssub || "", ...periodParams() };
  const d = await api(cpath("daily", sp));
  // a year by month, a quarter by week, a month by day; tap a month or week to see its days
  const grain = grainOf(d.from, d.to);
  const dayRow = (x, max) => {
    const dt = new Date(x.date + "T00:00:00");
    return `<a class="row day" href="#/day/${S.skind}/${x.date}"><div class="main">
        <div class="name">${dt.toLocaleDateString("en-IN", { weekday: "short" })}, ${fdate(x.date)}</div>
        <div class="meta">${x.bills} bill${x.bills === 1 ? "" : "s"}${x.returns ? `, returns ${rupees(x.returns, false)}` : ""}</div>
        <div class="daybar"><span style="width:${Math.max(1, (x.total / max) * 100).toFixed(1)}%"></span></div></div>
      <div class="end">${money(x.total)}<div class="meta">${rupees(x.net, false)} before tax</div></div><span class="chev"></span></a>`;
  };
  let body = "";
  if (grain === "day") {
    const max = Math.max(1, ...d.days.map((x) => x.total));
    body = d.days.map((x) => dayRow(x, max)).join("");
  } else {
    const gs = groupBy(d.days, grain, (x) => x.date).map((g) => ({ ...g,
      total: g.items.reduce((t, x) => t + x.total, 0), net: g.items.reduce((t, x) => t + x.net, 0),
      bills: g.items.reduce((t, x) => t + x.bills, 0), returns: g.items.reduce((t, x) => t + (x.returns || 0), 0) }));
    const gmax = Math.max(1, ...gs.map((g) => g.total));
    body = gs.map((g, i) => {
      const dmax = Math.max(1, ...g.items.map((x) => x.total));
      return `<button class="row day grp" data-sg="${i}" aria-expanded="false"><div class="main">
          <div class="name">${h(bucketLabel(g.key, grain, d.from, d.to))}</div>
          <div class="meta">${g.bills} bill${g.bills === 1 ? "" : "s"} on ${g.items.length} day${g.items.length === 1 ? "" : "s"}${g.returns ? `, returns ${rupees(g.returns, false)}` : ""}</div>
          <div class="daybar"><span style="width:${Math.max(1, (g.total / gmax) * 100).toFixed(1)}%"></span></div></div>
        <div class="end">${money(g.total)}<div class="meta">${rupees(g.net, false)} before tax</div></div><span class="chev down"></span></button>
        <div class="gdays" id="sg${i}" hidden>${g.items.map((x) => dayRow(x, dmax)).join("")}</div>`;
    }).join("");
  }
  view.innerHTML = `
    <div class="toolbar" role="group" aria-label="Sales or purchases">
      <a class="chip ${sales ? "on" : ""}" href="#/sales" aria-pressed="${sales}">Sales</a>
      <a class="chip ${!sales ? "on" : ""}" href="#/sales/purchase" aria-pressed="${!sales}">Purchases</a></div>
    ${periodBar(d.from, d.to)}
    ${d.subs.length ? `<div class="toolbar subtypes" role="group" aria-label="Voucher types"><span class="sublbl">${sales ? "Sales" : "Purchase"} types:</span>
      <button class="chip ${!S.ssub ? "on" : ""}" data-ss="">All combined</button>${d.subs.map((x) => `<button class="chip ${x === S.ssub ? "on" : ""}" data-ss="${h(x)}">${h(x)}</button>`).join("")}</div>` : ""}
    <section class="page">
      <div class="hero"><div><div class="label">${S.ssub ? h(S.ssub) : sales ? "Sales" : "Purchases"} with tax</div><div class="big">${short(d.total)}</div></div>
        <div><div class="label">Before tax</div><div class="big" style="font-size:22px">${short(d.net)}</div></div></div>
      <div class="tiles">
        <div class="tile"><div class="label">Bills</div><div class="val">${nf0.format(d.bills)}</div></div>
        <div class="tile"><div class="label">Average a day</div><div class="val">${short(d.avg)}</div></div>
        <div class="tile"><div class="label">${sales ? "Returns" : "Returned"}</div><div class="val">${short(d.returns)}</div></div>
      </div>
      ${d.best && d.best.total ? `<div class="note">Best day: <a href="#/day/${S.skind}/${d.best.date}">${fdate(d.best.date)}</a>, ${rupees(d.best.total, false)}</div>` : ""}
    </section>
    ${body ? `<div class="block-title" style="padding:4px 4px 6px">${GRAIN_WORD[grain]} figures${grain !== "day" ? " <span>tap one to see its days</span>" : ""}</div>` : ""}
    <section class="page">${body || `<div class="empty">No ${sales ? "sales" : "purchases"} in this period.</div>`}</section>
    ${S.ssub ? `<p class="note" style="border:0">Showing only ${h(S.ssub)}. Returns are counted under All combined.</p>` : ""}
    <div class="actions" style="padding:0 0 12px">${excelBtn("daily", sp)}<a class="btn" href="#/analysis">Sales analysis</a></div>`;
  wirePeriod(d.from, d.to);
  view.querySelectorAll("[data-ss]").forEach((b) => b.onclick = () => { S.ssub = b.dataset.ss; vSales().catch(fail); });
  view.querySelectorAll("button.grp[data-sg]").forEach((b) => b.onclick = () => {
    const box = $("#sg" + b.dataset.sg), open = box.hidden;
    box.hidden = !open; b.setAttribute("aria-expanded", String(open));
    b.querySelector(".chev").classList.toggle("up", open);
  });
}

async function vDay(kind, day) {
  setTitle(true);
  const sales = kind !== "purchase";
  const base = sales ? "Sales" : "Purchase", ret = sales ? "Credit Note" : "Debit Note";
  const p = { from: day, to: day };
  const sub = S.skind === kind ? (S.ssub || "") : "";
  const [a, r] = await Promise.all([api(cpath("vouchers", { ...p, type: base, sub })), sub ? Promise.resolve({ vouchers: [] }) : api(cpath("vouchers", { ...p, type: ret }))]);
  const dt = new Date(day + "T00:00:00");
  const tot = a.vouchers.filter((v) => !v.status).reduce((s, v) => s + v.amount, 0);   // cancelled/optional don't count
  view.innerHTML = `<div class="crumbs"><a href="#/sales${sales ? "" : "/purchase"}">${sales ? "Sales" : "Purchases"} by day</a></div>
    <h1 class="title">${dt.toLocaleDateString("en-IN", { weekday: "long" })}, ${fdate(day)}</h1>
    <p class="subtitle">${a.total} bill${a.total === 1 ? "" : "s"}${a.total <= 200 ? `, ${rupees(tot)}` : ""}</p>
    <section class="page" id="dlist"></section>
    ${r.total ? `<h2 class="title" style="font-size:18px">${sales ? "Returns (credit notes)" : "Returns (debit notes)"}</h2><section class="page" id="rlist"></section>` : ""}`;
  pagedVouchers($("#dlist"), "vouchers", { ...p, type: base }, a, `No ${sales ? "sales" : "purchases"} on this day.`);
  if (r.total) pagedVouchers($("#rlist"), "vouchers", { ...p, type: ret }, r, "");
}

const ATABS = [["parties", "Customers"], ["items", "Items"], ["years", "This year vs last"], ["slow", "Slow stock"]];
async function vAnalysis(tab) {
  setTitle(true);
  S.atab = tab || S.atab || "parties";
  S.akind = S.akind || "sales";
  const t = S.atab;
  const tabs = `<div class="toolbar" role="tablist">${ATABS.map(([k, l]) => `<a class="chip ${k === t ? "on" : ""}" href="#/analysis/${k}" role="tab" aria-selected="${k === t}">${l}</a>`).join("")}</div>`;
  let html = "";
  if (t === "parties") {
    const d = await api(cpath("a_parties", { kind: S.akind, ...periodParams() }));
    const sales = S.akind === "sales";
    const chg = (r) => r.change === null ? (r.prev ? "" : (d.has_prev ? '<span class="up">new</span>' : "")) :
      `<span class="${r.change >= 0 ? "up" : "down"}">${r.change >= 0 ? "▲" : "▼"} ${Math.abs(r.change)}%</span>`;
    html = `<div class="toolbar"><button class="chip ${sales ? "on" : ""}" data-k="sales">Customers</button><button class="chip ${!sales ? "on" : ""}" data-k="purchase">Suppliers</button></div>
      ${periodBar(d.from, d.to)}
      <section class="page"><div class="hero"><div><div class="label">${sales ? "Sales" : "Purchases"} with tax</div><div class="big">${short(d.total)}</div></div>
        <div><div class="label">Same period last year</div><div class="big" style="font-size:22px">${d.has_prev ? short(d.prev_total) : "no data"}</div></div></div></section>
      <section class="page"><div class="block-title"><span>${sales ? "Customer" : "Supplier"}</span><span>Value, share, vs last year</span></div>
      ${d.parties.slice(0, 200).map((r) => `<a class="row" href="#/ledger/${enc(r.party)}"><div class="main"><div class="name">${h(r.party)}</div>
        <div class="meta">${r.bills} bills, ${r.share}%${r.last ? `, last ${fdate(r.last)}` : ""}${!r.total && r.prev ? `, <span class="down">nothing this period (${short(r.prev)} last year)</span>` : ""}</div>
        <div class="daybar"><span style="width:${Math.max(1, r.share)}%"></span></div></div>
        <div class="end">${money(r.total)}<div class="meta">${chg(r)}</div></div><span class="chev"></span></a>`).join("") || '<div class="empty">Nothing in this period.</div>'}
      </section><div class="actions" style="padding:0 0 12px">${excelBtn("a_parties", { kind: S.akind, ...periodParams() })}</div>`;
    view.innerHTML = tabs + html;
    view.querySelectorAll("[data-k]").forEach((b) => b.onclick = () => { S.akind = b.dataset.k; vAnalysis().catch(fail); });
    wirePeriod(d.from, d.to);
  } else if (t === "items") {
    const d = await api(cpath("a_items", periodParams()));
    html = `${periodBar(d.from, d.to)}
      <section class="page"><div class="hero" style="grid-template-columns:1fr"><div class="label">Item sales before tax</div><div class="big">${short(d.total)}</div></div></section>
      <section class="page"><div class="block-title"><span>Item</span><span>Value, margin</span></div>
      ${d.items.map((r) => `<a class="row" href="#/item/${enc(r.item)}"><div class="main"><div class="name">${h(r.item)}</div>
        <div class="meta">${qty(r.qty, r.unit)} at ₹${nf2.format(r.rate)}${r.in_hand !== null ? `, ${qty(r.in_hand, r.unit)} in hand` : ""}</div>
        <div class="daybar"><span style="width:${Math.max(1, r.share)}%"></span></div></div>
        <div class="end">${money(r.value)}<div class="meta">${r.margin === null ? "margin n/a" : `<span class="${r.margin >= 0 ? "up" : "down"}">${r.margin}% margin</span>`}</div></div><span class="chev"></span></a>`).join("") || '<div class="empty">No item sales in this period.</div>'}
      </section>
      <p class="note" style="border:0">Margin compares the average selling rate with the average purchase rate of the item (or its stock rate when there were no purchases). It's an estimate, not Tally's exact gross profit.</p>
      <div class="actions" style="padding:0 0 12px">${excelBtn("a_items", periodParams())}</div>`;
    view.innerHTML = tabs + html; wirePeriod(d.from, d.to);
  } else if (t === "years") {
    const d = await api(cpath("a_years"));
    const mon = (m) => MON[+m - 1];
    const ch = d.last_total ? Math.round((d.this_total - d.last_total) / d.last_total * 1000) / 10 : null;
    html = `<section class="page"><div class="hero"><div><div class="label">Sales ${d.this_label}</div><div class="big">${short(d.this_total)}</div></div>
        <div><div class="label">${d.last_label}</div><div class="big" style="font-size:22px">${d.has_prev ? short(d.last_total) : "not synced"}</div></div></div>
        ${ch !== null ? `<div class="note">${ch >= 0 ? "Up" : "Down"} ${Math.abs(ch)}% on last year so far (last year's figure is the full year).</div>` : ""}
        <div class="chart" id="ychart"></div>
        <div class="legend"><span><i style="background:var(--bar)"></i>${d.this_label}</span><span><i style="background:var(--bar2)"></i>${d.last_label}</span></div></section>
      <section class="page"><div class="block-title"><span>Month</span><span>${d.this_label} / ${d.last_label}</span></div>
      ${d.months.map((m) => { const c = m.last ? Math.round((m.this - m.last) / m.last * 100) : null;
        return `<div class="row" style="cursor:default"><div class="main name">${mon(m.month)}</div><div class="end">${money(m.this)}<div class="meta">${d.has_prev ? money(m.last) : ""}${c !== null && m.this ? ` <span class="${c >= 0 ? "up" : "down"}">${c >= 0 ? "▲" : "▼"}${Math.abs(c)}%</span>` : ""}</div></div></div>`; }).join("")}
      </section>
      ${d.has_prev ? "" : '<p class="note" style="border:0">Last year isn\'t synced. To compare, run Setup on the Tally PC with an earlier from-date.</p>'}`;
    view.innerHTML = tabs + html;
    drawYears($("#ychart"), d.months);
  } else {
    S.slowDays = S.slowDays || 60;
    const d = await api(cpath("a_slow", { days: S.slowDays }));
    html = `<div class="toolbar">${[30, 60, 90, 180].map((n) => `<button class="chip ${n === S.slowDays ? "on" : ""}" data-days="${n}">${n}+ days</button>`).join("")}</div>
      <section class="page"><div class="hero" style="grid-template-columns:1fr"><div class="label">Stock not sold for ${d.days}+ days</div><div class="big owe">${short(d.value)}</div>
        <div class="label">${d.items.length} items</div></div></section>
      <section class="page">${d.items.map((i) => `<a class="row" href="#/item/${enc(i.name)}"><div class="main"><div class="name">${h(i.name)}</div>
        <div class="meta">${qty(i.closing_qty, i.unit)} in hand, ${i.last_out ? `last sold ${fdate(i.last_out)} (${i.idle} days)` : "no sale in synced data"}</div></div>
        <div class="end">${money(i.closing_value)}</div><span class="chev"></span></a>`).join("") || '<div class="empty">Every item in stock has sold recently.</div>'}</section>
      <div class="actions" style="padding:0 0 12px">${excelBtn("a_slow", { days: S.slowDays })}</div>`;
    view.innerHTML = tabs + html;
    view.querySelectorAll("[data-days]").forEach((b) => b.onclick = () => { S.slowDays = +b.dataset.days; vAnalysis().catch(fail); });
  }
}

/* two series, grouped bars: this year (brand red) beside last year (light) */
function drawYears(el, rows) {
  const W = Math.max(280, el.clientWidth - 16), H = 160, padB = 22, padT = 10;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.this, r.last)));
  const slot = W / rows.length, bw = Math.max(3, (slot - 6) / 2);
  const bars = rows.map((r, i) => {
    const x0 = i * slot + (slot - bw * 2 - 2) / 2;
    const one = (v, x, fill, label) => { const hh = Math.max(v > 0 ? 2 : 0, (v / max) * (H - padB - padT)); const y = H - padB - hh, rad = Math.min(3, bw / 2, hh);
      return hh ? `<path d="M${x},${H - padB} V${y + rad} Q${x},${y} ${x + rad},${y} H${x + bw - rad} Q${x + bw},${y} ${x + bw},${y + rad} V${H - padB} Z" fill="${fill}"><title>${label}: ${rupees(v, false)}</title></path>` : ""; };
    return one(r.last, x0, "var(--bar2)", MON[+r.month - 1] + " last year") + one(r.this, x0 + bw + 2, "var(--bar)", MON[+r.month - 1] + " this year") +
      `<text x="${i * slot + slot / 2}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--ink-3)">${MON[+r.month - 1][0]}</text>`;
  }).join("");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-label="Monthly sales, this year against last year"><line x1="0" x2="${W}" y1="${H - padB}" y2="${H - padB}" stroke="var(--rule)"/>${bars}</svg>`;
}

async function vCheck() {
  setTitle(true);
  const d = await api(cpath("check"));
  const B = d.balances || { checked: 0, issues: [] };
  const mon = (m) => { const [yy, mm] = m.split("-"); return `${MON[+mm - 1]} ${yy}`; };
  view.innerHTML = `<h1 class="title">Sync check</h1>
    <section class="page"><div class="block-title"><span>Ledger balances against Tally</span><span>${B.checked ? `${B.checked} month-ends` : ""}</span></div>
      ${!B.checked ? '<div class="info">Not checked yet. The Tally PC sends Tally\'s balances at each month-end with the next sync after updating.</div>'
        : !B.issues.length ? `<div class="info">Every ledger's balance matches Tally at every month-end (${B.ledgers} ledgers). No entries are missing.</div>`
        : `<div class="info od">${B.issues.length} difference${B.issues.length > 1 ? "s" : ""} from Tally. Bahi fetches those months again by itself; if a line stays here after the next sync, entries in that month can't be read from Tally. Please report it.</div>
          ${B.issues.map((i) => `<a class="row" href="#/ledger/${enc(i.ledger)}"><div class="main"><div class="name">${h(i.ledger)}</div>
            <div class="meta">${i.months.length > 1 ? `${fdate(i.from)} to ${fdate(i.to)}` : mon(i.months[0])}: Bahi's entries differ from Tally's by this amount${i.refetched ? `. Still different after fetching that month again ${ago(i.refetched)}` : ". Fetching that month again"}</div></div>
            <div class="end">${money(Math.abs(i.amount))}</div><span class="chev"></span></a>`).join("")}`}
    </section>
    ${(d.unsent || []).length ? `<section class="page"><div class="block-title"><span>Listed by Tally but not sent</span><span>${d.unsent.length}</span></div>
      <div class="info">Tally's voucher list has ${d.unsent.length === 1 ? "this voucher" : "these vouchers"}, but Tally doesn't send ${d.unsent.length === 1 ? "it" : "them"} when asked (usually a deleted or damaged voucher in Tally). ${d.unsent.length === 1 ? "It doesn't" : "They don't"} hold up syncing. To check, open the Day Book in Tally for the date shown.</div>
      ${d.unsent.map((u) => `<div class="row" style="cursor:default"><div class="main"><div class="name">${fdate(u.date)}</div><div class="meta">Tally ID ${h(u.guid)}</div></div></div>`).join("")}</section>` : ""}
    <p class="subtitle">${d.unbalanced ? `${d.unbalanced} vouchers had debits and credits that didn't match when they were synced. Open one to compare it with Tally, and report the voucher types below if they look wrong.` : "Every synced voucher's debits and credits match."}</p>
    ${d.groups.map((g) => `<section class="page"><div class="block-title"><span>${h(g.vtype)}</span><span>${g.count} of ${g.of}</span></div>
      ${g.examples.map((v) => `<a class="row" href="#/voucher/${v.id}"><div class="main"><div class="name">${h(v.party || v.vtype)}</div>
        <div class="meta">${fdate(v.date)}, No. ${h(v.number)}</div></div><div class="end"><span class="meta">off by</span> ${money(Math.abs(v.imbalance))}</div><span class="chev"></span></a>`).join("")}
      </section>`).join("")}
    <section class="page"><div class="block-title"><span>Vouchers synced by month</span><span>All / Sales</span></div>
      ${d.months.map((m) => { const [yy, mm] = m.m.split("-"); return `<a class="row" href="#/vouchers" data-month="${m.m}"><div class="main name">${MON[+mm - 1]} ${yy}</div><div class="end">${nf0.format(m.n)} / ${nf0.format(m.sales)}${m.cancelled ? `<div class="meta">${m.cancelled} cancelled</div>` : ""}</div></a>`; }).join("") || '<div class="empty">No vouchers synced yet.</div>'}
    </section>
    <section class="page"><div class="block-title"><span>Vouchers synced by type</span><span>Count</span></div>
      ${d.types.map((t) => `<div class="row" style="cursor:default"><div class="main"><div class="name">${h(t.vtype)}</div>${t.base && t.base !== t.vtype ? `<div class="meta">counted as ${h(t.base)}</div>` : ""}</div><div class="end">${nf0.format(t.n)}</div></div>`).join("")}
    </section>`;
}

/* TallyPrime's own backup files, copied from the Tally PC's backup folder: download them, restore in Tally */
async function tallyBackupSection() {
  const el = $("#tbsec");
  if (!el) return;
  const t = await api("/api/tallybackups");
  const live = t.files.filter((f) => !f.gone), gone = t.files.filter((f) => f.gone);
  const mb = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(2) + " GB" : (n / 1048576).toFixed(1) + " MB";
  const when = (x) => new Date(x * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const steps = `<ol class="steps">
      <li>In <b>TallyPrime</b> (7.0 or later): <b>Alt+Y</b> (Data) &gt; <b>Backup &amp; Restore</b> &gt; <b>Schedule Backup</b>. Set <b>Backup Data Path</b> to a folder of its own, for example <code>C:\TallyBackups</code>, choose your companies (or All Items), <b>Daily</b>, a time when the PC is on, and save with <b>Ctrl+A</b>.</li>
      <li>On the Tally PC: <b>Bahi Sync</b> &gt; <b>Settings</b> &gt; <b>Tally backup folder</b>: pick the same folder, then <b>Save</b>.</li></ol>`;
  if (!t.pc.folder) {
    el.innerHTML = `<div class="block-title">Tally's own backups <span>off</span></div>
      <div class="info"><div>Keep copies of TallyPrime's own backup files here (and in Google Drive or OneDrive, when connected). They restore in Tally exactly as they were, with <b>Data &gt; Restore</b>. Bahi only copies the files; it never changes anything in Tally.</div></div>${steps}`;
    return;
  }
  el.innerHTML = `<div class="block-title">Tally's own backups <span>${live.length} file${live.length === 1 ? "" : "s"}, ${mb(t.total)}</span></div>
    <div class="info"><div>Copied from <b>${h(t.pc.folder)}</b> on the Tally PC, checked ${ago(t.pc.checked)}.${t.pc.note ? ` <span class="od">${h(t.pc.note)}</span>` : ""}</div>
      ${t.cloud && t.cloud.time ? `<div class="${t.cloud.ok ? "" : "od"}">${h(t.cloud.msg)} to Google Drive or OneDrive, ${ago(t.cloud.time)}.</div>` : ""}</div>
    ${live.slice(0, 20).map((f) => `<div class="row"><div class="main"><div class="name">${h(f.path)}</div><div class="meta">${mb(f.size)} · made ${when(f.mtime)}</div></div>
      <div class="end"><a class="chip" href="/api/tallybackups/file?path=${enc(f.path)}" download>Download</a></div></div>`).join("") || '<div class="empty">No backup files in that folder yet. Tally makes them at the scheduled time.</div>'}
    ${gone.length ? `<p class="hint" style="padding:0 14px">${gone.length} older file${gone.length === 1 ? "" : "s"} no longer on the Tally PC ${gone.length === 1 ? "is" : "are"} kept here ${t.keep_gone} days more.</p>` : ""}
    <div class="actions">${live.length ? '<a class="btn primary" href="/api/tallybackups/zip" download>Download all (.zip)</a>' : ""}</div>
    <details class="hint" style="padding:0 14px 14px"><summary>How to restore in Tally</summary>
      <ol class="steps"><li>Download the backup file (for several, the .zip, and unzip it) into a folder on the Tally PC, for example <code>C:\TallyRestore</code>.</li>
      <li>In TallyPrime: <b>Alt+Y</b> (Data) &gt; <b>Backup &amp; Restore</b> &gt; <b>Restore</b>. Set the source (backup) path to that folder, pick the company and a <b>Restore Destination Path</b> that is <i>not</i> your working data folder, so nothing current is overwritten.</li>
      <li>Open the restored company from there and check it before using it.</li></ol>
      <div style="margin-top:6px"><b>To set this up on another PC</b>:${steps}</div></details>`;
}

async function cloudSection() {
  const el = $("#cbsec");
  if (!el) return;
  el.innerHTML = '<div class="block-title">Backups in Google Drive or OneDrive</div><div class="info">Checking ...</div>';
  const c = await api("/api/cloud?files=1");
  const send = async (body) => {
    const r = await fetch("/api/cloud", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Failed"); return j;
  };
  const when = (t) => new Date(t * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  if (!c.rclone) { el.innerHTML = '<div class="block-title">Backups in Google Drive or OneDrive</div><div class="info">This server can\'t copy backups to the cloud (rclone is missing).</div>'; return; }
  el.innerHTML = c.on ? `<div class="block-title">Backups in ${h(c.service)} <span>on</span></div>
      <div class="info"><div>Every night's backup is copied to the <b>${h(c.folder)}</b> folder in your ${h(c.service)}; the last ${c.keep} are kept there.</div>
      ${c.last ? `<div class="${c.last.ok ? "" : "od"}">Last copy ${when(c.last.time)}: ${h(c.last.msg)}</div>` : "<div>No copy yet.</div>"}
      ${c.error ? `<div class="od">${h(c.error)}</div>` : ""}</div>
      ${(c.files || []).slice(0, 10).map((f) => `<div class="row"><div class="main"><div class="name">${h(f.name)}</div><div class="meta">${(f.size / 1048576).toFixed(1)} MB in ${h(c.service)}</div></div>
        <div class="end"><button class="chip" data-fetch="${h(f.name)}">Bring back</button></div></div>`).join("")}
      <div class="actions"><button class="btn" id="cbnow">Copy now</button><button class="btn danger" id="cboff">Disconnect</button></div>
      <p class="hint" style="padding:0 14px 14px">"Bring back" copies a backup from ${h(c.service)} into the list above, where you can restore it. Use it to move Bahi to a new server: connect the new one to the same ${h(c.service)} and bring back the latest backup.</p>`
    : `<div class="block-title">Backups in Google Drive or OneDrive <span>off</span></div>
      <div class="info"><div>Keep a copy of every night's backup in your own Google Drive or OneDrive, so your Bahi data survives even if this server is lost.</div>
      <div><b>Easiest:</b> on the Tally PC, open Bahi Sync, <b>Tools</b>, <b>Back up to Google Drive</b> (or OneDrive), and sign in.</div></div>
      <form class="form" id="cbf">
        <label>Or paste the sign-in text from rclone (advanced: rclone authorize drive, or onedrive)
          <textarea name="text" rows="3" placeholder='{"access_token":"...","refresh_token":"..."}'></textarea></label>
        <label>Service<select name="kind"><option value="drive">Google Drive</option><option value="onedrive">OneDrive</option></select></label>
        <button class="btn primary" type="submit">Connect</button><div class="msg" id="cbmsg" role="status"></div></form>`;
  // your own Google app: sign in from here instead of through rclone's shared app (which Google sometimes rate-limits)
  const g = c.gapp || {}, redir = location.origin + "/api/cloud/google/callback";
  el.insertAdjacentHTML("beforeend", `<details class="gapp" ${g.client_id && !c.own_app ? "open" : ""}><summary><b>Use your own Google app</b> ${c.own_app ? '<span class="gtag ok">in use</span>' : '<span class="hint">if Google says "sign-in rate limit"</span>'}</summary>
    <p class="hint">Google Drive sign-in normally goes through rclone's shared app, which Google sometimes limits ("This app has reached its sign-in rate limit"). With your own free Google app you sign in right here, from any browser. One-time setup, about 10 minutes:</p>
    <ol class="gsteps">
      <li>Open <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">console.cloud.google.com</a>, sign in with the Google account whose Drive you want, and create a project named <b>Bahi</b>.</li>
      <li>Search the top bar for <b>Google Drive API</b>, open it and press <b>Enable</b>.</li>
      <li>Open <b>Google Auth Platform</b> (search "OAuth consent") and press <b>Get started</b>: app name <b>your business name, exactly as on your home page</b>, your email as support email, Audience <b>External</b>, your email as contact, agree, <b>Create</b>.</li>
      <li>In <b>Branding</b>, fill the app links with your Bahi pages: home page <code>${h(location.origin)}/about</code>, privacy policy <code>${h(location.origin)}/privacy</code>, terms of service <code>${h(location.origin)}/terms</code>. Under <b>Authorized domains</b> add your domain (<code>${h(location.hostname.split(".").slice(-2).join("."))}</code>). Save.</li>
      <li>In <b>Audience</b>, press <b>Publish app</b> and confirm. (While it says "Testing", Google ends the sign-in after 7 days.) You don't need Google's verification for your own use: skip "Prepare for verification" and ignore its messages about your home page.</li>
      <li>In <b>Clients</b>, press <b>Create client</b>, type <b>Web application</b>. Leave <b>Authorized JavaScript origins</b> empty. Under <b>Authorized redirect URIs</b> (the lower box) press <b>Add URI</b> and paste this address exactly:
        <div class="bplink"><code>${h(redir)}</code><button class="chip" type="button" data-copy="${h(redir)}">Copy</button></div>
        Press <b>Create</b>. Copy the <b>Client ID</b> and <b>Client secret</b> it shows.</li>
      <li>Paste them below, <b>Save</b>, then <b>Sign in with Google</b>. Google warns "Google hasn't verified this app": it's your own app, so press <b>Advanced</b>, <b>Go to Bahi</b>, then <b>Continue</b>.</li>
    </ol>
    ${location.protocol !== "https:" ? '<p class="hint od">Open Bahi at its https:// address (your domain) to do this: Google only sends you back to an https address.</p>' : ""}
    <form class="form" id="gappf">
      <label>Client ID<input name="client_id" value="${h(g.client_id || "")}" placeholder="....apps.googleusercontent.com" autocomplete="off" spellcheck="false"></label>
      <label>Client secret<input name="client_secret" type="password" placeholder="${g.has_secret ? "Saved. Paste a new one to change it" : "GOCSPX-..."}" autocomplete="off"></label>
      <div class="actions" style="padding:0"><button class="btn" type="submit">Save</button>
        ${g.client_id && g.has_secret ? '<a class="btn primary" href="/api/cloud/google/start">Sign in with Google</a>' : ""}</div>
      <div class="msg" id="gappmsg" role="status"></div></form>
    <p class="hint">Bahi asks for access to your Google Drive to keep its backups in the <b>${h(c.folder || "Bahi Backups")}</b> folder, as before; backups already there stay and still show here.</p></details>`);
  el.querySelectorAll("[data-copy]").forEach((b) => b.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(b.dataset.copy); toast("Copied."); });
  $("#gappf").onsubmit = async (e) => {
    e.preventDefault(); $("#gappmsg").textContent = "Saving";
    try {
      const r = await fetch("/api/cloud/google", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_id: e.target.client_id.value, client_secret: e.target.client_secret.value }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Couldn't save.");
      toast("Saved. Now sign in with Google."); cloudSection().catch(fail);
    } catch (err) { $("#gappmsg").textContent = err.message; }
  };
  el.insertAdjacentHTML("beforeend", `<div class="netchk"><div class="actions" style="padding:0"><button class="btn" type="button" id="netbtn">Check internet</button>
    <span class="hint">Can this server reach Google, OneDrive, WhatsApp and the others?</span></div><div id="netres"></div></div>`);
  $("#netbtn").onclick = async () => {
    const b = $("#netbtn"); b.disabled = true; b.textContent = "Checking";
    try {
      const r = await api("/api/netcheck");
      $("#netres").innerHTML = `<p class="${r.results.every((x) => x.ok) ? "" : "od"}" style="margin:10px 0 6px;font-weight:600">${h(r.verdict)}</p>` + r.results.map((x) =>
        `<div class="netrow"><span class="gtag ${x.ok ? "ok" : "bad"}">${x.ok ? "OK" : "Blocked"}</span><div><b>${h(x.label)}</b> <span class="hint">${h(x.host)}</span>
          <div class="hint">${x.error ? h(x.error) : x.addrs.map((a) => `IPv${a.v} ${h(a.ip)}: ${a.ok ? `ok (${a.ms} ms)` : h(a.error)}`).join(" · ")}</div></div></div>`).join("");
    } catch (e) { $("#netres").innerHTML = `<p class="od">${h(e.message)}</p>`; }
    b.disabled = false; b.textContent = "Check again";
  };
  const gq = new URLSearchParams(location.hash.split("?")[1] || "").get("gdrive");
  if (gq) { history.replaceState(null, "", "#/settings/backups"); if (gq === "ok") toast("Google Drive connected with your own app."); else { alert(gq); if (/reach Google/.test(gq)) setTimeout(() => $("#netbtn") && $("#netbtn").click(), 300); } }
  const again = () => cloudSection().catch(fail);
  if ($("#cbf")) $("#cbf").onsubmit = async (e) => {
    e.preventDefault(); $("#cbmsg").textContent = "Connecting";
    try { await send({ action: "connect", kind: e.target.kind.value, text: e.target.text.value }); toast("Connected"); again(); }
    catch (err) { $("#cbmsg").textContent = err.message; }
  };
  if ($("#cbnow")) $("#cbnow").onclick = async () => {
    $("#cbnow").disabled = true; $("#cbnow").textContent = "Copying";
    try { await send({ action: "upload" }); toast("Copied"); } catch (err) { toast(err.message); } again();
  };
  if ($("#cboff")) $("#cboff").onclick = async () => {
    if (!confirm("Stop copying backups to the cloud? Backups already there stay.")) return;
    await send({ action: "disconnect" }); again();
  };
  el.querySelectorAll("[data-fetch]").forEach((b) => b.onclick = async () => {
    b.disabled = true; b.textContent = "Bringing back";
    try { await send({ action: "fetch", name: b.dataset.fetch }); toast("It's in the backups list now"); vSettings(settingsPart()).catch(fail); }
    catch (err) { toast(err.message); b.disabled = false; b.textContent = "Bring back"; }
  });
}

function loadFbSdk(appId, version) {
  return new Promise((ok, bad) => {
    const init = () => { FB.init({ appId, autoLogAppEvents: false, xfbml: false, version }); ok(); };
    if (window.FB) return init();
    window.fbAsyncInit = init;
    const sc = document.createElement("script");
    sc.src = "https://connect.facebook.net/en_US/sdk.js"; sc.async = true; sc.crossOrigin = "anonymous";
    sc.onerror = () => bad(new Error("Couldn't load Facebook's sign-in. Check the internet connection, or turn off an ad blocker for this page."));
    document.head.appendChild(sc);
  });
}

/* WhatsApp bot: the customer sends "statement", Bahi answers with their ledger PDF (Meta's Cloud API, no provider) */
async function wabotSection() {
  const el = $("#wbsec"); if (!el) return;
  const w = await api("/api/wabot");
  const hook = location.origin + "/api/wa/webhook";
  const copy = (t) => `<button class="chip" type="button" data-copy="${h(t)}">Copy</button>`;
  el.innerHTML = `<div class="block-title"><span>WhatsApp statement bot</span></div>
    ${w.configured ? `<div class="intoggle" style="padding:12px 14px;border-bottom:1px solid var(--lk-line)"><div><b>Bot ${w.on ? "on" : "off"}</b><div class="meta">${w.on ? "Answering statement requests." : "Messages are left for you to answer."}</div></div>
      <label class="switch"><input type="checkbox" id="wbon" ${w.on ? "checked" : ""} aria-label="Bot on"><span></span></label></div>` : ""}
    <div class="info"><div>A customer or supplier sends <b>${h(w.words[0] || "statement")}</b> to your business WhatsApp number, and Bahi replies on its own with their statement PDF for this year, their balance and pending bills. They're found by the mobile number on their ledger in Tally.</div>
      <div style="margin-top:6px">Bahi only replies to messages they send first, which Meta doesn't charge for; it never starts a chat. ${w.number ? `<br><b>Connected:</b> ${h(w.number)}${w.name ? ` (${h(w.name)})` : ""}` : ""}</div></div>
    <div class="info"><b>Link your WhatsApp Business app (same number)</b>
      <div>${w.linked === "app" ? `Linked ${w.connected_at ? asOf(w.connected_at) : ""}. Keep using the WhatsApp Business app on your phone as before; Bahi answers statement requests on the same number. Open the app at least once every two weeks, or Meta unlinks it.` : "Your customers keep messaging the number they know. You keep using the WhatsApp Business app; Bahi answers statement requests on the same number, and stays quiet in a chat for 30 minutes after you've written in it yourself."}</div>
      ${w.app_id && w.config_id && w.has_secret ? `<div class="actions" style="padding:10px 0 0"><button class="btn primary" type="button" id="wbconnect">${w.linked === "app" ? "Link again" : "Connect WhatsApp Business app"}</button></div>
        <p class="hint" style="margin:4px 0 0">Do this on a computer browser (the sign-in opens in a pop-up). Have your phone with the WhatsApp Business app at hand.</p>` : ""}</div>
    <details class="iset" ${w.configured ? "" : "open"} style="padding:0 14px"><summary>How to set it up (once, about 30 minutes)</summary>
      <ol class="steps">
        <li>Update the <b>WhatsApp Business</b> app on your phone. On a computer, open <b>developers.facebook.com</b>, log in with Facebook, <b>My Apps → Create app</b>, type <b>Business</b>, and add the products <b>WhatsApp</b> and <b>Facebook Login for Business</b>.</li>
        <li><b>Facebook Login for Business → Configurations → Create</b>: pick the <b>WhatsApp Embedded Signup</b> template, give WhatsApp permissions, and copy the <b>Configuration ID</b>.</li>
        <li><b>App settings → Basic</b>: copy the <b>App ID</b> and the <b>App secret</b>; add your Bahi address (${h(location.hostname)}) under <b>App domains</b>. In <b>Facebook Login for Business → Settings</b>, turn on <b>Login with the JavaScript SDK</b> and add <code>${h(location.origin)}</code> to <b>Allowed domains for the JavaScript SDK</b>.</li>
        <li><b>WhatsApp → Configuration → Webhook</b>: enter the address and verify token below, <b>Verify and save</b>, then subscribe to <b>messages</b> and <b>smb_message_echoes</b>.</li>
        <li>Paste the App ID, Configuration ID and App secret below and tap <b>Save</b>.</li>
        <li>Tap <b>Connect WhatsApp Business app</b>, log in, choose <b>connect your existing WhatsApp Business app</b>, enter its number and confirm on the phone when the app asks. Bahi does the rest.</li>
        <li>Switch the bot on and send "statement" from a customer's phone to test.</li>
      </ol>
      <p class="hint">The webhook address must open from the internet over https. If Bahi is behind Cloudflare Access, add a <b>Bypass</b> rule for <code>/api/wa/webhook</code> (only Meta's signed messages are accepted there), and for <code>/about</code>, <code>/privacy</code> and <code>/data-deletion</code> so Meta and your customers can open those pages. If Meta says this sign-up is only for Tech Providers, enrol your business as a Tech Provider in the app's dashboard (free; it needs business verification with your GST or Udyam certificate).</p>
    </details>
    <form class="form" id="wbf">
      <label>Webhook address<span style="display:flex;gap:6px"><input readonly value="${h(hook)}">${copy(hook)}</span></label>
      <label>Verify token<span style="display:flex;gap:6px"><input readonly value="${h(w.verify_token)}">${copy(w.verify_token)}</span></label>
      <label>App ID<input name="app_id" inputmode="numeric" value="${h(w.app_id)}" placeholder="From App settings → Basic"></label>
      <label>Configuration ID<input name="config_id" inputmode="numeric" value="${h(w.config_id)}" placeholder="From Facebook Login for Business → Configurations"></label>
      <label>App secret<input name="app_secret" type="password" autocomplete="off" placeholder="${w.has_secret ? "Saved. Paste a new one to replace it" : "From App settings → Basic"}"></label>
      <details class="iset"><summary>Or use a separate number instead</summary>
        <p class="hint">For a number that isn't on any WhatsApp app: add it in <b>WhatsApp → API Setup</b>, make a permanent token for a <b>system user</b> (Business settings → System users, with whatsapp_business_messaging and whatsapp_business_management), and paste both here.</p>
        <label>Phone number ID<input name="phone_id" inputmode="numeric" value="${h(w.phone_id)}" placeholder="e.g. 123456789012345"></label>
        <label>Access token<input name="token" type="password" autocomplete="off" placeholder="${w.has_token ? "Saved. Paste a new one to replace it" : "Paste the system user's token"}"></label>
      </details>
      <div class="block-title" style="padding:6px 0 0">Privacy pages for Meta</div>
      <p class="hint" style="margin:0">Meta asks for these two public pages before it approves the app. Bahi makes them from the details below. Paste the addresses in your Meta app under <b>App settings → Basic</b> (and your business page, ${h(location.origin)}/about, as the website).</p>
      <label>Privacy policy URL<span style="display:flex;gap:6px"><input readonly value="${h(location.origin + "/privacy")}">${copy(location.origin + "/privacy")}<a class="chip" href="/privacy" target="_blank" rel="noopener">Open</a></span></label>
      <label>User data deletion URL<span style="display:flex;gap:6px"><input readonly value="${h(location.origin + "/data-deletion")}">${copy(location.origin + "/data-deletion")}<a class="chip" href="/data-deletion" target="_blank" rel="noopener">Open</a></span></label>
      <p class="hint" style="margin:0">The name, address and contact on these pages come from <a href="#/settings/bizpage">Settings → Business web page</a>.</p>
      <p class="hint" style="margin:0">A customer who sends <b>DELETE MY DATA</b> (or मेरा डेटा हटाओ) gets their WhatsApp messages and request history deleted from Bahi straight away, as the deletion page promises. Bills and payments in Tally aren't touched.</p>
      <label>Words that ask for a statement<input name="words" value="${h(w.words.join(", "))}"><span class="hint">Any of these in the message (English or Hindi). Other messages are left for you to answer.</span></label>
      <label><span><input type="checkbox" name="help_reply" ${w.help_reply ? "checked" : ""}> Reply to other messages with “Send ${h(w.words[0] || "statement")} to get your statement”</span></label>
      <label>Statements per number per hour<input name="per_hour" type="number" min="1" max="20" value="${w.per_hour}"></label>
      ${S.companies.length > 1 ? `<div class="block-title" style="padding:4px 0 0">Answer from these companies</div>${S.companies.map((c) => `<label><span><input type="checkbox" name="co" value="${h(c.name)}" ${!w.companies.length || w.companies.includes(c.name) ? "checked" : ""}> ${h(c.name)}</span></label>`).join("")}` : ""}
      <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" id="wbcheck">Check connection</button>${w.configured || w.phone_id || w.linked ? '<button class="btn danger" type="button" id="wbdisc">Disconnect WhatsApp</button>' : ""}</div>
      <div class="msg" id="wbmsg" role="status"></div></form>
    ${w.log.length ? `<div class="block-title" style="padding:6px 14px 0">Recent requests</div><div class="wblog">${w.log.slice(0, 30).map((x) => `<div><span>${asOf(x.t)}</span><span>${h(x.party || x.number)}</span><span>${h(x.text)}</span></div>`).join("")}</div>` : ""}`;
  el.querySelectorAll("[data-copy]").forEach((b) => b.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(b.dataset.copy); toast("Copied."); });
  const post = async (url, body) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : Promise.reject(new Error(j.error || "Couldn't save."));
  };
  $("#wbf").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, cos = [...f.querySelectorAll("[name=co]")];
    try {
      await post("/api/wabot", { phone_id: f.phone_id.value, token: f.token.value, app_secret: f.app_secret.value, app_id: f.app_id.value, config_id: f.config_id.value, words: f.words.value,
        help_reply: f.help_reply.checked, per_hour: f.per_hour.value, companies: cos.length && cos.some((c) => !c.checked) ? cos.filter((c) => c.checked).map((c) => c.value) : [] });
      toast("Saved."); wabotSection().catch(fail);
    } catch (err) { $("#wbmsg").textContent = err.message; }
  };
  const disc = $("#wbdisc");
  if (disc) disc.onclick = async () => {
    if (!confirm("Disconnect WhatsApp from Bahi?\n\nThe bot stops, and Bahi forgets the number and its access token. Customers' chats already in Bahi's inbox stay. Your WhatsApp Business app on the phone isn't touched.")) return;
    const all = confirm("Also forget the Meta app's ID, secret and configuration?\n\nOK: forget them too (to start over with another Meta app).\nCancel: keep them, so you can connect again with one tap.");
    disc.disabled = true;
    try {
      const r = await api("/api/wabot/disconnect", { method: "POST", body: JSON.stringify({ forget_app: all }) });
      toast("WhatsApp disconnected." + (r.notes && r.notes.length ? " " + r.notes[0] : ""));
    } catch (e) { toast(e.message); }
    wabotSection().catch(fail);
  };
  $("#wbcheck").onclick = async () => {
    $("#wbmsg").textContent = "Asking Meta";
    try { const r = await post("/api/wabot/check"); $("#wbmsg").textContent = `Connected: ${r.number}${r.name ? ` (${r.name})` : ""}.`; setTimeout(() => wabotSection().catch(fail), 1500); }
    catch (err) { $("#wbmsg").textContent = "Not connected: " + err.message; }
  };
  // linking the WhatsApp Business app: Meta's Embedded Signup in a pop-up, with Facebook's own sign-in script
  const cbtn = $("#wbconnect");
  if (cbtn) {
    let ids = {};
    const onMsg = (ev) => {
      if (!/^https:\/\/(www|web)\.facebook\.com$/.test(ev.origin)) return;
      let d = ev.data;
      try { if (typeof d === "string") d = JSON.parse(d); } catch (e) { return; }
      if (!d || d.type !== "WA_EMBEDDED_SIGNUP") return;
      const ev2 = String(d.event || "").toUpperCase();
      if (ev2.startsWith("FINISH")) ids = { waba_id: (d.data || {}).waba_id, phone_id: (d.data || {}).phone_number_id };
      else if (ev2 === "CANCEL") $("#wbmsg").textContent = "Linking was stopped before the end" + ((d.data || {}).current_step ? ` (at ${d.data.current_step})` : "") + ".";
      else if (ev2 === "ERROR") $("#wbmsg").textContent = "Meta: " + (((d.data || {}).error_message) || "something went wrong");
    };
    window.addEventListener("message", onMsg);
    loadFbSdk(w.app_id, w.version).catch((e) => { $("#wbmsg").textContent = e.message; });
    cbtn.onclick = () => {
      if (!window.FB) { $("#wbmsg").textContent = "Facebook's sign-in hasn't loaded yet. Wait a moment and tap again."; return; }
      $("#wbmsg").textContent = "Finish the steps in the pop-up";
      FB.login((resp) => {
        const code = resp && resp.authResponse && resp.authResponse.code;
        if (!code) { if (!/stopped|Meta/.test($("#wbmsg").textContent)) $("#wbmsg").textContent = "Not linked: the pop-up was closed before the end."; return; }
        $("#wbmsg").textContent = "Linking";
        setTimeout(async () => {           // Meta's message with the account's ids comes just before or after
          try {
            const r = await post("/api/wabot/connect", { code, ...ids, page: location.origin + location.pathname });
            toast(`Linked${r.number ? ": " + r.number : ""}.`);
            if (r.notes && r.notes.length) $("#wbmsg").textContent = "Linked. Note: " + r.notes.join("; ");
            await post("/api/wabot", { on: true });
            wabotSection().catch(fail);
          } catch (err) { $("#wbmsg").textContent = "Not linked: " + err.message; }
        }, 1500);
      }, { config_id: w.config_id, response_type: "code", override_default_response_type: true,
        extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" } });
    };
  }
  const on = $("#wbon");
  if (on) on.onchange = async () => { try { await post("/api/wabot", { on: on.checked }); toast(on.checked ? "The bot answers now." : "The bot is off."); wabotSection().catch(fail); } catch (err) { on.checked = !on.checked; toast(err.message); } };
}

/* receipts and invoices by email: the account they're sent from — a main one, and each company may have its own */
let EMACC = "";
async function emailSection() {
  const el = $("#emsec"); if (!el) return;
  const all = await api("/api/email");
  const own = EMACC ? all.accounts.find((a) => a.company === EMACC) : null;
  if (EMACC && !own) EMACC = "";
  const d = own ? { ...all, ...own, log: all.log } : all;     // the account being edited; the switches and log are shared
  const post = (b) => api("/api/email", { method: "POST", body: JSON.stringify(b) });
  const tick = (on, id, title, sub) => `<div class="intoggle" style="padding:12px 14px;border-bottom:1px solid var(--lk-line)"><div><b>${title}</b><div class="meta">${sub}</div></div>
    <label class="switch"><input type="checkbox" id="${id}" ${on ? "checked" : ""} ${all.ready ? "" : "disabled"} aria-label="${title}"><span></span></label></div>`;
  const when = (t) => new Date(t * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const sends = (a) => a.own ? (a.ready ? `Its own: ${h(a.user)}` : `<span class="od">Its own account isn't finished</span> · ${all.main_ready ? `uses the main account (${h(all.user)}) until then` : "no emails until then"}`)
    : all.main_ready ? `Uses the main account (${h(all.user)})` : `<span class="od">No account yet: no emails</span>`;
  const accRow = (key, name, meta) => `<button type="button" class="row emacc${EMACC === key ? " on" : ""}" data-acc="${h(key)}"><div class="main"><div class="name">${h(name)}</div><div class="meta">${meta}</div></div><span>${EMACC === key ? "✓" : "›"}</span></button>`;
  el.innerHTML = `<div class="block-title"><span>Email receipts and invoices</span><span>${all.ready ? (all.receipts || all.invoices ? "On" : "Ready") : "Not set up"}</span></div>
    <div class="info">When a payment or a sales invoice reaches Bahi from Tally, the party gets an email with its PDF, the amount and their balance. The address is the one the customer gave on their customer link, or else the email in their Tally ledger. Customers can add, change or stop it on their link.${all.customers ? ` ${all.customers} customer${all.customers === 1 ? " has" : "s have"} given an address so far.` : ""}</div>
    ${tick(all.receipts, "emrc", "Email receipts", all.receipts ? `Payments dated from ${fdate(all.since)} on` : "Each payment received, from the day you switch this on")}
    ${tick(all.invoices, "eminv", "Email sales invoices", all.invoices ? `Invoices dated from ${fdate(all.inv_since)} on` : "Each sales invoice, from the day you switch this on")}
    ${tick(all.monthly, "emmon", "Email monthly statements", `Each customer with an email gets last month's statement, on or after day ${all.monthly_day} of the month${all.monthly && all.monthly_sent ? `. ${all.monthly_sent} sent this month` : ""}`)}
    ${all.monthly ? `<div class="form" style="padding:0 16px 12px;display:flex;gap:10px;align-items:end;flex-wrap:wrap">
      <label style="flex:0 0 150px">Send on day<select id="emday">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${i + 1 === all.monthly_day ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>
      <button class="btn" type="button" id="emmonnow">Send last month's now</button></div>` : ""}
    <div class="block-title" style="padding-top:10px"><span>Sent from</span></div>
    <div class="info" style="padding-top:0">Each company can send from its own Gmail, so customers of each business get mail from that business's address. A company without its own account uses the main account. Tap one to set it up.</div>
    ${accRow("", "Main account", all.main_ready ? h(all.user) : "Not set up")}
    ${all.accounts.map((a) => accRow(a.company, a.company, sends(a))).join("")}
    <div class="block-title" style="padding-top:10px"><span>${EMACC ? h(EMACC) : "Main account"}</span></div>
    ${EMACC && !own.own ? `<div class="info" style="padding-top:0">${all.main_ready ? `Its emails go out from the main account (${h(all.user)}) now.` : "There is no main account, so this company sends no emails now."} Fill this in to send them from its own email instead.</div>` : ""}
    <form class="form" id="emf" autocomplete="off">
      <label>Email service<select name="preset"><option value="">Choose…</option><option value="gmail" ${/gmail/.test(d.host) ? "selected" : ""}>Gmail</option><option value="outlook" ${/office365|outlook/.test(d.host) ? "selected" : ""}>Outlook / Microsoft 365</option><option value="zoho" ${/zoho/.test(d.host) ? "selected" : ""}>Zoho Mail</option><option value="yahoo" ${/yahoo/.test(d.host) ? "selected" : ""}>Yahoo</option><option value="other" ${d.host && !/gmail|office365|outlook|zoho|yahoo/.test(d.host) ? "selected" : ""}>Other (SMTP)</option></select></label>
      <div id="emother" ${d.host && !/gmail|office365|outlook|zoho|yahoo/.test(d.host) ? "" : "hidden"}>
        <div class="two"><label>SMTP server<input name="host" value="${h(d.host)}" placeholder="smtp.example.com"></label><label>Port<input name="port" inputmode="numeric" value="${d.port}"></label></div>
        <label>Security<select name="security"><option value="ssl" ${d.security === "ssl" ? "selected" : ""}>SSL (port 465)</option><option value="starttls" ${d.security === "starttls" ? "selected" : ""}>STARTTLS (port 587)</option></select></label></div>
      <label>Email address it sends from<input name="user" type="email" value="${h(d.user)}" placeholder="yourshop@gmail.com" autocomplete="off"></label>
      <label>${/gmail/.test(d.host) || !d.host ? "App password" : "Password"}<input name="password" type="password" autocomplete="new-password" placeholder="${d.password_set ? "Saved (type to change)" : ""}"></label>
      <p class="hint" style="margin:0">For Gmail: turn on 2-Step Verification in your Google Account, then open <b>Security → App passwords</b>, make one called Bahi and paste its 16 letters here. Your normal Gmail password won't work.</p>
      <div class="two"><label>Name customers see<input name="from_name" maxlength="100" value="${h(d.from_name)}" placeholder="${h(EMACC ? EMACC.replace(/[\s(\-–]*(FY\s*)?\d{4}\s*[-–/]\s*\d{2,4}\)?\s*$/i, "") : bizName())}"></label><label>Replies go to (optional)<input name="reply_to" type="email" value="${h(d.reply_to)}"></label></div>
      <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save</button>${EMACC && own.own ? '<button class="btn" type="button" id="emmain">Use the main account instead</button>' : ""}</div>
      <div class="msg" id="emmsg" role="status"></div></form>
    ${d.ready && (!EMACC || own.own) ? `<form class="form" id="emt" style="padding-top:0"><div class="two"><label>Send a test to<input name="to" type="email" placeholder="you@example.com" required></label><span style="align-self:end"><button class="btn" type="submit">Send test</button></span></div><div class="msg" id="emtmsg" role="status"></div></form>` : ""}
    ${d.log.length ? `<div class="block-title" style="padding-top:4px">Recent emails</div>${d.log.slice(0, 12).map((x) => `<div class="row"><div class="main"><div class="name">${h(x.subject)}</div><div class="meta">${h(x.to)}${x.from ? ` · from ${h(x.from)}` : ""} · ${when(x.at)}${x.ok ? "" : ` · <span class="od">not sent: ${h(x.err)}</span>`}</div></div><span class="${x.ok ? "in" : "od"}">${x.ok ? "Sent" : "Failed"}</span></div>`).join("")}` : ""}`;
  el.querySelectorAll(".emacc").forEach((b) => { b.onclick = () => { EMACC = b.dataset.acc; emailSection().then(() => $("#emf").scrollIntoView({ block: "nearest", behavior: "smooth" })).catch(fail); }; });
  const f = $("#emf");
  if ($("#emmain")) $("#emmain").onclick = async () => {
    if (!confirm(`${EMACC} will send from the main account${all.main_ready ? ` (${all.user})` : ""} and its own login is forgotten. Go ahead?`)) return;
    try { await post({ company: EMACC, use_main: true }); toast("Done."); emailSection().catch(fail); } catch (err) { toast(err.message); }
  };
  f.preset.onchange = () => { $("#emother").hidden = f.preset.value !== "other"; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = { user: f.user.value.trim(), from_name: f.from_name.value, reply_to: f.reply_to.value.trim(), origin: location.origin };
    if (EMACC) b.company = EMACC;
    if (f.preset.value && f.preset.value !== "other") b.preset = f.preset.value;
    else if (f.preset.value === "other") Object.assign(b, { host: f.host.value.trim(), port: f.port.value, security: f.security.value });
    if (f.password.value) b.password = f.password.value;
    try { await post(b); toast("Saved."); emailSection().catch(fail); } catch (err) { $("#emmsg").textContent = err.message; }
  };
  const t = $("#emt");
  if (t) t.onsubmit = async (e) => {
    e.preventDefault(); $("#emtmsg").textContent = "Sending…";
    try { await api("/api/email/test", { method: "POST", body: JSON.stringify({ to: t.to.value, company: EMACC }) }); $("#emtmsg").textContent = "Sent. Check that inbox (and its spam folder)."; }
    catch (err) { $("#emtmsg").textContent = err.message; }
    emailSection().catch(() => {});
  };
  const sw = (id, key) => { const c = $("#" + id); if (c) c.onchange = async () => { try { await post({ [key]: c.checked, origin: location.origin }); toast(c.checked ? "On." : "Off."); } catch (err) { toast(err.message); } emailSection().catch(fail); }; };
  sw("emrc", "receipts"); sw("eminv", "invoices"); sw("emmon", "monthly");
  if ($("#emday")) $("#emday").onchange = async () => { try { await post({ monthly_day: +$("#emday").value }); toast("Saved."); } catch (err) { toast(err.message); } emailSection().catch(fail); };
  if ($("#emmonnow")) $("#emmonnow").onclick = async () => {
    if (!confirm("Email last month's statement now to every customer who has an email address? Customers who already got this month's statement are skipped.")) return;
    try { await api("/api/email/monthly", { method: "POST", body: "{}" }); toast("Sending. They show under Recent emails as they go."); } catch (err) { toast(err.message); }
  };
}

/* the business's public web pages (no login): home page, privacy policy, data deletion */
async function bizpageSection() {
  const el = $("#bpsec"); if (!el) return;
  const d = await api("/api/bizpage");
  const o = location.origin;
  const link = (p, t) => `<div class="bplink"><div><b>${t}</b><div class="meta">${h(o + p)}</div></div><span style="display:flex;gap:6px"><button class="chip" type="button" data-copy="${h(o + p)}">Copy</button><a class="chip" href="${p}" target="_blank" rel="noopener">Open</a></span></div>`;
  el.innerHTML = `<div class="block-title"><span>Business web page</span></div>
    <div class="info">Public pages anyone can open without logging in: a page about your business, your privacy policy, your terms of service and how a customer gets their data deleted. Use the first as your website (Meta, Google, visiting cards) and give the other two to Meta for the WhatsApp app. Nothing from your Tally books is shown on them. Anyone who opens your main address (${h(o)}) without being logged in sees the home page too, with a <b>Login</b> button for you and your staff.</div>
    <div style="padding:0 14px">${link("/about", "Home page")}${link("/privacy", "Privacy policy")}${link("/terms", "Terms of service")}${link("/data-deletion", "Data deletion")}</div>
    <form class="form" id="bpf">
      <label>Business name<input name="name" maxlength="120" value="${h(d.name)}" placeholder="${h(d.default_name)}"></label>
      <label>One line about you<input name="tagline" maxlength="160" value="${h(d.tagline)}" placeholder="e.g. Wholesale grocery and kirana since 1998"></label>
      <label>About your business<textarea name="about" rows="4" maxlength="2000" placeholder="Who you are, what you sell, who you serve">${h(d.about)}</textarea></label>
      <label>What you deal in<input name="deals" maxlength="600" value="${h(d.deals)}" placeholder="Comma between each, e.g. Rice, Pulses, Oil, Spices"></label>
      <label>Address<textarea name="address" rows="2" maxlength="300">${h(d.address)}</textarea></label>
      <label>Google Maps link (optional)<input name="map" type="url" maxlength="500" value="${h(d.map)}" placeholder="Google Maps → Share → Copy link"></label>
      <div class="two"><label>Phone<input name="phone" type="tel" maxlength="40" value="${h(d.phone)}"></label><label>Email<input name="email" type="email" maxlength="120" value="${h(d.email)}"></label></div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><span id="bpwal">Show WhatsApp number on the website</span><label class="switch"><input type="checkbox" name="show_wa" ${d.show_wa ? "checked" : ""} aria-labelledby="bpwal"><span></span></label></div>
      <label>WhatsApp number (optional)<input name="wa_number" type="tel" maxlength="20" value="${h(d.wa_number)}" placeholder="${d.wa_connected ? h("+" + d.wa_connected) + " (from connected WhatsApp)" : "e.g. 98290 12345"}"></label>
      <label>Opening hours<input name="hours" maxlength="200" value="${h(d.hours)}" placeholder="e.g. Mon to Sat, 9 am to 8 pm"></label>
      <div class="two"><label>GSTIN<input name="gstin" maxlength="15" value="${h(d.gstin)}" style="text-transform:uppercase"></label><label>Since (year)<input name="since" inputmode="numeric" maxlength="10" value="${h(d.since)}"></label></div>
      ${d.companies.length > 1 ? `<label>Logo from<select name="logo_company"><option value="">Any company with a logo</option>${d.companies.map((c) => `<option ${c === d.logo_company ? "selected" : ""}>${h(c)}</option>`).join("")}</select></label>` : ""}
      <p class="hint" style="margin:0">${d.has_logo ? "The logo comes from Settings → Logo and signature." : 'No logo yet. Add one in <a href="#/settings/brand">Settings → Logo and signature</a> and it shows here too.'} The WhatsApp button and number show only when the switch above is on. Leave the number empty to use your connected WhatsApp number. Phone, email and GSTIN help Meta and Google match the page to your business.</p>
      <fieldset class="hol" id="hol"><legend>Holidays</legend><div id="holbody"></div></fieldset>
      <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save</button></div>
      <div class="msg" id="bpmsg" role="status"></div></form>
    <p class="hint" style="padding:0 14px 14px">If Bahi is behind Cloudflare Access, add a <b>Bypass</b> rule for <code>/about</code>, <code>/privacy</code>, <code>/terms</code> and <code>/data-deletion</code> so others can open them. Your login stays protected.</p>`;
  el.querySelectorAll("[data-copy]").forEach((b) => b.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(b.dataset.copy); toast("Copied."); });
  // holidays: kept here while you edit, sent with Save
  const H = JSON.parse(JSON.stringify(d.holidays || {}));
  ["weekly", "biweekly", "monthly", "dates"].forEach((k) => { H[k] = H[k] || []; });
  const DN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], DL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const NT = [[1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"], [5, "5th"], [-1, "Last"]];
  const wd = (iso) => (new Date(iso + "T00:00").getDay() + 6) % 7;
  const drawHol = () => {
    $("#holbody").innerHTML = `
      <div class="hrow"><b>Weekly off</b><div class="daychips" role="group" aria-label="Weekly off">${DN.map((n, i) => `<button type="button" class="chip ${H.weekly.includes(i) ? "on" : ""}" data-wk="${i}" aria-pressed="${H.weekly.includes(i)}">${n}</button>`).join("")}</div></div>
      <div class="hrow"><b>Every other week</b>
        ${H.biweekly.map((b, i) => `<div class="hline"><span>Every other <b>${DL[wd(b.from)]}</b>, starting</span><input type="date" value="${b.from}" data-bw="${i}" aria-label="Starting date"><button type="button" class="chip" data-bwx="${i}" aria-label="Remove">✕</button></div>`).join("")}
        <button type="button" class="linkbtn" id="bwadd">+ Add (pick the first day off; the weekday is taken from it)</button></div>
      <div class="hrow"><b>Every month</b>
        ${H.monthly.map((m, i) => m.date ? `<div class="hline"><span>Date</span><input type="number" min="1" max="31" value="${m.date}" data-md="${i}" aria-label="Date of the month" style="width:80px"><span>of every month</span><button type="button" class="chip" data-mx="${i}" aria-label="Remove">✕</button></div>`
          : `<div class="hline"><select data-mn="${i}" aria-label="Which one">${NT.map(([v, t]) => `<option value="${v}" ${v === m.nth ? "selected" : ""}>${t}</option>`).join("")}</select><select data-mw="${i}" aria-label="Day">${DL.map((t, j) => `<option value="${j}" ${j === m.day ? "selected" : ""}>${t}</option>`).join("")}</select><span>of the month</span><button type="button" class="chip" data-mx="${i}" aria-label="Remove">✕</button></div>`).join("")}
        <span style="display:flex;gap:14px;flex-wrap:wrap"><button type="button" class="linkbtn" id="mnadd">+ A day like 2nd Saturday</button><button type="button" class="linkbtn" id="mdadd">+ A date like the 1st</button></span></div>
      <div class="hrow"><b>Moon days</b><label class="hchk"><input type="checkbox" id="hama" ${H.amavasya ? "checked" : ""}> Amavasya (new moon)</label><label class="hchk"><input type="checkbox" id="hpur" ${H.purnima ? "checked" : ""}> Purnima (full moon)</label>
        <span class="hint" style="margin:0">Bahi works out each date. A panchang may put the tithi a day later when the moon turns near midnight; add that day below if so.</span></div>
      <div class="hrow"><b>Other days off</b>
        ${H.dates.map((x, i) => `<div class="hline"><input type="date" value="${x.date}" data-dd="${i}" aria-label="Date"><input value="${h(x.name)}" data-dn="${i}" maxlength="60" placeholder="e.g. Diwali" aria-label="Name"><button type="button" class="chip" data-dx="${i}" aria-label="Remove">✕</button></div>`).join("")}
        <button type="button" class="linkbtn" id="ddadd">+ Add a date</button></div>
      ${d.upcoming && d.upcoming.length ? `<div class="hrow"><b>Next days off</b><span class="meta">${d.upcoming.map((u) => `${new Date(u.date + "T00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}: ${h(u.why)}`).join("<br>")}</span><span class="hint" style="margin:0">As saved. Your page shows "Open today" or "Closed today" and the coming holidays.</span></div>` : ""}`;
    const hb = $("#holbody");
    hb.querySelectorAll("[data-wk]").forEach((b) => b.onclick = () => { const i = +b.dataset.wk; H.weekly = H.weekly.includes(i) ? H.weekly.filter((x) => x !== i) : [...H.weekly, i].sort(); drawHol(); });
    hb.querySelectorAll("[data-bw]").forEach((x) => x.onchange = () => { if (x.value) { H.biweekly[+x.dataset.bw].from = x.value; drawHol(); } });
    hb.querySelectorAll("[data-bwx]").forEach((x) => x.onclick = () => { H.biweekly.splice(+x.dataset.bwx, 1); drawHol(); });
    $("#bwadd").onclick = () => { H.biweekly.push({ from: iso(new Date()) }); drawHol(); };
    hb.querySelectorAll("[data-mn]").forEach((x) => x.onchange = () => { H.monthly[+x.dataset.mn].nth = +x.value; });
    hb.querySelectorAll("[data-mw]").forEach((x) => x.onchange = () => { H.monthly[+x.dataset.mw].day = +x.value; });
    hb.querySelectorAll("[data-md]").forEach((x) => x.onchange = () => { H.monthly[+x.dataset.md].date = Math.min(31, Math.max(1, +x.value || 1)); });
    hb.querySelectorAll("[data-mx]").forEach((x) => x.onclick = () => { H.monthly.splice(+x.dataset.mx, 1); drawHol(); });
    $("#mnadd").onclick = () => { H.monthly.push({ nth: 2, day: 5 }); drawHol(); };
    $("#mdadd").onclick = () => { H.monthly.push({ date: 1 }); drawHol(); };
    $("#hama").onchange = (e) => { H.amavasya = e.target.checked; };
    $("#hpur").onchange = (e) => { H.purnima = e.target.checked; };
    hb.querySelectorAll("[data-dd]").forEach((x) => x.onchange = () => { H.dates[+x.dataset.dd].date = x.value; });
    hb.querySelectorAll("[data-dn]").forEach((x) => x.oninput = () => { H.dates[+x.dataset.dn].name = x.value; });
    hb.querySelectorAll("[data-dx]").forEach((x) => x.onclick = () => { H.dates.splice(+x.dataset.dx, 1); drawHol(); });
    $("#ddadd").onclick = () => { H.dates.push({ date: iso(new Date()), name: "" }); drawHol(); };
  };
  drawHol();
  $("#bpf").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/api/bizpage", { method: "POST", body: JSON.stringify({ ...Object.fromEntries(new FormData(e.target)), show_wa: e.target.show_wa.checked, holidays: H }) });
      toast("Saved."); bizpageSection().catch(fail);
    } catch (err) { $("#bpmsg").textContent = err.message; }
  };
}

/* the company's logo and the signatory's signature, printed on Bahi's PDFs */
/* Settings → PDF settings: the invoice format (A4 or a receipt-printer roll), what the ledger and outstanding
   statements show, and the title printed on each kind of voucher. Per company, like Livekeeping's PDF Configuration. */
const LEDGER_SW = [["opening", "Opening balance"], ["closing", "Closing balance"], ["balance", "Running balance column"], ["narration", "Narration"],
  ["vtype", "Voucher type"], ["vno", "Voucher number"], ["items", "Items (inventory)"], ["bills", "Bill-wise details"], ["contact", "Company contact number"], ["email", "Company email"]];
const OUT_SW = [["date", "Date"], ["ref", "Ref. no."], ["due", "Due on"], ["overdue", "Overdue days"]];
const HEADS = [["Sales", "Tax Invoice"], ["Sales Order", "Sales Order"], ["Purchase", "Purchase Invoice"], ["Credit Note", "Credit Note"], ["Receipt", "Receipt Voucher"],
  ["Purchase Order", "Purchase Order"], ["Payment", "Payment Voucher"], ["Journal", "Journal Voucher"], ["Debit Note", "Debit Note"], ["Quotation", "Quotation"],
  ["Contra", "Contra Voucher"], ["Delivery Note", "Delivery Note"], ["Receipt Note", "Receipt Note"], ["Bill of Supply", "Bill of Supply"]];
async function pdfSetSection() {
  const el = $("#pdsec"); if (!el) return;
  if (!S.cid) { el.innerHTML = '<div class="block-title">PDF settings</div><div class="info">Available after the first sync from Tally.</div>'; return; }
  const c = S.companies.find((x) => x.id === S.cid) || {};
  const o = (await api(`/api/brand?cid=${S.cid}`)).opts || {};
  const L = o.ledger || {}, O = o.outstanding || {}, H = o.headers || {};
  const sw = (grp, k, t, on) => `<label class="pdsw"><span>${t}</span><span class="switch"><input type="checkbox" data-g="${grp}" data-k="${k}" ${on ? "checked" : ""}><span></span></span></label>`;
  el.innerHTML = `<div class="block-title"><span>PDF settings</span><span>${h(c.name || "")}</span></div>
    <div class="info">How the PDFs Bahi makes for this company look. Tally's own prints aren't changed.</div>
    <div class="brbox"><div class="brh"><b>Invoice format</b></div>
      <div class="gpseg" role="radiogroup" aria-label="Invoice format" style="margin:8px 0">${[["a4", "A4 (default)"], ["80", "3 inch thermal"], ["58", "2 inch thermal"]].map(([k, t]) =>
        `<button type="button" class="chip ${o.template === k ? "on" : ""}" role="radio" aria-checked="${o.template === k}" data-tpl="${k}">${t}</button>`).join("")}</div>
      <p class="hint" style="margin:0">Thermal is a long narrow bill for a receipt printer roll (80 mm or 58 mm), used for sales invoices, credit notes, quotations, sales orders and delivery notes. Bills with an e-invoice always print on A4 with their QR code. On a voucher, <b>Other format</b> opens it in another format for one print.</p></div>
    <div class="brbox"><div class="brh"><b>Ledger PDF</b></div><div class="pdgrid">${LEDGER_SW.map(([k, t]) => sw("ledger", k, t, L[k])).join("")}</div>
      <p class="hint" style="margin:6px 0 0">Used for statement PDFs everywhere: ledgers, WhatsApp shares, customer links and the statement bot.</p></div>
    <div class="brbox"><div class="brh"><b>Outstanding PDF</b></div><div class="pdgrid">${OUT_SW.map(([k, t]) => sw("outstanding", k, t, O[k])).join("")}</div>
      <div class="pdmode" role="radiogroup" aria-label="Overdue days">${[["overdue", "Days past the due date"], ["age", "Bill age (days since the bill)"], ["left", "Days left till the due date"]].map(([k, t]) =>
        `<label><input type="radio" name="pdmode" value="${k}" ${O.mode === k ? "checked" : ""}> ${t}</label>`).join("")}</div>
      <p class="hint" style="margin:6px 0 0">The pending-bills PDF from Receivables and Payables.</p></div>
    <div class="brbox"><div class="brh"><b>PDF header</b></div><p class="hint" style="margin:4px 0 8px">The title printed at the top of each kind of voucher. Leave empty for the usual title.</p>
      <label class="pdsw" style="margin-bottom:6px"><span><b>Tax Invoice or Bill of Supply, by itself</b><br><span class="hint" style="margin:0">A sales bill that charges GST is titled <b>Tax Invoice</b> (or your Sales title below); one that charges no GST (exempt or nil-rated goods, or a composition dealer) is titled <b>Bill of Supply</b>.</span></span><span class="switch"><input type="checkbox" id="pdauto" ${o.auto_title !== false ? "checked" : ""}><span></span></span></label>
      <div class="pdheads">${HEADS.map(([k, def]) => `<label>${k}<input data-head="${h(k)}" maxlength="40" value="${h(H[k] || "")}" placeholder="${h(def)}"></label>`).join("")}</div></div>
    <div class="actions" style="padding:0 14px 14px"><button class="btn primary" id="pdsave">Save</button><a class="btn" href="${cpath("outstanding_pdf", { kind: "receivable" })}" target="_blank" rel="noopener">Try outstanding PDF</a></div>`;
  let tpl = o.template || "a4";
  el.querySelectorAll("[data-tpl]").forEach((b) => b.onclick = () => { tpl = b.dataset.tpl; el.querySelectorAll("[data-tpl]").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); }); });
  $("#pdsave").onclick = async () => {
    const pick = (g) => Object.fromEntries([...el.querySelectorAll(`input[data-g="${g}"]`)].map((i) => [i.dataset.k, i.checked]));
    const body = { template: tpl, auto_title: $("#pdauto").checked, ledger: pick("ledger"), outstanding: { ...pick("outstanding"), mode: (el.querySelector("input[name=pdmode]:checked") || {}).value || "overdue" },
      headers: Object.fromEntries([...el.querySelectorAll("[data-head]")].map((i) => [i.dataset.head, i.value.trim()])) };
    try { await api(`/api/brand/opts?cid=${S.cid}`, { method: "POST", body: JSON.stringify(body) }); toast("Saved. New PDFs follow it."); }
    catch (e) { toast(e.message); }
  };
}

/* Bank details on invoices and quotations: automatic (from Tally), one bank ledger picked, typed in here, or none */
function bankLine(x) {
  return x ? [x.holder, x.bank_name || x.name, x.bank_account && `A/c ${x.bank_account}`, x.ifsc && `IFSC ${x.ifsc}`, x.branch].filter(Boolean).map(h).join(" · ") : "";
}
function bankBox(b) {
  const o = b.opts.bank, banks = b.banks || [], withAc = banks.filter((x) => x.bank_account);
  const M = [["auto", "Automatic"], ["ledger", "Pick a bank"], ["manual", "Type it in"], ["off", "Don't print"]];
  const now = o.mode === "off" ? null : o.mode === "manual" && o.manual.bank_account ? { ...o.manual } : (o.mode === "ledger" && withAc.find((x) => x.name === o.ledger)) || withAc[0];
  const f = (k, l, ph, extra = "") => `<label>${l}<input name="${k}" value="${h(o.manual[k] || "")}" placeholder="${ph}" maxlength="80" ${extra}></label>`;
  return `<div class="brbox" id="bankbox"><div class="brh"><b>Bank details on invoices</b></div>
    <div class="gpseg" role="radiogroup" aria-label="Bank details on invoices" style="margin:8px 0">${M.map(([k, t]) => `<button type="button" class="chip ${o.mode === k ? "on" : ""}" data-bmode="${k}" role="radio" aria-checked="${o.mode === k}">${t}</button>`).join("")}</div>
    ${o.mode === "ledger" ? `<div class="form" style="padding:0;margin-bottom:8px"><label>Bank ledger in Tally<select id="bankled">
      <option value="">Choose…</option>${banks.map((x) => `<option value="${h(x.name)}" ${x.name === o.ledger ? "selected" : ""}>${h(x.name)}${x.bank_account ? ` · A/c ${h(x.bank_account)}` : " · no bank details in Tally"}</option>`).join("")}</select></label></div>` : ""}
    ${o.mode === "manual" ? `<form class="form" id="bankf" style="padding:0;margin-bottom:8px" autocomplete="off">
      ${f("holder", "Account holder's name", h(bizName()))}${f("bank_name", "Bank name", "State Bank of India")}
      ${f("bank_account", "Account number", "30123456789", 'inputmode="numeric" required')}${f("ifsc", "IFSC", "SBIN0001234", 'style="text-transform:uppercase"')}
      ${f("branch", "Branch", "Main branch, Ajeetgarh")}
      <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save bank details</button></div></form>` : ""}
    ${now ? `<p class="hint" style="margin:0 0 4px"><b>Prints:</b> ${bankLine(now)}</p>` : o.mode === "off" ? '<p class="hint" style="margin:0 0 4px">No bank details on invoices and quotations.</p>'
      : `<p class="hint od" style="margin:0 0 4px">${banks.length ? "None of your bank ledgers has an account number in Bahi yet, so nothing prints. Pick <b>Type it in</b>, or add the details to the bank ledger in Tally and sync." : "No bank ledgers from Tally yet."}</p>`}
    <p class="hint" style="margin:0"><b>Automatic</b> takes the bank ledger with the biggest balance that has an account number in Tally. <b>Pick a bank</b> if you have several accounts and want a particular one on invoices; <b>Type it in</b> if the details aren't in Tally or should look different. Applies to this company's invoice and quotation PDFs (A4); Tally's own prints aren't changed.</p></div>`;
}
function wireBankBox(b) {
  const save = async (bank, msg = "Saved. New invoice PDFs follow it.") => {
    try { await api(`/api/brand/opts?cid=${S.cid}`, { method: "POST", body: JSON.stringify({ bank }) }); toast(msg); brandSection().catch(fail); }
    catch (e) { toast(e.message); }
  };
  document.querySelectorAll("#bankbox [data-bmode]").forEach((btn) => btn.onclick = () => {
    const m = btn.dataset.bmode;
    if (m === "manual" && !b.opts.bank.manual.bank_account) { b.opts.bank.mode = "manual"; $("#bankbox").outerHTML = bankBox(b); wireBankBox(b); return; }   // fill in first
    save({ mode: m }, m === "off" ? "Bank details won't print." : undefined);
  });
  if ($("#bankled")) $("#bankled").onchange = () => { if ($("#bankled").value) save({ mode: "ledger", ledger: $("#bankled").value }); };
  const bf = $("#bankf");
  if (bf) bf.onsubmit = (e) => { e.preventDefault(); save({ mode: "manual", manual: Object.fromEntries(["holder", "bank_name", "bank_account", "ifsc", "branch"].map((k) => [k, bf[k].value.trim()])) }); };
}
async function brandSection() {
  const el = $("#brsec"); if (!el) return;
  if (!S.cid) { el.innerHTML = '<div class="block-title">Logo and signature</div><div class="info">Available after the first sync from Tally.</div>'; return; }
  const c = S.companies.find((x) => x.id === S.cid) || {};
  const b = await api(`/api/brand?cid=${S.cid}`);
  const box = (kind, title, hint) => `<div class="brbox"><div class="brh"><b>${title}</b>${b[kind] ? `<button class="btn" data-brdel="${kind}">Remove</button>` : ""}</div>
    <div class="brimg ${kind}">${b[kind] ? `<img src="/api/brand/img?cid=${S.cid}&kind=${kind}&v=${b[kind]}" alt="${title}">` : `<span>None yet</span>`}</div>
    <label class="btn primary brup">${b[kind] ? "Change" : "Upload"} ${title.toLowerCase()}<input type="file" accept="image/*" data-brup="${kind}" hidden></label>
    <p class="hint" style="margin:6px 0 0">${hint}</p></div>`;
  el.innerHTML = `<div class="block-title"><span>Logo and signature</span><span>${h(c.name || "")}</span></div>
    <div class="info">Printed on the PDFs Bahi makes for this company: invoices, quotations, vouchers, ledger statements and price lists. Tally's own prints aren't changed.</div>
    ${box("logo", "Logo", "PNG or JPEG. Printed at the top left. A logo on a white or see-through background looks best; empty edges are trimmed.")}
    ${box("sign", "Signature", "Sign on plain white paper and take a photo, or upload a scan. The paper becomes see-through and only the ink is printed, above “Authorised Signatory” on invoices, quotations and vouchers.")}
    <div class="brbox"><div class="brh"><b>Consignee (Ship to) on invoices</b></div>
      <div class="gpseg" role="radiogroup" aria-label="Consignee (Ship to) on invoices" style="margin:8px 0">${[["always", "Always"], ["different", "Only when different from the buyer"], ["never", "Never"]].map(([k, t]) => `<button type="button" class="chip ${(b.opts || {}).consignee === k ? "on" : ""}" role="radio" aria-checked="${(b.opts || {}).consignee === k}" data-cons="${k}">${t}</button>`).join("")}</div>
      <p class="hint" style="margin:0">Tally prints the consignee and the buyer even when they're the same party. <b>Only when different</b> prints just the buyer unless the goods go to another party or address; <b>Never</b> always prints only the buyer. The e-Way Bill page still shows where the goods go.</p></div>
    ${bankBox(b)}
    <div class="msg" id="brmsg" role="status" style="padding:0 14px 12px"></div>`;
  wireBankBox(b);
  el.querySelectorAll("[data-cons]").forEach((btn) => btn.onclick = async () => {
    try { await api(`/api/brand/opts?cid=${S.cid}`, { method: "POST", body: JSON.stringify({ consignee: btn.dataset.cons }) }); toast("Saved. New invoice PDFs follow it."); }
    catch (e) { toast(e.message); }
    brandSection().catch(fail);
  });
  el.querySelectorAll("[data-brup]").forEach((inp) => inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    $("#brmsg").textContent = "Uploading";
    const r = await fetch(`/api/brand?cid=${S.cid}&kind=${inp.dataset.brup}`, { method: "POST", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { $("#brmsg").textContent = j.error || "Couldn't upload."; return; }
    toast("Saved. New PDFs will show it."); brandSection().catch(fail);
  });
  el.querySelectorAll("[data-brdel]").forEach((btn) => btn.onclick = async () => {
    if (!confirm("Remove it from the PDFs?")) return;
    await fetch(`/api/brand/remove?cid=${S.cid}&kind=${btn.dataset.brdel}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    toast("Removed."); brandSection().catch(fail);
  });
}

async function upiSection() {
  const el = $("#upisec");
  if (!el) return;
  const d = await api("/api/upi");
  el.innerHTML = `<div class="block-title">UPI payments</div>
    <div class="info"><div>Your UPI ID lets you send customers a payment request: a link that opens their UPI app (GPay, PhonePe, Paytm, any bank app) with the amount filled in, or a QR code to scan. Sales invoice PDFs get a "scan to pay" code, and reminders carry the payment link. The money goes straight to your bank; there are no charges from Bahi.</div></div>
    ${d.companies.map((c, i) => `<form class="form" data-upi="${i}">
      ${d.companies.length > 1 ? `<div class="block-title" style="padding:0">${h(c.company)}</div>` : ""}
      <label>UPI ID<input type="text" name="vpa" value="${h(c.vpa)}" placeholder="e.g. yourshop@okhdfcbank" autocomplete="off" autocapitalize="off"></label>
      <label>Name shown to the payer<input type="text" name="name" value="${h(c.name || c.company)}" maxlength="60"></label>
      <button class="btn primary" type="submit">Save</button><div class="msg" role="status"></div></form>`).join("")}
    <p class="hint" style="padding:0 14px 14px">Use the UPI ID of the bank account the money should reach (your current account's UPI ID, or the one on your shop's QR stand). Leave it empty to turn this off.</p>`;
  el.querySelectorAll("[data-upi]").forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault();
    const c = d.companies[+f.dataset.upi], msg = f.querySelector(".msg");
    const r = await fetch("/api/upi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ company: c.company, vpa: f.vpa.value.trim(), name: f.name.value.trim() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { msg.textContent = j.error || "Couldn't save."; return; }
    Object.keys(LINKS).forEach((k) => delete LINKS[k]);
    msg.textContent = f.vpa.value.trim() ? "Saved." : "UPI payments are off.";
  });
}

async function linksSection() {
  const el = $("#lnsec");
  if (!el) return;
  const d = await api("/api/links");
  const ago = (t) => t ? fdate(new Date(t * 1000).toISOString().slice(0, 10)) : "not yet";
  const st = (S.lnst = S.lnst || { f: "all", q: "", sel: new Set() });
  const old = Date.now() / 1000 - 90 * 86400;
  const filt = (l) => (st.f === "all" || (st.f === "never" && !l.views) || (st.f === "old" && (l.opened || l.created || 0) < old))
    && (!st.q || l.party.toLowerCase().includes(st.q.toLowerCase()));
  const list = d.links.filter(filt);
  st.sel = new Set([...st.sel].filter((t) => d.links.some((l) => l.token === t)));
  const nNever = d.links.filter((l) => !l.views).length, nOld = d.links.filter((l) => (l.opened || l.created || 0) < old).length;
  const post = (b) => api("/api/links", { method: "POST", body: JSON.stringify(b) });
  el.innerHTML = `<div class="block-title">Customer links <span>${d.on ? `${d.links.length} given out` : "Off"}</span></div>
    <div class="intoggle" style="padding:12px 14px;border-bottom:1px solid var(--lk-line)"><div><b>Customer links ${d.on ? "on" : "off"}</b>
      <div class="meta">${d.on ? "Each party's link goes with what you share with them." : "No links are made or sent, and the links already given out don't open. Switch on again and they work again."}</div></div>
      <label class="switch"><input type="checkbox" id="lnon" ${d.on ? "checked" : ""} aria-label="Customer links on"><span></span></label></div>
    <form class="form" id="lnf">
      <label>Address customers open the links with<input type="url" name="base" value="${h(d.base)}" placeholder="${h(location.origin)}"></label>
      <button class="btn primary" type="submit">Save</button>
      <p class="hint">Each party gets a private link to see their own ledger, pending bills and invoices any time; nothing else of yours. It goes with every ledger or voucher you share with them, and with WhatsApp reminders. Customers must be able to open this address from the internet (for example through a Cloudflare Tunnel to Bahi). Leave it empty to use the address you open Bahi with.</p></form>
    ${d.links.length ? `<div class="block-title" style="padding-top:4px">Links</div>
      <div class="toolbar" style="padding:0 14px" role="group" aria-label="Show">
        <button class="chip ${st.f === "all" ? "on" : ""}" data-lf="all">All <span class="cnt">${d.links.length}</span></button>
        <button class="chip ${st.f === "never" ? "on" : ""}" data-lf="never">Never opened <span class="cnt">${nNever}</span></button>
        <button class="chip ${st.f === "old" ? "on" : ""}" data-lf="old">Not opened 3+ months <span class="cnt">${nOld}</span></button></div>
      <div style="padding:0 14px"><input class="search" type="search" id="lnq" placeholder="Search party" aria-label="Search party" value="${h(st.q)}"></div>
      <div class="lnbar"><label class="lnall"><input type="checkbox" id="lnall" ${list.length && list.every((l) => st.sel.has(l.token)) ? "checked" : ""}> Select all ${list.length}</label>
        <button class="btn small" id="lnstop" ${st.sel.size ? "" : "disabled"}>Stop ${st.sel.size || ""} selected</button></div>
      ${list.map((l) => `<label class="row lnrow" style="cursor:pointer"><input type="checkbox" data-sel="${h(l.token)}" ${st.sel.has(l.token) ? "checked" : ""} aria-label="Select ${h(l.party)}"><div class="main">
        <div class="name">${h(l.party)}</div><div class="meta">${S.companies.length > 1 ? h(l.company) + ", " : ""}opened ${l.views ? `${l.views} time${l.views > 1 ? "s" : ""}, last ${ago(l.opened)}` : "not yet"}</div></div>
        <button class="chip" type="button" data-stop="${h(l.token)}">Stop</button></label>`).join("") || '<div class="empty">None here.</div>'}
      <p class="hint" style="padding:6px 14px 14px">A stopped link stops working at once and is deleted. The party gets a new link the next time you share something with them (or send month-end statements). To stop all links for now, switch Customer links off above.</p>` : ""}`;
  const redraw = () => linksSection().catch(fail);
  const clear = () => Object.keys(LINKS).forEach((k) => delete LINKS[k]);
  $("#lnf").onsubmit = async (e) => {
    e.preventDefault();
    await post({ base: e.target.base.value.trim() }); clear();
    toast("Saved"); redraw();
  };
  $("#lnon").onchange = async (e) => {
    if (!e.target.checked && !confirm("Switch customer links off? Links already sent to customers stop opening until you switch them back on.")) { e.target.checked = true; return; }
    try { await post({ on: e.target.checked }); clear(); toast(e.target.checked ? "Customer links on." : "Customer links off."); } catch (err) { toast(err.message); }
    redraw();
  };
  el.querySelectorAll("[data-lf]").forEach((b) => b.onclick = () => { st.f = b.dataset.lf; redraw(); });
  const q = $("#lnq"); if (q) q.onchange = () => { st.q = q.value.trim(); redraw(); };
  el.querySelectorAll("[data-sel]").forEach((c) => c.onchange = () => { c.checked ? st.sel.add(c.dataset.sel) : st.sel.delete(c.dataset.sel); redraw(); });
  const all = $("#lnall"); if (all) all.onchange = () => { list.forEach((l) => all.checked ? st.sel.add(l.token) : st.sel.delete(l.token)); redraw(); };
  const stop = async (tokens) => {
    try { const r = await post({ revoke_many: tokens }); clear(); tokens.forEach((t) => st.sel.delete(t)); toast(`Stopped ${r.stopped} link${r.stopped === 1 ? "" : "s"}.`); } catch (err) { toast(err.message); }
    redraw();
  };
  const sb = $("#lnstop"); if (sb) sb.onclick = () => { if (confirm(`Stop ${st.sel.size} link${st.sel.size === 1 ? "" : "s"}? They stop working straight away.`)) stop([...st.sel]); };
  el.querySelectorAll("[data-stop]").forEach((b) => b.onclick = (ev) => {
    ev.preventDefault();
    if (confirm("Stop this link? It will stop working straight away.")) stop([b.dataset.stop]);
  });
}

/* Settings: a short menu; each part opens on its own screen */
const SETTINGS = [
  ["Tally and this phone", [
    ["sync", "Syncing from Tally", "M4 12a8 8 0 0 1 14-5.3L20 5v5h-5 M20 12a8 8 0 0 1-14 5.3L4 19v-5h5"],
    ["offline", "Offline copy", "M12 3v12 M7 10l5 5 5-5 M5 21h14"],
    ["android", "Android app, lock and widget", "M7 3h10v18H7z M11 18h2"],
    ["language", "Language", "M4 5h9 M8.5 3v2 M6 5c0 4 3 7 6 8 M11 5c0 4-3 7-6 8 M13 21l4-10 4 10 M14.5 17h5"],
  ]],
  ["Customers and money", [
    ["brand", "Logo and signature", "M4 5h16v14H4z M4 15l4-4 4 4 3-3 5 5 M15 9h.01"],
    ["pdfset", "PDF settings", "M6 3h9l4 4v14H6z M14 3v5h5 M9 13h6 M9 17h4"],
    ["bizpage", "Business web page", "M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0 M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18"],
    ["upi", "UPI payments", "M7 4h11 M7 9h11 M7 4c6 0 6 9 0 9h-1l8 8"],
    ["links", "Customer links", "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"],
    ["interest", "Interest on overdue bills", "M19 5L5 19 M7 7h.01 M17 17h.01"],
    ["credit", "Credit warning", "M12 3l9 16H3z M12 10v4 M12 17h.01"],
    ["wabot", "WhatsApp statement bot", "M4 20l1.5-4.5A8 8 0 1 1 8.5 19z M9 10h6 M9 13h4"],
    ["email", "Email receipts and invoices", "M3 6h18v12H3z M3 7l9 6 9-6"],
    ["telegram", "Telegram summary and alerts", "M21 4L3 11l6 2 2 6 3-4 5 4z M9 13l12-9"],
  ]],
  ["People and security", [
    ["staff", "Staff logins", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21a7 7 0 0 1 14 0 M17 11a3 3 0 1 0 0-6 M22 21a6 6 0 0 0-4-5.6"],
    ["password", "App password", "M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4"],
  ]],
  ["Your data", [
    ["backups", "Backups", "M4 7h16v13H4z M4 7l2-4h12l2 4 M10 12h4"],
    ["companies", "Companies and old data", "M4 21V7l8-4 8 4v14 M9 21v-6h6v6"],
    ["renewals", "Licenses and renewals", "M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5 M8 14h3 M8 17h6", "#/renewals"],
  ]],
];
const settingsPart = () => (location.hash.split("/")[2] || "").split("?")[0] || undefined;
async function vSettingsMenu() {
  view.innerHTML = '<h1 class="title">Settings</h1><div class="empty">Loading ...</div>';
  const get = (u) => api(u).catch(() => null);
  const [tg, it, upi, ln, us, bk, cl, cr, br, wb] = await Promise.all([get("/api/telegram"), get("/api/interest"), get("/api/upi"), get("/api/links"), get("/api/users"), get("/api/backups"), get("/api/cloud"), get("/api/credit"), S.cid ? get(`/api/brand?cid=${S.cid}`) : null, get("/api/wabot")]);
  const off = typeof offlineInfo === "function" ? offlineInfo() : null;
  const upiOn = upi && upi.companies.some((c) => c.vpa);
  const st = {
    sync: S.sync.mode === "auto" ? `Every ${S.sync.every} min` : S.sync.mode === "manual" ? "Manual" : '<span class="od">Paused</span>',
    offline: off ? `Saved ${ago(off.at / 1000)}` : "Not saved",
    language: hindiOn() ? "हिन्दी" : "English",
    android: window.BahiAndroid ? "Version " + h(BahiAndroid.version()) + (typeof BahiAndroid.lockOn === "function" && BahiAndroid.lockOn() ? " · locked" : "") : "",
    upi: upiOn ? "On" : '<span class="off">Off</span>',
    wabot: wb ? (wb.on && wb.configured ? "On" : '<span class="off">Off</span>') : "",
    brand: br ? ([br.logo ? "Logo" : "", br.sign ? "Signature" : ""].filter(Boolean).join(" · ") || '<span class="off">Not added</span>') : "",
    links: ln ? (ln.on === false ? "Off" : `${ln.links.length} given out`) : "",
    interest: it ? (it.on ? `${it.rate}% a year` : '<span class="off">Off</span>') : "",
    credit: cr ? (cr.on ? `Over ${cr.days} days` : '<span class="off">Off</span>') : "",
    telegram: tg ? (tg.configured ? "On" : '<span class="off">Off</span>') : "",
    staff: us ? (us.users.length ? `${us.users.length} ${us.users.length === 1 ? "person" : "people"}` : "None") : "",
    password: "Change",
    backups: bk ? (bk.backups.length ? `Last ${ago(bk.backups[0].time)}` : "None yet") + (cl && cl.on ? ` · ${h(cl.service)}` : "") : "",
    companies: `${S.companies.length}`,
  };
  view.innerHTML = `<h1 class="title">Settings</h1>
    ${SETTINGS.map(([group, rows]) => {
      const vis = rows.filter(([k]) => k !== "android" || window.BahiAndroid);
      return `<div class="setgroup">${h(group)}</div><section class="page setmenu">${vis.map(([k, name, icon, href]) =>
        `<a class="row" href="${href || "#/settings/" + k}"><span class="si"><svg viewBox="0 0 24 24"><path d="${icon}"/></svg></span><div class="main"><div class="name">${name}</div></div><span class="sv">${st[k] || ""}</span><span class="chev"></span></a>`).join("")}</section>`;
    }).join("")}`;
}

async function vSettings(part) {
  setTitle(true);
  await loadCompanies();
  if (!S.me.owner) return vMySettings();
  if (!part) return vSettingsMenu();
  const range = (c) => c.first_vch ? `${fdate(c.first_vch)} to ${fdate(c.last_vch)}` : "no vouchers yet";
  let tg = {};
  try { tg = await api("/api/telegram"); } catch (e) {}
  view.innerHTML = `<h1 class="title">Settings</h1>
    <section class="page" id="syncsec"><div class="block-title">Syncing from Tally <span>${{ auto: `every ${S.sync.every} min`, manual: "manual", paused: '<span class="od">paused</span>' }[S.sync.mode]}</span></div>
      <form class="form" id="syncf" style="padding-top:4px">
        <label><span><input type="radio" name="mode" value="auto" ${S.sync.mode === "auto" ? "checked" : ""}> Automatic, every
          <select name="every" style="padding:4px 8px">${[2, 5, 10, 15, 30, 60].map((n) => `<option value="${n}" ${n === S.sync.every ? "selected" : ""}>${n} minutes</option>`).join("")}</select></span></label>
        <label><span><input type="radio" name="mode" value="manual" ${S.sync.mode === "manual" ? "checked" : ""}> Manual: only when I tap Sync now</span></label>
        <label><span><input type="radio" name="mode" value="paused" ${S.sync.mode === "paused" ? "checked" : ""}> Paused: send nothing from Tally</span></label>
        <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save</button>${S.sync.mode !== "paused" ? '<button class="btn" type="button" id="syncnow">Sync now</button>' : ""}</div>
        <p class="hint">${S.sync.mode === "paused" ? "The app shows the figures from the last sync. Entries made on the phone wait until you resume." :
          "The Tally PC checks with the app every 2 minutes while it's on and Tally is open, so Sync now takes up to 2 minutes to start."}</p></form>
      <div class="info" style="padding-top:0"><div>Tally PC files: ${S.sync.agent_version ? `version ${h(S.sync.agent_version)}` : "version not reported yet"}${S.sync.agent_latest && S.sync.agent_version && S.sync.agent_latest !== S.sync.agent_version ? `. Version ${h(S.sync.agent_latest)} is ready${S.sync.agent_auto !== false ? " and installs itself at the PC's next check" : ""}.` : S.sync.agent_latest ? " (up to date)" : ""}</div>
        <label style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" id="agentauto" ${S.sync.agent_auto !== false ? "checked" : ""}> Update the Tally PC files automatically when the server is updated</label></div></section>
    <section class="page" id="tgsec"><div class="block-title">Telegram summary and alerts <span>${tg.configured ? "on" : "off"}</span></div>
      ${tg.configured ? `<form class="form" id="tgf">
        <label><span><input type="checkbox" id="tgdaily" ${tg.daily ? "checked" : ""}> Daily summary at</span><input type="time" id="tgtime" value="${h(tg.time || "09:00")}"></label>
        <label><span><input type="checkbox" id="tgalerts" ${tg.alerts ? "checked" : ""}> Alert me when a payment of at least</span><input type="number" id="tgmin" min="0" step="1000" value="${tg.alert_min}"></label>
        <label><span><input type="checkbox" id="tgstock" ${tg.stock_alerts !== false ? "checked" : ""}> Alert me when stock falls below its minimum or goes negative</span></label>
        <label><span><input type="checkbox" id="tgchg" ${tg.change_alerts !== false ? "checked" : ""}> Alert me when a voucher is edited, cancelled or deleted in Tally</span></label>
        <label>…for vouchers at least this many days old<input id="tgchgd" type="number" min="0" max="365" inputmode="numeric" value="${tg.change_days ?? 1}"><span class="hint">1 leaves out today's bills, which are often corrected straight away; 0 alerts for every voucher. Reports → Changed in Tally always lists them all.</span></label>
        <label><span><input type="checkbox" id="tgq" ${tg.questions !== false ? "checked" : ""}> Answer ledger questions: send the bot a party's name (any spelling) and get their ledger, with a PDF on request</span></label>
        <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" id="tgtest">Send summary now</button><button class="btn danger" type="button" id="tgoff">Turn off</button></div>
        <div class="msg" id="tgmsg" role="status"></div></form>` : `<div class="info" style="padding-top:2px">
        <div>Get yesterday's sales, collections, cash and bank and overdue dues every morning, and a message when a big payment comes in.</div></div>
        <ol class="steps">
          <li>In Telegram, open <b>@BotFather</b>, send <code>/newbot</code>, pick any name. It replies with a <b>token</b>.</li>
          <li>Paste the token below.</li>
          <li>Open your new bot (BotFather gives a link), tap <b>Start</b>, then tap <b>Connect</b> here.</li>
        </ol>
        <form class="form" id="tgc"><label>Bot token<input type="text" id="tgtoken" autocomplete="off" placeholder="123456789:AA..." required></label>
        <button class="btn primary" type="submit">Connect</button><div class="msg" id="tgmsg" role="status"></div></form>`}
    </section>
    <section class="page" id="intsec"></section>
    <section class="page" id="crsec"></section>
    <section class="page" id="upisec"></section>
    <section class="page" id="brsec"></section>
    <section class="page" id="pdsec"></section>
    <section class="page" id="wbsec"></section>
    <section class="page" id="bpsec"></section>
    <section class="page" id="emsec"></section>
    <section class="page" id="lnsec"></section>
    <section class="page" id="stsec"></section>
    <section class="page" id="tbsec"></section>
    <section class="page" id="bksec"></section>
    <section class="page" id="cbsec"></section>
    <section class="page" id="offsec"></section>
    ${langSection()}${androidSection()}
    <section class="page" data-sec="password"><div class="block-title">Change app password</div>
      <form id="pwf" class="form">
        <label>Current password<input type="password" id="pw0" autocomplete="current-password" required></label>
        <label>New password<input type="password" id="pw1" autocomplete="new-password" minlength="8" required></label>
        <label>New password again<input type="password" id="pw2" autocomplete="new-password" minlength="8" required></label>
        <button class="btn primary" type="submit">Change password</button>
        <div class="msg" id="pwmsg" role="status"></div>
        <p class="hint">Other phones will need to log in again with the new password. If you ever forget it, delete <code>app_password.json</code> from the Bahi data folder on Unraid; the password from the container settings then works again.</p>
      </form></section>
    ${S.companies.map((c) => `<section class="page" data-cid="${c.id}">
      <div class="block-title"><span>${h(c.name)}</span>${c.id === S.cid ? "<span>showing now</span>" : `<button class="chip" data-use="${c.id}">Show this</button>`}</div>
      <div class="info"><div>Vouchers: ${nf0.format(c.vouchers)}, ${range(c)}</div>
        ${c.keep_from ? `<div>Keeping vouchers from ${fdate(c.keep_from)}</div>` : ""}</div>
      <form class="form" data-purge="${c.id}">
        <label>Delete vouchers before<input type="date" required value="${c.first_vch && c.first_vch > (c.keep_from || "") ? fyStart(c.last_vch) : ""}"></label>
        <button class="btn" type="submit">Delete older vouchers</button>
        <p class="hint">Removes them from Bahi only, never from Tally. Later syncs won't bring them back.</p>
      </form>
      <div class="actions">${S.sync.mode === "paused" ? "" : `<button class="btn" data-pause="${h(c.name)}" data-on="${c.paused ? "" : "1"}">${c.paused ? "Resume syncing this company" : "Pause syncing this company"}</button>`}
        <button class="btn danger" data-del="${c.id}">Delete all of this company's data</button></div>
      ${c.paused && S.sync.mode !== "paused" ? '<p class="hint" style="padding:0 14px"><span class="od">Syncing is paused for this company.</span></p>' : ""}
      <p class="hint" style="padding:0 14px 14px">If the company is still open in Tally, the next sync copies it again from scratch.</p>
    </section>`).join("")}`;
  const PART = { sync: "#syncsec", offline: "#offsec", android: "[data-sec=android]", language: "[data-sec=language]", telegram: "#tgsec", interest: "#intsec", credit: "#crsec", upi: "#upisec", brand: "#brsec", pdfset: "#pdsec", wabot: "#wbsec", bizpage: "#bpsec", email: "#emsec",
    links: "#lnsec", staff: "#stsec", password: "[data-sec=password]", backups: "#tbsec, #bksec, #cbsec", companies: "[data-cid]" };
  const keep = PART[part] || "#syncsec";
  view.querySelectorAll(":scope > section.page").forEach((sec) => { sec.hidden = !sec.matches(keep); });
  view.classList.toggle("onepart", !["backups", "companies"].includes(part));
  const label = SETTINGS.flatMap((g) => g[1]).find((r) => r[0] === part);
  view.querySelector("h1.title").outerHTML = `<div class="crumbs"><a href="#/settings">Settings</a></div><h1 class="title">${label ? label[1] : "Settings"}</h1>`;
  const post = async (url, body) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Failed"); return j;
  };
  if ($("#tgc")) $("#tgc").onsubmit = async (e) => {
    e.preventDefault(); $("#tgmsg").textContent = "Connecting";
    try { const j = await post("/api/telegram/find", { token: $("#tgtoken").value.trim() });
      await post("/api/telegram/test", {}); toast(`Connected to ${j.chat_name || "your chat"}.`); vSettings(settingsPart()).catch(fail);
    } catch (err) { $("#tgmsg").textContent = err.message; }
  };
  if ($("#tgf")) {
    $("#tgf").onsubmit = async (e) => {
      e.preventDefault();
      try { await post("/api/telegram", { daily: $("#tgdaily").checked, time: $("#tgtime").value, alerts: $("#tgalerts").checked, alert_min: $("#tgmin").value, stock_alerts: $("#tgstock").checked, questions: $("#tgq").checked, change_alerts: $("#tgchg").checked, change_days: $("#tgchgd").value });
        $("#tgmsg").textContent = "Saved."; } catch (err) { $("#tgmsg").textContent = err.message; }
    };
    $("#tgtest").onclick = async () => { $("#tgmsg").textContent = "Sending";
      try { await post("/api/telegram/test", { cid: S.cid }); $("#tgmsg").textContent = "Sent. Check Telegram."; } catch (err) { $("#tgmsg").textContent = err.message; } };
    $("#tgoff").onclick = async () => { if (!confirm("Stop Telegram messages?")) return; await post("/api/telegram", { off: true }); vSettings(settingsPart()).catch(fail); };
  }
  const showBackups = async (b) => {
    b = b || await api("/api/backups").catch(() => null);
    if (!b) return;
    const last = b.backups[0];
    $("#bksec").innerHTML = `<div class="block-title">Bahi's backups (app data) <span>${b.backups.length} kept</span></div>
      <div class="info"><div>${last ? `Last backup ${ago(last.time)}.` : "No backup yet."} A copy is made every night at ${h(b.at)}, and the last ${b.keep} are kept in the <code>backups</code> folder next to your data on the server.</div>
      <div>Your books are always safe in Tally. The backup saves the synced copy, phone entries, follow-up notes, staff logins and settings, so nothing is lost if the server's disk fails. Download one now and then to keep a copy off the server.</div></div>
      ${b.backups.map((x) => `<div class="row"><div class="main"><div class="name">${new Date(x.time * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</div><div class="meta">${x.name.includes("before-restore") ? "Saved just before a restore" : "Backup"}, ${(x.size / 1048576).toFixed(1)} MB</div></div>
        <div class="end" style="display:flex;gap:6px"><a class="chip" href="/api/backups/${enc(x.name)}" download>Download</a><button class="chip" data-restore="${h(x.name)}">Restore</button></div></div>`).join("")}
      <div class="actions"><button class="btn" id="bknow">Back up now</button></div>
      <form class="form" id="rsf"><label>Restore from a backup file<input type="file" id="rsfile" accept=".zip" required></label>
        <button class="btn" type="submit">Restore this file</button><p class="meta" id="rsmsg" role="status"></p></form>
      <p class="note" style="border:0">Restoring puts back the synced data, phone entries, follow-up notes, staff logins, settings and the app password as they were in that backup. Bahi first saves a copy of everything as it is now, so a restore can be undone. Nothing in Tally changes, and the next sync brings in anything entered in Tally since the backup.</p>`;
    $("#bknow").onclick = async () => { $("#bknow").textContent = "Backing up"; $("#bknow").disabled = true;
      try { showBackups(await post("/api/backups", {})); toast("Backup made."); } catch (err) { toast(err.message); showBackups(); } };
    const doRestore = async (url, body, label) => {
      if (!confirm(`Restore ${label}?\n\nEverything in Bahi goes back to how it was in that backup. A copy of how things are now is saved first. If the backup has an older app password, you'll log in with that one.`)) return false;
      const r = await fetch(url, { method: "POST", body });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast(j.error || "Couldn't restore."); return false; }
      alert(`Restored. The way things were just before is saved as ${j.safety}.`);
      location.hash = "#/"; location.reload();
      return true;
    };
    $("#bksec").querySelectorAll("[data-restore]").forEach((btn) => btn.onclick = () =>
      doRestore(`/api/backups/restore?name=${enc(btn.dataset.restore)}`, null, btn.dataset.restore));
    $("#rsf").onsubmit = async (e) => {
      e.preventDefault();
      const f = $("#rsfile").files[0]; if (!f) return;
      $("#rsmsg").textContent = "Checking the file";
      if (!(await doRestore("/api/backups/restore", f, f.name))) $("#rsmsg").textContent = "";
    };
  };
  showBackups();
  cloudSection().catch(() => {});
  tallyBackupSection().catch(() => {});
  offlineSection();
  showStaff().catch(() => {});
  linksSection().catch(() => {});
  upiSection().catch(() => {});
  brandSection().catch(() => {});
  pdfSetSection().catch(() => {});
  wabotSection().catch(() => {});
  bizpageSection().catch(() => {});
  emailSection().catch(() => {});
  (async () => {
    const cr = await api("/api/credit").catch(() => null);
    if (!cr || !$("#crsec")) return;
    $("#crsec").innerHTML = `<div class="block-title">Credit warning <span>${cr.on ? "on" : "off"}</span></div>
      <form class="form" id="crf">
        <label><span><input type="checkbox" name="on" ${cr.on ? "checked" : ""}> Warn when making a sales invoice or order for a customer who is over their credit limit, or has old bills unpaid</span></label>
        <label>Warn about bills overdue more than (days)<input type="number" name="days" min="0" max="3650" step="1" value="${cr.days}"></label>
        <button class="btn primary" type="submit">Save</button>
        <p class="hint">The credit limit is the one set on the customer's ledger in Tally (Credit Limit). The warning shows under the customer's name; the entry can still be saved.</p></form>`;
    $("#crf").onsubmit = async (e) => {
      e.preventDefault(); const f = e.target;
      try { await post("/api/credit", { on: f.on.checked, days: f.days.value }); toast("Saved."); vSettings(settingsPart()).catch(fail); } catch (err) { toast(err.message); }
    };
  })();
  (async () => {
    const it = await api("/api/interest").catch(() => null);
    if (!it || !$("#intsec")) return;
    $("#intsec").innerHTML = `<div class="block-title">Interest on overdue bills <span>${it.on ? `${it.rate}% p.a.` : "off"}</span></div>
      <form class="form" id="intf">
        <label><span><input type="checkbox" name="on" ${it.on ? "checked" : ""}> Work out interest on overdue customer bills</span></label>
        <label>Rate, % a year<input type="number" name="rate" min="0" max="60" step="0.5" value="${it.rate}"></label>
        <label>Grace days after the due date<input type="number" name="grace" min="0" max="365" step="1" value="${it.grace}"></label>
        <button class="btn primary" type="submit">Save</button>
        <p class="hint">The general setting for customers: worked out as Tally does, transaction by transaction (bill by bill), at this rate per 365-day year, on debit balances, from each bill's due date once it's past due (plus the grace days). For any party, open its ledger → <b>Interest</b> to switch it on or off and set its own parameters (per month or year, on debit, credit or all balances, always or past due, calculate from, include transaction dates, rounding). It shows on Collect, ledgers and the follow-up list, goes into WhatsApp reminders, and the ledger PDF gets an interest table. Nothing is posted in Tally.</p></form>`;
    $("#intf").onsubmit = async (e) => {
      e.preventDefault(); const f = e.target;
      try { await post("/api/interest", { on: f.on.checked, rate: f.rate.value, grace: f.grace.value }); toast("Saved."); vSettings(settingsPart()).catch(fail); } catch (err) { toast(err.message); }
    };
  })();
  $("#pwf").onsubmit = async (e) => {
    e.preventDefault();
    const msg = $("#pwmsg");
    if ($("#pw1").value !== $("#pw2").value) { msg.textContent = "The two new passwords don't match."; return; }
    const r = await fetch("/api/password", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ current: $("#pw0").value, new: $("#pw1").value }) });
    const j = await r.json().catch(() => ({}));
    msg.textContent = r.ok ? "Password changed." : (j.error || "Couldn't change the password.");
    if (r.ok) $("#pwf").reset();
  };
  $("#syncf").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, mode = f.querySelector("[name=mode]:checked").value;
    try { await post("/api/sync", { mode, every: +f.every.value }); } catch (err) { toast(err.message); return; }
    toast({ auto: `Syncing every ${f.every.value} minutes.`, manual: "Manual sync: tap Sync now when you want fresh figures.", paused: "Syncing paused. Nothing more is sent from Tally until you resume." }[mode]);
    await loadCompanies(); renderCover(); vSettings(settingsPart()).catch(fail);
  };
  if ($("#syncnow")) $("#syncnow").onclick = () => syncNow();
  $("#agentauto").onchange = async (e) => { await post("/api/sync", { agent_auto: e.target.checked }); toast(e.target.checked ? "The Tally PC will update itself." : "Automatic updates of the Tally PC are off."); };
  view.querySelectorAll("[data-pause]").forEach((b) => b.onclick = async () => {
    await post("/api/sync", { company: b.dataset.pause, paused: !!b.dataset.on });
    toast(b.dataset.on ? "Syncing paused for this company." : "Syncing resumed for this company.");
    await loadCompanies(); renderCover(); vSettings(settingsPart()).catch(fail);
  });
  view.querySelectorAll("[data-use]").forEach((b) => b.onclick = () => {
    S.cid = Number(b.dataset.use); try { localStorage.setItem("cid", S.cid); } catch (e) {}
    renderCover(); vSettings(settingsPart()).catch(fail);
  });
  view.querySelectorAll("[data-purge]").forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault();
    const day = f.querySelector("input").value;
    if (!day || !confirm(`Delete every voucher before ${fdate(day)} from Bahi? Tally is not affected.`)) return;
    const r = await fetch(`/api/c/${f.dataset.purge}/purge`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ before: day }) });
    const j = await r.json().catch(() => ({}));
    toast(r.ok ? `Deleted ${nf0.format(j.deleted)} vouchers.` : (j.error || "Couldn't delete."));
    vSettings(settingsPart()).catch(fail);
  });
  view.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    const c = S.companies.find((x) => x.id === Number(b.dataset.del));
    if (!confirm(`Delete everything Bahi has for ${c.name}? Tally is not affected.`)) return;
    await fetch(`/api/c/${c.id}/delete`, { method: "POST" });
    toast("Deleted."); S.cid = null; await loadCompanies(); location.hash = "#/reports";
  });
}

function vMySettings() {
  view.innerHTML = `<h1 class="title">Settings</h1><p class="subtitle">Logged in as ${h(S.me.name)}</p>
    <section class="page"><div class="block-title">Change your password</div>
      <form id="pwf" class="form">
        <label>Current password<input type="password" id="pw0" autocomplete="current-password" required></label>
        <label>New password<input type="password" id="pw1" autocomplete="new-password" minlength="6" required></label>
        <label>New password again<input type="password" id="pw2" autocomplete="new-password" minlength="6" required></label>
        <button class="btn primary" type="submit">Change password</button><div class="msg" id="pwmsg" role="status"></div>
        <p class="hint">Forgot it? Ask the owner to set a new one.</p></form></section>
    <section class="page" id="offsec"></section>${langSection()}${androidSection()}`;
  offlineSection();
  $("#pwf").onsubmit = async (e) => {
    e.preventDefault();
    const msg = $("#pwmsg");
    if ($("#pw1").value !== $("#pw2").value) { msg.textContent = "The two new passwords don't match."; return; }
    const r = await fetch("/api/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current: $("#pw0").value, new: $("#pw1").value }) });
    const j = await r.json().catch(() => ({}));
    msg.textContent = r.ok ? "Password changed." : (j.error || "Couldn't change the password.");
    if (r.ok) $("#pwf").reset();
  };
}

/* ---------------------------------------------------------------- staff logins (owner) */
const PRESETS = { Salesman: ["parties", "dues", "stock", "e_receipt", "e_order"], Accountant: ["accounts", "sales", "ledgers", "vouchers", "dues", "stock", "e_sales", "e_purchase", "e_receipt", "e_payment", "e_journal", "e_contra", "e_order", "e_item"] };
async function showStaff() {
  const d = await api("/api/users");
  const sec = $("#stsec");
  if (!sec) return;
  const label = Object.fromEntries(d.perms);
  const permBoxes = (sel, id) => d.perms.map(([k, l]) => `<label><span><input type="checkbox" name="perm" value="${k}" ${sel.includes(k) ? "checked" : ""}> ${h(l)}</span></label>`).join("");
  const coBoxes = (sel) => S.companies.length > 1 ? `<div class="block-title" style="padding:6px 0 0">Companies</div>
      <label><span><input type="checkbox" name="allco" ${!sel.length ? "checked" : ""}> All companies</span></label>
      ${S.companies.map((c) => `<label><span><input type="checkbox" name="co" value="${h(c.name)}" ${sel.includes(c.name) ? "checked" : ""}> ${h(c.name)}</span></label>`).join("")}` : "";
  const summary = (u) => u.perms.filter((p) => !p.startsWith("e_")).map((p) => ({ accounts: "money figures", sales: "sales", ledgers: "all ledgers", parties: "party ledgers", vouchers: "vouchers", dues: "dues", stock: "stock" }[p])).join(", ") +
    (u.perms.some((p) => p.startsWith("e_") && p !== "e_direct") ? `; enters ${u.perms.filter((p) => ["e_sales", "e_purchase", "e_receipt", "e_payment", "e_journal", "e_contra", "e_order", "e_item"].includes(p)).map((p) => ({ e_sales: "sales invoices", e_purchase: "purchases", e_receipt: "receipts", e_payment: "payments", e_journal: "journals", e_contra: "contras", e_order: "orders", e_item: "stock items" }[p])).join(", ")}${u.perms.includes("e_direct") ? " (no approval)" : ""}` : "");
  sec.innerHTML = `<div class="block-title">Staff logins <span>${d.users.length}</span></div>
    <div class="info"><div>Staff log in with their name and their own password, and see only what you tick. You always log in with the app password and see everything.</div></div>
    ${d.users.map((u, i) => `<div class="party"><button class="row" aria-expanded="false" data-su="${i}"><div class="main"><div class="name">${h(u.name)}${u.active ? "" : ' <span class="badge">switched off</span>'}</div>
        <div class="meta">${h(summary(u) || "nothing ticked yet")}</div><div class="meta">${u.last_login ? `Last logged in ${ago(u.last_login)}` : "Hasn't logged in yet"}</div></div><span class="chev down"></span></button>
      <div class="bills" id="su${i}" hidden><form class="form staff" data-name="${h(u.name)}" style="padding:12px 14px 14px">
        ${permBoxes(u.perms)}${coBoxes(u.companies)}
        <label>New password (leave empty to keep)<input type="text" name="password" autocomplete="off" minlength="6"></label>
        <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save</button>
          <button class="btn" type="button" data-toggle>${u.active ? "Switch off" : "Switch on"}</button><button class="btn danger" type="button" data-remove>Remove</button></div>
      </form></div></div>`).join("")}
    <div class="party"><button class="row" aria-expanded="false" data-su="new"><div class="main"><div class="name">+ Add a staff member</div></div><span class="chev down"></span></button>
      <div class="bills" id="sunew" hidden><form class="form staff" data-new="1" style="padding:12px 14px 14px">
        <label>Name they log in with<input type="text" name="name" required maxlength="40" autocomplete="off"></label>
        <label>Password<input type="text" name="password" required minlength="6" autocomplete="off"></label>
        <div class="actions" style="padding:0">Quick pick: ${Object.keys(PRESETS).map((k) => `<button class="chip" type="button" data-preset="${k}">${k}</button>`).join("")}</div>
        ${permBoxes([])}${coBoxes([])}
        <button class="btn primary" type="submit">Add</button></form></div></div>
    <p class="hint" style="padding:0 14px 14px">Staff entries wait for your approval in <b>Entries from phone</b> unless you tick the last box. Switching someone off or giving a new password logs them out at once.</p>`;
  sec.querySelectorAll("[data-su]").forEach((b) => b.onclick = () => {
    const el = document.getElementById("su" + b.dataset.su); el.hidden = !el.hidden;
    b.setAttribute("aria-expanded", String(!el.hidden)); b.querySelector(".chev").classList.toggle("up", !el.hidden);
  });
  const send = async (body) => {
    const r = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error || "Couldn't save."); return false; }
    showStaff(); return true;
  };
  const read = (f) => {
    const perms = [...f.querySelectorAll("[name=perm]:checked")].map((x) => x.value);
    const all = f.querySelector("[name=allco]");
    const companies = !all || all.checked ? [] : [...f.querySelectorAll("[name=co]:checked")].map((x) => x.value);
    return { perms, companies };
  };
  sec.querySelectorAll("form.staff").forEach((f) => {
    f.querySelectorAll("[data-preset]").forEach((b) => b.onclick = () => {
      const set = PRESETS[b.dataset.preset]; f.querySelectorAll("[name=perm]").forEach((x) => x.checked = set.includes(x.value)); });
    f.onsubmit = async (e) => {
      e.preventDefault();
      const body = { ...read(f), password: f.password.value || undefined };
      if (f.dataset.new) Object.assign(body, { name: f.name.value, new: true }); else body.name = f.dataset.name;
      if (await send(body)) toast(f.dataset.new ? `${body.name} added. Tell them their name and password.` : "Saved.");
    };
    const tg = f.querySelector("[data-toggle]");
    if (tg) tg.onclick = () => send({ name: f.dataset.name, active: tg.textContent === "Switch on" });
    const rm = f.querySelector("[data-remove]");
    if (rm) rm.onclick = () => confirm(`Remove ${f.dataset.name}? Their entries stay.`) && send({ name: f.dataset.name, remove: true });
  });
}

/* ---------------------------------------------------------------- staff home */
async function vStaffHome() {
  const tiles = [["#/dues", "Dues", "Who owes what, with bills", can("dues")], ["#/collect", "Follow-up list", "Overdue and due this week", can("dues")],
    ["#/parties", "Ledgers", can("ledgers") ? "All ledgers" : "Customers and suppliers", canLedgers()], ["#/stock", "Stock", "Items in hand", can("stock")],
    ["#/sales", "Sales by day", "Daily sales", can("sales")], ["#/vouchers", "Vouchers", "Search any voucher", can("vouchers")],
    ["#/crm/tasks", "Follow-ups and enquiries", "Your follow-ups, enquiries, notes on parties", can("crm")], ["#/crm/wa", "WhatsApp inbox", "Customers' messages to the business number", can("wa_inbox")]].filter((t) => t[3]);
  view.innerHTML = `<h1 class="title">Hello, ${h(S.me.name)}</h1>${entryBar()}<div id="crmhome"></div>
    <section class="page">${tiles.map(([href, n, m]) => `<a class="row" href="${href}"><div class="main"><div class="name">${n}</div><div class="meta">${m}</div></div><span class="chev"></span></a>`).join("")
      || '<div class="empty">The owner hasn\'t given you access to anything yet.</div>'}</section>`;
  homeCRM();
}

/* ---------------------------------------------------------------- entries from the phone */
const EST = { approval: ["Waiting for owner's approval", ""], queued: ["Waiting for the Tally PC", ""], sending: ["Being added to Tally", ""],
  done: ["In Tally", "ok"], failed: ["Tally didn't accept it", "bad"], rejected: ["Rejected by owner", "bad"], cancelled: ["Cancelled", ""] };
/* ---------------------------------------------------------------- entries made without internet
   Kept on this phone (with an id of their own, so the server never takes one twice) and sent by themselves as
   soon as the server can be reached: when the phone comes back online, when the app opens, and every minute. */
function outbox() { try { return JSON.parse(localStorage.getItem("outbox") || "[]"); } catch (e) { return []; } }
function setOutbox(a) { try { localStorage.setItem("outbox", JSON.stringify(a)); } catch (e) {} outboxBar(); }
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const serverDown = (st) => st === 0 || st === 502 || st === 503 || st === 504 || (st >= 520 && st <= 530);
async function postEntry(cid, body) {
  let r;
  try { r = await fetch(`/api/c/${cid}/entry`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch (e) { return { down: true }; }
  const j = await r.json().catch(() => ({}));
  if (serverDown(r.status) || j.error === "offline") return { down: true };
  return { ok: r.ok, status: r.status, j };
}
async function sendEntry(body, msgEl) {
  body.client_id = body.client_id || newId();
  const res = navigator.onLine === false ? { down: true } : await postEntry(S.cid, body);
  if (res.down) {
    const c = S.companies.find((x) => x.id === S.cid);
    const amt = +body.amount || 0;
    setOutbox([...outbox(), { id: body.client_id, cid: S.cid, company: c ? c.name : "", body, at: Date.now(), error: "",
      label: (ENTRY[body.kind] || [body.kind])[0], party: body.party || body.name || body.account || "", amount: amt }]);
    toast("No internet. Kept on this phone; it's sent by itself when you're back online.");
    location.hash = "#/entries";
    return;
  }
  if (res.status === 401) { if (msgEl) msgEl.textContent = "Log in again, then save."; return; }
  if (!res.ok) { if (msgEl) msgEl.textContent = res.j.error || "Couldn't save."; return; }
  toast(res.j.entry.status === "approval" ? "Saved. It goes to the owner for approval." : "Saved. It goes into Tally at the next sync.");
  location.hash = "#/entries";
}
let flushing = false;
async function flushOutbox(show) {
  const box = outbox();
  if (flushing || !box.length || navigator.onLine === false) return;
  flushing = true;
  let sent = 0, bad = 0;
  try {
    for (const it of box) {
      if (it.error && !show) continue;              // one the server refused waits for you to look at it
      const res = await postEntry(it.cid, it.body);
      if (res.down || res.status === 401) break;
      const now = outbox();
      if (res.ok) { setOutbox(now.filter((x) => x.id !== it.id)); sent++; }
      else { setOutbox(now.map((x) => x.id === it.id ? { ...x, error: res.j.error || `Refused (${res.status})` } : x)); bad++; }
    }
  } finally { flushing = false; }
  if (sent) toast(`${sent} entr${sent === 1 ? "y" : "ies"} made without internet sent to the server.`);
  if ((sent || bad) && (location.hash.split("/")[1] || "") === "entries") route();
}
function outboxBar() {
  const el = $("#outboxbar"); if (!el) return;
  const n = outbox().length;
  el.hidden = !n;
  el.innerHTML = n ? `<a href="#/entries">⏳ ${n} entr${n === 1 ? "y" : "ies"} waiting on this phone to be sent</a>` : "";
}
function outboxSection() {
  const box = outbox();
  if (!box.length) return "";
  return `<div class="setgroup">Waiting on this phone (${box.length})</div><section class="page obox">${box.map((it) => `<div class="entry"><div class="row" style="cursor:default"><div class="main">
      <div class="name">${h(it.label)}${it.party ? `: ${h(it.party)}` : ""}</div>
      <div class="meta">Made ${asOf(it.at / 1000)}${it.company && S.companies.length > 1 ? ` · ${h(it.company)}` : ""}</div>
      <div class="meta">${it.error ? `<span class="od">The server refused it: ${h(it.error)}</span> Delete it and make it again.` : "Not sent yet: no internet, or the server can't be reached. It goes by itself."}</div></div>
      <div class="end">${it.amount ? money(it.amount) : ""}</div></div>
      <div class="actions" style="padding:0 0 10px">${it.error ? "" : `<button class="btn" data-obsend="${it.id}">Send now</button>`}<button class="btn" data-obdel="${it.id}">Delete</button></div></div>`).join("")}</section>`;
}
function wireOutbox() {
  view.querySelectorAll("[data-obsend]").forEach((b) => b.onclick = async () => {
    b.disabled = true; b.textContent = "Sending";
    await flushOutbox(true);
    if (outbox().some((x) => x.id === b.dataset.obsend && !x.error)) { toast("Still can't reach the server. It'll try again by itself."); route(); }
  });
  view.querySelectorAll("[data-obdel]").forEach((b) => b.onclick = () => {
    if (!confirm("Delete this entry from the phone? It hasn't reached Tally.")) return;
    setOutbox(outbox().filter((x) => x.id !== b.dataset.obdel)); route();
  });
}

async function vEntries() {
  setTitle(true);
  let d;
  try { d = await api(cpath("entries")); }
  catch (e) { if (e.message !== "offline") throw e; d = { entries: [], offline: true }; }
  const me = S.me.owner ? "Owner" : S.me.name;
  view.innerHTML = `<h1 class="title">Entries from phone</h1>${entryBar()}${outboxSection()}
    ${d.offline ? '<p class="note" style="border:0">No internet: entries already on the server show once you\'re back online.</p>' : ""}
    <section class="page">${d.entries.map((e) => {
      const x = e.data, [st, cls] = EST[e.status] || [e.status, ""];
      const detail = INVK.includes(e.kind) ? `${x.number ? `No. ${h(x.number)}. ` : ""}${x.against ? `Against ${h(x.against)}. ` : ""}` + x.lines.map((i) => `${h(i.item)}: ${nfq.format(i.qty)} ${h(i.unit)} at ₹${nf2.format(i.rate)} + ${i.gst}% GST${i.godown && i.godown !== "Main Location" ? `, ${h(i.godown)}` : ""}`).join("<br>") +
          (x.charges || []).map((c) => `<br>${h(c.ledger)}: ₹${nf2.format(c.amount)}${c.gst ? ` + ${c.gst}% GST` : ""}`).join("") + `<br>Total ₹${nf2.format(x.amount)}${x.igst ? " (IGST)" : ""}`
        : e.kind === "sjournal" ? [["Out", x.out], ["In", x["in"]]].filter(([, r]) => r.length).map(([l, r]) => `${l}: ` + r.map((i) => `${h(i.item)} ${nfq.format(i.qty)} ${h(i.unit)}${i.godown !== "Main Location" ? ` (${h(i.godown)})` : ""}`).join(", ")).join("<br>")
        : e.kind === "party" ? [h(x.group), x.state ? h(x.state) : "", x.gstin ? `GSTIN ${h(x.gstin)}` : "", x.mobile ? h(x.mobile) : "", x.credit_days ? `${x.credit_days} days credit` : ""].filter(Boolean).join(", ")
        : e.kind === "order" || e.kind === "porder" ? x.items.map((i) => `${h(i.item)}: ${nfq.format(i.qty)} ${h(i.unit)} at ₹${nf2.format(i.rate)}`).join("<br>")
        : e.kind === "journal" ? (x.number ? `No. ${h(x.number)}<br>` : "") + x.lines.map((l) => `${l.side === "dr" ? "Dr" : "Cr"} ${h(l.ledger)} ₹${nf2.format(l.amount)}`).join("<br>")
        : e.kind === "contra" ? `${x.number ? `No. ${h(x.number)}. ` : ""}From ${h(x.account)} to ${h(x.to)}`
        : e.kind === "stockitem" ? [`Group ${h(x.group)}, unit ${h(x.unit)}`, x.hsn ? `HSN ${h(x.hsn)}` : "", x.gst !== null && x.gst !== undefined ? `GST ${x.gst}%` : "", x.alias ? `alias ${h(x.alias)}` : "", x.barcode ? `barcode ${h(x.barcode)}` : ""].filter(Boolean).join(", ")
        : `${x.number ? `No. ${h(x.number)}. ` : ""}${e.kind === "receipt" ? "Into" : "From"} ${h(x.account)}${x.bills.length ? `, against ${x.bills.map((b) => h(b.ref)).join(", ")}` : ""}`;
      const btn = [];
      if (S.me.owner && e.status === "approval") btn.push(`<button class="btn primary" data-act="approve" data-id="${e.id}">Approve</button><button class="btn" data-act="reject" data-id="${e.id}">Reject</button>`);
      if (e.status === "failed" && (S.me.owner || e.by === me)) btn.push(`<button class="btn" data-act="retry" data-id="${e.id}">Try again</button>`);
      if (["approval", "queued", "failed"].includes(e.status) && (S.me.owner || e.by === me)) btn.push(`<button class="btn" data-act="cancel" data-id="${e.id}">Cancel</button>`);
      return `<div class="entry"><div class="row" style="cursor:default"><div class="main"><div class="name">${e.kind === "stockitem" ? "New stock item" : e.kind === "party" ? "New party" : h(x.vtype)}: ${h(e.kind === "sjournal" ? (x.narration || "stock moved") : x.party)}</div>
          <div class="meta">${fdate(x.date)}, by ${h(e.by)}${e.approved_by && e.approved_by !== e.by ? `, approved by ${h(e.approved_by)}` : ""}</div>
          <div class="meta">${detail}${x.narration ? `<br><i>${h(x.narration)}</i>` : ""}</div>
          ${x.photo ? `<a href="/api/photo/${x.photo}" target="_blank" rel="noopener"><img class="ethumb" src="/api/photo/${x.photo}" alt="Bill photo" loading="lazy"></a>` : ""}
          <div class="meta"><span class="est ${cls}">${st}</span>${e.status === "done" && e.done ? ` ${ago(e.done)}` : ""}${e.voucher_id ? ` · <a href="#/voucher/${e.voucher_id}">Open the voucher</a>` : e.status === "done" && !["stockitem", "party"].includes(e.kind) ? (Date.now() / 1000 - (e.done || 0) < 3600 ? " · shows in My vouchers after the next sync" : " · its voucher isn't in the synced data (changed or deleted in Tally?)") : ""}</div>
          ${e.error ? `<div class="meta od">${h(e.error)}</div>` : ""}</div>
        <div class="end">${e.kind === "stockitem" || e.kind === "party" ? "" : money(x.amount)}</div></div>${btn.length ? `<div class="actions" style="padding:0 14px 12px">${btn.join("")}</div>` : ""}</div>`;
    }).join("") || '<div class="empty">No entries made in the app yet.</div>'}</section>
    <p class="note" style="border:0">Once in Tally, each one is listed under <a href="#/vouchers" onclick="S.vsrc='app'">Vouchers → My vouchers</a>, marked <span class="badge appb" style="margin:0">App</span> wherever vouchers are listed. Entries go into Tally the next time the Tally PC syncs (every 10 minutes while Tally is open), then show up in the app like any other voucher. Each has "entered on phone by …" in its narration.</p>`;
  wireOutbox();
  view.querySelectorAll("[data-act]").forEach((b) => b.onclick = async () => {
    if (b.dataset.act === "reject" && !confirm("Reject this entry? It won't go into Tally.")) return;
    b.disabled = true;
    const r = await fetch(cpath(`entry/${b.dataset.id}/${b.dataset.act}`), { method: "POST" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) toast(j.error || "Couldn't do that.");
    await loadCompanies().catch(() => {}); vEntries().catch(fail);
  });
}

/* a bill photo: made smaller on the phone (longest side 1600 px, JPEG), then sent; returns its id */
async function uploadPhoto(file) {
  let blob = file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.78)) || file;
  } catch (e) { /* send it as it is */ }
  const r = await fetch(cpath("entry_photo"), { method: "POST", body: blob });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Couldn't send the photo.");
  return j.photo;
}

async function vNewItem() {
  const f = await api(cpath("entry_form", { kind: "stockitem" }));
  const opt = (arr, sel) => arr.map((x) => `<option ${x === sel ? "selected" : ""}>${h(x)}</option>`).join("");
  view.innerHTML = `<h1 class="title">New stock item</h1>
    <section class="page"><form class="form" id="nif" style="padding-top:14px" autocomplete="off">
      <label>Name<input name="name" required maxlength="100" placeholder="As it should appear in Tally, e.g. Kaju 1 kg"></label>
      <label>Stock group<select name="group">${opt(f.groups, "Primary")}</select></label>
      <label>Unit<select name="unit">${opt(f.units, f.units[0])}</select>${f.units.length ? "" : '<span class="hint">No units yet: make the units in Tally first.</span>'}</label>
      <div class="two"><label>HSN code (optional)<input name="hsn" inputmode="numeric" pattern="\\d{4,8}" placeholder="e.g. 0801"></label>
        <label>GST rate<select name="gst"><option value="">Not set</option>${f.slabs.map((g) => `<option value="${g}">${g}%</option>`).join("")}</select></label></div>
      <label>Alias (optional)<input name="alias" maxlength="100" placeholder="Another name to find it by in Tally"></label>
      <label>Barcode (optional)<span style="display:flex;gap:8px"><input name="barcode" style="flex:1" autocapitalize="off" placeholder="Scan or type"><button class="btn" type="button" id="nibc">▥ Scan</button></span></label>
      <button class="btn primary" type="submit">Save</button><div class="msg" id="nimsg" role="status"></div>
      <p class="hint">${S.me.owner || can("e_direct") ? "It goes into Tally the next time the Tally PC syncs, then shows under Stock." : "The owner approves it first, then it goes into Tally at the next sync."} Bahi only ever creates the item; an item Tally already has is never changed.</p>
    </form></section>`;
  const form = $("#nif");
  $("#nibc").onclick = async () => { const c = await scanCode("Scan the item's barcode"); if (c) form.barcode.value = c; };
  if (S.newBarcode) { form.barcode.value = S.newBarcode; S.newBarcode = ""; }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = { kind: "stockitem", name: form.name.value, group: form.group.value, unit: form.unit.value, hsn: form.hsn.value, gst: form.gst.value, alias: form.alias.value, barcode: form.barcode.value };
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true; $("#nimsg").textContent = "Saving";
    await sendEntry(body, $("#nimsg"));
    btn.disabled = false;
  };
}

async function vNewParty() {
  setTitle(true);
  const f = await api(cpath("entry_form", { kind: "party" }));
  const pre = S.partyPrefill || {}; S.partyPrefill = null;
  const opt = (arr, sel) => arr.map((x) => `<option ${x === sel ? "selected" : ""}>${h(x)}</option>`).join("");
  view.innerHTML = `<h1 class="title">New party</h1>
    <section class="page"><form class="form" id="npf" style="padding-top:14px" autocomplete="off">
      <label>Name<input name="name" required maxlength="100" placeholder="As it should appear in Tally" value="${h(pre.name || "")}"></label>
      <label>Customer or supplier<select name="group">${f.groups.map((g) => `<option value="${h(g)}">${g === "Sundry Debtors" ? "Customer (Sundry Debtors)" : g === "Sundry Creditors" ? "Supplier (Sundry Creditors)" : h(g)}</option>`).join("")}</select></label>
      <label>GSTIN (optional)<input name="gstin" maxlength="15" autocapitalize="characters" placeholder="e.g. 08ABCDE1234F1Z5"><span class="hint" id="npgst"></span></label>
      <label>State<select name="state"><option value="">Not set</option>${opt(f.states, "")}</select></label>
      <div class="two"><label>Mobile (optional)<input name="mobile" type="tel" inputmode="tel" maxlength="14" value="${h(pre.mobile || "")}"></label>
        <label>Credit days (optional)<input name="credit_days" type="number" min="0" max="999" inputmode="numeric" placeholder="e.g. 30"></label></div>
      <label>Email (optional)<input name="email" type="email" maxlength="100"></label>
      <label>Address (optional)<textarea name="address" rows="3" maxlength="400" placeholder="One line per line of the address">${h(pre.address || "")}</textarea></label>
      <label>PIN code (optional)<input name="pincode" inputmode="numeric" maxlength="6" pattern="\\d{6}"></label>
      <button class="btn primary" type="submit">Save</button><div class="msg" id="npmsg" role="status"></div>
      <p class="hint">${S.me.owner || can("e_direct") ? "It goes into Tally the next time the Tally PC syncs, then shows under Ledgers." : "The owner approves it first, then it goes into Tally at the next sync."} Bahi only ever creates the party; a ledger Tally already has is never changed. Opening balances are entered in Tally.</p>
    </form></section>`;
  const form = $("#npf");
  form.gstin.oninput = () => {
    const g = form.gstin.value.trim().toUpperCase(), st = f.codes[g.slice(0, 2)];
    if (g.length >= 2 && st) { form.state.value = st; $("#npgst").textContent = `State from the GSTIN: ${st}`; } else $("#npgst").textContent = "";
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = { kind: "party" };
    ["name", "group", "gstin", "state", "mobile", "credit_days", "email", "address", "pincode"].forEach((k) => body[k] = form[k].value);
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true; $("#npmsg").textContent = "Saving";
    // the enquiry it came from remembers the party's name, so its notes stay findable
    if (pre.lead) await api(cpath("crm_lead", { id: pre.lead })).then((l) => crmPost({ act: "lead", ...l, notes: undefined, tasks: undefined, chat: undefined, staff: undefined, stage: "won", party: body.name })).catch(() => {});
    await sendEntry(body, $("#npmsg"));
    btn.disabled = false;
  };
}

async function vNewEntry(kind) {
  setTitle(true);
  if (!ENTRY[kind] || !can(ENTRY[kind][1])) { view.innerHTML = '<div class="empty">You can\'t make this kind of entry.</div>'; return; }
  if (kind === "stockitem") return vNewItem();
  if (kind === "party") return vNewParty();
  const f = await api(cpath("entry_form", { kind }));
  const order = kind === "order" || kind === "porder", po = kind === "porder", rec = kind === "receipt", jv = kind === "journal", contra = kind === "contra";
  const inv = INVK.includes(kind), sale = SALESIDE.includes(kind), sj = kind === "sjournal";
  const ret = kind === "credit" || kind === "debit", note = kind === "dnote" || kind === "rnote";
  const numbered = ["receipt", "payment", "contra", "journal"].includes(kind) && !!f.next_number;
  const numLabel = { receipt: "Receipt", payment: "Payment", contra: "Contra", journal: "Journal" }[kind];
  const what = { sales: "Invoice", purchase: "Invoice", credit: "Credit note", debit: "Debit note", dnote: "Delivery note", rnote: "Receipt note" }[kind] || "";
  const list = (id, arr) => `<datalist id="${id}">${arr.map((x) => `<option value="${h(x)}">`).join("")}</datalist>`;
  const sel = (name, arr) => `<select name="${name}">${arr.map((x) => `<option>${h(x)}</option>`).join("")}</select>`;
  view.innerHTML = `<h1 class="title">New ${ENTRY[kind][0].toLowerCase()}</h1>
    <section class="page"><form class="form" id="ef" style="padding-top:14px" autocomplete="off">
      <label>Voucher type${sel("vtype", f.vtypes)}${f.vtypes.length > 1 ? `<span class="hint">${f.vtypes.length} ${h(ENTRY[kind][0].toLowerCase())} types in Tally</span>` : ""}</label>
      <label>Date<input type="date" name="date" value="${f.today}" required></label>
      ${numbered ? `<label>${numLabel} no.<input name="number" maxlength="40" value="${h(f.next_number[f.vtypes[0]] || "")}" placeholder="Leave empty and Tally numbers it"><span class="hint">The next number after the last one in Tally. Change it if you need to.</span></label>` : ""}
      ${inv ? `<label>${sale ? "Customer" : "Supplier"}<input name="party" list="plist" required placeholder="Start typing a name">${list("plist", f.parties)}</label>
        ${kind === "sales" || kind === "dnote" ? '<div id="cwarn"></div>' : ""}
        ${sale ? `<label>${what} no.<input name="number" value="${h(f.next_number[f.vtypes[0]] || "")}" placeholder="Leave empty and Tally numbers it"></label>`
          : kind === "purchase" ? `<div class="two"><label>Supplier's invoice no.<input name="number" required></label><label>Invoice date<input type="date" name="ref_date" value="${f.today}" required></label></div>`
          : `<div class="two"><label>Supplier's ${kind === "rnote" ? "challan" : "note"} no. (optional)<input name="number"></label><label>Its date (optional)<input type="date" name="ref_date"></label></div>`}
        ${ret ? `<label>Against bill (optional)<select name="against"><option value="">Not against a bill</option></select><span class="hint">${kind === "credit" ? "Goods returned by the customer come back into stock, and what they owe goes down." : "Goods returned to the supplier go out of stock, and what you owe them goes down."}</span></label>` : ""}
        ${note ? `<p class="hint">${kind === "dnote" ? "Goods sent to the customer before the bill: they go out of stock now, and the invoice is made against this note in Tally." : "Goods received before the supplier's bill: they come into stock now, and the purchase is made against this note in Tally."}</p>` : ""}
        <label><span><input type="checkbox" name="igst"> ${sale ? "Customer" : "Supplier"} is in another state (IGST)</span></label>
        <p class="hint" id="pstate"></p>
        <div id="items"></div><div class="actions" style="padding:0"><button class="btn" type="button" id="additem">+ Add item</button><button class="btn" type="button" id="scanitem">▥ Scan items</button></div>${list("ilist", f.items.map((i) => i.name))}
        <div class="block-title" style="padding:14px 0 0">Other charges</div>
        <div id="charges"></div><button class="btn" type="button" id="addcharge">+ Add charge (labour, loading, packing, cartage…)</button>${list("clist", f.charge_ledgers)}
        ${f.item_ledgers.length > 1 ? `<label>${sale ? "Sales" : "Purchase"} ledger<select name="ledger"><option value="">Automatic (by GST rate)</option>${f.item_ledgers.map((x) => `<option>${h(x)}</option>`).join("")}</select></label>` : ""}
        ${f.round_off ? `<label><span><input type="checkbox" name="round" checked> Round off the total (${h(f.round_off)})</span></label>` : ""}
        <div class="info" id="itot" style="padding:4px 0 8px"></div>`
      : jv ? `<div id="jlines"></div>${list("llist", f.ledgers)}<button class="btn" type="button" id="addline">+ Add line</button>
        <div class="total">Dr <b id="jdr">₹0</b> &nbsp; Cr <b id="jcr">₹0</b> <span id="jdiff" class="od"></span></div>`
      : sj ? `<p class="hint" style="margin:0">Move stock between godowns, or turn some items into others. Items going out are taken off stock; items coming in are added.</p>
        ${list("ilist", f.items.map((i) => i.name))}
        <div class="sjside"><div class="block-title" style="padding:0">Going out (source)</div><div id="sjout"></div><button class="btn" type="button" data-sjadd="out">+ Add item</button></div>
        <div class="sjside"><div class="block-title" style="padding:0">Coming in (destination)</div><div id="sjin"></div><button class="btn" type="button" data-sjadd="in">+ Add item</button></div>
        <div class="total" id="sjtot"></div>`
      : contra ? `<label>From${sel("account", f.accounts)}</label><label>To${sel("to", f.accounts.slice(1).concat(f.accounts.slice(0, 1)))}</label>
        <label>Amount (₹)<input type="number" name="amount" min="0.01" step="0.01" inputmode="decimal" required></label>`
      : `<label>${po ? "Supplier" : order ? "Customer" : rec ? "Received from" : "Paid to"}<input name="party" list="plist" required placeholder="Start typing a name">${list("plist", f.parties)}</label>${order && !po ? '<div id="cwarn"></div>' : ""}`}
      ${jv || contra || inv || sj ? "" : order ? `
        <div id="items"></div><div class="actions" style="padding:0"><button class="btn" type="button" id="additem">+ Add item</button><button class="btn" type="button" id="scanitem">▥ Scan items</button></div>${list("ilist", f.items.map((i) => i.name))}
        <div class="total">Total before tax <b id="otot">₹0</b></div>
        <label>${po ? "Expected by" : "Deliver by"} (optional)<input type="date" name="due"></label>
        ${f.sales_ledgers.length > 1 ? `<label>${po ? "Purchase" : "Sales"} ledger${sel("sales_ledger", f.sales_ledgers)}</label>` : ""}
        <p class="hint">GST is added when the order is turned into ${po ? "a purchase" : "an invoice"} in Tally.</p>`
      : `<label>${rec ? "Into" : "From"}${sel("account", f.accounts)}</label>
        <div id="bills"></div>
        <label>Amount (₹)<input type="number" name="amount" min="0.01" step="0.01" inputmode="decimal" required></label>`}
      <label>Narration (optional)<input name="narration" maxlength="500" placeholder="${po ? "e.g. Send by Friday" : order ? "e.g. Deliver to shop" : ret ? "e.g. Damaged in transit" : sj ? "e.g. Moved to back store" : inv ? "e.g. Sent with Ramesh, vehicle RJ23 GA 1234" : jv ? "e.g. Rent for October" : "e.g. Cheque no. 12345"}"></label>
      ${order || sj ? "" : `<label>Bill photo (optional)<input type="file" name="photo" accept="image/*" capture="environment"><span class="hint">Take a photo of the bill or receipt. It stays in Bahi for the owner to see when approving; it isn't sent to Tally.</span></label><img id="ephoto" class="ephoto" hidden alt="">`}
      <button class="btn primary" type="submit">Save</button><div class="msg" id="emsg" role="status"></div>
      <p class="hint">${S.me.owner || can("e_direct") ? "It goes into Tally the next time the Tally PC syncs." : "The owner approves it first, then it goes into Tally at the next sync."}</p>
    </form></section>`;
  const form = $("#ef");
  // selling to someone over their credit limit, or with old bills unpaid: say so before the entry is made
  if ($("#cwarn")) form.party.addEventListener("change", async () => {
    const box = $("#cwarn"); box.innerHTML = "";
    if (!f.parties.includes(form.party.value)) return;
    const r = await api(cpath("partycheck", { name: form.party.value })).catch(() => null);
    if (!r || !r.warn || !r.warn.length) return;
    const over = r.limit && r.balance > r.limit;
    const lines = [];
    if (over) lines.push(`over the credit limit: owes ${rupees(r.balance)} against a limit of ${rupees(r.limit)}`);
    if (r.late.length) lines.push(`has ${rupees(r.late_total)} in bills overdue more than ${r.days} days (oldest ${r.late[0].overdue} days)`);
    box.innerHTML = `<div class="warnbox" role="alert"><b>⚠ ${h(form.party.value)} ${over ? "is " : ""}${lines.join(", and ")}.</b>
      ${r.late.length ? `<div class="meta">${r.late.slice(0, 3).map((b) => `${h(b.ref)}: ${rupees(b.amount)}, ${b.overdue} days`).join(" · ")}${r.late.length > 3 ? " …" : ""}</div>` : ""}
      <div class="meta">You can still save it. <a href="#/ledger/${enc(form.party.value)}">Open ledger</a></div></div>`;
  });
  // scanning items: each scan adds the item (or one more of it); keeps scanning until the scanner is closed
  const scanItems = async (addRow) => {
    const map = await barcodeMap();
    const names = f.items.map((i) => i.name);
    let n = 0;
    for (;;) {
      const code = await scanCode("Scan an item");
      if (!code) break;
      let item = map[code];
      if (!item) {
        item = await assignBarcode(code, names);
        if (!item) { if (await scanNext(`Barcode <b>${h(code)}</b> isn't on any item, so nothing was added.`, false)) continue; break; }
      }
      const rows = [...$("#items").querySelectorAll(".irow")];
      let row = rows.find((r) => r.querySelector("[name=item]").value === item);
      if (row) {
        const q = row.querySelector("[name=qty]");
        q.value = String((+q.value || 0) + 1);
        q.dispatchEvent(new Event("input", { bubbles: true }));
      } else {
        row = rows.find((r) => !r.querySelector("[name=item]").value);
        if (!row) { addRow(); row = [...$("#items").querySelectorAll(".irow")].pop(); }
        const it = row.querySelector("[name=item]");
        it.value = item;
        it.dispatchEvent(new Event("change", { bubbles: true }));
        const q = row.querySelector("[name=qty]");
        q.value = "1";
        q.dispatchEvent(new Event("input", { bubbles: true }));
      }
      n++;
      const qn = row.querySelector("[name=qty]").value;
      if (!(await scanNext(`<b>${h(item)}</b> added. Quantity now <b>${h(qn)}</b>.`))) break;
    }
  };
  if (inv) {
    const items = Object.fromEntries(f.items.map((i) => [i.name, i]));
    const r2 = (x) => Math.round(x * 100) / 100;
    const tot = () => {
      const igst = form.igst.checked;
      let taxable = 0, tax = 0;
      $("#items").querySelectorAll(".irow").forEach((r) => {
        const a = r2(+r.querySelector("[name=amount]").value || 0);
        const g = +r.querySelector("[name=gst]").value || 0;
        taxable += a; tax += a * g / 100;          // rounded once per tax ledger, as the server and Tally do
        r.querySelector("[data-amt]").textContent = a ? `GST ${g}%: ₹${nf2.format(r2(a * g / 100))}` : "";
      });
      let other = 0;
      $("#charges").querySelectorAll(".crow").forEach((r) => {
        const a = r2(+r.querySelector("[name=camt]").value || 0), g = +r.querySelector("[name=cgst]").value || 0;
        other += a; tax += a * g / 100;
      });
      const itemsTotal = taxable;
      tax = igst ? r2(tax) : 2 * r2(tax / 2);
      let total = r2(itemsTotal + other + tax), ro = 0;
      if (form.round && form.round.checked) { ro = r2(Math.round(total) - total); total = r2(total + ro); }
      const ln = (l, v) => `<div style="display:flex;justify-content:space-between"><span>${l}</span><span>${v}</span></div>`;
      $("#itot").innerHTML = ln("Items", rupees(itemsTotal)) + (other ? ln("Other charges", (other < 0 ? "−" : "") + rupees(Math.abs(other))) : "") + (igst ? ln("IGST", rupees(tax)) : ln("CGST", rupees(tax / 2)) + ln("SGST", rupees(tax / 2)))
        + (ro ? ln("Round off", `${ro > 0 ? "+" : "−"}${nf2.format(Math.abs(ro))}`) : "") + ln(`<b>${what} total</b>`, `<b>${rupees(total)}</b>`);
      if (f.gst_rules) {          // will this bill need an e-way bill / e-invoice? (exempt goods left out, as the rules say)
        let goods = 0, taxed = 0;
        $("#items").querySelectorAll(".irow").forEach((r) => {
          const a = r2(+r.querySelector("[name=amount]").value || 0), g = +r.querySelector("[name=gst]").value || 0;
          if (g > 0) { goods += a * (1 + g / 100); taxed += a; }
        });
        const R = f.gst_rules, lim = igst ? R.inter : R.intra, any = $("#items").querySelector("[name=item]").value;
        const ewb = taxed > 0.5 && goods > lim, irn = kind === "sales" && R.einvoice && taxed > 0.5 && !!(f.party_info[form.party.value] || {}).gstin;
        $("#itot").innerHTML += any ? `<div class="gnote ${ewb || irn ? "need" : ""}">${taxed < 0.5 && total > 0
          ? "Only exempt or nil-rated goods: no e-way bill or e-invoice needed."
          : `${ewb ? `<b>e-Way bill needed</b>: goods ${rupees(goods)} with tax, over ${rupees(lim)}.` : `No e-way bill needed (goods ${rupees(goods)}${goods < total - 1 ? ", exempt goods left out" : ""}; limit ${rupees(lim)}).`}${irn ? " <b>e-Invoice needed</b> (registered buyer)." : ""}`}${ewb || irn ? " Make them in Tally after the bill gets there." : ""}</div>` : "";
      }
    };
    const add = () => {
      const row = document.createElement("div"); row.className = "irow";
      row.innerHTML = `<label>Item<input name="item" list="ilist" placeholder="Start typing an item"></label>
        <div class="two"><label>Qty<input name="qty" type="number" min="0" step="any" inputmode="decimal"></label><label>Rate (before GST)<input name="rate" type="number" min="0" step="any" inputmode="decimal"></label></div>
        <label>Amount (taxable value)<input name="amount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Qty × rate, or type the amount and the rate is worked out"></label>
        <div class="two"><label>GST %<select name="gst">${f.slabs.map((g) => `<option value="${g}">${g}%</option>`).join("")}</select></label>
          ${f.godowns.length > 1 ? `<label>Godown<select name="godown">${f.godowns.map((g) => `<option>${h(g)}</option>`).join("")}</select></label>` : `<input type="hidden" name="godown" value="${h(f.godowns[0])}">`}</div>
        <p class="hint" data-info></p><p class="hint" data-amt></p>`;
      $("#items").appendChild(row);
      const q = row.querySelector("[name=qty]"), rt = row.querySelector("[name=rate]"), am = row.querySelector("[name=amount]");
      // quantity or rate typed: amount = qty x rate. Amount typed: rate = amount / qty (as Tally does)
      const fromRate = () => { const x = (+q.value || 0) * (+rt.value || 0); am.value = q.value && rt.value ? r2(x).toFixed(2) : ""; };
      const fromAmount = () => {
        const a = +am.value || 0, n = +q.value || 0;
        if (!a || !n) return;
        let r = a / n;
        for (const dp of [2, 3, 4, 5, 6]) { const t = +r.toFixed(dp); if (r2(n * t) === r2(a)) { r = t; break; } }
        rt.value = String(+(+r).toFixed(6));
      };
      q.addEventListener("input", () => { if (rt.value) fromRate(); else fromAmount(); });
      rt.addEventListener("input", fromRate);
      am.addEventListener("input", fromAmount);
      row.querySelector("[name=item]").onchange = (e) => {
        const it = items[e.target.value]; const r = row.querySelector("[name=rate]");
        row.querySelector("[data-info]").textContent = it ? `${nfq.format(it.in_hand || 0)} ${it.unit} in hand${it.hsn ? `, HSN ${it.hsn}` : ""}${it.gst === null || it.gst === undefined ? ". GST rate not known: pick it" : it.gst_from_tally ? "" : ". GST rate from earlier invoices"}` : "Pick an item from the list";
        if (it && !r.value && !am.value) { r.value = it.rate || ""; fromRate(); }
        if (it && it.gst !== null && it.gst !== undefined) row.querySelector("[name=gst]").value = String(it.gst);
        const gd = row.querySelector("select[name=godown]"); if (it && gd) gd.value = it.godown;
        tot();
      };
      row.oninput = tot; row.onchange = tot;
    };
    form.party.onchange = () => {
      const p = f.party_info[form.party.value] || {};
      const other = !!(p.state && f.company_state && p.state.toLowerCase() !== f.company_state.toLowerCase());
      form.igst.checked = other;
      $("#pstate").textContent = p.state ? `${p.state}${p.gstin ? `, GSTIN ${p.gstin}` : ""}` : (f.parties.includes(form.party.value) ? "State not set in Tally: tick IGST yourself if they're in another state" : "");
      tot();
      if (ret) {
        form.against.innerHTML = '<option value="">Not against a bill</option>';
        if (f.parties.includes(form.party.value)) api(cpath("party_bills", { name: form.party.value })).then((b) => {
          form.against.innerHTML += b.bills.map((x) => `<option value="${h(x.ref)}">${h(x.ref)}${x.date ? `, ${fdate(x.date)}` : ""}: ₹${nf2.format(x.amount)} pending</option>`).join("");
        }).catch(() => {});
      }
    };
    form.igst.onchange = tot;
    if (form.round) form.round.onchange = tot;
    if (form.vtype) form.vtype.onchange = () => { if (sale && f.next_number[form.vtype.value] !== undefined) form.number.value = f.next_number[form.vtype.value] || ""; };
    const addCharge = () => {
      const top = Math.max(0, ...[...$("#items").querySelectorAll("[name=gst]")].map((x) => +x.value || 0));
      const row = document.createElement("div"); row.className = "irow crow";
      row.innerHTML = `<label>Charge (ledger in Tally)<input name="cled" list="clist" placeholder="e.g. Cartage, Loading, Packing"></label>
        <div class="two"><label>Amount<input name="camt" type="number" step="0.01" inputmode="decimal" placeholder="minus for a discount"></label>
          <label>GST %<select name="cgst">${f.slabs.map((g) => `<option value="${g}" ${g === top ? "selected" : ""}>${g}%</option>`).join("")}</select></label></div>
        <button class="linkbtn" type="button" data-rm>Remove</button>`;
      row.querySelector("[data-rm]").onclick = () => { row.remove(); tot(); };
      row.oninput = tot; row.onchange = tot;
      $("#charges").appendChild(row);
    };
    $("#addcharge").onclick = addCharge;
    $("#additem").onclick = add; add(); tot();
    $("#scanitem").onclick = () => scanItems(add).catch(fail);
  } else if (jv) {
    const tot = () => {
      let dr = 0, cr = 0;
      $("#jlines").querySelectorAll(".irow").forEach((r) => { const a = +r.querySelector("[name=amt]").value || 0; if (r.querySelector("[name=side]").value === "dr") dr += a; else cr += a; });
      $("#jdr").textContent = rupees(dr); $("#jcr").textContent = rupees(cr);
      $("#jdiff").textContent = Math.abs(dr - cr) > 0.005 ? `difference ${rupees(Math.abs(dr - cr))}` : "";
    };
    const add = (side) => {
      const row = document.createElement("div"); row.className = "irow";
      row.innerHTML = `<label>Ledger<input name="led" list="llist" placeholder="Start typing a ledger"></label>
        <div class="two"><label>Dr / Cr<select name="side"><option value="dr" ${side === "dr" ? "selected" : ""}>Dr</option><option value="cr" ${side === "cr" ? "selected" : ""}>Cr</option></select></label>
        <label>Amount<input name="amt" type="number" min="0" step="0.01" inputmode="decimal"></label></div>`;
      $("#jlines").appendChild(row);
      row.oninput = tot; row.onchange = tot;
    };
    $("#addline").onclick = () => add("cr");
    add("dr"); add("cr");
  } else if (contra) {
    // nothing extra
  } else if (sj) {
    const items = Object.fromEntries(f.items.map((i) => [i.name, i]));
    const tot = () => {
      const sum = (id) => [...$(id).querySelectorAll(".irow")].reduce((a, r) => a + (+r.querySelector("[name=qty]").value || 0) * (+r.querySelector("[name=rate]").value || 0), 0);
      $("#sjtot").innerHTML = `Out <b>${rupees(sum("#sjout"))}</b> &nbsp; In <b>${rupees(sum("#sjin"))}</b>`;
    };
    const add = (side) => {
      const row = document.createElement("div"); row.className = "irow";
      row.innerHTML = `<label>Item<input name="item" list="ilist" placeholder="Start typing an item"></label>
        <div class="two"><label>Qty<input name="qty" type="number" min="0" step="any" inputmode="decimal"></label><label>Rate<input name="rate" type="number" min="0" step="0.01" inputmode="decimal"></label></div>
        ${f.godowns.length > 1 ? `<label>Godown<select name="godown">${f.godowns.map((g) => `<option>${h(g)}</option>`).join("")}</select></label>` : `<input type="hidden" name="godown" value="${h(f.godowns[0])}">`}
        <p class="hint" data-info></p>`;
      $(side === "out" ? "#sjout" : "#sjin").appendChild(row);
      row.querySelector("[name=item]").onchange = (e) => {
        const it = items[e.target.value];
        row.querySelector("[data-info]").textContent = it ? `${nfq.format(it.in_hand || 0)} ${it.unit} in hand` : "Pick an item from the list";
        if (it && !row.querySelector("[name=rate]").value) row.querySelector("[name=rate]").value = it.rate || "";
        const gd = row.querySelector("select[name=godown]"); if (it && gd && side === "out") gd.value = it.godown;
        tot();
      };
      row.oninput = tot;
    };
    view.querySelectorAll("[data-sjadd]").forEach((b) => b.onclick = () => add(b.dataset.sjadd));
    add("out"); add("in"); tot();
  } else if (order) {
    const items = Object.fromEntries(f.items.map((i) => [i.name, i]));
    const add = () => {
      const row = document.createElement("div"); row.className = "irow";
      row.innerHTML = `<label>Item<input name="item" list="ilist" placeholder="Start typing an item"></label>
        <div class="two"><label>Qty<input name="qty" type="number" min="0" step="any" inputmode="decimal"></label><label>Rate<input name="rate" type="number" min="0" step="0.01" inputmode="decimal"></label></div>
        <div class="meta" data-info></div>`;
      $("#items").appendChild(row);
      row.querySelector("[name=item]").onchange = (e) => {
        const it = items[e.target.value]; const r = row.querySelector("[name=rate]");
        row.querySelector("[data-info]").textContent = it ? `${nfq.format(it.in_hand || 0)} ${it.unit} in hand` : "Pick an item from the list";
        if (it && !r.value) r.value = it.rate || "";
        tot();
      };
      row.oninput = tot;
    };
    const tot = () => {
      let t = 0;
      $("#items").querySelectorAll(".irow").forEach((r) => { t += (+r.querySelector("[name=qty]").value || 0) * (+r.querySelector("[name=rate]").value || 0); });
      $("#otot").textContent = rupees(t);
    };
    $("#additem").onclick = add; add();
    $("#scanitem").onclick = () => scanItems(add).catch(fail);
    if (!po && S.prefill && S.prefill.kind === "order") {          // from a quotation: its customer and items
      const pf = S.prefill; S.prefill = null;
      form.party.value = pf.party; form.party.dispatchEvent(new Event("change"));
      pf.items.forEach((it, i) => {
        if (i) add();
        const rows = $("#items").querySelectorAll(".irow"), row = rows[rows.length - 1];
        row.querySelector("[name=item]").value = it.item; row.querySelector("[name=item]").dispatchEvent(new Event("change"));
        row.querySelector("[name=qty]").value = it.qty; row.querySelector("[name=rate]").value = it.rate;
      });
      if (form.narration && pf.note) form.narration.value = pf.note;
      tot();
    }
  } else {
    let typed = false;
    form.amount.oninput = () => { typed = true; };
    form.party.onchange = async () => {
      $("#bills").innerHTML = "";
      if (!f.parties.includes(form.party.value)) return;
      const b = await api(cpath("party_bills", { name: form.party.value })).catch(() => ({ bills: [] }));
      if (!b.bills.length) return;
      $("#bills").innerHTML = `<div class="block-title" style="padding:4px 0 0">Against bills (optional)</div>
        ${b.bills.map((x, i) => `<div class="pbill"><label><span><input type="checkbox" data-b="${i}"> ${h(x.ref)} <span class="meta">${x.date ? fdate(x.date) : ""}${x.overdue ? `, ${x.overdue} days overdue` : ""}</span></span></label>
          <input type="number" step="0.01" min="0" data-ba="${i}" value="${x.amount}" aria-label="Amount against ${h(x.ref)}"></div>`).join("")}
        <p class="hint">Tick the bills this ${rec ? "receipt" : "payment"} settles. Anything left over goes "on account".</p>`;
      const sum = () => {
        if (typed) return;
        let t = 0; $("#bills").querySelectorAll("[data-b]:checked").forEach((c) => { t += +$("#bills").querySelector(`[data-ba="${c.dataset.b}"]`).value || 0; });
        form.amount.value = t ? t.toFixed(2) : "";
      };
      $("#bills").oninput = sum; $("#bills").onchange = sum;
      $("#bills")._bills = b.bills;
    };
  }
  if (numbered && form.vtype) form.vtype.addEventListener("change", () => { form.number.value = f.next_number[form.vtype.value] || ""; });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = { kind, date: form.date.value, party: form.party ? form.party.value : "", narration: form.narration.value, vtype: form.vtype ? form.vtype.value : undefined };
    if (numbered) body.number = form.number.value.trim();
    if (inv) {
      body.number = form.number.value; body.igst = form.igst.checked; body.round = form.round ? form.round.checked : false;
      body.ledger = form.ledger ? form.ledger.value : "";
      if (!sale) body.ref_date = form.ref_date.value;
      if (ret) body.against = form.against.value;
      body.charges = [...$("#charges").querySelectorAll(".crow")].map((r) => ({ ledger: r.querySelector("[name=cled]").value, amount: r.querySelector("[name=camt]").value, gst: r.querySelector("[name=cgst]").value })).filter((c) => c.ledger);
      body.lines = [...$("#items").querySelectorAll(".irow")].map((r) => ({ item: r.querySelector("[name=item]").value, qty: r.querySelector("[name=qty]").value, rate: r.querySelector("[name=rate]").value, amount: r.querySelector("[name=amount]").value, gst: r.querySelector("[name=gst]").value, godown: r.querySelector("[name=godown]").value })).filter((i) => i.item);
    } else if (jv) {
      body.lines = [...$("#jlines").querySelectorAll(".irow")].map((r) => ({ ledger: r.querySelector("[name=led]").value, side: r.querySelector("[name=side]").value, amount: r.querySelector("[name=amt]").value })).filter((x) => x.ledger);
    } else if (contra) {
      body.account = form.account.value; body.to = form.to.value; body.amount = form.amount.value;
    } else if (sj) {
      const rows = (id) => [...$(id).querySelectorAll(".irow")].map((r) => ({ item: r.querySelector("[name=item]").value, qty: r.querySelector("[name=qty]").value, rate: r.querySelector("[name=rate]").value, godown: r.querySelector("[name=godown]").value })).filter((i) => i.item);
      body.out = rows("#sjout"); body["in"] = rows("#sjin");
    } else if (order) {
      body.items = [...$("#items").querySelectorAll(".irow")].map((r) => ({ item: r.querySelector("[name=item]").value, qty: r.querySelector("[name=qty]").value, rate: r.querySelector("[name=rate]").value })).filter((i) => i.item);
      body.due = form.due.value; body.sales_ledger = form.sales_ledger ? form.sales_ledger.value : undefined;
    } else {
      body.account = form.account.value; body.amount = form.amount.value;
      const bl = $("#bills")._bills || [];
      body.bills = [...$("#bills").querySelectorAll("[data-b]:checked")].map((c) => ({ ref: bl[c.dataset.b].ref, amount: $("#bills").querySelector(`[data-ba="${c.dataset.b}"]`).value }));
    }
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true; $("#emsg").textContent = "Saving";
    if (form.photo && form.photo.files[0]) {
      $("#emsg").textContent = "Sending the photo";
      try { body.photo = await uploadPhoto(form.photo.files[0]); }
      catch (err) {
        if (navigator.onLine && err.message !== "offline") { btn.disabled = false; $("#emsg").textContent = err.message; return; }
        toast("No internet: the entry is kept without its photo.");
      }
    }
    await sendEntry(body, $("#emsg"));
    btn.disabled = false;
  };
  if (form.photo) form.photo.onchange = () => {
    const f = form.photo.files[0], img = $("#ephoto");
    if (!f) { img.hidden = true; return; }
    img.src = URL.createObjectURL(f); img.hidden = false;
  };
}

function fyStart(day) {
  const d = new Date((day || iso(new Date())) + "T00:00:00");
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-04-01`;
}

/* ---------------------------------------------------------------- Tally-style P&L and Balance Sheet
   Two sides like Tally: each heading with its total on the right, details (italic) in an inner column.
   Side by side on a computer, one under the other on a phone. Tap a heading to open its details. */
function tamt(n) { return n < 0 ? `(-)${nf2.format(-n)}` : nf2.format(n); }
function tallySide(title, sub, rows, total, key) {
  const body = rows.map((g, i) => {
    const id = `${key}${i}`;
    const lines = (g.lines || []).map((l) => {
      const href = l.stock ? "#/stock" : g.pl ? "" : l.group ? `#/group/${enc(l.name)}` : `#/ledger/${enc(l.name)}`;
      const inner = `<span class="tn">${h(l.name)}</span><span class="ti">${tamt(l.amount)}</span><span class="to"></span>`;
      return href ? `<a class="tl sub" href="${href}">${inner}</a>` : `<div class="tl sub">${inner}</div>`;
    }).join("");
    const label = `${h(g.name)}${g.approx ? ' <span class="approx" title="Worked out at average rates">≈</span>' : ""}`;
    if (g.result) return `<div class="tl res"><span class="tn">${label}</span><span class="ti"></span><span class="to">${tamt(g.amount)}</span></div>`;
    if (g.stock) return `<a class="tl grp" href="#/stock"><span class="tn">${label}</span><span class="ti"></span><span class="to">${tamt(g.amount)}</span></a>`;
    if (g.ledger) return `<a class="tl grp" href="#/ledger/${enc(g.name)}"><span class="tn">${label}</span><span class="ti"></span><span class="to">${tamt(g.amount)}</span></a>`;
    return `<button class="tl grp" aria-expanded="${S.tdetail ? "true" : "false"}" data-tx="${id}"><span class="tn">${label}</span><span class="ti"></span><span class="to">${tamt(g.amount)}</span></button>
      <div class="tdet" id="${id}" ${S.tdetail ? "" : "hidden"}>${lines}</div>`;
  }).join("");
  return `<div class="tside"><div class="thead"><span>${title}</span><span>${sub}</span></div><div class="tbody">${body}</div>
    <div class="ttot"><span class="tn">Total</span><span class="ti"></span><span class="to">${tamt(total)}</span></div></div>`;
}
function wireTally() {
  view.querySelectorAll("[data-tx]").forEach((b) => b.onclick = () => {
    const el = document.getElementById(b.dataset.tx); el.hidden = !el.hidden; b.setAttribute("aria-expanded", String(!el.hidden));
  });
  const t = $("#tdetail");
  if (t) t.onclick = () => { S.tdetail = !S.tdetail; route(); };
}
const tdate = (iso) => { const [y, m, d] = iso.split("-"); return `${+d}-${MON[+m - 1]}-${y}`; };

async function vPL() {
  setTitle(true);
  const d = await api(cpath("pl", periodParams()));
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  const per = `${tdate(d.from)} to ${tdate(d.to)}`;
  view.innerHTML = `<div class="treport-head"><div class="tco">${h(co)}</div><div class="ttitle">Profit &amp; Loss A/c</div><div class="tper">${per}</div></div>
    ${periodBar(d.from, d.to)}
    <div class="actions" style="padding:0 0 10px"><button class="chip ${S.tdetail ? "on" : ""}" id="tdetail">${S.tdetail ? "Detailed" : "Condensed"}: tap to switch</button></div>
    <div class="treport">
      <div class="tblock">${tallySide("Particulars", per, d.trading.dr, d.trading.total, "td")}${tallySide("Particulars", per, d.trading.cr, d.trading.total, "tc")}</div>
      <div class="tblock">${tallySide("Particulars", "", d.pl.dr, d.pl.total, "pd")}${tallySide("Particulars", "", d.pl.cr, d.pl.total, "pc")}</div>
    </div>
    <p class="note" style="border:0">Laid out like Tally: expenses on the left, incomes on the right, Gross Profit carried down to the Nett Profit. Groups go where Tally puts them, including groups you made.${d.stock_exact ? "" : " Stock marked ≈ is valued at average rates for the dates chosen, so it can differ a little from Tally."}</p>`;
  wirePeriod(d.from, d.to); wireTally();
}

async function vBS() {
  setTitle(true);
  const d = await api(cpath("bs"));
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  const at = `as at ${tdate(d.as_at)}`;
  view.innerHTML = `<div class="treport-head"><div class="tco">${h(co)}</div><div class="ttitle">Balance Sheet</div><div class="tper">${at}</div></div>
    <div class="actions" style="padding:0 0 10px"><button class="chip ${S.tdetail ? "on" : ""}" id="tdetail">${S.tdetail ? "Detailed" : "Condensed"}: tap to switch</button></div>
    <div class="treport"><div class="tblock">${tallySide("Liabilities", at, d.liabilities, d.total, "bl")}${tallySide("Assets", at, d.assets, d.total, "ba")}</div></div>
    <p class="note" style="border:0">From Tally's closing balances at the last sync. Profit &amp; Loss A/c shows this year's profit (Current Period, from ${tdate(d.period_from)}) and everything before it (Opening Balance).${d.unbalanced ? ` ${d.unbalanced} vouchers didn't add up at the last sync (see Sync check), which can make these figures a little off.` : ""}${d.stock_in_ledgers ? " Closing stock is taken from your stock ledgers." : ""}</p>`;
  wireTally();
}

/* ---------------------------------------------------------------- cash and bank book */
async function vCashbook() {
  setTitle(true);
  const d = await api(cpath("cashbank", periodParams()));
  view.classList.add("flip");
  view.innerHTML = `<h1 class="title">Cash and bank book</h1>${periodBar(d.from, d.to)}
    <section class="page"><div class="hero"><div><div class="label">Opening, ${fdate(d.from)}</div><div class="big" style="font-size:22px">${short(d.opening)}</div></div>
      <div><div class="label">Closing, ${fdate(d.to)}</div><div class="big">${short(d.closing)}</div></div>
      <div><div class="label">Money in</div><div class="big" style="font-size:20px;color:var(--good)">${short(d.in)}</div></div>
      <div><div class="label">Money out</div><div class="big owe" style="font-size:20px">${short(d.out)}</div></div></div>
      <div class="note">Money in and out of each account includes transfers between your own cash and bank accounts.</div></section>
    <section class="page"><div class="block-title"><span>Account</span><span>Closing</span></div>
      ${d.ledgers.map((l) => `<a class="row" href="#/ledger/${enc(l.name)}"><div class="main"><div class="name">${h(l.name)}</div>
        <div class="meta">${l.kind}. Opening ${short(l.opening)}, in ${short(l.in)}, out ${short(l.out)}${l.difference ? `. <span class="od">Entries here differ from Tally's closing by ${short(Math.abs(l.difference))}</span>` : ""}</div></div><div class="end">${drcr(l.closing)}</div><span class="chev"></span></a>`).join("") || '<div class="empty">No cash or bank ledgers found.</div>'}</section>
    <section class="page"><div class="block-title"><span>Day</span><span>In / out, closing</span></div>
      ${d.days.map((x, i) => `<div class="party"><button class="row" aria-expanded="false" data-cd="${i}"><div class="main"><div class="name">${fdate(x.date)}</div>
          <div class="meta">${x.in ? `<span class="up">+${money(x.in)}</span> ` : ""}${x.out ? `<span class="down">−${money(x.out)}</span>` : ""}${!x.in && !x.out ? "transfers only" : ""}</div></div>
          <div class="end">${money(x.closing)}<div class="meta">opening ${money(x.opening)}</div></div><span class="chev down"></span></button>
        <div class="bills" id="cd${i}" hidden></div></div>`).join("")
        || '<div class="empty">No cash or bank entries in this period.</div>'}</section>`;
  const entries = (x) => x.entries.map((e) => `<a class="row" href="#/voucher/${e.id}"><div class="main"><div class="name">${h(e.party || e.vtype)}</div>
          <div class="meta">${h(e.vtype)} ${h(e.number)}, ${e.transfer ? "transfer between " + e.ledgers.map(h).join(" and ") : h(e.ledgers.join(", "))}</div></div>
          <div class="end ${e.amount < 0 ? "down" : e.transfer ? "" : "up"}">${e.transfer ? "transfer" : (e.amount < 0 ? "−" : "+") + money(Math.abs(e.amount))}</div></a>`).join("");
  wirePeriod(d.from, d.to);
  view.querySelectorAll("[data-cd]").forEach((b) => b.onclick = () => {
    const el = document.getElementById("cd" + b.dataset.cd);
    if (!el.innerHTML) el.innerHTML = entries(d.days[+b.dataset.cd]);
    el.hidden = !el.hidden;
    b.setAttribute("aria-expanded", String(!el.hidden)); b.querySelector(".chev").classList.toggle("up", !el.hidden);
  });
}

/* ---------------------------------------------------------------- collection follow-up */
async function vCollect() {
  setTitle(true);
  S.cf = S.cf || "all";
  const d = await api(cpath("collections"));
  try { const it = await api("/api/interest"); S.irate = it.on ? it.rate : 0; } catch (e) { S.irate = 0; }
  const co = S.companies.find((c) => c.id === S.cid)?.name || "";
  const F = { all: ["Everyone", () => true], overdue: ["Overdue", (p) => p.overdue > 0.5], week: ["Due this week", (p) => p.due_soon > 0.5],
    promised: ["Promised", (p) => p.promise] };
  const list = d.parties.filter(F[S.cf][1]);
  const bill = (b, txt, late) => {
    const inner = `<div><div class="ref">${h(b.ref)}</div><div class="meta">${b.date ? fdate(b.date) : ""}${b.due ? `, due ${fdate(b.due)}` : ""}</div></div>
      <div class="end">${money(b.amount)}<div class="meta">${late ? `<span class="od">${txt}</span>` : txt}</div></div>${b.vid ? '<span class="chev"></span>' : ""}`;
    return b.vid ? `<a class="bill" href="#/voucher/${b.vid}">${inner}</a>` : `<div class="bill">${inner}</div>`;
  };
  view.innerHTML = `<h1 class="title">Follow-up list</h1>
    <div class="toolbar" role="group" aria-label="Show">${Object.entries(F).map(([k, [l]]) => `<button class="chip ${k === S.cf ? "on" : ""}" data-f="${k}">${l}</button>`).join("")}</div>
    <section class="page"><div class="hero"><div><div class="label">Overdue</div><div class="big owe">${short(d.overdue)}</div></div>
      <div><div class="label">Falling due in ${d.days} days</div><div class="big">${short(d.due_soon)}</div></div></div>
      ${d.promised_today.length ? `<div class="note">Promised to pay today: <b>${d.promised_today.map(h).join(", ")}</b></div>` : ""}</section>
    <section class="page">${list.map((p, i) => {
      const ph = digits(p.mobile || p.phone);
      const od = p.overdue_bills.map((b) => ({ ...b, overdue: b.late }));
      const status = p.promise_missed ? `<span class="od">promised ${fdate(p.promise)}, not paid</span>` :
        p.promise ? `promised ${fdate(p.promise)}` : "";
      return `<div class="party"><button class="row" aria-expanded="false" data-c="${i}"><div class="main"><div class="name">${h(p.name)}</div>
          <div class="meta">${p.overdue > 0.5 ? `<span class="od">${rupees(p.overdue, false)} overdue</span>, up to ${p.late} days late` : `${rupees(p.due_soon, false)} due this week`}${p.interest > 0.5 ? `, interest ${rupees(p.interest, false)}` : ""}${status ? `, ${status}` : ""}</div>
          ${p.note ? `<div class="meta notep">${h(p.note)}</div>` : ""}</div>
          <div class="end">${money(p.balance)}<div class="meta">balance</div></div><span class="chev down"></span></button>
        <div class="bills" id="cb${i}" hidden>
          <div class="actions" style="padding:12px 14px 4px">
              ${ph ? `<a class="btn wa" data-wa-party="${h(p.name)}" data-wa-pay="1" href="https://wa.me/${ph}?text=${enc(reminderText(p.name, co, p.balance, od, p.interest, S.irate || 0))}" target="_blank" rel="noopener">${ICON.wa}Remind</a><a class="btn" href="tel:+${ph}">${ICON.call}Call</a>` : ""}
              <a class="btn" href="#/ledger/${enc(p.name)}">Ledger</a></div>
          <form class="form fu" data-party="${h(p.name)}" style="padding:8px 14px 14px">
            <div class="block-title" style="padding:0">Note and promised date</div>
            <label>Note<input type="text" name="note" maxlength="300" value="${h(p.note)}" placeholder="e.g. Will pay half after Diwali"></label>
            <label>Promised to pay on<input type="date" name="promise" value="${h(p.promise)}"></label>
            <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save note</button>${p.note || p.promise ? '<button class="btn" type="button" data-clear>Clear</button>' : ""}</div></form>
          ${(() => {
            const all = [...p.overdue_bills.map((b) => bill(b, `${b.late} days late`, true)), ...p.soon_bills.map((b) => bill(b, b.in_days ? `due in ${b.in_days} days` : "due today"))];
            return `<div style="border-top:1px solid var(--rule)">${all.slice(0, 5).join("")}${all.length > 5 ? `<div hidden data-more>${all.slice(5).join("")}</div><button class="btn" style="margin:10px 14px 12px" data-showmore>Show ${all.length - 5} more bills</button>` : ""}</div>`;
          })()}
        </div></div>`;
    }).join("") || `<div class="empty">${S.cf === "all" ? "Nobody is overdue or due this week." : "Nobody in this list."}</div>`}</section>
    <p class="note" style="border:0">Bills without a credit period count as due on the bill date. Notes are kept on your server, not in Tally.</p>`;
  view.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { S.cf = b.dataset.f; vCollect().catch(fail); });
  view.querySelectorAll("[data-c]").forEach((b) => b.onclick = () => {
    const el = document.getElementById("cb" + b.dataset.c); el.hidden = !el.hidden;
    b.setAttribute("aria-expanded", String(!el.hidden)); b.querySelector(".chev").classList.toggle("up", !el.hidden);
  });
  const save = async (form, note, promise) => {
    const r = await fetch(cpath("followup"), { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ party: form.dataset.party, note, promise }) });
    if (!r.ok) { toast((await r.json().catch(() => ({}))).error || "Couldn't save."); return; }
    toast(note || promise ? "Note saved." : "Note cleared."); vCollect().catch(fail);
  };
  view.querySelectorAll("[data-showmore]").forEach((b) => b.onclick = () => { b.previousElementSibling.hidden = false; b.remove(); });
  view.querySelectorAll("form.fu").forEach((f) => {
    f.onsubmit = (e) => { e.preventDefault(); save(f, f.note.value.trim(), f.promise.value); };
    const c = f.querySelector("[data-clear]"); if (c) c.onclick = () => save(f, "", "");
  });
}

/* ---------------------------------------------------------------- login, errors, router */
function showLogin(msg = "") {
  $("#tabs").hidden = true; $("#side").hidden = true; $("#status").innerHTML = ""; $("#company").textContent = "Bahi"; $("#back").hidden = true; $("#account").hidden = true; $("#find").hidden = true;
  view.innerHTML = `<div class="login"><form id="lf"><img class="logo" src="/logo.svg" alt="BAHI"><h1>Open your books</h1><p>Enter the app password you set on the server.</p>
    <input type="text" id="lname" autocomplete="username" aria-label="Your name" placeholder="Your name (staff only)">
    <input type="password" id="pw" autocomplete="current-password" aria-label="Password" placeholder="Password" required>
    <p style="font-size:13px;margin:0">Owner: leave the name empty and use the app password.</p>
    <button class="btn primary" type="submit">Open</button><div class="err" role="alert">${h(msg)}</div></form></div>`;
  $("#pw").focus();
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const r = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: $("#lname").value.trim(), password: $("#pw").value }) });
    if (r.ok) { $("#tabs").hidden = false; $("#side").hidden = false; start(); } else showLogin((await r.json().catch(() => ({}))).error || "Could not log in.");
  };
}
function fail(e) {
  if (e && e.login) return showLogin();
  view.innerHTML = `<div class="empty">${e && e.message === "offline" ? `Can't reach the server, and this screen isn't saved on this phone.${offlineInfo() ? ` The offline copy (saved ${ago(offlineInfo().at / 1000)}) has every ledger for this month and this year, stock, dues, reports and the last 12 months' vouchers, for the periods shown when it was saved.` : " Download the offline copy in Settings when you're connected."}` : h(e?.message || "Something went wrong.")}<br><br><button class="btn" onclick="route()">Try again</button></div>`;
}
let toastT;
function toast(msg) {
  let t = $("#toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.setAttribute("role", "status"); t.style.cssText = "position:fixed;left:50%;bottom:84px;transform:translateX(-50%);background:var(--ink);color:var(--paper);padding:10px 14px;border-radius:8px;font-size:14px;z-index:9;max-width:90vw"; document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2800);
}

/* ---------------------------------------------------------------- CRM
   Follow-ups, enquiries (leads not yet in Tally), the WhatsApp inbox and each party's timeline. Kept in Bahi only:
   nothing here goes to Tally. A won enquiry becomes a party through the normal "new party" entry. */
const NOTEK = [["call", "Call"], ["visit", "Visit"], ["meeting", "Meeting"], ["whatsapp", "WhatsApp"], ["note", "Note"]];
const NOTEI = { call: "📞", visit: "🚶", meeting: "🤝", whatsapp: "💬", note: "📝" };
const STAGES = [["new", "New"], ["contacted", "Contacted"], ["quoted", "Quoted"], ["won", "Won"], ["lost", "Lost"]];
const LSRC = [["walk-in", "Walk-in"], ["phone", "Phone call"], ["whatsapp", "WhatsApp"], ["referral", "Referral"], ["online", "Online"], ["other", "Other"]];
const crmPost = (body) => api(cpath("crm"), { method: "POST", body: JSON.stringify(body) });
const dayAdd = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
function dueWords(t) {
  if (t.status === "done") return `done${t.done_by ? " by " + h(t.done_by) : ""}, ${ago(t.done_at)}`;
  const n = Math.round((new Date(t.due + "T00:00") - new Date(iso(new Date()) + "T00:00")) / 864e5);
  return n < 0 ? `<b class="od">${-n} day${n === -1 ? "" : "s"} late</b>` : n === 0 ? '<b class="warn-t">today</b>' : n === 1 ? "tomorrow" : fdate(t.due);
}
function msgTime(ts) {
  const d = new Date(ts * 1000), now = new Date(), t = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  if (iso(d) === iso(now)) return t;
  if (now - d < 6 * 864e5) return d.toLocaleDateString("en-IN", { weekday: "short" }) + " " + t;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + " " + t;
}
const staffOpts = (staff, sel) => `<option value="">${S.me.owner ? "Me (owner)" : "Me"}</option>${S.me.owner ? "" : `<option value="Owner" ${sel === "Owner" ? "selected" : ""}>Owner</option>`}${staff.filter((n) => n !== S.me.name).map((n) => `<option ${n === sel ? "selected" : ""}>${h(n)}</option>`).join("")}`;

/* one follow-up, with a tick to mark it done */
function taskRow(t, opts = {}) {
  const ctx = opts.noParty ? "" : t.party ? `<a href="#/ledger/${enc(t.party)}">${h(t.party)}</a> · ` : t.lead ? `<a href="#/crm/lead/${t.lead}">${h(t.lead_name || "Enquiry")}</a> · ` : "";
  const mine = S.me.owner || t.by === S.me.name;
  return `<div class="row ctask ${t.status === "done" ? "done" : ""}"><button class="tick" data-tdone="${t.id}" data-st="${t.status === "done" ? "open" : "done"}" aria-label="${t.status === "done" ? "Not done yet" : "Mark done"}"></button>
    <div class="main"><div class="name">${h(t.title)}</div><div class="meta">${ctx}${dueWords(t)}${t.assigned ? ` · for ${h(t.assigned)}` : t.by && t.by !== S.me.name ? ` · by ${h(t.by)}` : ""}</div>
    ${t.status === "open" ? `<div class="chips"><button class="chip" data-tdue="${t.id}" data-d="1">Tomorrow</button><button class="chip" data-tdue="${t.id}" data-d="7">Next week</button>${mine ? `<button class="chip" data-tdel="${t.id}">Delete</button>` : ""}</div>` : ""}</div></div>`;
}
function wireTasks(root, after) {
  root.querySelectorAll("[data-tdone]").forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await crmPost({ act: "task_update", id: +b.dataset.tdone, status: b.dataset.st }); if (b.dataset.st === "done") toast("Done."); after(); } catch (e) { toast(e.message); b.disabled = false; }
  });
  root.querySelectorAll("[data-tdue]").forEach((b) => b.onclick = async () => {
    try { await crmPost({ act: "task_update", id: +b.dataset.tdue, due: dayAdd(+b.dataset.d) }); after(); } catch (e) { toast(e.message); }
  });
  root.querySelectorAll("[data-tdel]").forEach((b) => b.onclick = async () => {
    if (!confirm("Delete this follow-up?")) return;
    try { await crmPost({ act: "task_update", id: +b.dataset.tdel, delete: true }); after(); } catch (e) { toast(e.message); }
  });
}
/* the form to add a follow-up; ctx fixes the party or the enquiry it's for */
function taskForm(id, staff, ctx = {}, parties = null) {
  return `<form class="form" id="${id}" autocomplete="off"><label>Follow-up<input name="title" required maxlength="300" placeholder="e.g. Collect cheque, send rates, visit the site"></label>
    ${ctx.party || ctx.lead ? "" : `<label>Party (optional)<input name="party" list="${id}pl" maxlength="200" placeholder="Pick a customer or supplier"></label>${parties ? `<datalist id="${id}pl">${parties.map((p) => `<option value="${h(p)}">`).join("")}</datalist>` : ""}`}
    <div class="two"><label>When<input name="due" type="date" required value="${iso(new Date())}"></label><label>For<select name="assigned">${staffOpts(staff, "")}</select></label></div>
    <button class="btn primary" type="submit">Add follow-up</button></form>`;
}
function wireTaskForm(id, ctx, after) {
  const f = $("#" + id);
  if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f));
    try { await crmPost({ act: "task", ...b, ...ctx }); toast("Follow-up added."); after(); } catch (err) { toast(err.message); }
  };
}
/* a note: a call, a visit, anything said */
function noteForm(id) {
  return `<form class="form noteform" id="${id}"><div class="chips" role="radiogroup" aria-label="What was it">${NOTEK.filter(([k]) => k !== "whatsapp").map(([k, l], i) => `<label class="chip ${i === 0 ? "on" : ""}"><input type="radio" name="kind" value="${k}" ${i === 0 ? "checked" : ""}>${NOTEI[k]} ${l}</label>`).join("")}</div>
    <label><span class="sr">What was said</span><textarea name="text" rows="2" required maxlength="2000" placeholder="What was said or agreed, e.g. Will pay 50,000 on Friday"></textarea></label>
    <button class="btn primary" type="submit">Save note</button></form>`;
}
function wireNoteForm(id, ctx, after) {
  const f = $("#" + id);
  if (!f) return;
  f.querySelectorAll("input[name=kind]").forEach((r) => r.onchange = () => f.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c.contains(f.querySelector("input[name=kind]:checked")))));
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { await crmPost({ act: "note", kind: f.kind.value, text: f.text.value, ...ctx }); toast("Saved."); after(); } catch (err) { toast(err.message); }
  };
}
function noteRow(n) {
  const mine = S.me.owner || n.by === S.me.name;
  const when = typeof n.at === "number" ? ago(n.at) : fdate(n.at.slice(0, 10)) + " " + n.at.slice(11, 16);
  return `<div class="tl note"><span class="tli">${NOTEI[n.kind] || "📝"}</span><div class="tlb"><div class="tlt">${h(n.text)}</div>
    <div class="meta">${(NOTEK.find((x) => x[0] === n.kind) || NOTEK[4])[1]} · ${h(n.by || "")} · ${when}${mine ? ` · <button class="linkbtn" data-ndel="${n.id}">Delete</button>` : ""}</div></div></div>`;
}
function wireNotes(root, after) {
  root.querySelectorAll("[data-ndel]").forEach((b) => b.onclick = async () => {
    if (!confirm("Delete this note?")) return;
    try { await crmPost({ act: "del_note", id: +b.dataset.ndel }); after(); } catch (e) { toast(e.message); }
  });
}

/* ---------------------------------------------------------------- the CRM screen */
async function vCRM(tab) {
  setTitle(true);
  const tabs = [["tasks", "Follow-ups", can("crm")], ["leads", "Enquiries", can("crm")], ["wa", "WhatsApp", can("wa_inbox")], ["greet", "Greetings", can("crm")]].filter((t) => t[2]);
  if (!tabs.length) { view.innerHTML = '<div class="empty">The owner hasn\'t given you the CRM.</div>'; return; }
  tab = tabs.some((t) => t[0] === tab) ? tab : tabs[0][0];
  const counts = can("crm") ? await api(cpath("crm_counts")).catch(() => ({})) : {};
  const nb = { tasks: (counts.overdue || 0) + (counts.today || 0), wa: counts.unread || 0 };
  const head = `<div class="crumbs"><a href="#/reports">Reports</a></div><h1 class="title">CRM</h1>
    ${tabs.length > 1 ? `<div class="seg crmseg" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-ct="${k}" aria-selected="${tab === k}">${l}${nb[k] ? ` <span class="cnt">${nb[k]}</span>` : ""}</button>`).join("")}</div>` : ""}`;
  if (tab === "tasks") await crmTasks(head);
  else if (tab === "leads") await crmLeads(head);
  else if (tab === "greet") await crmGreet(head);
  else await crmChats(head);
  view.querySelectorAll("[data-ct]").forEach((b) => b.onclick = () => { location.hash = "#/crm/" + b.dataset.ct; });
}

async function crmTasks(head) {
  if (S.tmine === undefined) S.tmine = !S.me.owner;
  S.tview = S.tview || "open";
  const d = await api(cpath("crm_tasks", { view: S.tview, mine: S.tmine ? (S.me.owner ? "" : S.me.name) : "" }));
  const ts = d.tasks;
  const grp = (k, label) => { const r = ts.filter((t) => t.when === k); return r.length ? `<div class="setgroup">${label} <span class="cnt">${r.length}</span></div><section class="page">${r.map((t) => taskRow(t)).join("")}</section>` : ""; };
  view.innerHTML = `${head}
    <div class="toolbar" role="group" aria-label="Show"><button class="chip ${S.tview === "open" ? "on" : ""}" data-tv="open">To do</button><button class="chip ${S.tview === "done" ? "on" : ""}" data-tv="done">Done</button>
      ${S.me.owner ? "" : `<span style="flex:1"></span><button class="chip ${S.tmine ? "on" : ""}" data-tm="1">Mine</button><button class="chip ${!S.tmine ? "on" : ""}" data-tm="0">Everyone's</button>`}</div>
    ${S.tview === "done" ? `<section class="page">${ts.map((t) => taskRow(t)).join("") || '<div class="empty">Nothing done in the last 60 days.</div>'}</section>`
      : (grp("overdue", "Overdue") + grp("today", "Today") + grp("later", "Coming up")) || '<section class="page"><div class="empty">No follow-ups. Add one below, or from a party\'s Timeline.</div></section>'}
    <details class="page addq" style="padding:0 16px" ${!ts.length && S.tview === "open" ? "open" : ""}><summary class="row"><b>+ Add a follow-up</b></summary>${taskForm("ctf", d.staff, {}, d.parties)}</details>
    <p class="hint" style="margin:0 4px 14px">A follow-up is anything to do for a customer or an enquiry: a call, a visit, a cheque to collect. Give it to yourself or someone on your staff. Each person sees their own on Home. Kept in Bahi only; nothing goes to Tally.</p>`;
  wireTasks(view, route);
  wireTaskForm("ctf", {}, route);
  view.querySelectorAll("[data-tv]").forEach((b) => b.onclick = () => { S.tview = b.dataset.tv; route(); });
  view.querySelectorAll("[data-tm]").forEach((b) => b.onclick = () => { S.tmine = b.dataset.tm === "1"; route(); });
}

async function crmLeads(head) {
  S.lstage = S.lstage || "";
  const d = await api(cpath("crm_leads", { stage: S.lstage, q: S.leadq || "" }));
  const all = Object.values(d.counts).reduce((a, b) => a + b, 0);
  const openVal = ["new", "contacted", "quoted"].reduce((a, k) => a + (d.value[k] || 0), 0);
  const pre = S.leadPrefill || {}; S.leadPrefill = null;
  view.innerHTML = `${head}
    ${all ? `<div class="toolbar" role="group" aria-label="Stage"><button class="chip ${!S.lstage ? "on" : ""}" data-ls="">All <span class="cnt">${all}</span></button>${STAGES.map(([k, l]) => d.counts[k] ? `<button class="chip ${S.lstage === k ? "on" : ""}" data-ls="${k}">${l} <span class="cnt">${d.counts[k]}</span></button>` : "").join("")}</div>
      <input class="search" type="search" id="leadq" placeholder="Search name, mobile, place, what they want" aria-label="Search enquiries" value="${h(S.leadq || "")}">
      ${openVal ? `<p class="subtitle" style="margin:0 4px 8px">Open enquiries worth <b>${rupees(openVal, false)}</b>${d.value.won ? ` · won ${rupees(d.value.won, false)}` : ""}</p>` : ""}` : ""}
    <section class="page">${d.leads.map((l) => `<a class="row" href="#/crm/lead/${l.id}"><div class="main"><div class="name">${h(l.name)} <span class="stage st-${l.stage}">${STAGES.find((s) => s[0] === l.stage)[1]}</span></div>
        <div class="meta">${[l.interest, l.place, (LSRC.find((s) => s[0] === l.source) || LSRC[5])[1]].filter(Boolean).map(h).join(" · ")}</div>
        <div class="meta">${l.next_due ? `Next follow-up ${dueWords({ status: "open", due: l.next_due })}` : ["won", "lost"].includes(l.stage) ? "" : '<span class="warn-t">No follow-up set</span>'}${l.assigned ? ` · ${h(l.assigned)}` : ""}</div></div>
        <div class="end">${l.value ? `<b>${short(l.value)}</b>` : ""}</div><span class="chev"></span></a>`).join("") || `<div class="empty">${all ? "None here." : "No enquiries yet. When someone asks about your goods, write it down here so it isn't forgotten."}</div>`}</section>
    <details class="page addq" style="padding:0 16px" ${!all || pre.mobile ? "open" : ""}><summary class="row"><b>+ New enquiry</b></summary>${leadForm("clf", d.staff, pre, true)}</details>
    <p class="hint" style="margin:0 4px 14px">Enquiries are people who asked but aren't in Tally yet. Move them along as you talk (contacted, quoted), and when they buy, make them a party in Tally in one tap.</p>`;
  view.querySelectorAll("[data-ls]").forEach((b) => b.onclick = () => { S.lstage = b.dataset.ls; route(); });
  const q = $("#leadq");
  if (q) q.onchange = () => { S.leadq = q.value.trim(); route(); };
  wireLeadForm("clf", null, (r) => { location.hash = "#/crm/lead/" + r.id; });
}
function leadForm(id, staff, l = {}, isNew = false) {
  return `<form class="form" id="${id}" autocomplete="off"><label>Name<input name="name" required maxlength="120" value="${h(l.name || "")}" placeholder="Person or business"></label>
    <div class="two"><label>Mobile<input name="mobile" type="tel" inputmode="tel" maxlength="14" value="${h(l.mobile || "")}"></label><label>Place<input name="place" maxlength="120" value="${h(l.place || "")}"></label></div>
    <label>What they want<textarea name="interest" rows="2" maxlength="1000" placeholder="e.g. 500 bags cement for a new house">${h(l.interest || "")}</textarea></label>
    <div class="two"><label>Likely value (₹)<input name="value" inputmode="decimal" value="${l.value || ""}"></label><label>Came from<select name="source">${LSRC.map(([k, t]) => `<option value="${k}" ${k === (l.source || "walk-in") ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>
    <label>Looked after by<select name="assigned">${staffOpts(staff, l.assigned || "")}</select></label>
    ${isNew ? `<label>First follow-up (optional)<input name="follow" type="date"></label>` : ""}
    <button class="btn primary" type="submit">${isNew ? "Save enquiry" : "Save changes"}</button></form>`;
}
function wireLeadForm(id, lead, after) {
  const f = $("#" + id);
  if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f));
    b.value = +String(b.value || "").replace(/[^\d.]/g, "") || 0;
    const follow = b.follow; delete b.follow;
    try {
      const r = await crmPost({ act: "lead", ...(lead ? { ...lead, notes: undefined, tasks: undefined, chat: undefined } : {}), ...b, ...(lead ? { id: lead.id } : {}) });
      if (follow) await crmPost({ act: "task", lead: r.id, title: `Follow up ${b.name}`, due: follow, assigned: b.assigned });
      toast("Saved."); after(r);
    } catch (err) { toast(err.message); }
  };
}

async function vLead(id) {
  setTitle(true);
  const l = await api(cpath("crm_lead", { id }));
  const tel = digits(l.mobile);
  const stage = STAGES.find((s) => s[0] === l.stage);
  const save = (ch) => crmPost({ act: "lead", ...l, notes: undefined, tasks: undefined, chat: undefined, ...ch });
  const again = () => { const y = window.scrollY; vLead(id).then(() => window.scrollTo(0, y)).catch(fail); };
  view.innerHTML = `<div class="crumbs"><a href="#/crm/leads">Enquiries</a></div><h1 class="title">${h(l.name)}</h1>
    <p class="subtitle">${[l.mobile, l.place].filter(Boolean).map(h).join(" · ")}${l.party ? ` · in Tally as <a href="#/ledger/${enc(l.party)}">${h(l.party)}</a>` : ""}</p>
    <div class="actions top">
      ${tel ? `${can("wa_inbox") && l.chat ? `<a class="btn wa" href="#/crm/chat/${l.chat.number}">${ICON.wa}Chat</a>` : `<a class="btn wa" href="https://wa.me/${tel}?text=${enc(`Dear ${l.name}, greetings from ${S.companies.find((c) => c.id === S.cid)?.name || ""}.`)}" target="_blank" rel="noopener">${ICON.wa}WhatsApp</a>`}
        <a class="btn" href="tel:+${tel}">${ICON.call}Call</a>` : ""}
      ${l.stage === "won" && !l.party && can("e_party") ? `<button class="btn primary" id="mkparty">Make a party in Tally</button>` : ""}
    </div>
    <div class="stagebar" role="group" aria-label="Stage">${STAGES.map(([k, t]) => `<button class="st-${k} ${k === l.stage ? "on" : ""}" data-stage="${k}" aria-pressed="${k === l.stage}">${t}</button>`).join("")}</div>
    ${l.stage === "lost" && l.lost_reason ? `<p class="note">Lost: ${h(l.lost_reason)}</p>` : ""}
    <section class="page"><div class="kv">
      ${l.interest ? `<div><span>Wants</span><b>${h(l.interest)}</b></div>` : ""}
      ${l.value ? `<div><span>Likely value</span><b>${rupees(l.value, false)}</b></div>` : ""}
      <div><span>Came from</span><b>${(LSRC.find((s) => s[0] === l.source) || LSRC[5])[1]}</b></div>
      <div><span>Looked after by</span><b>${h(l.assigned || l.by || "")}</b></div>
      <div><span>Added</span><b>${new Date(l.at * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} by ${h(l.by)}</b></div></div></section>
    <div class="setgroup">Follow-ups</div>
    <section class="page">${l.tasks.map((t) => taskRow(t, { noParty: true })).join("") || '<div class="empty">No follow-up set.</div>'}
      <details style="padding:0 16px"><summary class="row"><b>+ Add a follow-up</b></summary>${taskForm("ltf", [...new Set([l.assigned, ...(l.staff || [])].filter(Boolean))], { lead: l.id })}</details></section>
    <div class="setgroup">Notes and calls</div>
    <section class="page" style="padding-top:12px">${noteForm("lnf")}${l.notes.length ? `<div class="tlist" style="padding:0 16px 6px">${l.notes.map(noteRow).join("")}</div>` : ""}</section>
    <details class="page addq" style="padding:0 16px"><summary class="row"><b>Edit details</b></summary>${leadForm("lef", l.staff || [], l)}</details>`;
  wireTasks(view, again);
  wireTaskForm("ltf", { lead: l.id }, again);
  wireNoteForm("lnf", { lead: l.id }, again);
  wireNotes(view, again);
  wireLeadForm("lef", l, again);
  view.querySelectorAll("[data-stage]").forEach((b) => b.onclick = async () => {
    const st = b.dataset.stage;
    if (st === l.stage) return;
    let reason = l.lost_reason;
    if (st === "lost") { reason = prompt("Why was it lost? (optional, e.g. price, bought elsewhere)", l.lost_reason || ""); if (reason === null) return; }
    try { await save({ stage: st, lost_reason: reason || "" }); toast(st === "won" ? "Won. Make them a party in Tally when you're ready." : "Moved to " + STAGES.find((s) => s[0] === st)[1] + "."); again(); } catch (e) { toast(e.message); }
  });
  const mk = $("#mkparty");
  if (mk) mk.onclick = () => { S.partyPrefill = { name: l.name, mobile: l.mobile, address: l.place, lead: l.id }; location.hash = "#/new/party"; };
}

/* ---------------------------------------------------------------- WhatsApp inbox */
async function crmChats(head) {
  const d = await api("/api/wa/chats" + (S.wq ? "?q=" + enc(S.wq) : ""));
  view.innerHTML = `${head}
    ${!d.connected ? `<p class="note warn">WhatsApp isn't connected yet. ${S.me.owner ? '<a href="#/settings/wabot">Connect it in Settings</a>' : "Ask the owner to connect it in Settings"}, and every message customers send to your business number shows up here.</p>` : ""}
    ${d.chats.length || S.wq ? `<input class="search" type="search" id="wq" placeholder="Search name or number" aria-label="Search chats" value="${h(S.wq || "")}">` : ""}
    <section class="page">${d.chats.map((c) => {
      const p = c.preview || {};
      const txt = p.kind && p.kind !== "text" ? `${{ image: "📷 Photo", document: "📄 File", audio: "🎤 Voice note", video: "🎬 Video", location: "📍 Location", sticker: "Sticker" }[p.kind] || ""}${p.text ? " " + p.text : ""}` : p.text || "";
      return `<a class="row chatrow ${c.unread ? "unread" : ""}" href="#/crm/chat/${c.number}"><span class="av">${h((c.name || "+").slice(0, 1).toUpperCase())}</span>
        <div class="main"><div class="name">${h(c.name || "+" + c.number)}${c.leads.length && !c.parties.length ? ' <span class="stage st-new">Enquiry</span>' : ""}</div>
        <div class="meta">${p.dir !== "in" ? "You: " : ""}${h(txt.slice(0, 90))}</div></div>
        <div class="end"><span class="meta">${msgTime(c.last)}</span>${c.unread ? `<span class="nbadge">${c.unread}</span>` : ""}</div></a>`; }).join("") || `<div class="empty">${S.wq ? "No chat matches." : "No messages yet."}</div>`}</section>
    <p class="hint" style="margin:0 4px 14px">Messages to your business WhatsApp number, with the customer's name from Tally. You can reply here within 24 hours of their last message (WhatsApp's rule, and those replies are free). Messages you send from the WhatsApp Business app on the phone show up here too.</p>`;
  const q = $("#wq");
  if (q) q.onchange = () => { S.wq = q.value.trim(); route(); };
}

let chatPoll = null;
async function vChat(number) {
  setTitle(true);
  clearInterval(chatPoll);
  const d = await api("/api/wa/chat?number=" + enc(number));
  const here = cidParty(d.parties);
  const name = here ? here.party : d.parties[0]?.party || d.leads[0]?.name || "";
  const media = (m) => {
    let o = {}; try { o = JSON.parse(m.media || "{}"); } catch (e) {}
    if (!o.id) return "";
    const src = "/api/wa/media?id=" + enc(o.id);
    if (m.kind === "image" || m.kind === "sticker") return `<a href="${src}" target="_blank" rel="noopener"><img class="wimg" src="${src}" alt="Photo" loading="lazy"></a>`;
    if (m.kind === "audio") return `<audio controls preload="none" src="${src}"></audio>`;
    if (m.kind === "video") return `<video controls preload="none" src="${src}" class="wimg"></video>`;
    return `<a class="wfile" href="${src}" target="_blank" rel="noopener">📄 ${h(o.name || "File")}</a>`;
  };
  const tick = (m) => m.dir === "in" ? "" : m.status === "read" ? '<span class="wtick read">✓✓</span>' : m.status === "delivered" ? '<span class="wtick">✓✓</span>' : m.status === "failed" ? '<span class="od">not sent</span>' : '<span class="wtick">✓</span>';
  let lastDay = "";
  const bubbles = d.messages.map((m) => {
    const day = iso(new Date(m.at * 1000));
    const sep = day !== lastDay ? `<div class="wday">${day === iso(new Date()) ? "Today" : fdate(day)}</div>` : "";
    lastDay = day;
    return `${sep}<div class="wmsg ${m.dir === "in" ? "in" : "out"}">${media(m)}${m.text ? `<div class="wtxt">${h(m.text)}</div>` : ""}
      <div class="wmeta">${m.dir === "echo" ? "from the phone · " : m.dir === "out" && m.by ? h(m.by) + " · " : ""}${new Date(m.at * 1000).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })} ${tick(m)}</div></div>`;
  }).join("");
  const hrs = Math.max(0, Math.round((d.closes - Date.now() / 1000) / 3600));
  view.innerHTML = `<div class="crumbs"><a href="#/crm/wa">WhatsApp</a></div><h1 class="title">${h(name || "+" + d.number)}</h1>
    <p class="subtitle">+${h(d.number)}${here ? ` · <a href="#/ledger/${enc(here.party)}">Ledger</a>` : d.parties.length ? ` · ${h(d.parties[0].party)} in ${h(d.parties[0].company)}` : ""}${d.leads.map((l) => ` · <a href="#/crm/lead/${l.id}">Enquiry</a>`).join("")}
      ${!d.parties.length && !d.leads.length && can("crm") ? ` · <a href="#/crm/leads" id="mklead">Save as enquiry</a>` : ""}</p>
    <section class="page wchat" id="wchat">${bubbles || '<div class="empty">No messages.</div>'}</section>
    <form class="wreply" id="wrf">${d.open ? `<textarea name="text" rows="1" maxlength="4000" placeholder="Type a reply" required></textarea><button class="btn primary" type="submit" aria-label="Send">Send</button>`
      : `<p class="hint" style="margin:0">WhatsApp lets you reply from here only within 24 hours of the customer's last message. Write from the WhatsApp Business app on the phone, or send their statement from the ledger.</p>`}</form>
    ${d.open ? `<p class="hint" style="margin:4px 4px 14px">You can reply here for ${hrs ? `about ${hrs} more hour${hrs === 1 ? "" : "s"}` : "less than an hour"}. Every reply shows your name to your staff, not to the customer.</p>` : ""}`;
  window.scrollTo(0, document.body.scrollHeight);
  const ml = $("#mklead");
  if (ml) ml.onclick = () => { S.leadPrefill = { mobile: d.number.slice(-10), source: "whatsapp" }; };
  const f = $("#wrf");
  if (f.text) {
    f.text.oninput = () => { f.text.style.height = "auto"; f.text.style.height = Math.min(160, f.text.scrollHeight) + "px"; };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = f.querySelector("button"); b.disabled = true;
      try { await api("/api/wa/reply", { method: "POST", body: JSON.stringify({ number: d.number, text: f.text.value }) }); vChat(number).catch(fail); }
      catch (err) { toast(err.message); b.disabled = false; }
    };
  }
  // new messages appear by themselves while the chat is open
  const at = location.hash, n = d.messages.length;
  chatPoll = setInterval(async () => {
    if (location.hash !== at || document.hidden) { if (location.hash !== at) clearInterval(chatPoll); return; }
    if (f.text && f.text.value) return;                 // don't redraw while typing
    try { const x = await api("/api/wa/chat?number=" + enc(number)); if (x.messages.length !== n || x.messages.some((m, i) => m.status !== d.messages[i]?.status)) vChat(number).catch(() => {}); } catch (e) {}
  }, 15000);
}
const cidParty = (ps) => (ps || []).find((p) => p.cid === S.cid);

/* ---------------------------------------------------------------- a party's timeline (in the ledger) */
async function crmTimeline(el, party) {
  const d = await api(cpath("crm_timeline", { name: party }));
  const staff = d.staff || [];
  const draw = () => crmTimeline(el, party).catch((e) => toast(e.message));
  const tasksOpen = d.open_tasks;
  let lastDay = "";
  const item = (i) => {
    const day = String(i.at).slice(0, 10);
    const sep = day !== lastDay ? `<div class="tlday">${day === iso(new Date()) ? "Today" : fdate(day)}</div>` : "";
    lastDay = day;
    if (i.type === "voucher") return `${sep}<a class="tl v" href="#/voucher/${i.vid}"><span class="tli">🧾</span><div class="tlb"><div class="tlt">${h(i.title)}</div><div class="meta">in Tally</div></div><div class="end">${drcr(i.amount)}</div></a>`;
    if (i.type === "note") return sep + noteRow(i);
    if (i.type === "task") return `${sep}<div class="tl"><span class="tli">${i.status === "done" ? "✅" : "⏰"}</span><div class="tlb"><div class="tlt">${h(i.title)}</div><div class="meta">Follow-up · ${dueWords(i)}${i.assigned ? " · for " + h(i.assigned) : ""}</div></div></div>`;
    if (i.type === "wa") return `${sep}<a class="tl wa" href="#/crm/chat/${i.number}"><span class="tli">💬</span><div class="tlb"><div class="tlt">${h(i.text || ({ image: "Photo", document: "File", audio: "Voice note" }[i.kind] || i.kind))}</div><div class="meta">WhatsApp · ${i.dir === "in" ? "from them" : i.dir === "echo" ? "from the phone" : "sent" + (i.by ? " by " + h(i.by) : "")} · ${i.at.slice(11, 16)}</div></div></a>`;
    if (i.type === "reminder") return `${sep}<div class="tl"><span class="tli">🔔</span><div class="tlb"><div class="tlt">Payment reminder sent</div><div class="meta">${h(i.by || "")}</div></div></div>`;
    return "";
  };
  const chatNo = d.wa && d.numbers.length ? d.numbers[0] : "";
  el.innerHTML = `${chatNo ? `<div class="actions" style="margin:0 0 10px"><a class="btn wa" href="#/crm/chat/${chatNo}">${ICON.wa}WhatsApp chat</a></div>` : ""}
    <section class="page" style="padding-top:12px">${noteForm("pnf")}</section>
    <div class="setgroup">Follow-ups ${tasksOpen.length ? `<span class="cnt">${tasksOpen.length}</span>` : ""}</div>
    <section class="page">${tasksOpen.map((t) => taskRow(t, { noParty: true })).join("")}
      <details style="padding:0 16px" ${tasksOpen.length ? "" : ""}><summary class="row"><b>+ Add a follow-up</b></summary>${taskForm("ptf", staff, { party })}</details></section>
    <div class="setgroup">Timeline <span class="meta" style="font-weight:400">last ${Math.round((Date.now() - new Date(d.since)) / 864e5)} days</span></div>
    <section class="page tlist" style="padding:4px 16px">${d.items.filter((i) => !(i.type === "task" && i.status === "open")).map(item).join("") || '<div class="empty">Nothing yet.</div>'}</section>
    <p class="hint" style="margin:0 4px 14px">Everything with this party in one place: bills and payments from Tally, your notes and calls, follow-ups${d.wa ? ", WhatsApp messages" : ""} and reminders sent. Notes stay in Bahi; nothing goes to Tally.</p>`;
  wireNoteForm("pnf", { party }, draw);
  wireTaskForm("ptf", { party }, draw);
  wireTasks(el, draw);
  wireNotes(el, draw);
}

/* ---------------------------------------------------------------- festival greetings */
/* the business name without the year Tally often adds to the company ("Demo Traders 2026-27") */
const bizName = () => (S.companies.find((c) => c.id === S.cid)?.name || "").replace(/[\s(\-–]*(FY\s*)?\d{4}\s*[-–/]\s*\d{2,4}\)?\s*$/i, "").trim();
function greetText(f, d, party, tpl) {
  const co = bizName();
  const t = tpl || f.msg || (d.lang === "en" ? d.default_en : d.lang === "both" ? d.default_hi.replace(/\n[^\n]*\n\{company\}$/, "") + "\n\n" + d.default_en : d.default_hi);
  return t.replaceAll("{name}", party || "").replaceAll("{festival_hi}", f.hi).replaceAll("{festival}", f.name).replaceAll("{company}", co);
}
async function crmGreet(head) {
  const d = await api(cpath("greetings", { key: S.gkey || "" }));
  const f = d.festival;
  if (!f) { view.innerHTML = `${head}<section class="page"><div class="empty">No festivals ahead in Bahi's calendar.</div></section>`; return; }
  S.gkey = f.key;
  S.gmsg = S.gmsg || {};
  const tpl = S.gmsg[f.key] ?? greetText(f, d, "{name}");
  const days = Math.round((new Date(f.date + "T00:00") - new Date(iso(new Date()) + "T00:00")) / 864e5);
  const st = (S.gst = S.gst || { who: "active", q: "" });
  let list = d.parties.filter((p) => st.who === "all" ? true : st.who === "sup" ? p.supplier : !p.supplier && (st.who === "cust" || p.active));
  if (st.q) list = list.filter((p) => p.party.toLowerCase().includes(st.q.toLowerCase()));
  list = [...list.filter((p) => p.phone), ...list.filter((p) => !p.phone)];   // those without a mobile number last
  const withPh = list.filter((p) => p.phone), sent = withPh.filter((p) => p.sent).length;
  const cnt = (k) => d.parties.filter((p) => k === "all" ? true : k === "sup" ? p.supplier : !p.supplier && (k === "cust" || p.active)).length;
  view.innerHTML = `${head}
    <div class="festrow" role="group" aria-label="Festival">${d.festivals.slice(0, 12).map((x) => `<button class="fest ${x.key === f.key ? "on" : ""}" data-fk="${x.key}" style="--fc:${x.color}"><span class="fe">${x.emoji}</span><b>${h(x.name)}</b><span>${fdate(x.date).replace(/ \d{4}$/, "")}</span></button>`).join("")}</div>
    <p class="subtitle" style="margin:4px 4px 10px">${f.emoji} <b>${h(f.name)}</b> (${h(f.hi)}) on ${new Date(f.date + "T00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}${days === 0 ? " · <b>today</b>" : days === 1 ? " · tomorrow" : days > 1 ? ` · in ${days} days` : " · yesterday"}</p>
    <section class="page" style="padding:12px 16px">
      <div class="seg gmode" role="tablist" aria-label="Card"><button role="tab" data-gm="design" aria-selected="${S.gmode !== "photo"}">Bahi design</button><button role="tab" data-gm="photo" aria-selected="${S.gmode === "photo"}">Your photo</button></div>
      <div class="gcardwrap"><canvas id="gcard" width="1080" height="1080" aria-label="Greeting card" class="${S.gmode === "photo" ? "drag" : ""}"></canvas></div>
      <div id="gpbox"></div>
      <div class="actions" style="margin:10px 0 4px"><button class="btn primary" id="gshare">${ICON.share}Share card</button><button class="btn" id="gsave">Download</button></div>
      <p class="hint" style="margin:0">Post it on your WhatsApp Status, or send it to a broadcast list in the WhatsApp Business app (free, reaches people who saved your number).</p>
    </section>
    <div class="setgroup">Message</div>
    <section class="page" style="padding:12px 16px"><form class="form" id="gmf" style="padding:0">
      <textarea id="gmsg" rows="7" maxlength="1500">${h(tpl)}</textarea>
      <p class="hint" style="margin:0">{name} becomes each customer's name.</p>
      <div class="actions" style="margin:0">${S.me.owner ? `<button class="btn" type="button" id="gmsave">Save for ${h(f.name)}</button>` : ""}<button class="btn" type="button" id="gcopy">Copy</button><button class="btn" type="button" id="greset">Default</button></div>
      ${S.me.owner ? `<label>Language<select id="glang">${[["hi", "Hindi"], ["en", "English"], ["both", "Hindi and English"]].map(([k, l]) => `<option value="${k}" ${d.lang === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}
    </form></section>
    <div class="setgroup">Send on WhatsApp <span class="cnt">${sent} of ${withPh.length} sent</span></div>
    <div class="toolbar" role="group" aria-label="Who">${[["active", "Bought this year"], ["cust", "All customers"], ["sup", "Suppliers"], ["all", "Everyone"]].map(([k, l]) => `<button class="chip ${st.who === k ? "on" : ""}" data-gw="${k}">${l} <span class="cnt">${cnt(k)}</span></button>`).join("")}</div>
    <input class="search" type="search" id="gq" placeholder="Search party" aria-label="Search party" value="${h(st.q)}">
    <section class="page">${list.slice(0, 400).map((p, i) => `<div class="row"><a class="main" href="#/ledger/${enc(p.party)}"><div class="name">${h(p.party)}</div>
        <div class="meta">${p.phone ? h(p.phone) : "no mobile number in Tally"}${p.sent ? ` · <span class="in">sent${p.sent.by ? " by " + h(p.sent.by) : ""}</span>` : ""}</div></a>
        ${p.phone ? `<div class="end"><a class="btn small wa" data-gi="${i}" href="https://wa.me/91${p.phone}?text=${enc(greetText(f, d, p.party, tpl))}" target="_blank" rel="noopener">${ICON.wa}${p.sent ? "Again" : "Send"}</a></div>` : ""}</div>`).join("") || '<div class="empty">Nobody here.</div>'}</section>
    ${S.me.owner ? greetOwner(d) : ""}
    <p class="hint" style="margin:0 4px 14px">Tap Send for each one: WhatsApp opens with their own message ready, from your own number, at no cost. Sends are marked, so you or your staff can carry on from another phone. Home reminds you three days before each festival.</p>`;
  if (S.gmode === "photo") {
    const ctl = () => { $("#gpbox").innerHTML = photoControls(f); wirePhotoCard(f, ctl); };
    ctl();
  } else drawCard($("#gcard"), f).catch(() => {});
  view.querySelectorAll("[data-gm]").forEach((b) => b.onclick = () => { S.gmode = b.dataset.gm; route(); });
  view.querySelectorAll("[data-fk]").forEach((b) => b.onclick = () => { S.gkey = b.dataset.fk; route(); });
  view.querySelectorAll("[data-gw]").forEach((b) => b.onclick = () => { st.who = b.dataset.gw; route(); });
  $("#gq").onchange = (e) => { st.q = e.target.value.trim(); route(); };
  const ta = $("#gmsg");
  ta.onchange = () => { S.gmsg[f.key] = ta.value; route(); };
  $("#greset").onclick = () => { delete S.gmsg[f.key]; if (f.msg && S.me.owner) { crmPost({ act: "greet_settings", key: f.key, msg: "" }).then(route); } else route(); };
  $("#gcopy").onclick = () => { navigator.clipboard?.writeText(greetText(f, d, "\u0000", ta.value).split("\n").filter((l) => !l.includes("\u0000")).join("\n")).then(() => toast("Copied.")).catch(() => toast("Couldn't copy.")); };
  if ($("#gmsave")) $("#gmsave").onclick = async () => { try { await crmPost({ act: "greet_settings", key: f.key, msg: ta.value }); delete S.gmsg[f.key]; toast("Saved."); route(); } catch (e) { toast(e.message); } };
  if ($("#glang")) $("#glang").onchange = async (e) => { await crmPost({ act: "greet_settings", lang: e.target.value }).catch((x) => toast(x.message)); delete S.gmsg[f.key]; route(); };
  view.querySelectorAll("a[data-gi]").forEach((a) => a.addEventListener("click", () => {
    crmPost({ act: "greet_sent", key: f.key, party: list[+a.dataset.gi].party }).then(() => setTimeout(route, 800)).catch(() => {});
  }));
  const card = (cb) => $("#gcard").toBlob(cb, "image/png");
  $("#gsave").onclick = () => card((b) => { const u = URL.createObjectURL(b), a = document.createElement("a"); a.href = u; a.download = `${f.name} greeting.png`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); });
  $("#gshare").onclick = () => {
    const text = greetText(f, d, "\u0000", ta.value).split("\n").filter((l) => !l.includes("\u0000")).join("\n");
    if (window.BahiAndroid && BahiAndroid.shareImage) { BahiAndroid.shareImage($("#gcard").toDataURL("image/png").split(",")[1], `${f.name} greeting.png`, text); return; }
    card(async (b) => {
      const file = new File([b], `${f.name} greeting.png`, { type: "image/png" });
      try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); return; } } catch (e) { if (e.name === "AbortError") return; }
      $("#gsave").click();
    });
  };
  wireGreetOwner(d);
}
/* the owner's festival list: move a date, switch one off, add an occasion of their own */
function greetOwner(d) {
  return `<details class="page addq" style="padding:0 16px"><summary class="row"><b>Festivals and dates</b></summary>
    <div style="padding:0 0 12px">${d.all.filter((x) => x.date >= iso(new Date(Date.now() - 864e5))).map((x) => `<div class="grow ${x.off ? "off" : ""}"><span>${x.emoji} ${h(x.name)}</span>
      <input type="date" value="${x.date}" data-gd="${x.key}" aria-label="${h(x.name)} date">
      ${x.own ? `<button class="chip" data-gdel="${x.key}">Delete</button>` : `<button class="chip ${x.off ? "" : "on"}" data-goff="${x.key}" data-v="${x.off ? "" : "1"}">${x.off ? "Off" : "On"}</button>`}</div>`).join("")}
    <form class="form" id="gaf" style="padding:12px 0 0"><b>Add your own occasion</b>
      <div class="two"><label>Name<input name="name" required maxlength="60" placeholder="e.g. Shop anniversary"></label><label>Date<input name="date" type="date" required></label></div>
      <label>In Hindi (optional)<input name="hi" maxlength="60" placeholder="e.g. दुकान की वर्षगाँठ"></label>
      <button class="btn primary" type="submit">Add</button></form>
    <p class="hint">Dates are as most of North India keeps them. If your area keeps a festival on another day, change it here.</p></div></details>`;
}
function wireGreetOwner(d) {
  if (!S.me.owner) return;
  view.querySelectorAll("[data-gd]").forEach((i) => i.onchange = async () => {
    const x = d.all.find((y) => y.key === i.dataset.gd);
    try { await crmPost(x.own ? { act: "greet_settings", key: x.key, name: x.name, hi: x.hi === x.name ? "" : x.hi, date: i.value, msg: x.msg } : { act: "greet_settings", key: x.key, date: i.value }); toast("Saved."); } catch (e) { toast(e.message); }
  });
  view.querySelectorAll("[data-goff]").forEach((b) => b.onclick = async () => { await crmPost({ act: "greet_settings", key: b.dataset.goff, off: !!b.dataset.v }).catch((e) => toast(e.message)); route(); });
  view.querySelectorAll("[data-gdel]").forEach((b) => b.onclick = async () => { if (!confirm("Delete this occasion?")) return; await crmPost({ act: "greet_settings", key: b.dataset.gdel, delete: true }).catch((e) => toast(e.message)); route(); });
  $("#gaf").onsubmit = async (e) => {
    e.preventDefault();
    try { await crmPost({ act: "greet_settings", add: true, ...Object.fromEntries(new FormData(e.target)) }); toast("Added."); route(); } catch (err) { toast(err.message); }
  };
}
/* ---------------------------------------------------------------- greeting card on your own photo
   The photo stays on this phone (kept for next time in the browser); nothing is uploaded to the server. */
const GP_SIZES = { square: [1080, 1080, "Square"], post: [1080, 1350, "Post 4:5"], story: [1080, 1920, "Status 9:16"] };
const GP_COLORS = { white: ["#ffffff", "White"], gold: ["#ffd479", "Gold"], black: ["#1d1d1b", "Black"], red: ["#c62828", "Red"] };
const GP_LOGO = { tl: [.14, .1], tc: [.5, .1], tr: [.86, .1], bl: [.14, .9], bc: [.5, .9], br: [.86, .9] };
const GP_MSG = { top: .2, mid: .5, bot: .8 };
function gpState() {
  if (!S.gp) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("bahi.gp") || "{}"); } catch (e) {}
    S.gp = Object.assign({ size: "square", logo: { cx: .86, cy: .1, size: 18, badge: true, on: true }, msg: { cx: .5, cy: .8, size: 64, color: "white", shade: true, name: true, text: "" }, photo: "" }, saved);
    try { S.gp.photo = localStorage.getItem("bahi.gp.photo") || ""; } catch (e) {}
  }
  return S.gp;
}
function gpSave() {
  const { photo, img, boxes, ...rest } = S.gp;
  try { localStorage.setItem("bahi.gp", JSON.stringify(rest)); } catch (e) {}
}
const gpImg = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
let gpLogoImg;
async function gpLogo() {
  if (gpLogoImg === undefined) gpLogoImg = await gpImg(`/api/brand/img?cid=${S.cid}&kind=logo`).catch(() => null);
  return gpLogoImg;
}
function gpWrap(x, text, maxW) {
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const t = line ? line + " " + w : w;
      if (x.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}
async function drawPhotoCard(cv, f) {
  const g = gpState(), [W, H] = GP_SIZES[g.size];
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const x = cv.getContext("2d");
  x.clearRect(0, 0, W, H);
  if (g.photo && !g.img) g.img = await gpImg(g.photo).catch(() => null);
  if (g.img) {   // fill the card, cropping the photo's edges as needed
    const s = Math.max(W / g.img.width, H / g.img.height), w = g.img.width * s, h = g.img.height * s;
    x.drawImage(g.img, (W - w) / 2, (H - h) / 2, w, h);
  } else {
    const gr = x.createLinearGradient(0, 0, W, H); gr.addColorStop(0, f.color); gr.addColorStop(1, "#1a1205");
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    x.fillStyle = "rgba(255,255,255,.8)"; x.font = "500 44px 'Poppins',sans-serif"; x.textAlign = "center";
    x.fillText("Pick a photo below", W / 2, H / 2);
  }
  g.boxes = {};
  // the message
  const m = g.msg, co = bizName();
  const text = (m.text || `${f.hi} की हार्दिक शुभकामनाएँ\nHappy ${f.name}!`).trim();
  x.font = `700 ${m.size}px 'Noto Sans Devanagari','Poppins',sans-serif`;
  const lines = gpWrap(x, text, W * .84), lh = m.size * 1.3;
  const nameSize = Math.round(m.size * .55), nameH = m.name && co ? nameSize * 1.6 : 0;
  const boxH = lines.length * lh + nameH, top = Math.min(H - boxH - 20, Math.max(20, m.cy * H - boxH / 2));
  const boxW = Math.max(...lines.map((l) => x.measureText(l).width), 10);
  const left = Math.min(W - boxW / 2 - 30, Math.max(boxW / 2 + 30, m.cx * W));
  if (m.shade) {   // a soft dark band behind the words so they read on any photo
    const pad = m.size * .6, y0 = top - pad, y1 = top + boxH + pad;
    const sh = x.createLinearGradient(0, y0, 0, y1);
    sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(.25, "rgba(0,0,0,.45)"); sh.addColorStop(.75, "rgba(0,0,0,.45)"); sh.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = sh; x.fillRect(0, y0, W, y1 - y0);
  }
  x.textAlign = "center"; x.textBaseline = "middle";
  x.shadowColor = m.color === "black" ? "rgba(255,255,255,.6)" : "rgba(0,0,0,.55)"; x.shadowBlur = 12;
  x.fillStyle = GP_COLORS[m.color][0];
  lines.forEach((l, i) => x.fillText(l, left, top + lh * (i + .5)));
  if (nameH) {
    x.font = `600 ${nameSize}px 'Poppins',sans-serif`;
    x.fillStyle = m.color === "black" ? "#1d1d1b" : "#ffe3a3";
    x.fillText(co, left, top + lines.length * lh + nameH / 2);
  }
  x.shadowBlur = 0;
  g.boxes.msg = [left - boxW / 2 - 20, top - 20, boxW + 40, boxH + 40];
  // the logo
  const L = g.logo, logo = L.on ? await gpLogo() : null;
  if (logo) {
    const lw0 = W * L.size / 100, s = Math.min(lw0 / logo.width, (H * .25) / logo.height), lw = logo.width * s, lh2 = logo.height * s;
    const pad = L.badge ? Math.round(lw0 * .12) : 0;
    const cx = Math.min(W - lw / 2 - pad - 16, Math.max(lw / 2 + pad + 16, L.cx * W)), cy = Math.min(H - lh2 / 2 - pad - 16, Math.max(lh2 / 2 + pad + 16, L.cy * H));
    if (L.badge) { x.fillStyle = "rgba(255,255,255,.92)"; x.beginPath(); x.roundRect(cx - lw / 2 - pad, cy - lh2 / 2 - pad, lw + pad * 2, lh2 + pad * 2, pad * 1.4); x.fill(); }
    x.drawImage(logo, cx - lw / 2, cy - lh2 / 2, lw, lh2);
    g.boxes.logo = [cx - lw / 2 - pad, cy - lh2 / 2 - pad, lw + pad * 2, lh2 + pad * 2];
  }
}
function photoControls(f) {
  const g = gpState(), L = g.logo, m = g.msg;
  const seg = (name, opts, cur) => `<div class="gpseg" role="group" aria-label="${name}">${opts.map(([v, t]) => `<button type="button" class="chip ${String(cur) === String(v) ? "on" : ""}" data-gp="${name}" data-v="${v}">${t}</button>`).join("")}</div>`;
  const near = (o) => Object.entries(o).find(([, [a, b]]) => Math.abs(a - L.cx) < .02 && Math.abs(b - L.cy) < .02)?.[0];
  const nearM = Object.entries(GP_MSG).find(([, v]) => Math.abs(v - m.cy) < .02 && Math.abs(m.cx - .5) < .02)?.[0];
  return `<div class="gpctl">
    <label class="btn" style="cursor:pointer">${g.photo ? "Change photo" : "Pick a photo"}<input type="file" id="gpfile" accept="image/*" hidden></label>
    <p class="hint" style="margin:0">Drag the logo and the message on the card to place them, or use the buttons. The photo stays on this phone.</p>
    <div class="gprow"><b>Size</b>${seg("size", Object.entries(GP_SIZES).map(([k, v]) => [k, v[2]]), g.size)}</div>
    <div class="gprow"><b>Logo</b>${seg("lpos", [["tl", "↖"], ["tc", "↑"], ["tr", "↗"], ["bl", "↙"], ["bc", "↓"], ["br", "↘"], ["off", "Hide"]], L.on ? near(GP_LOGO) || "" : "off")}
      <label class="gprange">Size<input type="range" min="8" max="40" value="${L.size}" id="gplsize"></label>
      <label class="hchk"><input type="checkbox" id="gpbadge" ${L.badge ? "checked" : ""}> White background behind the logo</label></div>
    <div class="gprow"><b>Message</b>${seg("mpos", [["top", "Top"], ["mid", "Middle"], ["bot", "Bottom"]], nearM || "")}
      <textarea id="gptext" rows="2" maxlength="300" placeholder="${h(`${f.hi} की हार्दिक शुभकामनाएँ\nHappy ${f.name}!`)}">${h(m.text)}</textarea>
      <label class="gprange">Text size<input type="range" min="36" max="120" value="${m.size}" id="gpmsize"></label>
      ${seg("color", Object.entries(GP_COLORS).map(([k, v]) => [k, v[1]]), m.color)}
      <label class="hchk"><input type="checkbox" id="gpshade" ${m.shade ? "checked" : ""}> Dark band behind the words</label>
      <label class="hchk"><input type="checkbox" id="gpname" ${m.name ? "checked" : ""}> Business name under the message</label></div>
  </div>`;
}
function wirePhotoCard(f, redrawCtl) {
  const g = gpState(), cv = $("#gcard");
  const draw = () => drawPhotoCard(cv, f).catch(() => {});
  const ch = (fn, ctl) => () => { fn(); gpSave(); draw(); if (ctl) redrawCtl(); };
  const root = $("#gpbox");
  root.querySelectorAll("[data-gp]").forEach((b) => b.onclick = ch(() => {
    const v = b.dataset.v;
    if (b.dataset.gp === "size") g.size = v;
    if (b.dataset.gp === "lpos") { if (v === "off") g.logo.on = false; else { g.logo.on = true; [g.logo.cx, g.logo.cy] = GP_LOGO[v]; } }
    if (b.dataset.gp === "mpos") { g.msg.cx = .5; g.msg.cy = GP_MSG[v]; }
    if (b.dataset.gp === "color") g.msg.color = v;
  }, true));
  $("#gplsize").oninput = ch(() => { g.logo.size = +$("#gplsize").value; });
  $("#gpmsize").oninput = ch(() => { g.msg.size = +$("#gpmsize").value; });
  $("#gpbadge").onchange = ch(() => { g.logo.badge = $("#gpbadge").checked; });
  $("#gpshade").onchange = ch(() => { g.msg.shade = $("#gpshade").checked; });
  $("#gpname").onchange = ch(() => { g.msg.name = $("#gpname").checked; });
  $("#gptext").oninput = ch(() => { g.msg.text = $("#gptext").value; });
  $("#gpfile").onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      // shrunk to 1600 px on the longer side, kept as a JPEG on this phone
      const raw = await gpImg(URL.createObjectURL(file)), s = Math.min(1, 1600 / Math.max(raw.width, raw.height));
      const c = document.createElement("canvas"); c.width = Math.round(raw.width * s); c.height = Math.round(raw.height * s);
      c.getContext("2d").drawImage(raw, 0, 0, c.width, c.height);
      g.photo = c.toDataURL("image/jpeg", .86); g.img = null;
      try { localStorage.setItem("bahi.gp.photo", g.photo); } catch (err) {}
      draw(); redrawCtl();
    } catch (err) { toast("That picture couldn't be opened."); }
  };
  // drag the logo or the message on the card
  let drag = null;
  const at = (ev) => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) * cv.width / r.width, (ev.clientY - r.top) * cv.height / r.height]; };
  const inBox = (b, [px, py]) => b && px >= b[0] && px <= b[0] + b[2] && py >= b[1] && py <= b[1] + b[3];
  cv.onpointerdown = (ev) => {
    const p = at(ev), what = inBox(g.boxes?.logo, p) ? "logo" : inBox(g.boxes?.msg, p) ? "msg" : null;
    if (!what) return;
    drag = { what, p, cx: g[what].cx, cy: g[what].cy }; cv.setPointerCapture(ev.pointerId); ev.preventDefault();
  };
  cv.onpointermove = (ev) => {
    const p = at(ev);
    cv.style.cursor = drag ? "grabbing" : inBox(g.boxes?.logo, p) || inBox(g.boxes?.msg, p) ? "grab" : "default";
    if (!drag) return;
    g[drag.what].cx = Math.min(1, Math.max(0, drag.cx + (p[0] - drag.p[0]) / cv.width));
    g[drag.what].cy = Math.min(1, Math.max(0, drag.cy + (p[1] - drag.p[1]) / cv.height));
    draw();
  };
  cv.onpointerup = cv.onpointercancel = () => { if (drag) { drag = null; gpSave(); redrawCtl(); } };
  draw();
}

/* the greeting card: festival colours, its name in Hindi and English, the logo and the business name */
async function drawCard(cv, f) {
  const x = cv.getContext("2d"), W = 1080, co = bizName();
  const g = x.createLinearGradient(0, 0, W, W);
  g.addColorStop(0, f.color); g.addColorStop(1, "#1a1205");
  x.fillStyle = g; x.fillRect(0, 0, W, W);
  // soft glowing circles
  for (const [cx, cy, r, a] of [[160, 180, 260, .16], [940, 300, 200, .12], [860, 920, 320, .14], [120, 900, 160, .10]]) {
    const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    rg.addColorStop(0, `rgba(255,220,150,${a * 2})`); rg.addColorStop(1, "rgba(255,220,150,0)");
    x.fillStyle = rg; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
  }
  // a border of small dots
  x.fillStyle = "rgba(255,224,160,.55)";
  for (let i = 60; i <= W - 60; i += 30) for (const [px, py] of [[i, 44], [i, W - 44], [44, i], [W - 44, i]]) { x.beginPath(); x.arc(px, py, 4, 0, 7); x.fill(); }
  x.strokeStyle = "rgba(255,224,160,.7)"; x.lineWidth = 3; x.strokeRect(70, 70, W - 140, W - 140);
  x.textAlign = "center"; x.textBaseline = "middle";
  x.font = "170px 'Noto Color Emoji','Apple Color Emoji','Segoe UI Emoji',sans-serif"; x.fillText(f.emoji, W / 2, 250);
  x.fillStyle = "#ffe3a3"; x.font = "600 54px 'Noto Sans Devanagari','Poppins',sans-serif"; x.fillText("शुभ " + f.hi, W / 2, 405);
  x.fillStyle = "#ffffff"; let fs = 104; x.font = `700 ${fs}px 'Poppins',sans-serif`;
  const title = "Happy " + f.name;
  while (x.measureText(title).width > W - 200 && fs > 50) { fs -= 4; x.font = `700 ${fs}px 'Poppins',sans-serif`; }
  x.fillText(title, W / 2, 510);
  x.fillStyle = "rgba(255,255,255,.85)"; x.font = "400 38px 'Poppins',sans-serif"; x.fillText("Wishing you joy, health and prosperity", W / 2, 595);
  let y = 820;
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `/api/brand/img?cid=${S.cid}&kind=logo`; });
    const s = Math.min(130 / img.height, 260 / img.width), w = img.width * s, hh = img.height * s;
    x.fillStyle = "#fff"; x.beginPath(); x.roundRect(W / 2 - w / 2 - 16, 735 - hh / 2 - 14, w + 32, hh + 28, 20); x.fill();
    x.drawImage(img, W / 2 - w / 2, 735 - hh / 2, w, hh); y = 885;
  } catch (e) {}
  x.fillStyle = "#ffe3a3"; fs = 50; x.font = `600 ${fs}px 'Poppins',sans-serif`;
  while (x.measureText(co).width > W - 200 && fs > 28) { fs -= 2; x.font = `600 ${fs}px 'Poppins',sans-serif`; }
  x.fillText(co, W / 2, y);
}

/* Home: what's waiting in the CRM */
function homeCRM() {
  if (!can("crm") && !can("wa_inbox")) return;
  const go = (c) => {
    const el = $("#crmhome");
    if (!el) return;
    const n = (c.overdue || 0) + (c.today || 0);
    el.innerHTML = (n ? `<a class="newver remind" href="#/crm/tasks"><span class="nv-i">⏰</span><span><b>${n} follow-up${n === 1 ? "" : "s"}${S.me.owner ? "" : " for you"}</b>: ${[c.overdue ? `${c.overdue} overdue` : "", c.today ? `${c.today} for today` : ""].filter(Boolean).join(", ")}</span><span class="chev"></span></a>` : "")
      + (c.festival ? `<a class="newver remind" href="#/crm/greet" data-gk="${c.festival.key}"><span class="nv-i">${c.festival.emoji}</span><span><b>${h(c.festival.name)} ${c.festival.in === 0 ? "today" : c.festival.in === 1 ? "tomorrow" : c.festival.in < 0 ? "was yesterday" : "on " + fdate(c.festival.date).replace(/ \d{4}$/, "")}</b>: send greetings to your customers</span><span class="chev"></span></a>` : "")
      + (c.unread ? `<a class="newver remind" href="#/crm/wa"><span class="nv-i">💬</span><span><b>${c.unread} unread WhatsApp chat${c.unread === 1 ? "" : "s"}</b></span><span class="chev"></span></a>` : "");
  };
  if (can("crm")) api(cpath("crm_counts")).then((c) => { go(c); const a = $("#crmhome [data-gk]"); if (a) a.onclick = () => { S.gkey = a.dataset.gk; }; }).catch(() => {});
  else api("/api/wa/chats").then((r) => go({ unread: r.chats.filter((c) => c.unread).length })).catch(() => {});
}

/* ---------------------------------------------------------------- computer layout, as in Livekeeping's web app
   On a computer: a dark menu down the left with groups that open and close, a top bar with the company, the last
   sync, a search box and your account, and table screens: registers (Sales, Receipt, Purchase ...), Parties,
   Receivables and Payables, and the dashboard cards on Home. Phones keep their own layout. */
const WIDE_MQ = "(min-width: 900px)";
const isWide = () => matchMedia(WIDE_MQ).matches;
const SICON = { dash: "M4 4h7v7H4z M13 4h7v4h-7z M13 10h7v10h-7z M4 13h7v7H4z", sales: "M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21z M10 8h4 M10 12h4",
  purchase: "M4 6h16l-2 9H6z M6 6L5 3H2 M8 20a1 1 0 1 0 0-.1 M17 20a1 1 0 1 0 0-.1", bank: "M4 10h16 M6 10v7 M10 10v7 M14 10v7 M18 10v7 M3 20h18 M12 3l9 5H3z",
  collect: "M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z M4 7l11-3v3 M15 13h5", parties: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18 14.8c1.8.7 3 2.5 3 5.2",
  items: "M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8", gst: "M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h3", reports: "M5 20V10 M10 20V4 M15 20v-7 M20 20V8",
  crm: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M2.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5 M15 8h6 M15 12h6 M17 16h4", mine: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 9l2 2 4-4",
  cal: "M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5 M8 14h3 M8 17h6",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6 M19 12h2 M3 12h2 M12 3v2 M12 19v2 M17 7l1.4-1.4 M5.6 18.4L7 17 M17 17l1.4 1.4 M5.6 5.6L7 7",
  backup: "M7 18a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.5 1.5A3.8 3.8 0 0 1 17.5 18z M12 11v5 M9.5 13.5L12 11l2.5 2.5" };
const sideIcon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SICON[k] || SICON.dash}"/></svg>`;
function sideMenu() {
  const acc = can("accounts"), vch = can("vouchers"), stk = can("stock"), own = S.me.owner;
  return [
    { t: "Dashboard", href: "#/", ic: "dash" },
    { t: "Sales", ic: "sales", items: [["Sales", "#/reg/sales", vch], ["Credit Note", "#/reg/credit", vch], ["Receipt", "#/reg/receipt", vch], ["Receivables", "#/outs/receivable", can("dues")],
      ["Sales Order", "#/reg/order", vch], ["Delivery Note", "#/reg/dnote", vch], ["Quotations", "#/quotes", can("e_sales") || can("e_order")]] },
    { t: "Purchase", ic: "purchase", items: [["Purchase", "#/reg/purchase", vch], ["Debit Note", "#/reg/debit", vch], ["Payment", "#/reg/payment", vch], ["Payables", "#/outs/payable", can("dues")],
      ["Purchase Order", "#/reg/porder", vch], ["Receipt Note", "#/reg/rnote", vch], ["Supplier schemes", "#/schemes", acc]] },
    { t: "Cash & Bank", ic: "bank", items: [["Cash and bank", "#/cashbook", acc], ["Bank reconciliation", "#/brs", acc], ["Cheques", "#/cheques", acc], ["Cash flow", "#/cashflow", acc]] },
    { t: "Collect Payments", href: "#/collect", ic: "collect", ok: can("dues") },
    { t: "Parties", href: "#/partylist", ic: "parties", ok: canLedgers() },
    { t: "Items", ic: "items", items: [["Stock summary", "#/stock", stk], ["Godowns", "#/godowns", stk], ["Reorder", "#/reorder", stk], ["Stock count", "#/count", stk], ["Price list", "#/pricelist", stk], ["Barcode labels", "#/labels", stk]] },
    { t: "GST", ic: "gst", items: [["GSTR-1", "#/gstr1", acc], ["GSTR-3B", "#/gstr3b", acc], ["e-Invoice and e-Way", "#/einvoice", acc], ["TDS", "#/tds", acc]] },
    { t: "Reports", ic: "reports", items: [["All reports", "#/reports", true], ["Analysis", "#/dash", acc], ["Day Book", "#/daybook", vch], ["Ledgers", "#/parties", canLedgers()],
      ["Balance Sheet", "#/bs", acc], ["Profit & Loss", "#/pl", acc], ["Trial Balance", "#/tb", acc], ["Sales overview", "#/so/month", acc]] },
    { t: "CRM", href: "#/crm", ic: "crm", ok: can("crm") || can("wa_inbox") },
    { t: "My Entries", ic: "mine", items: [["My Vouchers", "#/vouchers", vch, "mine"], ["Entries from phone", "#/entries", own || entryKinds().length > 0],
      ["Changed in Tally", "#/changes", own], ["Staff activity", "#/activity", own]] },
    { t: "Licenses & renewals", href: "#/renewals", ic: "cal", ok: own },
    { t: "Configurations", href: "#/settings", ic: "gear", ok: own },
    { t: "Data Backup", href: "#/settings/backups", ic: "backup", ok: own },
  ];
}
function renderSide() {
  const el = $("#sidenav");
  if (!el || !S.me) return;
  let open = {};
  try { open = JSON.parse(localStorage.getItem("sideopen") || "{}"); } catch (e) {}
  const link = (t, href, ic, extra = "") => `<a href="${href}" data-sh="${href}" ${extra}>${ic ? sideIcon(ic) : ""}<span>${h(t)}</span></a>`;
  el.innerHTML = (CREATE().length ? `<button class="sidecreate" type="button" id="sidecreate">${ICON.plus}Create Vouchers</button>` : "") + sideMenu().map((g) => {
    if (!g.items) return g.ok === false ? "" : link(g.t, g.href, g.ic);
    const its = g.items.filter((x) => x[2]);
    if (!its.length) return "";
    return `<div class="sgrp${open[g.t] ? " open" : ""}" data-g="${h(g.t)}"><button class="sgh" type="button" aria-expanded="${!!open[g.t]}">${sideIcon(g.ic)}<span>${h(g.t)}</span><span class="scar" aria-hidden="true"></span></button>
      <div class="sgi">${its.map(([t, href, , m]) => link(t, href, "", m ? 'data-mine="1"' : "")).join("")}</div></div>`;
  }).join("");
  el.querySelectorAll(".sgh").forEach((b) => b.onclick = () => {
    const g = b.parentElement, on = !g.classList.contains("open");
    g.classList.toggle("open", on); b.setAttribute("aria-expanded", String(on));
    try { const o = JSON.parse(localStorage.getItem("sideopen") || "{}"); o[g.dataset.g] = on; localStorage.setItem("sideopen", JSON.stringify(o)); } catch (e) {}
  });
  el.querySelectorAll("[data-mine]").forEach((a) => a.addEventListener("click", () => { S.vsrc = "app"; S.vflt = ""; }));
  const cb = $("#sidecreate");
  if (cb) cb.onclick = openEntryChooser;
  markSide();
}
function markSide() {
  const hs = location.hash || "#/";
  let best = null, bl = 0;
  document.querySelectorAll("#sidenav a[data-sh]").forEach((a) => {
    const s = a.dataset.sh;
    const m = s === "#/" ? ["#/", "#", ""].includes(hs) : hs === s || hs.startsWith(s + "/") || hs.startsWith(s + "?");
    a.classList.remove("on"); a.removeAttribute("aria-current");
    if (m && s.length > bl) { best = a; bl = s.length; }
  });
  if (!best) return;
  best.classList.add("on"); best.setAttribute("aria-current", "page");
  const g = best.closest(".sgrp");
  if (g && !g.classList.contains("open")) { g.classList.add("open"); g.querySelector(".sgh").setAttribute("aria-expanded", "true"); }
}
function wireTopSearch() {
  const q = $("#topq");
  if (!q) return;
  q.oninput = () => {
    S.fq = q.value;
    if (location.hash !== "#/find") { location.hash = "#/find"; return; }
    const f = $("#fq"); if (f) f.value = S.fq;
    clearTimeout(findTimer); findTimer = setTimeout(() => findRun().catch(fail), 220);
  };
  q.onkeydown = (e) => { if (e.key === "Escape") { q.value = ""; S.fq = ""; q.blur(); } };
}

/* a table that reads well on a computer and folds into cards on a phone. cols: [{t, w, r (right), cls}];
   rows: [{href, cells: [html]}]. Links and buttons inside a row work on their own; a click elsewhere opens href. */
function dtable(cols, rows, empty = "Nothing here.") {
  const tpl = cols.map((c) => c.w || "minmax(0, 1fr)").join(" ");
  return `<div class="dtable" role="table" style="--cols:${tpl}"><div class="dth" role="row">${cols.map((c) => `<span role="columnheader" class="${c.r ? "r" : ""}">${c.t}</span>`).join("")}</div>
    ${rows.map((r) => `<div class="dtr${r.href ? " go" : ""}${r.cls ? " " + r.cls : ""}" role="row" ${r.href ? `data-href="${h(r.href)}" tabindex="0"` : ""}>${r.cells.map((x, i) =>
      `<span role="cell" class="${cols[i].r ? "r" : ""} ${cols[i].cls || ""}" data-l="${h(cols[i].t)}">${x ?? ""}</span>`).join("")}</div>`).join("")}
    ${rows.length ? "" : `<div class="empty">${empty}</div>`}</div>`;
}
document.addEventListener("click", (ev) => {
  const r = ev.target.closest && ev.target.closest(".dtr[data-href]");
  if (!r || ev.target.closest("a, button, input, select, label")) return;
  location.hash = r.dataset.href;
});
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Enter") return;
  const r = ev.target.closest && ev.target.closest(".dtr[data-href]");
  if (r && ev.target === r) location.hash = r.dataset.href;
});
function deskHead(title, sub, acts = "") {
  return `<div class="dhead"><div><h1 class="title">${title}</h1>${sub ? `<div class="dsub">${sub}</div>` : ""}</div><div class="dacts">${acts}</div></div>`;
}
const dayLabel = (d) => d ? `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(2, 4)}` : "";

/* registers: Sales, Credit Note, Receipt ... by month, by bill or by party */
const REG = { sales: "Sales", credit: "Credit Note", receipt: "Receipt", order: "Sales Order", dnote: "Delivery Note", purchase: "Purchase", debit: "Debit Note",
  payment: "Payment", porder: "Purchase Order", rnote: "Receipt Note", journal: "Journal", contra: "Contra" };
async function vReg(kind, how, month) {
  setTitle(false);
  if (!REG[kind]) kind = "sales";
  how = ["month", "bill", "ledger"].includes(how) ? how : "month";
  const base = REG[kind];
  if (S.regk !== kind) { S.regk = kind; S.regq = ""; }
  let pp = periodParams();
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split("-").map(Number);
    pp = { from: `${month}-01`, to: iso(new Date(Date.UTC(y, m, 0))) };
  } else month = "";
  const add = ENTRY[kind] && can(ENTRY[kind][1]) ? `<a class="btn primary" href="#/new/${kind}">${ICON.plus}Add New</a>` : "";
  const mo = await api(cpath("vmonths", { type: base, ...periodParams() }));
  const tabs = `<div class="seg dseg" role="tablist">${[["month", "Month"], ["bill", "Bill"], ["ledger", "Ledger"]].map(([k, l]) =>
    `<a role="tab" href="#/reg/${kind}/${k}" aria-selected="${k === how}">${l}</a>`).join("")}</div>`;
  const head = deskHead(h(base), `<b class="dtot">${rupees(mo.v)}</b> · ${nf0.format(mo.n)} voucher${mo.n === 1 ? "" : "s"}`,
    `${excelBtn("vouchers", { type: base, ...pp })}${add}`);
  let body = "";
  if (how === "month") {
    const max = Math.max(1, ...mo.months.map((x) => Math.abs(x.v)));
    body = dtable([{ t: "Month" }, { t: "Vouchers", w: "120px", r: true }, { t: "", w: "minmax(0, 1.2fr)", cls: "hidem" }, { t: "Amount", w: "170px", r: true }],
      mo.months.map((x) => ({ href: `#/reg/${kind}/bill/${x.m}`, cells: [`<b>${monthName(x.m)}</b>`, nf0.format(x.n),
        `<span class="dbar"><span style="width:${Math.max(1, Math.abs(x.v) / max * 100).toFixed(1)}%"></span></span>`, rupees(x.v)] })),
      `No ${h(base.toLowerCase())} vouchers in this period.`);
    view.innerHTML = `${head}<div class="dbar2">${tabs}${periodBar(mo.from, mo.to)}</div><section class="page dcard">${body}</section>`;
    wirePeriod(mo.from, mo.to);
    return;
  }
  if (how === "ledger") {
    const d = await api(cpath("vparties", { type: base, ...pp, q: S.regq }));
    body = dtable([{ t: "Party" }, { t: "Vouchers", w: "100px", r: true }, { t: "Last", w: "120px", r: true }, { t: "Amount", w: "160px", r: true }, { t: "Closing balance", w: "180px", r: true }, { t: "", w: "120px", cls: "acts" }],
      d.parties.map((p) => ({ href: `#/ledger/${enc(p.party)}`, cells: [`<b>${h(p.party || "(no party)")}</b>`, nf0.format(p.n), dayLabel(p.last), rupees(p.v), drcr(p.closing), p.party ? ledActs(p.party) : ""] })),
      "No parties in this period.");
    view.innerHTML = `${head}<div class="dbar2">${tabs}${periodBar(mo.from, mo.to)}</div>
      <section class="page dcard"><div class="dtools"><input class="dsearch" id="regq" type="search" placeholder="Search party" value="${h(S.regq)}" aria-label="Search party"></div>${body}</section>`;
  } else {
    const d = await api(cpath("vouchers", { type: base, ...pp, q: S.regq }));
    let rows = d.vouchers.slice(), total = d.total;
    const cols = [{ t: "Date", w: "110px" }, { t: "Name" }, { t: "Voucher Type", w: "minmax(0, .7fr)" }, { t: "Voucher No.", w: "130px" }, { t: "Amount", w: "150px", r: true }, { t: "Status", w: "110px" }, { t: "", w: "96px", cls: "acts" }];
    const draw = () => {
      $("#regbody").innerHTML = dtable(cols, rows.map((v) => ({ href: `#/voucher/${v.id}`, cls: v.status ? "dim" : "", cells: [dayLabel(v.date), `<b>${h(v.party || cleanNarr(v.narration) || v.vtype)}</b>`,
        h(v.vtype), h(v.number), rupees(v.amount), v.status ? badge(v.status) : appBy(v) ? appBadge(v) : '<span class="dok">Saved</span>', vActs(v)] })), `No ${h(base.toLowerCase())} vouchers here.`)
        + (rows.length < total ? `<button class="row more" id="regmore">Load ${Math.min(200, total - rows.length)} more (${nf0.format(rows.length)} of ${nf0.format(total)})</button>` : "");
      const mb = $("#regmore");
      if (mb) mb.onclick = async () => { mb.disabled = true; const x = await api(cpath("vouchers", { type: base, ...pp, q: S.regq, offset: rows.length })); rows = rows.concat(x.vouchers); total = x.total; draw(); };
    };
    view.innerHTML = `${head}<div class="dbar2">${tabs}${month ? `<div class="periodbar"><span class="plabel">Month</span><a class="chip on" href="#/reg/${kind}/month">${monthName(month)} ✕</a></div>` : periodBar(mo.from, mo.to)}</div>
      <section class="page dcard"><div class="dtools"><input class="dsearch" id="regq" type="search" placeholder="Search party, voucher no. or amount" value="${h(S.regq)}" aria-label="Search vouchers"></div><div id="regbody"></div></section>`;
    draw();
  }
  if (!month) wirePeriod(mo.from, mo.to);
  const q = $("#regq");
  if (q) q.onkeydown = (e) => { if (e.key === "Enter") { S.regq = q.value.trim(); route(); } };
  if (q) q.onsearch = () => { if (!q.value && S.regq) { S.regq = ""; route(); } };
}

/* Receivables and Payables: one row a party, with credit days and how long they usually take to pay */
const OUTF = { all: ["All", () => true], overdue: ["Overdue", (p) => p.overdue > 0.5], today: ["Due today", (p) => p.due_today > 0.5],
  notdue: ["Not due", (p) => p.amount - p.overdue > 0.5 && p.overdue <= 0.5], nomobile: ["Mobile missing", (p) => !p.mobile], onacc: ["On account", (p) => p.amount < -0.5] };
async function vOuts(kind, flt) {
  setTitle(false);
  kind = kind === "payable" ? "payable" : "receivable";
  flt = OUTF[flt] ? flt : "all";
  const rec = kind === "receivable", d = await api(cpath("desk_dues", { kind }));
  const q = (S.outq || "").toLowerCase();
  const list = d.parties.filter(OUTF[flt][1]).filter((p) => !q || p.name.toLowerCase().includes(q));
  const tile = (l, v, cls = "") => `<div class="dtile ${cls}"><div class="l">${l}</div><div class="v">${rupees(v, false)}</div></div>`;
  const cnt = (k) => d.parties.filter(OUTF[k][1]).length;
  view.innerHTML = `${deskHead(rec ? "Receivables" : "Payables", `${d.parties.length} ${rec ? "customers" : "suppliers"}`,
      `<a class="btn" href="${cpath("outstanding_pdf", { kind })}" target="_blank" rel="noopener">${ICON.view}View PDF</a>${excelBtn("outstanding", { kind })}<a class="btn" href="#/dues/${kind}">Bill-wise</a>${rec && can("dues") ? '<a class="btn primary" href="#/collect">Collect payments</a>' : ""}`)}
    <div class="dtiles">${tile(rec ? "Total receivable" : "Total payable", d.total)}${tile("Overdue", d.overdue, "bad")}${tile("Due today", d.due_today)}${tile("Not due", d.not_due, "ok")}</div>
    <section class="page dcard"><div class="dtools"><div class="toolbar" role="group" aria-label="Show">${Object.entries(OUTF).filter(([k]) => k !== "onacc" || cnt(k)).map(([k, [l]]) =>
      `<a class="chip ${k === flt ? "on" : ""}" href="#/outs/${kind}/${k}">${l} <span class="cnt">${cnt(k)}</span></a>`).join("")}</div>
      <input class="dsearch" id="outq" type="search" placeholder="Search ${rec ? "customer" : "supplier"}" value="${h(S.outq || "")}" aria-label="Search"></div>
    ${dtable([{ t: rec ? "Customer" : "Supplier" }, { t: "Outstanding", w: "150px", r: true }, { t: "Overdue", w: "150px", r: true }, { t: "Credit days", w: "105px", r: true }, { t: "Avg pay days", w: "115px", r: true }, { t: "Bills", w: "70px", r: true }, { t: "", w: "158px", cls: "acts" }],
      list.map((p) => ({ href: `#/ledger/${enc(p.name)}`, cells: [`<b>${h(p.name)}</b>${!p.mobile ? ' <span class="dwarn" title="No mobile number in Tally">No mobile</span>' : ""}`,
        rupees(p.amount), p.overdue > 0.5 ? `<span class="od">${rupees(Math.min(p.overdue, Math.max(p.amount, 0)))}</span>` : "–", p.credit_days ?? "–",
        p.avg_days == null ? "–" : `<span class="${p.credit_days != null && p.avg_days > p.credit_days ? "od" : ""}">${p.avg_days}</span>`, p.bills,
        `<span class="rowacts"><button class="ra wa" data-lshare="${h(p.name)}" aria-label="Share statement on WhatsApp">${RICON.wa}</button>
          <a class="ra pdf" href="${cpath("outstanding_pdf", { kind, name: p.name })}" target="_blank" rel="noopener" aria-label="Pending bills PDF" title="Pending bills PDF">${RICON.pdf}</a>
          <button class="ra" data-lmail="${h(p.name)}" data-kind="outstanding" data-side="${kind}" aria-label="Email pending bills" title="Email pending bills">${RICON.mail}</button>
          <a class="ra" href="#/ledger/${enc(p.name)}" aria-label="Open ledger">${RICON.stmt}</a></span>`] })),
      "Nobody here.")}</section>
    <p class="hint">Average pay days: how many days, on average, the ${rec ? "customer" : "supplier"} has taken to settle a bill, oldest bill first, from their ledger in Tally. In red when slower than their credit days.</p>`;
  const s = $("#outq");
  s.oninput = () => { S.outq = s.value; clearTimeout(S.outt); S.outt = setTimeout(() => { const pos = s.selectionStart; vOuts(kind, flt).then(() => { const x = $("#outq"); x.focus(); x.setSelectionRange(pos, pos); }); }, 250); };
}

/* Parties: customers and suppliers in one table */
const PARTYF = { all: ["All", () => true], active: ["Recent active", (p) => p.active], debtors: ["Sundry Debtors", (p) => p.debtor], creditors: ["Sundry Creditors", (p) => !p.debtor],
  nomobile: ["Mobile missing", (p) => !p.mobile] };
async function vPartyList(flt) {
  setTitle(false);
  flt = PARTYF[flt] ? flt : "all";
  const d = await api(cpath("desk_parties"));
  const q = (S.plq || "").toLowerCase();
  const list = d.parties.filter(PARTYF[flt][1]).filter((p) => !q || p.name.toLowerCase().includes(q) || (p.gstin || "").toLowerCase().includes(q));
  const add = ENTRY.party && can(ENTRY.party[1]) ? `<a class="btn primary" href="#/new/party">${ICON.plus}Add New</a>` : "";
  view.innerHTML = `${deskHead("Parties", `${d.parties.length} customers and suppliers`, `<a class="btn" href="#/parties">All ledgers</a>${add}`)}
    <div class="dtiles"><a class="dtile ok" href="#/outs/receivable"><div class="l">Receivables</div><div class="v">${rupees(d.receivable, false)}</div></a>
      <a class="dtile bad" href="#/outs/payable"><div class="l">Payables</div><div class="v">${rupees(d.payable, false)}</div></a></div>
    <section class="page dcard"><div class="dtools"><div class="toolbar" role="group" aria-label="Show">${Object.entries(PARTYF).map(([k, [l, f]]) =>
      `<a class="chip ${k === flt ? "on" : ""}" href="#/partylist/${k}">${l} <span class="cnt">${d.parties.filter(f).length}</span></a>`).join("")}</div>
      <input class="dsearch" id="plq" type="search" placeholder="Search name or GSTIN" value="${h(S.plq || "")}" aria-label="Search"></div>
    ${dtable([{ t: "Name" }, { t: "Group", w: "minmax(0, .6fr)" }, { t: "Last sold / bought", w: "135px" }, { t: "Credit limit", w: "120px", r: true }, { t: "Credit days", w: "95px", r: true }, { t: "Closing balance", w: "160px", r: true }, { t: "", w: "120px", cls: "acts" }],
      list.map((p) => ({ href: `#/ledger/${enc(p.name)}`, cells: [`<b>${h(p.name)}</b>${p.gstin ? `<div class="meta">${h(p.gstin)}</div>` : ""}`, h(p.group), dayLabel(p.last) || "–",
        p.credit_limit ? rupees(p.credit_limit, false) : "–", p.credit_days ?? "–", drcr(p.closing), ledActs(p.name)] })), "No parties match.")}</section>`;
  const s = $("#plq");
  s.oninput = () => { S.plq = s.value; clearTimeout(S.plt); S.plt = setTimeout(() => { const pos = s.selectionStart; vPartyList(flt).then(() => { const x = $("#plq"); x.focus(); x.setSelectionRange(pos, pos); }); }, 250); };
}

/* Home on a computer: the dashboard cards */
const AGECOL = ["#4caf1d", "#9ccc3c", "#f2c14e", "#f08a3c", "#e0533a", "#a8231a"];
function gstDue() {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const next = (day) => { const d = new Date(t.getFullYear(), t.getMonth(), day); if (d < t) d.setMonth(d.getMonth() + 1); return d; };
  return [["TDS / TCS payment", 7], ["GSTR-1 (monthly)", 11], ["GSTR-3B (monthly)", 20]].map(([l, day]) => {
    const d = next(day), n = Math.round((d - t) / 864e5);
    return `<div class="drow"><span>${l}</span><span class="dmeta">${d.getDate()} ${MON[d.getMonth()]}</span><b class="${n <= 3 ? "od" : ""}">${n === 0 ? "Today" : `in ${n} day${n === 1 ? "" : "s"}`}</b></div>`;
  }).join("");
}
function donut(parts, colors) {
  const tot = parts.reduce((s, x) => s + Math.max(0, x), 0) || 1, R = 15.9155;
  let off = 25;
  return `<svg viewBox="0 0 42 42" class="donut" aria-hidden="true"><circle cx="21" cy="21" r="${R}" fill="none" stroke="var(--lk-line)" stroke-width="6"/>${parts.map((x, i) => {
    const p = Math.max(0, x) / tot * 100; const c = `<circle cx="21" cy="21" r="${R}" fill="none" stroke="${colors[i]}" stroke-width="6" stroke-dasharray="${p.toFixed(2)} ${(100 - p).toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}"/>`;
    off -= p; return p > 0 ? c : ""; }).join("")}</svg>`;
}
async function deskHome() {
  const el = $("#deskhome");
  if (!el || !isWide() || !can("accounts")) return;
  const at = location.hash, cid = S.cid;
  if (S.deskc && S.deskc.cid === cid) deskDraw(S.deskc.d);       // last figures at once, fresh ones when they come
  let d;
  try { d = await api(cpath("desk")); } catch (e) { if (!$("#deskhome .page")) document.body.classList.remove("deskon"); return; }
  S.deskc = { cid, d };
  if (location.hash !== at || !$("#deskhome")) return;
  deskDraw(d);
}
function deskDraw(d) {
  const el = $("#deskhome");
  if (!el) return;
  const s = d.summary, a = d.attention;
  const pct = (p) => p == null ? "" : `<span class="dpct ${p >= 0 ? "up" : "down"}">${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}% vs last month</span>`;
  const mx = Math.max(1, ...d.months.map((m) => Math.max(m.sales, m.receipt)));
  const ageTot = d.ages.reduce((t, x) => t + x.amount, 0);
  const TOP = [["customers", "Customers"], ["suppliers", "Suppliers"], ["items_qty", "Items sold by qty"], ["items_value", "Items sold by value"]];
  S.dtop = S.dtop || "customers"; S.dday = S.dday || d.today;
  const yest = Object.keys(d.days).find((k) => k !== d.today);
  const topList = () => {
    const rows = d.top[S.dtop] || [], m = Math.max(1, ...rows.map((r) => S.dtop === "items_qty" ? r.qty : r.value));
    return rows.map((r, i) => `<a class="dtop" href="${S.dtop.startsWith("items") ? `#/item/${enc(r.name)}` : `#/ledger/${enc(r.name)}`}"><span class="n">${i + 1}</span><span class="nm">${h(r.name)}
      <span class="dbar"><span style="width:${((S.dtop === "items_qty" ? r.qty : r.value) / m * 100).toFixed(1)}%"></span></span></span>
      <b>${S.dtop === "items_qty" ? qty(r.qty, r.unit) : short(r.value)}</b></a>`).join("") || '<div class="empty">Nothing yet.</div>';
  };
  const dayList = () => {
    const rows = d.days[S.dday] || [];
    return rows.map((r) => `<a class="drow" href="#/daybook?type=${enc(r.base)}"><span>${h(r.base)}</span><span class="dmeta">${r.count} voucher${r.count === 1 ? "" : "s"}</span><b>${rupees(r.amount, false)}</b></a>`).join("")
      || `<div class="empty">No vouchers ${S.dday === d.today ? "today" : "yesterday"}.</div>`;
  };
  el.innerHTML = `
    <section class="page dcard dsum"><div class="dct">Summary <span class="dmeta">as on today</span></div><div class="dsumrow">
      <a href="#/cashbook"><span>Cash</span><b>${short(s.cash)}</b></a><a href="#/cashbook"><span>Bank</span><b>${short(s.bank)}</b></a>
      <a href="#/stock"><span>Inventory</span><b>${short(s.inventory)}</b></a><a href="#/outs/receivable"><span>Receivables</span><b>${short(s.receivable)}</b></a>
      <a href="#/outs/payable"><span>Payables</span><b>${short(s.payable)}</b></a></div></section>
    <section class="page dcard datt"><div class="dct">Worth a look</div>
      <a class="drow" href="#/lost"><span>Inactive customers</span><span class="dmeta">stopped buying</span><b>${a.inactive_customers}</b></a>
      <a class="drow" href="#/analysis/slow"><span>Inactive stock</span><span class="dmeta">no movement in 90 days${a.idle_value ? ` · ${short(a.idle_value)}` : ""}</span><b>${a.inactive_stock}</b></a>
      <a class="drow" href="#/outs/receivable/nomobile"><span>Payment reminders</span><span class="dmeta">customers who owe, mobile missing</span><b>${a.no_mobile}</b></a>
      <div class="drow"><span>Email missing</span><span class="dmeta">customers who owe</span><b>${a.no_email}</b></div></section>
    <section class="page dcard dsr"><div class="dct">Sales &amp; Receipt <span class="dmeta">last 12 months</span></div>
      <div class="dsrh"><a href="#/reg/sales"><span>Sales this month</span><b>${short(d.sales_month)}</b>${pct(d.sales_pct)}</a>
        <a href="#/reg/receipt"><span>Receipt this month</span><b>${short(d.receipt_month)}</b>${pct(d.receipt_pct)}</a></div>
      <div class="dchart">${d.months.map((m) => `<div class="dcol" title="${monthName(m.month)}: sales ${rupees(m.sales, false)}, receipts ${rupees(m.receipt, false)}">
        <div class="dbars"><span class="s" style="height:${(Math.max(0, m.sales) / mx * 100).toFixed(1)}%"></span><span class="r" style="height:${(m.receipt / mx * 100).toFixed(1)}%"></span></div>
        <span class="dml">${MON[+m.month.slice(5) - 1]}</span></div>`).join("")}</div>
      <div class="dleg"><span><i class="s"></i>Sales</span><span><i class="r"></i>Receipt</span></div></section>
    <section class="page dcard drec"><div class="dct">Receivables <a href="#/outs/receivable">View all</a></div>
      <div class="ddon">${donut(d.ages.map((x) => x.amount), AGECOL)}<div class="ddc"><span>Total</span><b>${short(ageTot)}</b></div></div>
      <div class="dlegs">${d.ages.map((x, i) => `<div><i style="background:${AGECOL[i]}"></i><span>${x.label}</span><b>${short(x.amount)}</b></div>`).join("")}</div>
      <div class="dproj"><a href="#/outs/receivable/overdue"><span>Total overdue</span><b class="od">${short(d.overdue)}</b></a><a href="#/duedates"><span>Due in 15 days</span><b>${short(d.due15)}</b></a><a href="#/duedates"><span>Due in 16 to 60 days</span><b>${short(d.due60)}</b></a></div></section>
    <section class="page dcard dtopc"><div class="dct">Top 10</div><div class="dtabs" role="tablist">${TOP.map(([k, l]) => `<button role="tab" data-dt="${k}" aria-selected="${k === S.dtop}">${l}</button>`).join("")}</div><div id="dtopl">${topList()}</div></section>
    <section class="page dcard ddb"><div class="dct">Day Book <a href="#/daybook">Open</a></div><div class="dtabs" role="tablist"><button role="tab" data-dd="${d.today}" aria-selected="${S.dday === d.today}">Today</button>${yest ? `<button role="tab" data-dd="${yest}" aria-selected="${S.dday === yest}">Yesterday</button>` : ""}</div><div id="ddl">${dayList()}</div>
      <div class="dct" style="margin-top:14px">GST and TDS due dates</div>${gstDue()}<p class="hint" style="margin:6px 0 0">Usual dates for monthly filers; check the portal for extensions.</p></section>`;
  document.body.classList.add("deskon");
  el.querySelectorAll("[data-dt]").forEach((b) => b.onclick = () => { S.dtop = b.dataset.dt; el.querySelectorAll("[data-dt]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); $("#dtopl").innerHTML = topList(); });
  el.querySelectorAll("[data-dd]").forEach((b) => b.onclick = () => { S.dday = b.dataset.dd; el.querySelectorAll("[data-dd]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); $("#ddl").innerHTML = dayList(); });
}

/* ---------------------------------------------------------------- supplier schemes
   Targets a supplier gives for buying from them in a period ("500 bags by 30 June, ₹10 a bag back"). Bahi counts
   the purchases in Tally (returns taken off) and shows what is left to buy and the reward earned. */
const PERLBL = { unit: "per unit", pct: "% of purchase", flat: "fixed amount" };
const nfq3 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
function schemeGot(s, n) { return s.measure === "value" ? rupees(n, false) : `${nfq3.format(n)}${s.unit ? " " + h(s.unit) : ""}`; }
function slabText(sl, s) {
  return `${s.measure === "value" ? rupees(sl.target, false) : nfq3.format(sl.target) + (s.unit ? " " + h(s.unit) : "")} → ${sl.per === "pct" ? sl.reward + "% back" : sl.per === "unit" ? "₹" + nf2.format(sl.reward) + (s.unit ? " a " + h(s.unit) : " each") : "₹" + nf2.format(sl.reward)}`;
}
function schemeBar(s) {
  const top = s.top || 1;
  const marks = s.slabs.map((sl) => `<span class="smark${s.got >= sl.target ? " hit" : ""}" style="left:${Math.min(100, sl.target / top * 100).toFixed(1)}%" title="${slabText(sl, s).replace(/<[^>]+>/g, "")}"></span>`).join("");
  return `<div class="sbar" role="img" aria-label="${s.pct}% of the top target"><span class="sfill" style="width:${Math.min(100, s.got / top * 100).toFixed(1)}%"></span>${marks}</div>`;
}
const SSTATE = { running: ["Running", "ok"], upcoming: ["Not started", ""], ended: ["Ended", "dim"] };
function schemeLine(s) {
  if (s.state === "upcoming") return `Starts ${fdate(s.from)}`;
  if (!s.next) return `<b class="good">Top target reached</b>`;
  if (s.state === "ended") return `Ended ${schemeGot(s, s.need)} short of the next target`;
  return `<b>${schemeGot(s, s.need)} more</b> in ${s.days_left} day${s.days_left === 1 ? "" : "s"}${s.per_day ? ` (about ${schemeGot(s, s.measure === "value" ? Math.ceil(s.per_day) : Math.ceil(s.per_day * 10) / 10)} a day)` : ""}`;
}
async function vSchemes() {
  setTitle(false);
  const d = await api(cpath("schemes"));
  const own = S.me.owner;
  view.innerHTML = `${deskHead("Supplier schemes", "Targets and rewards from your suppliers, counted from the purchases in Tally", own ? `<a class="btn primary" href="#/schemes/new">${ICON.plus}New scheme</a>` : "")}
    ${d.schemes.length ? d.schemes.map((s) => { const [st, cls] = SSTATE[s.state]; return `<a class="page scard" href="#/schemes/${s.id}">
      <div class="sch"><b>${h(s.name)}</b><span class="gtag ${cls}">${st}</span></div>
      <div class="meta">${s.supplier ? h(s.supplier) : "Any supplier"} · ${fdate(s.from)} to ${fdate(s.to)}${s.items.length || s.groups.length ? ` · ${[...s.groups, ...s.items].slice(0, 3).map(h).join(", ")}${s.items.length + s.groups.length > 3 ? "…" : ""}` : ""}</div>
      ${schemeBar(s)}
      <div class="srow"><span>Bought <b>${schemeGot(s, s.got)}</b>${s.mixed_units ? ' <span class="dwarn" title="The items are in different units; only the main unit is counted">mixed units</span>' : ""}</span><span>${schemeLine(s)}</span></div>
      <div class="srow"><span>Earned <b class="good">${rupees(s.earned, false)}</b>${s.next_reward ? ` · ${rupees(s.next_reward, false)} at the next target` : ""}</span>${s.claim.status ? `<span class="gtag ${s.claim.status === "received" ? "ok" : ""}">${s.claim.status === "received" ? "Received" : "Claimed"}</span>` : ""}</div></a>`; }).join("")
      : `<section class="page"><div class="empty">No schemes yet.${own ? ` When a supplier or company offers a target (for example "buy 500 bags this quarter, get ₹10 a bag back"), add it here and Bahi keeps count from your purchases in Tally.` : ""}</div></section>`}
    <p class="hint">Purchases count from the purchase vouchers in Tally between the scheme's dates, for the supplier and items you pick; debit notes (returns) are taken off unless you switch that off.</p>`;
}
async function vScheme(id) {
  setTitle(false);
  const s = await api(cpath(`schemes/${id}`));
  const own = S.me.owner, [st, cls] = SSTATE[s.state];
  view.innerHTML = `${deskHead(h(s.name), `${s.supplier ? h(s.supplier) : "Any supplier"} · ${fdate(s.from)} to ${fdate(s.to)} <span class="gtag ${cls}">${st}</span>`,
      own ? `<a class="btn" href="#/schemes/${id}/edit">Edit</a>` : "")}
    <section class="page" style="padding:14px 16px">${schemeBar(s)}
      <div class="dtiles" style="margin:12px 0 0"><div class="dtile"><div class="l">Bought</div><div class="v">${schemeGot(s, s.got)}</div></div>
        <div class="dtile ok"><div class="l">Reward earned</div><div class="v">${rupees(s.earned, false)}</div></div>
        <div class="dtile"><div class="l">${s.next ? "Left for the next target" : "Targets"}</div><div class="v">${s.next ? schemeGot(s, s.need) : "All reached"}</div></div>
        <div class="dtile"><div class="l">${s.state === "running" ? "Days left" : s.state === "upcoming" ? "Starts in" : "Ended"}</div><div class="v">${s.state === "ended" ? fdate(s.to) : s.state === "upcoming" ? s.days_total + " days" : s.days_left}</div></div></div>
      <p style="margin:12px 0 0">${schemeLine(s)}${s.state === "running" && s.likely !== undefined ? `. At the pace so far you'd reach about <b>${schemeGot(s, s.measure === "value" ? Math.round(s.projected) : Math.round(s.projected * 10) / 10)}</b> by ${fdate(s.to)}${s.likely ? `, the ${slabText(s.likely, s)} target` : ", below the first target"}.` : ""}</p>
      ${s.measure === "qty" && s.value ? `<p class="hint" style="margin:6px 0 0">Purchase value counted: ${rupees(s.value, false)}${s.mixed_units ? `. Units bought: ${Object.entries(s.units).map(([u, q]) => `${nfq3.format(q)} ${h(u || "(no unit)")}`).join(", ")}; only ${h(s.unit)} counts toward the target.` : ""}</p>` : ""}</section>
    <section class="page"><div class="block-title">Targets</div>
      ${dtable([{ t: "Target" }, { t: "Reward" }, { t: "Reward if reached", w: "150px", r: true }, { t: "", w: "90px" }],
        s.slabs.map((sl) => ({ cells: [s.measure === "value" ? rupees(sl.target, false) : `${nfq3.format(sl.target)} ${h(s.unit)}`,
          sl.per === "pct" ? `${sl.reward}% of purchase value` : sl.per === "unit" ? `₹${nf2.format(sl.reward)} per ${h(s.unit || "unit")}` : `₹${nf2.format(sl.reward)} fixed`,
          rupees(sl.per === "unit" ? sl.reward * Math.max(s.qty, s.measure === "qty" ? sl.target : 0) : sl.per === "pct" ? sl.reward / 100 * Math.max(s.value, s.measure === "value" ? sl.target : 0) : sl.reward, false),
          s.got >= sl.target ? '<span class="gtag ok">Reached</span>' : ""] })))}</section>
    <section class="page" style="padding:14px 16px"><div class="block-title" style="padding:0 0 8px">Claim</div>
      ${own ? `<form class="form" id="sclaim" style="padding:0"><div class="pdmode" role="radiogroup" aria-label="Claim status">${[["", "Not claimed yet"], ["claimed", "Claimed from the supplier"], ["received", "Received"]].map(([k, l]) =>
        `<label><input type="radio" name="status" value="${k}" ${s.claim.status === k ? "checked" : ""}> ${l}</label>`).join("")}</div>
        <div class="two"><label>Amount received<input name="amount" inputmode="decimal" value="${s.claim.amount || ""}" placeholder="${s.earned ? nf2.format(s.earned) : ""}"></label><label>Date<input type="date" name="date" value="${h(s.claim.date)}"></label></div>
        <label>Note<input name="note" maxlength="200" value="${h(s.claim.note)}" placeholder="e.g. Credit note CN-45 from the supplier"></label>
        <div class="actions" style="padding:0"><button class="btn" type="submit">Save</button></div></form>`
        : `<p>${s.claim.status === "received" ? `Received ${rupees(s.claim.amount, false)}${s.claim.date ? " on " + fdate(s.claim.date) : ""}` : s.claim.status === "claimed" ? "Claimed from the supplier" : "Not claimed yet"}${s.claim.note ? ". " + h(s.claim.note) : ""}</p>`}</section>
    ${s.note ? `<section class="page" style="padding:14px 16px"><b>Scheme terms</b><p style="margin:6px 0 0;white-space:pre-wrap">${h(s.note)}</p></section>` : ""}
    <section class="page"><div class="block-title">Purchases counted <span>${s.bills.length}</span></div>
      ${dtable([{ t: "Date", w: "100px" }, { t: "Voucher" }, { t: s.measure === "qty" ? "Quantity" : "Items", w: "130px", r: true }, { t: "Value", w: "140px", r: true }],
        s.bills.map((b) => ({ href: `#/voucher/${b.id}`, cls: b.return ? "dim" : "", cells: [dayLabel(b.date), `${h(b.vtype)} ${h(b.number)}${s.supplier ? "" : ` · ${h(b.party)}`}${b.return ? ' <span class="gtag">return</span>' : ""}`,
          `${nfq3.format(b.qty)} ${h(s.unit)}`, rupees(b.value, false)] })), "No purchases in this scheme yet.")}</section>`;
  const f = $("#sclaim");
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const claim = { status: (f.querySelector("input[name=status]:checked") || {}).value || "", amount: f.amount.value, date: f.date.value, note: f.note.value };
    try { await api(cpath(`schemes/${id}`), { method: "POST", body: JSON.stringify({ ...s, claim }) }); toast("Saved."); vScheme(id); } catch (err) { toast(err.message); }
  };
}
async function vSchemeForm(id) {
  setTitle(false);
  if (!S.me.owner) { view.innerHTML = '<div class="empty">Only the owner can change schemes.</div>'; return; }
  const [fm, s] = await Promise.all([api(cpath("schemes", { form: 1 })), id ? api(cpath(`schemes/${id}`)) : null]);
  const t = new Date(), q = Math.floor(t.getMonth() / 3);
  const x = s || { name: "", supplier: "", measure: "qty", from: iso(new Date(t.getFullYear(), q * 3, 1)), to: iso(new Date(t.getFullYear(), q * 3 + 3, 0)), items: [], groups: [], returns: true, note: "",
    slabs: [{ target: "", reward: "", per: "unit" }], claim: {} };
  const slabRow = (sl) => `<div class="irow slrow"><label>Target<input name="target" inputmode="decimal" value="${sl.target ?? ""}" placeholder="500"></label>
    <label>Reward<input name="reward" inputmode="decimal" value="${sl.reward ?? ""}" placeholder="10"></label>
    <label>Reward is<select name="per">${Object.entries(PERLBL).map(([k, l]) => `<option value="${k}" ${sl.per === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <button class="btn ic" type="button" data-del aria-label="Remove this target">✕</button></div>`;
  view.innerHTML = `${deskHead(id ? "Edit scheme" : "New supplier scheme", "")}
    <form class="form page" id="schf" style="padding:16px">
      <label>Scheme name<input name="name" maxlength="80" required value="${h(x.name)}" placeholder="e.g. Cement Q1 bag scheme"></label>
      <label>Supplier<select name="supplier"><option value="">Any supplier (all purchases)</option>${fm.suppliers.map((n) => `<option ${n === x.supplier ? "selected" : ""}>${h(n)}</option>`).join("")}</select></label>
      <div class="two"><label>From<input type="date" name="from" required value="${x.from}"></label><label>To<input type="date" name="to" required value="${x.to}"></label></div>
      <div><b style="font-size:14px">Target is in</b><div class="pdmode" role="radiogroup"><label><input type="radio" name="measure" value="qty" ${x.measure !== "value" ? "checked" : ""}> Quantity (bags, kg, pieces…)</label>
        <label><input type="radio" name="measure" value="value" ${x.measure === "value" ? "checked" : ""}> Purchase value (₹, before GST)</label></div></div>
      <div><b style="font-size:14px">Items in the scheme</b> <span class="hint">Leave all unticked for every item bought from the supplier.</span>
        ${fm.groups.length ? `<div class="toolbar" style="margin:6px 0">${fm.groups.map((g) => `<label class="chip"><input type="checkbox" name="grp" value="${h(g)}" ${x.groups.includes(g) ? "checked" : ""}> ${h(g)} (group)</label>`).join("")}</div>` : ""}
        <input class="dsearch" id="schiq" type="search" placeholder="Find an item" style="margin:4px 0;width:100%">
        <div class="schitems" id="schitems">${fm.items.map((n) => `<label><input type="checkbox" name="itm" value="${h(n)}" ${x.items.includes(n) ? "checked" : ""}> ${h(n)}</label>`).join("")}</div></div>
      <div><b style="font-size:14px">Targets and rewards</b> <span class="hint">One line for each level, for example 500 bags → ₹10 a bag, 1,000 bags → ₹15 a bag.</span>
        <div id="slabs">${x.slabs.map(slabRow).join("")}</div><button class="btn" type="button" id="addslab">${ICON.plus}Add a level</button></div>
      <label class="pdsw" style="max-width:420px"><span>Take off returns (debit notes)</span><span class="switch"><input type="checkbox" name="returns" ${x.returns !== false ? "checked" : ""}><span></span></span></label>
      <label>Scheme terms (optional)<textarea name="note" rows="3" maxlength="500" placeholder="e.g. Only bills paid within 30 days count. Credit note in July.">${h(x.note)}</textarea></label>
      <div class="actions" style="padding:0"><button class="btn primary" type="submit">${id ? "Save" : "Add scheme"}</button><a class="btn" href="${id ? "#/schemes/" + id : "#/schemes"}">Cancel</a>
        ${id ? '<button class="btn danger" type="button" id="schdel" style="margin-left:auto">Delete</button>' : ""}</div><div class="msg" role="status" id="schmsg"></div></form>`;
  const f = $("#schf"), wireDel = () => f.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => { if (f.querySelectorAll(".slrow").length > 1) b.closest(".slrow").remove(); });
  wireDel();
  $("#addslab").onclick = () => { $("#slabs").insertAdjacentHTML("beforeend", slabRow({ per: f.measure.value === "value" ? "pct" : "unit" })); wireDel(); };
  $("#schiq").oninput = (e) => { const v = e.target.value.toLowerCase(); $("#schitems").querySelectorAll("label").forEach((l) => l.hidden = v && !l.textContent.toLowerCase().includes(v)); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: f.name.value, supplier: f.supplier.value, from: f.from.value, to: f.to.value, measure: f.measure.value, returns: f.returns.checked, note: f.note.value,
      items: [...f.querySelectorAll("input[name=itm]:checked")].map((i) => i.value), groups: [...f.querySelectorAll("input[name=grp]:checked")].map((i) => i.value),
      slabs: [...f.querySelectorAll(".slrow")].map((r) => ({ target: r.querySelector("[name=target]").value, reward: r.querySelector("[name=reward]").value, per: r.querySelector("[name=per]").value })),
      claim: (s && s.claim) || {} };
    try { const r = await api(cpath(id ? `schemes/${id}` : "schemes"), { method: "POST", body: JSON.stringify(body) }); toast("Saved."); location.hash = `#/schemes/${r.id}`; }
    catch (err) { $("#schmsg").textContent = err.message; }
  };
  if ($("#schdel")) $("#schdel").onclick = async () => {
    if (!confirm(`Delete the scheme "${x.name}"? Nothing in Tally changes.`)) return;
    await api(cpath(`schemes/${id}`), { method: "POST", body: JSON.stringify({ remove: true }) }); toast("Deleted."); location.hash = "#/schemes";
  };
}

/* ---------------------------------------------------------------- licenses and renewals (owner)
   Expiry dates of licenses, registrations, insurance and the like, with reminders and the documents themselves. */
const RKINDS = [["gst", "GST registration", 0], ["fssai", "FSSAI food license", 12], ["shop", "Shop and establishment license", 12], ["trade", "Trade license (municipal)", 12],
  ["wm", "Weights and measures stamping", 12], ["fire", "Fire NOC", 36], ["pollution", "Pollution consent (CTO)", 60], ["drug", "Drug license", 60], ["dsc", "Digital signature (DSC)", 24],
  ["vins", "Vehicle insurance", 12], ["vfit", "Vehicle fitness certificate", 24], ["puc", "Vehicle PUC", 12], ["permit", "Vehicle permit or road tax", 12],
  ["sins", "Shop or stock insurance", 12], ["rent", "Rent agreement", 11], ["ptax", "Professional tax", 12], ["tm", "Trademark", 120], ["other", "Other", 12]];
const rkName = (k) => (RKINDS.find((x) => x[0] === k) || [0, "Other"])[1];
function rdays(it) {
  if (it.days === null || it.days === undefined) return '<span class="gtag">No expiry</span>';
  if (it.days < 0) return `<span class="gtag bad">Expired ${-it.days} day${it.days === -1 ? "" : "s"} ago</span>`;
  if (it.days === 0) return '<span class="gtag bad">Expires today</span>';
  return `<span class="gtag ${it.state === "due" ? "warn" : "ok"}">${it.days} day${it.days === 1 ? "" : "s"} left</span>`;
}
async function vRenewals() {
  setTitle(false);
  if (!S.me.owner) { view.innerHTML = '<div class="empty">Only the owner can see licenses and renewals.</div>'; return; }
  const d = await api("/api/renewals");
  const grp = [["expired", "Expired"], ["due", "Due soon"], ["ok", "Valid"], ["none", "No expiry date"]];
  view.innerHTML = `${deskHead("Licenses and renewals", "Expiry dates, reminders and the documents, for the whole business", `<a class="btn primary" href="#/renewals/new">${ICON.plus}Add</a>`)}
    ${d.items.length ? grp.map(([k, l]) => { const its = d.items.filter((x) => x.state === k); return its.length ? `<section class="page"><div class="block-title">${l} <span>${its.length}</span></div>
      ${its.map((it) => `<a class="row" href="#/renewals/${it.id}"><div class="main"><div class="name">${h(it.name)}</div>
        <div class="meta">${[it.number ? h(it.number) : "", it.expiry ? "Expires " + fdate(it.expiry) : "", it.company ? h(it.company) : "", it.files.length ? `${it.files.length} document${it.files.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}</div></div>
        <div class="end">${rdays(it)}</div><span class="chev"></span></a>`).join("")}</section>` : ""; }).join("")
      : `<section class="page"><div class="empty">Nothing added yet. Add your GST registration, FSSAI license, shop license, weights and measures stamping, vehicle insurance, digital signature and the like: Bahi reminds you before each one expires and keeps a photo of the document.</div></section>`}
    <p class="hint">Reminders show on Home when one is due within its reminder days, and go to your Telegram chat (Settings, Telegram) when it first comes due, a week before, the day before, on the day and once after it expires.</p>`;
}
async function vRenewal(id) {
  setTitle(false);
  if (!S.me.owner) { view.innerHTML = '<div class="empty">Only the owner can see licenses and renewals.</div>'; return; }
  const d = await api("/api/renewals");
  const it = id === "new" ? null : d.items.find((x) => x.id === id);
  if (id !== "new" && !it) { view.innerHTML = '<div class="empty">That one isn\'t here any more.</div>'; return; }
  const x = it || { name: "", kind: "", number: "", authority: "", company: "", issued: "", expiry: "", remind: 30, period: 12, cost: "", note: "", files: [], history: [] };
  view.innerHTML = `${deskHead(it ? h(it.name) : "Add a license or renewal", it ? `${h(rkName(it.kind))} ${rdays(it)}` : "")}
    ${it ? `<section class="page" style="padding:14px 16px"><div class="dacts"><button class="btn primary" id="rnew">Renewed</button>
      <label class="btn">${ICON.plus}Add photo or PDF<input type="file" id="rfile" accept="image/*,application/pdf" hidden></label></div>
      ${x.files.length ? `<div class="rfiles">${x.files.map((f) => `<div class="rfile"><a href="/api/renewals/${id}/file/${f.id}" target="_blank" rel="noopener">${f.type.startsWith("image/")
        ? `<img src="/api/renewals/${id}/file/${f.id}" alt="${h(f.name)}" loading="lazy">` : '<span class="rpdf">PDF</span>'}<span>${h(f.name)}</span></a>
        <button class="btn ic" data-rmf="${f.id}" aria-label="Remove ${h(f.name)}">✕</button></div>`).join("")}</div>` : '<p class="hint" style="margin:10px 0 0">Keep a photo or PDF of the certificate here, to show or send when asked.</p>'}</section>` : ""}
    <form class="form page" id="rf" style="padding:16px">
      <label>Kind<select name="kind">${RKINDS.map(([k, l]) => `<option value="${k}" ${x.kind === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Name<input name="name" maxlength="100" required value="${h(x.name)}" placeholder="e.g. FSSAI license, or Vehicle insurance RJ23 GA 1234"></label>
      <div class="two"><label>Number<input name="number" maxlength="80" value="${h(x.number)}" placeholder="License or policy number"></label><label>Issued by<input name="authority" maxlength="100" value="${h(x.authority)}" placeholder="e.g. Nagar Palika, insurer"></label></div>
      <div class="two"><label>Issued on<input type="date" name="issued" value="${x.issued}"></label><label>Expires on<input type="date" name="expiry" value="${x.expiry}"><span class="hint">Leave empty if it never expires.</span></label></div>
      <div class="two"><label>Remind me before (days)<input name="remind" inputmode="numeric" value="${x.remind}"></label><label>Renewed for (months)<input name="period" inputmode="numeric" value="${x.period || ""}" placeholder="12"><span class="hint">Used to fill the next expiry when you press Renewed.</span></label></div>
      <div class="two"><label>Renewal fee (₹)<input name="cost" inputmode="decimal" value="${x.cost || ""}"></label><label>Company (optional)<select name="company"><option value="">The whole business</option>${S.companies.map((c) => `<option ${c.name === x.company ? "selected" : ""}>${h(c.name)}</option>`).join("")}</select></label></div>
      <label>Note<textarea name="note" rows="2" maxlength="500" placeholder="e.g. Renew online at foscos.fssai.gov.in; agent's number">${h(x.note)}</textarea></label>
      <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save</button><a class="btn" href="#/renewals">Back</a>${it ? '<button class="btn danger" type="button" id="rdel" style="margin-left:auto">Delete</button>' : ""}</div>
      <div class="msg" role="status" id="rmsg"></div></form>
    ${x.history && x.history.length ? `<section class="page"><div class="block-title">Renewal history</div>${x.history.map((r) => `<div class="row" style="cursor:default"><div class="main"><div class="name">Renewed ${fdate(r.renewed)}</div>
      <div class="meta">Old expiry ${r.expiry ? fdate(r.expiry) : "–"}${r.note ? " · " + h(r.note) : ""}</div></div><div class="end">${r.cost ? rupees(r.cost, false) : ""}</div></div>`).join("")}</section>` : ""}`;
  const f = $("#rf");
  f.kind.onchange = () => { const k = RKINDS.find((r) => r[0] === f.kind.value); if (!f.name.value || RKINDS.some((r) => r[1] === f.name.value)) f.name.value = k[1]; if (!it) f.period.value = k[2] || ""; };
  if (!it) { f.kind.value = "fssai"; f.kind.onchange(); }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(f));
    try { const r = await api(`/api/renewals${it ? "/" + id : ""}`, { method: "POST", body: JSON.stringify(body) }); toast("Saved."); if (!it) location.hash = `#/renewals/${r.id}`; else vRenewal(id); }
    catch (err) { $("#rmsg").textContent = err.message; }
  };
  if (!it) return;
  $("#rdel").onclick = async () => { if (!confirm(`Delete "${it.name}" and its documents?`)) return; await api(`/api/renewals/${id}/remove`, { method: "POST", body: "{}" }); location.hash = "#/renewals"; };
  $("#rfile").onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    toast("Uploading");
    const r = await fetch(`/api/renewals/${id}/file?name=${encodeURIComponent(file.name.replace(/\.[^.]+$/, ""))}`, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error || "Couldn't upload."); return; }
    vRenewal(id);
  };
  document.querySelectorAll("[data-rmf]").forEach((b) => b.onclick = async () => { if (!confirm("Remove this document?")) return; await api(`/api/renewals/${id}/file/${b.dataset.rmf}`, { method: "POST", body: "{}" }); vRenewal(id); });
  $("#rnew").onclick = () => {
    let next = "";
    if (it.expiry && it.period) { const dd = new Date(it.expiry + "T00:00:00"); dd.setMonth(dd.getMonth() + it.period); next = iso(dd); }
    const dlg = $("#sheet");
    dlg.innerHTML = `<h3>Renewed: ${h(it.name)}</h3><form class="form" id="rnf" style="padding:0 14px 14px">
      <label>New expiry date<input type="date" name="expiry" required value="${next}"></label>
      <div class="two"><label>Fee paid (₹)<input name="cost" inputmode="decimal" value="${it.cost || ""}"></label><label>Note<input name="note" maxlength="200" placeholder="e.g. receipt no."></label></div>
      <div class="actions" style="padding:0"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" onclick="this.closest('dialog').close()">Cancel</button></div><div class="msg" role="status"></div></form>`;
    dlg.showModal();
    $("#rnf").onsubmit = async (ev) => {
      ev.preventDefault();
      try { await api(`/api/renewals/${id}/renew`, { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(ev.target))) }); dlg.close(); toast("Renewed. Add the new certificate's photo."); vRenewal(id); }
      catch (err) { dlg.querySelector(".msg").textContent = err.message; }
    };
  };
}

/* ---------------------------------------------------------------- barcode and price labels
   Pick items, how many labels each, and the label size; Bahi makes a PDF for a label printer roll or an A4 sheet. */
async function vLabels() {
  setTitle(false);
  const d = await api(cpath("labels"));
  const st = d.settings, sh = st.show;
  S.lab = S.lab || {};
  const sel = S.lab;               // item name -> { copies, mrp, price }
  const groups = [...new Set(d.items.map((i) => i.group).filter(Boolean))].sort();
  const co = S.companies.find((c) => c.id === S.cid) || {};
  const sw = (k, t) => `<label class="pdsw"><span>${t}</span><span class="switch"><input type="checkbox" data-sh="${k}" ${sh[k] ? "checked" : ""}><span></span></span></label>`;
  view.innerHTML = `${deskHead("Barcode and price labels", "Print labels with the item name, MRP, your price and barcode", "")}
    <section class="page" style="padding:14px 16px"><div class="two"><label class="lbl">Label size<select id="lsize">${d.sizes.map((z) => `<option value="${z.key}" ${z.key === st.size ? "selected" : ""}>${h(z.name)}</option>`).join("")}</select></label>
      <label class="lbl" id="lskipw">Labels already used on the first sheet<input id="lskip" inputmode="numeric" value="0"></label></div>
      <label class="lbl">Shop name on the label<input id="lshop" maxlength="60" value="${h(st.shop || co.name || "")}"></label>
      <div class="pdgrid">${sw("shop", "Shop name")}${sw("name", "Item name")}${sw("mrp", "MRP")}${sw("price", "Your price")}${sw("save", "You save")}${sw("barcode", "Barcode")}${sw("code", "Number under the barcode")}${sw("unit", "Unit (Kg, Ltr…)")}${sw("packed", "Packed on date")}</div>
      <div class="two" style="margin-top:6px"><label class="lbl">Packed on<input type="date" id="lpacked" value="${iso(new Date())}"></label>
        <label class="pdsw"><span>Price with GST</span><span class="switch"><input type="checkbox" id="lgst" ${st.price_gst ? "checked" : ""}><span></span></span></label></div>
      <p class="hint" style="margin:6px 0 0">Your price starts at the last rate each item was sold at in Tally; change it here for the label. MRPs you type are remembered. Tally isn't changed.</p></section>
    <section class="page"><div class="dtools"><div class="toolbar"><select id="lgrp" class="dsearch" style="flex:0 1 200px"><option value="">All groups</option>${groups.map((g) => `<option>${h(g)}</option>`).join("")}</select>
      <button class="btn" type="button" id="lall">Select all shown</button><button class="btn" type="button" id="lnone">Clear</button><button class="btn" type="button" id="lstock">Copies = stock in hand</button></div>
      <input class="dsearch" id="lq" type="search" placeholder="Find an item or barcode"></div>
      <div id="lrows"></div></section>
    <div class="labbar"><span id="lcount">No labels picked</span><button class="btn" type="button" id="lcodes" title="Give a new barcode to the picked items that have none">Give barcodes</button><button class="btn primary" type="button" id="lprint">${ICON.print}Print labels</button></div>`;
  const priceOf = (i) => sel[i.name] && sel[i.name].price !== undefined ? sel[i.name].price : ($("#lgst").checked ? i.price : i.rate) || "";
  const draw = () => {
    const q = $("#lq").value.toLowerCase(), g = $("#lgrp").value;
    const list = d.items.filter((i) => (!g || i.group === g) && (!q || i.name.toLowerCase().includes(q) || (i.code || "").includes(q)));
    $("#lrows").innerHTML = dtable([{ t: "", w: "36px" }, { t: "Item" }, { t: "Barcode", w: "150px" }, { t: "MRP ₹", w: "110px" }, { t: "Label price ₹", w: "120px" }, { t: "Labels", w: "90px" }],
      list.map((i) => ({ cells: [`<input type="checkbox" data-pick="${h(i.name)}" ${sel[i.name] ? "checked" : ""} aria-label="Pick ${h(i.name)}">`,
        `<b>${h(i.name)}</b><div class="meta">${h(i.group)}${i.in_hand !== undefined && i.in_hand !== null ? ` · ${nfq3.format(i.in_hand)} ${h(i.unit)} in stock` : ""}</div>`,
        i.code ? `<code>${h(i.code)}</code>` : '<span class="hint">No barcode</span>',
        `<input class="lin" data-mrp="${h(i.name)}" inputmode="decimal" value="${i.mrp ?? ""}" placeholder="–" aria-label="MRP of ${h(i.name)}">`,
        `<input class="lin" data-price="${h(i.name)}" inputmode="decimal" value="${priceOf(i)}" aria-label="Label price of ${h(i.name)}">`,
        `<input class="lin" data-copies="${h(i.name)}" inputmode="numeric" value="${sel[i.name] ? sel[i.name].copies : 1}" aria-label="Labels for ${h(i.name)}">`] })), "No items match.");
    wireRows();
  };
  const count = () => {
    const n = Object.values(sel).reduce((t, x) => t + (+x.copies || 0), 0), k = Object.keys(sel).length;
    $("#lcount").textContent = k ? `${n} label${n === 1 ? "" : "s"} for ${k} item${k === 1 ? "" : "s"}` : "No labels picked";
  };
  const pick = (name, on) => { if (on) sel[name] = sel[name] || { copies: 1 }; else delete sel[name]; count(); };
  const wireRows = () => {
    view.querySelectorAll("[data-pick]").forEach((c) => c.onchange = () => pick(c.dataset.pick, c.checked));
    view.querySelectorAll("[data-copies]").forEach((c) => c.oninput = () => { const n = c.dataset.copies; pick(n, true); sel[n].copies = Math.max(0, parseInt(c.value || "0", 10) || 0); view.querySelector(`[data-pick="${CSS.escape(n)}"]`).checked = true; count(); });
    view.querySelectorAll("[data-price]").forEach((c) => c.onchange = () => { const n = c.dataset.price; pick(n, true); sel[n].price = c.value; view.querySelector(`[data-pick="${CSS.escape(n)}"]`).checked = true; });
    view.querySelectorAll("[data-mrp]").forEach((c) => c.onchange = async () => {
      const n = c.dataset.mrp, it = d.items.find((i) => i.name === n);
      try { await api(cpath("labels"), { method: "POST", body: JSON.stringify({ action: "mrp", item: n, mrp: c.value }) }); it.mrp = c.value ? +c.value.replace(/,/g, "") : null; } catch (e) { toast(e.message); }
    });
  };
  const sheet = () => (d.sizes.find((z) => z.key === $("#lsize").value) || {}).sheet;
  const skipVis = () => { $("#lskipw").hidden = !sheet(); };
  $("#lsize").onchange = skipVis; skipVis();
  $("#lq").oninput = draw; $("#lgrp").onchange = draw;
  $("#lgst").onchange = () => { Object.values(sel).forEach((x) => delete x.price); draw(); };
  $("#lall").onclick = () => { view.querySelectorAll("[data-pick]").forEach((c) => { c.checked = true; pick(c.dataset.pick, true); }); };
  $("#lnone").onclick = () => { Object.keys(sel).forEach((k) => delete sel[k]); draw(); count(); };
  $("#lstock").onclick = () => {
    const ks = Object.keys(sel); if (!ks.length) { toast("Pick the items first."); return; }
    ks.forEach((k) => { const it = d.items.find((i) => i.name === k); sel[k].copies = Math.max(0, Math.ceil(it && it.in_hand > 0 ? it.in_hand : 0)); });
    draw(); count();
  };
  $("#lcodes").onclick = async () => {
    const need = Object.keys(sel).filter((k) => !(d.items.find((i) => i.name === k) || {}).code);
    if (!need.length) { toast(Object.keys(sel).length ? "Every picked item already has a barcode." : "Pick the items first."); return; }
    if (!confirm(`Give a new barcode to ${need.length} item${need.length === 1 ? "" : "s"} without one? Scanning it in Bahi then finds the item. Tally isn't changed.`)) return;
    const r = await api(cpath("labels"), { method: "POST", body: JSON.stringify({ action: "codes", items: need }) });
    Object.entries(r.made).forEach(([n, c]) => { const it = d.items.find((i) => i.name === n); if (it) it.code = c; });
    S.bcodes = null; toast(`${Object.keys(r.made).length} new barcode${Object.keys(r.made).length === 1 ? "" : "s"}.`); draw();
  };
  $("#lprint").onclick = async () => {
    const items = Object.entries(sel).filter(([, v]) => +v.copies > 0).map(([n, v]) => { const it = d.items.find((i) => i.name === n) || {};
      return { name: n, code: it.code || "", unit: it.unit || "", mrp: it.mrp || "", price: v.price !== undefined ? v.price : priceOf(it), copies: v.copies }; });
    if (!items.length) { toast("Pick at least one item."); return; }
    const show = Object.fromEntries([...view.querySelectorAll("[data-sh]")].map((c) => [c.dataset.sh, c.checked]));
    if (show.barcode && items.some((i) => !i.code)) toast("Items without a barcode print without one. Use 'Give barcodes' first if you want them.");
    try {
      const r = await api(cpath("labels"), { method: "POST", body: JSON.stringify({ action: "print", size: $("#lsize").value, shop: $("#lshop").value, show, price_gst: $("#lgst").checked,
        skip: sheet() ? $("#lskip").value : 0, packed_on: $("#lpacked").value, items }) });
      printPdf(r.url, "Labels");
    } catch (e) { toast(e.message); }
  };
  draw(); count();
}

async function route() {
  offlineSeen = false;
  const [path, qs] = location.hash.slice(1).split("?");
  const parts = (path || "/").split("/").slice(1).map(decodeURIComponent);
  const params = new URLSearchParams(qs || "");
  // pages that don't need Tally data work before the first sync too
  if (!S.cid && !["reports", "settings"].includes(parts[0])) {
    setTitle(false);
    view.dataset.view = parts[0] || "home";
    view.innerHTML = `<section class="page"><div class="empty">No Tally data yet. Run Setup on the Tally PC to send your first sync.</div>
      ${S.me.owner ? `<a class="row" href="#/settings"><div class="main"><div class="name">Settings</div><div class="meta">Sync, staff logins, Telegram, backups</div></div><span class="chev"></span></a>` : ""}
      <a class="row" href="#/reports"><div class="main"><div class="name">Reports</div><div class="meta">Everything else in the app</div></div><span class="chev"></span></a></section>`;
    return;
  }
  view.dataset.view = parts[0] || "home";
  view.classList.remove("flip", "onepart");
  if ($("#sheet").open) $("#sheet").close();     // the phone's back button leaves an open sheet behind
  loading();
  try {
    switch (parts[0]) {
      case "": case undefined: await vHome(); break;
      case "find": await vFind(); break;
      case "parties": await vParties(); break;
      case "ledger": await vLedger(parts[1]); break;
      case "group": await vGroup(parts[1]); break;
      case "groups": await vGroup(""); break;
      case "dues": await vDues(parts[1]); break;
      case "stock": await vStock(); break;
      case "item": await vItem(parts[1]); break;
      case "godowns": await vGodowns(parts[1]); break;
      case "brs": await vBRS(parts[1]); break;
      case "reports": vReports(); break;
      case "dash": await vDash(); break;
      case "tb": await vTB(); break;
      case "changes": await vChanges(); break;
      case "expenses": await vExpenses(); break;
      case "top": await vTop(parts[1], parts[2]); break;
      case "so": await vOverview(parts[1]); break;
      case "stockf": S.stab = ["sum", "grp"].includes(parts[1]) ? parts[1] : "list"; if (S.stab === "list") S.schip = parts[1]; S.sgrp = ""; location.replace("#/stock"); return;
      case "daybook": await vDaybook(params.get("type") ?? ""); break;
      case "voucher": await vVoucher(parts[1]); break;
      case "pl": await vPL(); break;
      case "bs": await vBS(); break;
      case "cashbook": await vCashbook(); break;
      case "collect": await vCollect(); break;
      case "entries": await vEntries(); break;
      case "new": await vNewEntry(parts[1]); break;
      case "check": await vCheck(); break;
      case "analysis": await vAnalysis(parts[1]); break;
      case "settings": await vSettings(parts[1]); break;
      case "sales": await vSales(parts[1] === "purchase" ? "purchase" : "sales"); break;
      case "day": await vDay(parts[1], parts[2]); break;
      case "vouchers": await vVouchers(); break;
      case "reg": await vReg(parts[1], parts[2], parts[3]); break;
      case "outs": await vOuts(parts[1], parts[2]); break;
      case "partylist": await vPartyList(parts[1]); break;
      case "whatsnew": await vWhatsNew(); break;
      case "duedates": await vDueDates(parts[1]); break;
      case "reorder": await vReorder(); break;
      case "cashflow": await vCashflow(); break;
      case "gstr3b": await vGstr3b(parts[1]); break;
      case "gstr1": await vGstr1(parts[1]); break;
      case "einvoice": await vEinvoice(parts[1]); break;
      case "yearend": await vYearEnd(); break;
      case "tds": await vTds(); break;
      case "cheques": await vCheques(parts[1]); break;
      case "count": await (parts[1] ? vCount(+parts[1], parts[2]) : vCounts()); break;
      case "activity": await vActivity(parts[1]); break;
      case "lost": await vLost(); break;
      case "statements": await vStatements(); break;
      case "pricelist": await vPriceList(); break;
      case "labels": await vLabels(); break;
      case "schemes": await (parts[1] === "new" ? vSchemeForm("") : parts[1] && parts[2] === "edit" ? vSchemeForm(parts[1]) : parts[1] ? vScheme(parts[1]) : vSchemes()); break;
      case "renewals": await (parts[1] ? vRenewal(parts[1]) : vRenewals()); break;
      case "profit": await vProfit(parts[1]); break;
      case "quotes": await vQuotes(); break;
      case "quote": await (parts[1] === "new" || parts[2] === "edit" ? vQuoteForm(parts[1] === "new" ? null : +parts[1]) : vQuote(+parts[1])); break;
      case "compare": await vCompare(parts[1], parts[2]); break;
      case "reminders": await vReminders(); break;
      case "crm": await (parts[1] === "lead" ? vLead(+parts[2]) : parts[1] === "chat" ? vChat(parts[2]) : vCRM(parts[1])); break;
      default: await vHome();
    }
    wireEntryBar();
    $("#fab").hidden = true;   /* the + now lives in the bottom bar */
    document.body.classList.remove("hasfab", "sidedrawer");
    $("#offline").hidden = !offlineSeen;
    if (!S.keepScroll) window.scrollTo(0, 0);
    S.keepScroll = false;
  } catch (e) { fail(e); }
}

function pickCompany() {
  const dlg = $("#sheet");
  const many = S.companies.length > 1;
  dlg.innerHTML = `<h3>${many ? "Company and sync" : "Sync with Tally"}</h3><div class="syncsheet">${$("#status").innerHTML || ""}</div>
    ${many ? `<div class="block-title" style="padding:12px 16px 4px">Companies</div>${S.companies.map((c) => `<button class="row" data-id="${c.id}"><div class="main name">${h(c.name)}</div>${c.id === S.cid ? "<span>✓</span>" : ""}</button>`).join("")}` : ""}
    <div class="actions" style="padding-top:12px"><button class="btn primary" id="dsync">⟳ Get fresh figures</button>${S.me && S.me.owner ? '<a class="btn" href="#/check" id="dcheck">Sync check</a>' : ""}<button class="btn" id="dclose">Close</button></div>`;
  $("#dsync").onclick = () => { dlg.close(); $("#refresh").click(); };
  if ($("#dcheck")) $("#dcheck").onclick = () => dlg.close();
  dlg.querySelectorAll("[data-id]").forEach((b) => b.onclick = () => {
    S.cid = Number(b.dataset.id); try { localStorage.setItem("cid", S.cid); } catch (e) {}
    dlg.close(); renderCover(); route();
  });
  $("#dclose").onclick = () => dlg.close();
  dlg.showModal();
}

async function start() {
  try { S.me = await api("/api/me");
    if (location.pathname !== "/") history.replaceState(null, "", "/" + location.hash);   /* from /login back to the main address */
    renderAccount(); await loadCompanies(); } catch (e) { return fail(e); }
  applyTabs();
  $("#tabs").hidden = false; $("#side").hidden = false;
  wireTopSearch();
  route();
  setTimeout(autoOffline, 4000);
  outboxBar(); flushOutbox();
  setInterval(() => flushOutbox(), 60000);
}
window.addEventListener("online", () => flushOutbox());

try { const t = localStorage.getItem("theme"); if (t) document.documentElement.dataset.theme = t; } catch (e) {}
window.addEventListener("hashchange", route);
$("#fab").onclick = openEntryChooser;
$("#tabnew").onclick = () => entryKinds().length ? openEntryChooser() : (location.hash = "#/stock");
/* "More" on phones and tablets: the same full menu the computer layout shows, as a drawer */
$("#tabmore").onclick = () => document.body.classList.toggle("sidedrawer");
$("#side").addEventListener("click", (e) => { if (e.target === $("#side") || e.target.closest("a, .sidecreate")) document.body.classList.remove("sidedrawer"); });
$("#back").onclick = () => history.length > 1 ? history.back() : (location.hash = "#/");
/* the round button with your initial, top right: who is logged in, and Log out */
async function logOut() {
  try { await fetch("/api/logout"); } catch (e) {}
  // in a browser, back to the business's home page at the main address; the Android app shows its login
  if (!window.BahiAndroid && navigator.onLine) { location.replace("/"); return; }
  location.hash = "#/"; showLogin();
}
function renderAccount() {
  const b = $("#account");
  $("#find").hidden = !S.me;
  if (!S.me) { b.hidden = true; return; }
  b.hidden = false;
  b.textContent = ((S.me.name || "").trim()[0] || (S.me.owner ? "O" : "?")).toUpperCase();   // the owner has no name: O
}
$("#account").onclick = () => {
  const dark = (document.documentElement.dataset.theme || "light") === "dark";
  moreSheet(S.me.name || "Owner", [
    { label: `Settings${S.me.owner ? "" : " (your password)"}`, icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>', href: "#/settings" },
    { label: "What's new", icon: '<svg viewBox="0 0 24 24"><path d="M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z"/></svg>', href: "#/whatsnew" },
    { label: dark ? "Light look" : "Dark look", icon: '<svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>', run: toggleTheme },
    { label: '<span class="od">Log out</span>', icon: '<svg viewBox="0 0 24 24" style="stroke:var(--cr)"><path d="M9 21H5V3h4 M16 17l5-5-5-5 M21 12H9"/></svg>', run: logOut },
  ]);
  const h3 = $("#sheet h3");
  if (h3) h3.insertAdjacentHTML("beforeend", `<div class="hint" style="font-weight:500;margin-top:2px">${S.me.owner ? "Owner" : "Staff login"} · Bahi ${h(S.me.version || "")}</div>`);
};

$("#find").onclick = () => { if (location.hash !== "#/find") location.hash = "#/find"; };
$("#refresh").onclick = async () => { try { await loadCompanies(); } catch (e) {} route(); };
$("#company").onclick = pickCompany;
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadCompanies().then(renderCover).catch(() => {}); });
if ("serviceWorker" in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("/sw.js").then((r) => r.update()).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); } // a new version took over
  });
}
start();
