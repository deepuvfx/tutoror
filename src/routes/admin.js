const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const { db, getSettings, setSetting, PERMISSIONS, DEFAULT_SETTINGS } = require("../db");
const { uniqueSlug, COURSE_SELECT, slugify, markPaid } = require("../lib");

const r = express.Router();
const ROOT = path.join(__dirname, "..", "..");
const UPLOADS = path.join(ROOT, "public", "uploads");
const VIDEOS = path.join(ROOT, "storage", "videos");
fs.mkdirSync(UPLOADS, { recursive: true }); fs.mkdirSync(VIDEOS, { recursive: true });

const rand = (ext) => crypto.randomBytes(12).toString("hex") + ext;
const imageUpload = multer({
  storage: multer.diskStorage({ destination: UPLOADS, filename: (req, f, cb) => cb(null, rand(path.extname(f.originalname).toLowerCase().replace(/[^.a-z0-9]/g, ""))) }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, f, cb) => cb(null, /^image\/(png|jpe?g|webp|gif)$/.test(f.mimetype)),
});
const videoUpload = multer({
  storage: multer.diskStorage({ destination: VIDEOS, filename: (req, f, cb) => cb(null, rand(path.extname(f.originalname).toLowerCase().replace(/[^.a-z0-9]/g, "") || ".mp4")) }),
  limits: { fileSize: (parseInt(process.env.MAX_VIDEO_MB, 10) || 2048) * 1024 * 1024 },
  fileFilter: (req, f, cb) => cb(null, /^video\//.test(f.mimetype)),
});
const rupeesToPaise = (v) => { const n = parseFloat(String(v || "").replace(/[^0-9.]/g, "")); return isFinite(n) ? Math.round(n * 100) : 0; };
const removeFile = (p) => { try { if (p) fs.unlinkSync(p); } catch {} };
const flash = (req, type, text) => { req.session.flash = { type, text }; };
const log = (req, action) => db.prepare("INSERT INTO activity_log(admin_id,action) VALUES(?,?)").run(req.admin.id, action);

// ---------- auth ----------
const attempts = new Map();
r.get("/login", (req, res) => {
  if (req.session.adminId) return res.redirect("/admin");
  res.render("admin/login", { title: "Admin sign in", error: null, email: "", noOwner: !db.prepare("SELECT 1 FROM admins WHERE is_owner=1").get() });
});
r.post("/login", (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const key = req.ip + "|" + email, now = Date.now();
  const a = attempts.get(key) || { n: 0, t: now };
  if (now - a.t > 15 * 60 * 1000) { a.n = 0; a.t = now; }
  const fail = (msg) => res.status(401).render("admin/login", { title: "Admin sign in", error: msg, email, noOwner: false });
  if (a.n >= 8) return fail("Too many attempts. Please wait 15 minutes and try again.");
  const adm = db.prepare("SELECT * FROM admins WHERE email=?").get(email);
  if (!adm || !adm.active || !bcrypt.compareSync(String(req.body.password || ""), adm.password_hash)) {
    a.n++; attempts.set(key, a); return fail("Incorrect email or password.");
  }
  attempts.delete(key);
  const userId = req.session.userId, lang = req.session.lang;
  req.session.regenerate(() => {
    req.session.adminId = adm.id;
    if (userId) req.session.userId = userId;
    if (lang) req.session.lang = lang;
    db.prepare("UPDATE admins SET last_login=datetime('now') WHERE id=?").run(adm.id);
    res.redirect("/admin");
  });
});
r.post("/logout", (req, res) => { delete req.session.adminId; res.redirect("/admin/login"); });

r.use((req, res, next) => {
  const adm = req.session.adminId && db.prepare("SELECT a.*, r.name role_name, r.permissions FROM admins a LEFT JOIN roles r ON r.id=a.role_id WHERE a.id=?").get(req.session.adminId);
  if (!adm || !adm.active) { delete req.session.adminId; return res.redirect("/admin/login"); }
  adm.perms = adm.is_owner ? Object.keys(PERMISSIONS) : JSON.parse(adm.permissions || "[]");
  req.admin = res.locals.admin = adm;
  res.locals.can = (p) => adm.is_owner || adm.perms.includes(p);
  res.locals.PERMISSIONS = PERMISSIONS;
  res.locals.openTickets = db.prepare("SELECT COUNT(*) n FROM tickets WHERE status='open'").get().n;
  next();
});
const need = (perm) => (req, res, next) => (req.admin.is_owner || req.admin.perms.includes(perm) ? next() : res.status(403).render("admin/denied", { title: "No access" }));
const ownerOnly = (req, res, next) => (req.admin.is_owner ? next() : res.status(403).render("admin/denied", { title: "No access" }));

// ---------- dashboard ----------
r.get("/", (req, res) => {
  const q = (sql, ...a) => db.prepare(sql).get(...a);
  const stats = {
    revenue: q("SELECT COALESCE(SUM(amount_paise),0) n FROM purchases WHERE status='paid'").n,
    revenue30: q("SELECT COALESCE(SUM(amount_paise),0) n FROM purchases WHERE status='paid' AND paid_at>=datetime('now','-30 days')").n,
    orders: q("SELECT COUNT(*) n FROM purchases WHERE status='paid' AND provider<>'manual'").n,
    customers: q("SELECT COUNT(*) n FROM users").n,
    courses: q("SELECT COUNT(*) n FROM courses").n,
    published: q("SELECT COUNT(*) n FROM courses WHERE published=1").n,
  };
  const recent = db.prepare("SELECT p.*, u.email, c.title FROM purchases p JOIN users u ON u.id=p.user_id JOIN courses c ON c.id=p.course_id WHERE p.status IN ('paid','duplicate') ORDER BY p.paid_at DESC LIMIT 8").all();
  const top = db.prepare("SELECT c.title, c.id, COUNT(p.id) n, COALESCE(SUM(p.amount_paise),0) rev FROM courses c LEFT JOIN purchases p ON p.course_id=c.id AND p.status='paid' GROUP BY c.id ORDER BY n DESC, c.position LIMIT 6").all();
  const noVideo = db.prepare("SELECT c.id, c.title FROM courses c WHERE c.published=1 AND NOT EXISTS (SELECT 1 FROM lessons l JOIN lesson_videos v ON v.lesson_id=l.id WHERE l.course_id=c.id) ORDER BY c.position").all();
  res.render("admin/dashboard", { title: "Dashboard", stats, recent, top, noVideo });
});

// ---------- courses ----------
const coursePayload = (b) => ({
  title: String(b.title || "").trim().slice(0, 200),
  short_title: String(b.short_title || "").trim().slice(0, 60) || null,
  summary: String(b.summary || "").trim().slice(0, 400),
  description: String(b.description || "").trim().slice(0, 10000),
  category_id: parseInt(b.category_id, 10) || null,
  subcategory_id: parseInt(b.subcategory_id, 10) || null,
  price_paise: rupeesToPaise(b.price),
  compare_price_paise: b.compare_price ? rupeesToPaise(b.compare_price) : null,
  duration_min: parseInt(b.duration_min, 10) || 0,
  grad1: /^#[0-9a-f]{6}$/i.test(b.grad1) ? b.grad1 : "#7c3aed",
  grad2: /^#[0-9a-f]{6}$/i.test(b.grad2) ? b.grad2 : "#0e7490",
  published: b.published ? 1 : 0, featured: b.featured ? 1 : 0,
  position: parseInt(b.position, 10) || 0,
});
function validSub(p) {
  if (!p.subcategory_id) return true;
  const s = db.prepare("SELECT parent_id FROM categories WHERE id=?").get(p.subcategory_id);
  return s && s.parent_id === p.category_id;
}
const catOptions = () => {
  const all = db.prepare("SELECT * FROM categories ORDER BY position, name").all();
  return all.filter((c) => !c.parent_id).map((m) => ({ ...m, subs: all.filter((s) => s.parent_id === m.id) }));
};

r.get("/courses", need("courses"), (req, res) => {
  const qs = String(req.query.q || "").trim();
  const rows = db.prepare(`SELECT x.*, (SELECT COUNT(*) FROM purchases p WHERE p.course_id=x.id AND p.status='paid') sales,
     (SELECT COUNT(DISTINCT v.lang_code) FROM lesson_videos v JOIN lessons l ON l.id=v.lesson_id WHERE l.course_id=x.id) nlangs
     FROM (${COURSE_SELECT}) x ${qs ? "WHERE x.title LIKE ?" : ""} ORDER BY x.position, x.id`).all(...(qs ? [`%${qs}%`] : []));
  res.render("admin/courses", { title: "Courses", rows, q: qs });
});
r.get("/courses/new", need("courses"), (req, res) => {
  res.render("admin/course-edit", { title: "New course", c: { published: 1, grad1: "#7c3aed", grad2: "#0e7490", position: 0 }, cats: catOptions(), translations: {}, langs: db.prepare("SELECT * FROM languages ORDER BY position").all() });
});
function saveCourse(req, res, id) {
  const p = coursePayload(req.body);
  const back = id ? `/admin/courses/${id}` : "/admin/courses/new";
  if (!p.title || !p.category_id) { removeFile(req.file && req.file.path); flash(req, "error", "Title and main category are required."); return res.redirect(back); }
  if (!validSub(p)) { removeFile(req.file && req.file.path); flash(req, "error", "The sub-category must belong to the selected main category."); return res.redirect(back); }
  const old = id && db.prepare("SELECT * FROM courses WHERE id=?").get(id);
  p.slug = uniqueSlug("courses", req.body.slug || p.title, id);
  p.thumb_image = old ? old.thumb_image : null;
  if (req.file) { if (old && old.thumb_image) removeFile(path.join(ROOT, "public", old.thumb_image)); p.thumb_image = "/uploads/" + req.file.filename; }
  if (req.body.remove_thumb && !req.file) { if (old && old.thumb_image) removeFile(path.join(ROOT, "public", old.thumb_image)); p.thumb_image = null; }
  const cols = Object.keys(p);
  if (id) db.prepare(`UPDATE courses SET ${cols.map((k) => k + "=@" + k).join(",")} WHERE id=@id`).run({ ...p, id });
  else id = db.prepare(`INSERT INTO courses(${cols.join(",")}) VALUES(${cols.map((k) => "@" + k).join(",")})`).run(p).lastInsertRowid;
  // translations
  for (const lg of db.prepare("SELECT code FROM languages").all()) {
    const t = (k) => String(req.body[`tr_${lg.code}_${k}`] || "").trim();
    if (t("title") || t("summary") || t("description")) {
      db.prepare("INSERT INTO course_translations(course_id,lang_code,title,summary,description) VALUES(?,?,?,?,?) ON CONFLICT(course_id,lang_code) DO UPDATE SET title=excluded.title, summary=excluded.summary, description=excluded.description")
        .run(id, lg.code, t("title") || null, t("summary") || null, t("description") || null);
    } else db.prepare("DELETE FROM course_translations WHERE course_id=? AND lang_code=?").run(id, lg.code);
  }
  log(req, `${old ? "Updated" : "Created"} course “${p.title}”`);
  flash(req, "ok", "Course saved.");
  res.redirect(old ? `/admin/courses/${id}` : `/admin/courses/${id}/lessons`);
}
r.post("/courses", need("courses"), imageUpload.single("thumb"), (req, res) => saveCourse(req, res, null));
r.get("/courses/:id", need("courses"), (req, res, next) => {
  const c = db.prepare("SELECT * FROM courses WHERE id=?").get(req.params.id);
  if (!c) return next();
  const translations = Object.fromEntries(db.prepare("SELECT * FROM course_translations WHERE course_id=?").all(c.id).map((t) => [t.lang_code, t]));
  res.render("admin/course-edit", { title: c.title, c, cats: catOptions(), translations, langs: db.prepare("SELECT * FROM languages ORDER BY position").all() });
});
r.post("/courses/:id", need("courses"), imageUpload.single("thumb"), (req, res, next) => {
  if (!db.prepare("SELECT 1 FROM courses WHERE id=?").get(req.params.id)) return next();
  saveCourse(req, res, Number(req.params.id));
});
r.post("/courses/:id/delete", need("courses"), (req, res) => {
  const c = db.prepare("SELECT * FROM courses WHERE id=?").get(req.params.id);
  if (!c) return res.redirect("/admin/courses");
  const sold = db.prepare("SELECT COUNT(*) n FROM purchases WHERE course_id=? AND status='paid'").get(c.id).n;
  if (sold) { flash(req, "error", `“${c.title}” has ${sold} buyer(s) with lifetime access, so it can't be deleted. Unpublish it instead to hide it from the store.`); return res.redirect(`/admin/courses/${c.id}`); }
  for (const v of db.prepare("SELECT v.* FROM lesson_videos v JOIN lessons l ON l.id=v.lesson_id WHERE l.course_id=? AND v.source_type='upload'").all(c.id)) removeFile(path.join(VIDEOS, path.basename(v.source)));
  if (c.thumb_image) removeFile(path.join(ROOT, "public", c.thumb_image));
  db.prepare("DELETE FROM purchases WHERE course_id=?").run(c.id);
  db.prepare("DELETE FROM courses WHERE id=?").run(c.id);
  log(req, `Deleted course “${c.title}”`);
  flash(req, "ok", "Course deleted.");
  res.redirect("/admin/courses");
});

// ---------- lessons & videos ----------
r.get("/courses/:id/lessons", need("courses"), (req, res, next) => {
  const c = db.prepare("SELECT * FROM courses WHERE id=?").get(req.params.id);
  if (!c) return next();
  const lessons = db.prepare("SELECT * FROM lessons WHERE course_id=? ORDER BY position, id").all(c.id).map((l) => ({
    ...l, videos: db.prepare("SELECT v.*, lg.name lang_name FROM lesson_videos v JOIN languages lg ON lg.code=v.lang_code WHERE v.lesson_id=? ORDER BY lg.position").all(l.id),
  }));
  res.render("admin/lessons", { title: "Lessons · " + c.title, c, lessons, langs: db.prepare("SELECT * FROM languages ORDER BY position").all(), maxMb: parseInt(process.env.MAX_VIDEO_MB, 10) || 2048 });
});
r.post("/courses/:id/lessons", need("courses"), (req, res) => {
  const title = String(req.body.title || "").trim();
  if (!title) { flash(req, "error", "Lesson title is required."); return res.redirect(`/admin/courses/${req.params.id}/lessons`); }
  const pos = db.prepare("SELECT COALESCE(MAX(position),-1)+1 p FROM lessons WHERE course_id=?").get(req.params.id).p;
  db.prepare("INSERT INTO lessons(course_id,title,duration_min,is_preview,position) VALUES(?,?,?,?,?)").run(req.params.id, title.slice(0, 200), parseInt(req.body.duration_min, 10) || 0, req.body.is_preview ? 1 : 0, pos);
  flash(req, "ok", "Lesson added. Now add a video for each language.");
  res.redirect(`/admin/courses/${req.params.id}/lessons`);
});
const lessonOf = (id) => db.prepare("SELECT * FROM lessons WHERE id=?").get(id);
r.post("/lessons/:id", need("courses"), (req, res, next) => {
  const l = lessonOf(req.params.id); if (!l) return next();
  db.prepare("UPDATE lessons SET title=?, duration_min=?, is_preview=? WHERE id=?").run(String(req.body.title || l.title).trim().slice(0, 200), parseInt(req.body.duration_min, 10) || 0, req.body.is_preview ? 1 : 0, l.id);
  flash(req, "ok", "Lesson updated.");
  res.redirect(`/admin/courses/${l.course_id}/lessons#l${l.id}`);
});
r.post("/lessons/:id/move", need("courses"), (req, res, next) => {
  const l = lessonOf(req.params.id); if (!l) return next();
  const list = db.prepare("SELECT id FROM lessons WHERE course_id=? ORDER BY position, id").all(l.course_id).map((x) => x.id);
  const i = list.indexOf(l.id), j = req.body.dir === "up" ? i - 1 : i + 1;
  if (j >= 0 && j < list.length) { [list[i], list[j]] = [list[j], list[i]]; list.forEach((id, k) => db.prepare("UPDATE lessons SET position=? WHERE id=?").run(k, id)); }
  res.redirect(`/admin/courses/${l.course_id}/lessons#l${l.id}`);
});
r.post("/lessons/:id/delete", need("courses"), (req, res, next) => {
  const l = lessonOf(req.params.id); if (!l) return next();
  for (const v of db.prepare("SELECT * FROM lesson_videos WHERE lesson_id=? AND source_type='upload'").all(l.id)) removeFile(path.join(VIDEOS, path.basename(v.source)));
  db.prepare("DELETE FROM lessons WHERE id=?").run(l.id);
  flash(req, "ok", "Lesson deleted.");
  res.redirect(`/admin/courses/${l.course_id}/lessons`);
});
r.post("/lessons/:id/videos", need("courses"), videoUpload.single("file"), (req, res, next) => {
  const l = lessonOf(req.params.id); if (!l) { removeFile(req.file && req.file.path); return next(); }
  const back = `/admin/courses/${l.course_id}/lessons#l${l.id}`;
  const lang = String(req.body.lang_code || "");
  if (!db.prepare("SELECT 1 FROM languages WHERE code=?").get(lang)) { removeFile(req.file && req.file.path); flash(req, "error", "Choose a language."); return res.redirect(back); }
  let type, source, original = null;
  if (req.file) { type = "upload"; source = req.file.filename; original = req.file.originalname; }
  else {
    let url = String(req.body.url || "").trim();
    if (!/^https:\/\//i.test(url)) { flash(req, "error", "Upload a video file, or paste an https:// link."); return res.redirect(back); }
    const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/);
    const vm = url.match(/vimeo\.com\/(\d+)(?:\/(\w+))?/);
    if (yt) { type = "embed"; source = `https://www.youtube-nocookie.com/embed/${yt[1]}?rel=0&modestbranding=1`; }
    else if (vm && !/player\.vimeo/.test(url)) { type = "embed"; source = `https://player.vimeo.com/video/${vm[1]}${vm[2] ? "?h=" + vm[2] : ""}`; }
    else if (/\.(mp4|webm|m4v|mov)(\?|$)/i.test(url)) { type = "url"; source = url; }
    else { type = "embed"; source = url; }
  }
  const old = db.prepare("SELECT * FROM lesson_videos WHERE lesson_id=? AND lang_code=?").get(l.id, lang);
  if (old && old.source_type === "upload") removeFile(path.join(VIDEOS, path.basename(old.source)));
  db.prepare("INSERT INTO lesson_videos(lesson_id,lang_code,source_type,source,original_name) VALUES(?,?,?,?,?) ON CONFLICT(lesson_id,lang_code) DO UPDATE SET source_type=excluded.source_type, source=excluded.source, original_name=excluded.original_name")
    .run(l.id, lang, type, source, original);
  flash(req, "ok", "Video saved.");
  res.redirect(back);
});
r.post("/videos/:id/delete", need("courses"), (req, res, next) => {
  const v = db.prepare("SELECT v.*, l.course_id FROM lesson_videos v JOIN lessons l ON l.id=v.lesson_id WHERE v.id=?").get(req.params.id);
  if (!v) return next();
  if (v.source_type === "upload") removeFile(path.join(VIDEOS, path.basename(v.source)));
  db.prepare("DELETE FROM lesson_videos WHERE id=?").run(v.id);
  flash(req, "ok", "Video removed.");
  res.redirect(`/admin/courses/${v.course_id}/lessons#l${v.lesson_id}`);
});

// ---------- categories ----------
r.get("/categories", need("categories"), (req, res) => {
  const all = db.prepare(`SELECT cat.*, (SELECT COUNT(*) FROM courses c WHERE c.category_id=cat.id OR c.subcategory_id=cat.id) n FROM categories cat ORDER BY position, name`).all();
  const tree = all.filter((c) => !c.parent_id).map((m) => ({ ...m, subs: all.filter((s) => s.parent_id === m.id) }));
  res.render("admin/categories", { title: "Categories", tree });
});
r.post("/categories", need("categories"), (req, res) => {
  const name = String(req.body.name || "").trim().slice(0, 80);
  const parent = parseInt(req.body.parent_id, 10) || null;
  if (!name) { flash(req, "error", "Name is required."); return res.redirect("/admin/categories"); }
  const parentRow = parent && db.prepare("SELECT * FROM categories WHERE id=? AND parent_id IS NULL").get(parent);
  if (parent && !parentRow) { flash(req, "error", "Sub-categories must sit under a main category."); return res.redirect("/admin/categories"); }
  const color = /^#[0-9a-f]{6}$/i.test(req.body.color) ? req.body.color : parentRow ? parentRow.color : "#8b5cf6";
  const pos = db.prepare("SELECT COALESCE(MAX(position),-1)+1 p FROM categories WHERE parent_id IS ?").get(parent).p;
  db.prepare("INSERT INTO categories(parent_id,name,slug,color,position) VALUES(?,?,?,?,?)").run(parent, name, uniqueSlug("categories", (parentRow ? parentRow.name + " " : "") + name), color, pos);
  flash(req, "ok", `${parent ? "Sub-category" : "Category"} “${name}” added.`);
  res.redirect("/admin/categories");
});
r.post("/categories/:id", need("categories"), (req, res) => {
  const c = db.prepare("SELECT * FROM categories WHERE id=?").get(req.params.id);
  if (c) {
    const color = /^#[0-9a-f]{6}$/i.test(req.body.color) ? req.body.color : c.color;
    db.prepare("UPDATE categories SET name=?, color=?, position=? WHERE id=?").run(String(req.body.name || c.name).trim().slice(0, 80), color, parseInt(req.body.position, 10) || 0, c.id);
    flash(req, "ok", "Category updated.");
  }
  res.redirect("/admin/categories");
});
r.post("/categories/:id/delete", need("categories"), (req, res) => {
  const c = db.prepare("SELECT * FROM categories WHERE id=?").get(req.params.id);
  if (c) {
    const used = db.prepare("SELECT COUNT(*) n FROM courses WHERE category_id=? OR subcategory_id=? OR subcategory_id IN (SELECT id FROM categories WHERE parent_id=?)").get(c.id, c.id, c.id).n;
    if (used) flash(req, "error", `“${c.name}” is used by ${used} course(s). Move those courses first.`);
    else { db.prepare("DELETE FROM categories WHERE id=?").run(c.id); flash(req, "ok", "Category deleted."); }
  }
  res.redirect("/admin/categories");
});

// ---------- languages ----------
r.get("/languages", need("languages"), (req, res) => {
  const rows = db.prepare("SELECT lg.*, (SELECT COUNT(*) FROM lesson_videos v WHERE v.lang_code=lg.code) videos FROM languages lg ORDER BY position").all();
  res.render("admin/languages", { title: "Languages", rows });
});
r.post("/languages", need("languages"), (req, res) => {
  const code = String(req.body.code || "").trim().toLowerCase();
  const name = String(req.body.name || "").trim();
  if (!/^[a-z]{2,3}(-[a-z]{2})?$/.test(code) || !name) { flash(req, "error", "Enter a language code like “te” or “pt-br” and a name."); return res.redirect("/admin/languages"); }
  if (db.prepare("SELECT 1 FROM languages WHERE code=?").get(code)) { flash(req, "error", "That language already exists."); return res.redirect("/admin/languages"); }
  const pos = db.prepare("SELECT COALESCE(MAX(position),-1)+1 p FROM languages").get().p;
  db.prepare("INSERT INTO languages(code,name,native_name,position) VALUES(?,?,?,?)").run(code, name.slice(0, 60), String(req.body.native_name || "").trim().slice(0, 60) || null, pos);
  flash(req, "ok", `${name} added.`);
  res.redirect("/admin/languages");
});
r.post("/languages/:id", need("languages"), (req, res) => {
  const l = db.prepare("SELECT * FROM languages WHERE id=?").get(req.params.id);
  if (l) {
    db.prepare("UPDATE languages SET name=?, native_name=?, position=?, active=? WHERE id=?").run(String(req.body.name || l.name).trim().slice(0, 60), String(req.body.native_name || "").trim().slice(0, 60) || null, parseInt(req.body.position, 10) || 0, req.body.active ? 1 : 0, l.id);
    flash(req, "ok", "Language updated.");
  }
  res.redirect("/admin/languages");
});

// ---------- orders ----------
r.get("/orders", need("orders"), (req, res) => {
  const status = ["paid", "created", "failed", "duplicate", "refunded"].includes(req.query.status) ? req.query.status : "";
  const qs = String(req.query.q || "").trim();
  const where = [], args = [];
  if (status) { where.push("p.status=?"); args.push(status); }
  if (qs) { where.push("(u.email LIKE ? OR c.title LIKE ? OR p.razorpay_payment_id LIKE ? OR p.razorpay_order_id LIKE ?)"); args.push(...Array(4).fill(`%${qs}%`)); }
  const rows = db.prepare(`SELECT p.*, u.email, u.name uname, c.title FROM purchases p JOIN users u ON u.id=p.user_id JOIN courses c ON c.id=p.course_id ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY p.id DESC LIMIT 500`).all(...args);
  const total = rows.filter((x) => x.status === "paid").reduce((s, x) => s + x.amount_paise, 0);
  res.render("admin/orders", { title: "Orders", rows, status, q: qs, total });
});
r.post("/orders/:id/refunded", need("orders"), (req, res) => {
  const p = db.prepare("SELECT * FROM purchases WHERE id=?").get(req.params.id);
  if (p && ["paid", "duplicate"].includes(p.status)) {
    db.prepare("UPDATE purchases SET status='refunded', note=? WHERE id=?").run("Marked refunded by " + req.admin.email + ". Issue the refund in the Razorpay dashboard.", p.id);
    log(req, `Marked order #${p.id} refunded`);
    flash(req, "ok", `Order #${p.id} marked as refunded and access removed. Remember to issue the refund in your Razorpay dashboard.`);
  }
  res.redirect(req.get("referer") && req.get("referer").includes("/admin/") ? req.get("referer") : "/admin/orders");
});

// ---------- customers ----------
r.get("/customers", need("customers"), (req, res) => {
  const qs = String(req.query.q || "").trim();
  const rows = db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM purchases p WHERE p.user_id=u.id AND p.status='paid') owned,
    (SELECT COALESCE(SUM(amount_paise),0) FROM purchases p WHERE p.user_id=u.id AND p.status='paid') spent
    FROM users u ${qs ? "WHERE u.email LIKE ? OR u.name LIKE ?" : ""} ORDER BY u.id DESC LIMIT 500`).all(...(qs ? [`%${qs}%`, `%${qs}%`] : []));
  res.render("admin/customers", { title: "Customers", rows, q: qs });
});
r.get("/customers/:id", need("customers"), (req, res, next) => {
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(req.params.id);
  if (!u) return next();
  const purchases = db.prepare("SELECT p.*, c.title FROM purchases p JOIN courses c ON c.id=p.course_id WHERE p.user_id=? ORDER BY p.id DESC").all(u.id);
  const ownedIds = new Set(purchases.filter((p) => p.status === "paid").map((p) => p.course_id));
  const courses = db.prepare("SELECT id, title FROM courses ORDER BY title").all().filter((c) => !ownedIds.has(c.id));
  res.render("admin/customer", { title: u.email, u, purchases, courses });
});
r.post("/customers/:id/grant", need("customers"), (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(req.params.id);
  const c = db.prepare("SELECT * FROM courses WHERE id=?").get(req.body.course_id);
  if (u && c) {
    const id = db.prepare("INSERT INTO purchases(user_id,course_id,amount_paise,provider,note) VALUES(?,?,0,'manual',?)").run(u.id, c.id, "Granted by " + req.admin.email).lastInsertRowid;
    markPaid(id);
    log(req, `Granted “${c.title}” to ${u.email}`);
    flash(req, "ok", `Access to “${c.title}” granted.`);
  }
  res.redirect(`/admin/customers/${req.params.id}`);
});
r.post("/purchases/:id/revoke", need("customers"), (req, res) => {
  const p = db.prepare("SELECT * FROM purchases WHERE id=?").get(req.params.id);
  if (p) {
    db.prepare("UPDATE purchases SET status='revoked', note=? WHERE id=?").run("Revoked by " + req.admin.email, p.id);
    log(req, `Revoked purchase #${p.id}`);
    flash(req, "ok", "Access removed.");
  }
  res.redirect(p ? `/admin/customers/${p.user_id}` : "/admin/customers");
});
r.post("/customers/:id/block", need("customers"), (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(req.params.id);
  if (u) { db.prepare("UPDATE users SET blocked=? WHERE id=?").run(u.blocked ? 0 : 1, u.id); log(req, `${u.blocked ? "Unblocked" : "Blocked"} ${u.email}`); flash(req, "ok", u.blocked ? "Customer unblocked." : "Customer blocked."); }
  res.redirect(`/admin/customers/${req.params.id}`);
});

