const express = require("express");
const { db } = require("../db");
const { COURSE_SELECT, decorate, localize, courseLanguages, ownsCourse, ownedCourseIds, categoryTree, paragraphs } = require("../lib");

const r = express.Router();

r.get("/", (req, res) => {
  const lang = res.locals.lang;
  let popular = db.prepare(`${COURSE_SELECT} WHERE c.published=1 ORDER BY c.featured DESC, c.position, c.id DESC LIMIT 8`).all();
  popular = decorate(popular, lang);
  const featured = popular.find((c) => c.featured) || popular[0];
  const stats = {
    tutorials: db.prepare("SELECT COUNT(*) n FROM courses WHERE published=1").get().n,
    languages: db.prepare("SELECT COUNT(DISTINCT v.lang_code) n FROM lesson_videos v JOIN lessons l ON l.id=v.lesson_id JOIN courses c ON c.id=l.course_id WHERE c.published=1").get().n,
    categories: db.prepare("SELECT COUNT(*) n FROM categories WHERE parent_id IS NULL").get().n,
  };
  let library = [];
  if (req.user) {
    library = decorate(db.prepare(`${COURSE_SELECT} JOIN purchases p ON p.course_id=c.id AND p.status='paid' AND p.user_id=? ORDER BY p.paid_at DESC LIMIT 3`).all(req.user.id), lang);
  }
  const tabs = categoryTree().filter((c) => c.n > 0).slice(0, 7);
  res.render("pages/home", { title: null, popular, featured, stats, cats: categoryTree(), tabs, library, owned: ownedCourseIds(req.user && req.user.id) });
});

r.get("/courses", (req, res) => {
  const lang = res.locals.lang;
  const { cat, sub, q, sort } = req.query;
  const where = ["c.published=1"], args = [];
  let activeCat = null, activeSub = null;
  if (cat) { activeCat = db.prepare("SELECT * FROM categories WHERE slug=? AND parent_id IS NULL").get(cat); if (activeCat) { where.push("c.category_id=?"); args.push(activeCat.id); } }
  if (sub) { activeSub = db.prepare("SELECT * FROM categories WHERE slug=? AND parent_id IS NOT NULL").get(sub); if (activeSub) { where.push("c.subcategory_id=?"); args.push(activeSub.id); if (!activeCat) activeCat = db.prepare("SELECT * FROM categories WHERE id=?").get(activeSub.parent_id); } }
  if (q && q.trim()) {
    where.push("(c.title LIKE ? OR c.summary LIKE ? OR mc.name LIKE ? OR sc.name LIKE ? OR c.id IN (SELECT course_id FROM course_translations WHERE title LIKE ?))");
    const like = `%${q.trim()}%`; args.push(like, like, like, like, like);
  }
  const order = { new: "c.id DESC", "price-asc": "c.price_paise ASC", "price-desc": "c.price_paise DESC" }[sort] || "c.featured DESC, c.position, c.id DESC";
  const courses = decorate(db.prepare(`${COURSE_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order}`).all(...args), lang);
  res.render("pages/courses", { title: activeSub ? activeSub.name : activeCat ? activeCat.name + " tutorials" : "Courses", courses, cats: categoryTree(), activeCat, activeSub, q: q || "", sort: sort || "", owned: ownedCourseIds(req.user && req.user.id) });
});

r.get("/courses/:slug", (req, res, next) => {
  const base = db.prepare(`${COURSE_SELECT} WHERE c.slug=?`).get(req.params.slug);
  if (!base || (!base.published && !ownsCourse(req.user && req.user.id, base.id))) return next();
  const langs = courseLanguages(base.id);
  const pick = req.query.lang && langs.find((l) => l.code === req.query.lang) ? req.query.lang : res.locals.lang;
  const course = localize(base, pick);
  const lessons = db.prepare("SELECT * FROM lessons WHERE course_id=? ORDER BY position, id").all(base.id);
  const preview = lessons.find((l) => l.is_preview);
  let previewVideo = null;
  if (preview) {
    const vids = db.prepare("SELECT * FROM lesson_videos WHERE lesson_id=?").all(preview.id);
    previewVideo = vids.find((v) => v.lang_code === pick) || vids[0] || null;
  }
  const related = decorate(db.prepare(`${COURSE_SELECT} WHERE c.published=1 AND c.category_id=? AND c.id<>? ORDER BY c.position LIMIT 4`).all(base.category_id, base.id), res.locals.lang);
  res.render("pages/course", { title: course.title, course, langs, pick, lessons, preview, previewVideo, related, owned: ownsCourse(req.user && req.user.id, base.id), ownedSet: ownedCourseIds(req.user && req.user.id) });
});

r.get("/about", (req, res) => {
  const stats = {
    tutorials: db.prepare("SELECT COUNT(*) n FROM courses WHERE published=1").get().n,
    categories: db.prepare("SELECT COUNT(*) n FROM categories WHERE parent_id IS NULL").get().n,
  };
  res.render("pages/about", { title: "About", paras: paragraphs(res.locals.site.about_text), stats, cats: categoryTree() });
});

r.get("/support", (req, res) => {
  const faq = String(res.locals.site.faq || "").split("\n").map((l) => l.split("|")).filter((p) => p.length >= 2 && p[0].trim()).map(([q, ...a]) => ({ q: q.trim(), a: a.join("|").trim() }));
  res.render("pages/support", { title: "Support", faq, sent: req.query.sent === "1", form: {} });
});

r.post("/support", (req, res) => {
  const name = String(req.body.name || "").trim().slice(0, 120);
  const email = String(req.body.email || (req.user && req.user.email) || "").trim().slice(0, 200);
  const subject = String(req.body.subject || "").trim().slice(0, 200);
  const message = String(req.body.message || "").trim().slice(0, 5000);
  if (req.body.website) return res.redirect("/support?sent=1"); // spam honeypot
  if (!/^\S+@\S+\.\S+$/.test(email) || !subject || message.length < 5) {
    req.session.flash = { type: "error", text: "Please fill in a valid email, a subject and your message." };
    return res.redirect("/support#contact");
  }
  db.prepare("INSERT INTO tickets(user_id,name,email,subject,message) VALUES(?,?,?,?,?)").run(req.user ? req.user.id : null, name, email, subject, message);
  res.redirect("/support?sent=1#contact");
});

for (const [route, key, title] of [["/terms", "terms_text", "Terms of Use"], ["/privacy", "privacy_text", "Privacy Policy"], ["/refunds", "refund_text", "Refund Policy"]]) {
  r.get(route, (req, res) => res.render("pages/legal", { title, paras: paragraphs(res.locals.site[key]) }));
}

r.post("/language", (req, res) => {
  const code = String(req.body.lang || "");
  if (db.prepare("SELECT 1 FROM languages WHERE code=? AND active=1").get(code)) {
    req.session.lang = code;
    if (req.user) db.prepare("UPDATE users SET preferred_lang=? WHERE id=?").run(code, req.user.id);
  }
  const back = String(req.body.back || "/");
  res.redirect(/^\/[^/\\]/.test(back) || back === "/" ? back : "/");
});

module.exports = r;
