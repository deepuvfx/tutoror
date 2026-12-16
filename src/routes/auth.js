const express = require("express");
const { db } = require("../db");

module.exports = (passport, googleEnabled) => {
  const r = express.Router();
  const safeNext = (n) => (typeof n === "string" && /^\/[^/\\]/.test(n) ? n : "/dashboard");

  r.get("/login", (req, res) => {
    if (req.user) return res.redirect(safeNext(req.query.next));
    if (req.query.blocked) res.locals.flash = { type: "error", text: "This account has been suspended. Please contact support." };
    else if (req.query.error) res.locals.flash = { type: "error", text: "Google sign-in didn't complete. Please try again." };
    res.render("pages/login", { title: "Sign in", next: safeNext(req.query.next) });
  });

  r.get("/google", (req, res, next) => {
    if (!googleEnabled) return res.status(503).render("pages/message", { title: "Sign-in unavailable", heading: "Google sign-in isn't set up yet", text: "The site owner needs to add Google sign-in keys. Please try again later.", cta: { href: "/", label: "Back to home" } });
    req.session.afterLogin = safeNext(req.query.next);
    passport.authenticate("google", { scope: ["profile", "email"], prompt: "select_account", session: false })(req, res, next);
  });

  r.get("/google/callback", (req, res, next) => {
    passport.authenticate("google", { session: false }, (err, u) => {
      if (err || !u) return res.redirect("/auth/login?error=1");
      const dest = req.session.afterLogin || "/dashboard";
      const lang = req.session.lang, adminId = req.session.adminId;
      req.session.regenerate(() => {
        req.session.userId = u.id;
        if (adminId) req.session.adminId = adminId;
        if (lang) { req.session.lang = lang; db.prepare("UPDATE users SET preferred_lang=COALESCE(preferred_lang,?) WHERE id=?").run(lang, u.id); }
        const user = db.prepare("SELECT blocked FROM users WHERE id=?").get(u.id);
        if (user.blocked) { delete req.session.userId; return res.redirect("/auth/login?blocked=1"); }
        res.redirect(dest);
      });
    })(req, res, next);
  });

  // Local testing only: sign in as any email without Google. Disabled in production.
  r.post("/dev", (req, res) => {
    const allowed = process.env.TEST_MODE === "1" || (process.env.NODE_ENV !== "production" && process.env.DEV_LOGIN === "1");
    if (!allowed) return res.sendStatus(404);
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!email.includes("@")) return res.redirect("/auth/login");
    let u = db.prepare("SELECT id FROM users WHERE email=?").get(email);
    if (!u) u = { id: db.prepare("INSERT INTO users(email,name) VALUES(?,?)").run(email, email.split("@")[0]).lastInsertRowid };
    req.session.userId = u.id;
    res.redirect(safeNext(req.body.next));
  });

  r.post("/logout", (req, res) => {
    delete req.session.userId;
    res.redirect("/");
  });
  return r;
};
