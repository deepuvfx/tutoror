const crypto = require("crypto");
const { db } = require("./db");

const inr = (paise) => "₹" + (Math.round(paise) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const slugify = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80) || "item";

function uniqueSlug(table, base, exceptId) {
  let s = slugify(base), n = 1;
  while (db.prepare(`SELECT id FROM ${table} WHERE slug=? AND id IS NOT ?`).get(s, exceptId || null)) s = slugify(base) + "-" + ++n;
  return s;
}

const COURSE_SELECT = `
  SELECT c.*, mc.name cat_name, mc.slug cat_slug, mc.color cat_color, sc.name sub_name, sc.slug sub_slug,
    (SELECT COUNT(*) FROM lessons l WHERE l.course_id=c.id) lesson_count
  FROM courses c LEFT JOIN categories mc ON mc.id=c.category_id LEFT JOIN categories sc ON sc.id=c.subcategory_id`;

function courseLanguages(courseId) {
  return db.prepare(`SELECT DISTINCT lg.code, lg.name, lg.native_name, lg.position FROM lesson_videos v
    JOIN lessons l ON l.id=v.lesson_id JOIN languages lg ON lg.code=v.lang_code
    WHERE l.course_id=? AND lg.active=1 ORDER BY lg.position`).all(courseId);
}

// Applies a translation for the chosen language when one exists.
function localize(course, lang) {
  if (!course || !lang) return course;
  const t = db.prepare("SELECT * FROM course_translations WHERE course_id=? AND lang_code=?").get(course.id, lang);
  if (!t) return course;
  return { ...course, title: t.title || course.title, summary: t.summary || course.summary, description: t.description || course.description };
}

function decorate(list, lang) {
  return list.map((c) => ({ ...localize(c, lang), langs: courseLanguages(c.id) }));
}

function ownsCourse(userId, courseId) {
  if (!userId) return false;
  return !!db.prepare("SELECT 1 FROM purchases WHERE user_id=? AND course_id=? AND status='paid'").get(userId, courseId);
}

function ownedCourseIds(userId) {
  if (!userId) return new Set();
  return new Set(db.prepare("SELECT course_id FROM purchases WHERE user_id=? AND status='paid'").all(userId).map((r) => r.course_id));
}

function categoryTree() {
  const all = db.prepare(`SELECT cat.*, (SELECT COUNT(*) FROM courses c WHERE c.published=1 AND (c.category_id=cat.id OR c.subcategory_id=cat.id)) n
    FROM categories cat ORDER BY position, name`).all();
  const mains = all.filter((c) => !c.parent_id);
  return mains.map((m) => ({ ...m, subs: all.filter((s) => s.parent_id === m.id) }));
}

function markPaid(purchaseId, paymentId) {
  const p = db.prepare("SELECT * FROM purchases WHERE id=?").get(purchaseId);
  if (!p || p.status === "paid") return p;
  const already = ownsCourse(p.user_id, p.course_id);
  if (already) {
    db.prepare("UPDATE purchases SET status='duplicate', razorpay_payment_id=COALESCE(?,razorpay_payment_id), note='Paid again for an owned course — consider refunding' WHERE id=?").run(paymentId || null, purchaseId);
  } else {
    db.prepare("UPDATE purchases SET status='paid', razorpay_payment_id=COALESCE(?,razorpay_payment_id), paid_at=datetime('now') WHERE id=?").run(paymentId || null, purchaseId);
  }
  return db.prepare("SELECT * FROM purchases WHERE id=?").get(purchaseId);
}

// --- CSRF: one token per session, checked on every form POST.
function csrf(req, res, next) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString("hex");
  res.locals.csrf = req.session.csrf;
  if (["POST", "PUT", "DELETE"].includes(req.method)) {
    const t = (req.body && req.body._csrf) || req.get("x-csrf-token") || req.query._csrf;
    if (!t || t.length !== req.session.csrf.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(req.session.csrf))) {
      return res.status(403).send("Your session expired. Please go back, refresh the page and try again.");
    }
  }
  next();
}

const paragraphs = (text) =>
  String(text || "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

module.exports = { inr, slugify, uniqueSlug, COURSE_SELECT, courseLanguages, localize, decorate, ownsCourse, ownedCourseIds, categoryTree, markPaid, csrf, paragraphs };
