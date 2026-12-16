const path = require("path");
const fs = require("fs");
const express = require("express");
const { db } = require("../db");
const { COURSE_SELECT, decorate, localize, courseLanguages, ownsCourse } = require("../lib");

const r = express.Router();
const VIDEO_DIR = path.join(__dirname, "..", "..", "storage", "videos");

function requireUser(req, res, next) {
  if (!req.user) return res.redirect("/auth/login?next=" + encodeURIComponent(req.originalUrl));
  next();
}

r.get("/dashboard", requireUser, (req, res) => {
  const rows = db.prepare(`${COURSE_SELECT} JOIN purchases p ON p.course_id=c.id AND p.status='paid' AND p.user_id=? ORDER BY p.paid_at DESC`).all(req.user.id);
  const courses = decorate(rows, res.locals.lang).map((c) => {
    const done = db.prepare("SELECT COUNT(*) n FROM progress pr JOIN lessons l ON l.id=pr.lesson_id WHERE pr.user_id=? AND l.course_id=? AND pr.completed=1").get(req.user.id, c.id).n;
    return { ...c, done, pct: c.lesson_count ? Math.round((done / c.lesson_count) * 100) : 0 };
  });
  res.render("pages/dashboard", { title: "My Tutorials", courses, tab: "library" });
});

r.get("/dashboard/purchases", requireUser, (req, res) => {
  const orders = db.prepare(`SELECT p.*, c.title, c.slug FROM purchases p JOIN courses c ON c.id=p.course_id
    WHERE p.user_id=? AND p.status IN ('paid','duplicate') ORDER BY p.created_at DESC`).all(req.user.id);
  res.render("pages/purchases", { title: "Purchases", orders, tab: "purchases" });
});

r.get("/dashboard/receipt/:id", requireUser, (req, res, next) => {
  const o = db.prepare("SELECT p.*, c.title FROM purchases p JOIN courses c ON c.id=p.course_id WHERE p.id=? AND p.user_id=? AND p.status IN ('paid','duplicate')").get(req.params.id, req.user.id);
  if (!o) return next();
  res.render("pages/receipt", { title: "Receipt #" + o.id, o, layoutless: true });
});

r.get("/learn/:slug", requireUser, (req, res, next) => {
  const base = db.prepare(`${COURSE_SELECT} WHERE c.slug=?`).get(req.params.slug);
  if (!base) return next();
  if (!ownsCourse(req.user.id, base.id)) return res.redirect("/courses/" + base.slug);
  const langs = courseLanguages(base.id);
  const lessons = db.prepare("SELECT * FROM lessons WHERE course_id=? ORDER BY position, id").all(base.id);
  const done = new Set(db.prepare("SELECT lesson_id FROM progress WHERE user_id=? AND completed=1").all(req.user.id).map((x) => x.lesson_id));
  const lesson = lessons.find((l) => String(l.id) === String(req.query.lesson)) || lessons.find((l) => !done.has(l.id)) || lessons[0];
  let videos = lesson ? db.prepare("SELECT v.*, lg.name lang_name, lg.native_name FROM lesson_videos v JOIN languages lg ON lg.code=v.lang_code WHERE v.lesson_id=? ORDER BY lg.position").all(lesson.id) : [];
  const want = req.query.lang || res.locals.lang;
  const video = videos.find((v) => v.lang_code === want) || videos.find((v) => v.lang_code === "en") || videos[0] || null;
  const course = localize(base, video ? video.lang_code : res.locals.lang);
  const idx = lesson ? lessons.indexOf(lesson) : -1;
  res.render("pages/learn", { title: course.title, course, langs, lessons, lesson, videos, video, done, next: lessons[idx + 1], prev: lessons[idx - 1] });
});

r.post("/learn/progress", requireUser, (req, res) => {
  const lesson = db.prepare("SELECT * FROM lessons WHERE id=?").get(req.body.lesson_id);
  if (!lesson || !ownsCourse(req.user.id, lesson.course_id)) return res.sendStatus(403);
  const completed = req.body.completed === "0" ? 0 : 1;
  db.prepare("INSERT INTO progress(user_id,lesson_id,completed) VALUES(?,?,?) ON CONFLICT(user_id,lesson_id) DO UPDATE SET completed=excluded.completed, updated_at=datetime('now')").run(req.user.id, lesson.id, completed);
  if (req.get("accept") && req.get("accept").includes("json")) return res.json({ ok: true });
  const c = db.prepare("SELECT slug FROM courses WHERE id=?").get(lesson.course_id);
  const nextL = db.prepare("SELECT id FROM lessons WHERE course_id=? AND (position>? OR (position=? AND id>?)) ORDER BY position, id LIMIT 1").get(lesson.course_id, lesson.position, lesson.position, lesson.id);
  res.redirect(`/learn/${c.slug}?lesson=${completed && nextL ? nextL.id : lesson.id}`);
});

// Streams uploaded videos only to buyers, admins, or anyone for free-preview lessons.
r.get("/media/video/:id", (req, res) => {
  const v = db.prepare("SELECT v.*, l.course_id, l.is_preview FROM lesson_videos v JOIN lessons l ON l.id=v.lesson_id WHERE v.id=?").get(req.params.id);
  if (!v || v.source_type !== "upload") return res.sendStatus(404);
  const allowed = v.is_preview || req.session.adminId || (req.user && ownsCourse(req.user.id, v.course_id));
  if (!allowed) return res.sendStatus(403);
  const file = path.join(VIDEO_DIR, path.basename(v.source));
  if (!fs.existsSync(file)) return res.sendStatus(404);
  res.set("Cache-Control", "private, no-store");
  res.set("Content-Disposition", "inline");
  res.sendFile(file);
});

module.exports = r;
module.exports.requireUser = requireUser;