// ---------- tickets ----------
r.get("/tickets", need("tickets"), (req, res) => {
  const status = ["open", "answered", "closed"].includes(req.query.status) ? req.query.status : "open";
  res.render("admin/tickets", { title: "Support tickets", status, rows: db.prepare("SELECT * FROM tickets WHERE status=? ORDER BY id DESC").all(status) });
});
r.get("/tickets/:id", need("tickets"), (req, res, next) => {
  const t = db.prepare("SELECT * FROM tickets WHERE id=?").get(req.params.id);
  if (!t) return next();
  const u = db.prepare("SELECT * FROM users WHERE email=?").get(t.email.toLowerCase());
  const purchases = u ? db.prepare("SELECT p.*, c.title FROM purchases p JOIN courses c ON c.id=p.course_id WHERE p.user_id=? ORDER BY p.id DESC LIMIT 10").all(u.id) : [];
  res.render("admin/ticket", { title: "Ticket #" + t.id, t, u, purchases });
});
r.post("/tickets/:id", need("tickets"), (req, res) => {
  const status = ["open", "answered", "closed"].includes(req.body.status) ? req.body.status : "open";
  db.prepare("UPDATE tickets SET status=?, admin_note=? WHERE id=?").run(status, String(req.body.admin_note || "").slice(0, 5000), req.params.id);
  flash(req, "ok", "Ticket updated.");
  res.redirect(`/admin/tickets/${req.params.id}`);
});

// ---------- settings ----------
const SETTING_KEYS = ["site_name", "tagline", "hero_badge", "hero_title", "hero_text", "support_email", "support_phone", "business_address", "about_text", "faq", "terms_text", "privacy_text", "refund_text"];
r.get("/settings", need("settings"), (req, res) => res.render("admin/settings", { title: "Settings", s: getSettings(), defaults: DEFAULT_SETTINGS }));
r.post("/settings", need("settings"), (req, res) => {
  for (const k of SETTING_KEYS) if (k in req.body) setSetting(k, String(req.body[k]).slice(0, 20000));
  log(req, "Updated site settings");
  flash(req, "ok", "Settings saved.");
  res.redirect("/admin/settings");
});

// ---------- staff & roles (main admin only) ----------
r.get("/staff", ownerOnly, (req, res) => {
  res.render("admin/staff", { title: "Admin users", rows: db.prepare("SELECT a.*, r.name role_name FROM admins a LEFT JOIN roles r ON r.id=a.role_id ORDER BY a.is_owner DESC, a.id").all(), roles: db.prepare("SELECT * FROM roles ORDER BY name").all(), activity: db.prepare("SELECT l.*, a.email FROM activity_log l LEFT JOIN admins a ON a.id=l.admin_id ORDER BY l.id DESC LIMIT 30").all() });
});
r.post("/staff", ownerOnly, (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const pass = String(req.body.password || "");
  const role = parseInt(req.body.role_id, 10) || null;
  if (!/^\S+@\S+\.\S+$/.test(email) || pass.length < 10 || !role) { flash(req, "error", "Enter a valid email, a role, and a password of at least 10 characters."); return res.redirect("/admin/staff"); }
  if (db.prepare("SELECT 1 FROM admins WHERE email=?").get(email)) { flash(req, "error", "An admin user with that email already exists."); return res.redirect("/admin/staff"); }
  db.prepare("INSERT INTO admins(email,name,password_hash,role_id) VALUES(?,?,?,?)").run(email, String(req.body.name || "").trim().slice(0, 80), bcrypt.hashSync(pass, 12), role);
  log(req, `Created admin user ${email}`);
  flash(req, "ok", `Admin user ${email} created. Share the password with them securely; they can change it under My account.`);
  res.redirect("/admin/staff");
});
r.post("/staff/:id", ownerOnly, (req, res) => {
  const a = db.prepare("SELECT * FROM admins WHERE id=? AND is_owner=0").get(req.params.id);
  if (a) {
    db.prepare("UPDATE admins SET name=?, role_id=?, active=? WHERE id=?").run(String(req.body.name || "").trim().slice(0, 80), parseInt(req.body.role_id, 10) || null, req.body.active ? 1 : 0, a.id);
    if (req.body.password) {
      if (String(req.body.password).length < 10) { flash(req, "error", "New password must be at least 10 characters."); return res.redirect("/admin/staff"); }
      db.prepare("UPDATE admins SET password_hash=? WHERE id=?").run(bcrypt.hashSync(String(req.body.password), 12), a.id);
    }
    log(req, `Updated admin user ${a.email}`);
    flash(req, "ok", "Admin user updated.");
  }
  res.redirect("/admin/staff");
});
r.post("/staff/:id/delete", ownerOnly, (req, res) => {
  const a = db.prepare("SELECT * FROM admins WHERE id=? AND is_owner=0").get(req.params.id);
  if (a) { db.prepare("DELETE FROM admins WHERE id=?").run(a.id); log(req, `Deleted admin user ${a.email}`); flash(req, "ok", "Admin user deleted."); }
  res.redirect("/admin/staff");
});
const permsFrom = (b) => Object.keys(PERMISSIONS).filter((p) => b["perm_" + p]);
r.get("/roles", ownerOnly, (req, res) => {
  res.render("admin/roles", { title: "Roles", rows: db.prepare("SELECT r.*, (SELECT COUNT(*) FROM admins a WHERE a.role_id=r.id) n FROM roles r ORDER BY name").all().map((x) => ({ ...x, perms: JSON.parse(x.permissions) })) });
});
r.post("/roles", ownerOnly, (req, res) => {
  const name = String(req.body.name || "").trim().slice(0, 60);
  if (!name) { flash(req, "error", "Role name is required."); return res.redirect("/admin/roles"); }
  try { db.prepare("INSERT INTO roles(name,permissions) VALUES(?,?)").run(name, JSON.stringify(permsFrom(req.body))); flash(req, "ok", `Role “${name}” created.`); log(req, `Created role ${name}`); }
  catch { flash(req, "error", "A role with that name already exists."); }
  res.redirect("/admin/roles");
});
r.post("/roles/:id", ownerOnly, (req, res) => {
  const name = String(req.body.name || "").trim().slice(0, 60);
  try { db.prepare("UPDATE roles SET name=?, permissions=? WHERE id=?").run(name, JSON.stringify(permsFrom(req.body)), req.params.id); flash(req, "ok", "Role updated."); log(req, `Updated role ${name}`); }
  catch { flash(req, "error", "A role with that name already exists."); }
  res.redirect("/admin/roles");
});
r.post("/roles/:id/delete", ownerOnly, (req, res) => {
  const n = db.prepare("SELECT COUNT(*) n FROM admins WHERE role_id=?").get(req.params.id).n;
  if (n) flash(req, "error", `This role is assigned to ${n} admin user(s). Change their role first.`);
  else { db.prepare("DELETE FROM roles WHERE id=?").run(req.params.id); flash(req, "ok", "Role deleted."); }
  res.redirect("/admin/roles");
});

// ---------- own account ----------
r.get("/account", (req, res) => res.render("admin/account", { title: "My account" }));
r.post("/account", (req, res) => {
  const { current, password, confirm } = req.body;
  if (!bcrypt.compareSync(String(current || ""), req.admin.password_hash)) flash(req, "error", "Current password is incorrect.");
  else if (String(password || "").length < 10) flash(req, "error", "New password must be at least 10 characters.");
  else if (password !== confirm) flash(req, "error", "The new passwords don't match.");
  else { db.prepare("UPDATE admins SET password_hash=? WHERE id=?").run(bcrypt.hashSync(password, 12), req.admin.id); flash(req, "ok", "Password changed."); }
  res.redirect("/admin/account");
});

// Multer errors (file too large, etc.)
r.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) { flash(req, "error", err.code === "LIMIT_FILE_SIZE" ? "That file is too large." : "Upload failed: " + err.message); return res.redirect(req.get("referer") || "/admin"); }
  next(err);
});

module.exports = r;
