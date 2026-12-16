require("dotenv").config();
const path = require("path");
const express = require("express");
const session = require("express-session");
const SqliteStore = require("better-sqlite3-session-store")(session);
const helmet = require("helmet");
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const { db, getSettings } = require("./db");
const { inr, csrf } = require("./lib");

const app = express();
const PROD = process.env.NODE_ENV === "production";
// TEST_MODE=1 turns on test sign-in and simulated payments, even on a hosted test site. Never use it on the live site.
const TEST_MODE = process.env.TEST_MODE === "1";
const BASE_URL = (process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, "");

if (!process.env.SESSION_SECRET && PROD) throw new Error("Set SESSION_SECRET in .env");
if (PROD) app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "..", "views"));

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://checkout.razorpay.com"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      mediaSrc: ["'self'", "https:", "blob:"],
      frameSrc: ["'self'", "https:"],
      connectSrc: ["'self'", "https://*.razorpay.com"],
      fontSrc: ["'self'"],
      formAction: ["'self'", "https://accounts.google.com", "https://*.razorpay.com"],
      upgradeInsecureRequests: PROD ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));

// Razorpay webhook needs the raw body to verify its signature — mount before body parsers.
app.use("/webhooks", require("./routes/webhooks"));

app.use(express.urlencoded({ extended: true, limit: "2mb" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "..", "public"), { maxAge: PROD ? "7d" : 0 }));

app.use(session({
  store: new SqliteStore({ client: db, expired: { clear: true, intervalMs: 15 * 60 * 1000 } }),
  secret: process.env.SESSION_SECRET || "dev-only-secret-change-me",
  resave: false, saveUninitialized: false, name: "sid",
  cookie: { httpOnly: true, sameSite: "lax", secure: PROD, maxAge: 1000 * 60 * 60 * 24 * 30 },
}));

// ---------- Google sign-in for learners ----------
const googleEnabled = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
if (googleEnabled) {
  passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: BASE_URL + "/auth/google/callback",
  }, (accessToken, refreshToken, profile, done) => {
    const email = (profile.emails && profile.emails[0] && profile.emails[0].value || "").toLowerCase();
    if (!email) return done(null, false);
    const avatar = profile.photos && profile.photos[0] ? profile.photos[0].value : null;
    let u = db.prepare("SELECT * FROM users WHERE google_id=? OR email=?").get(profile.id, email);
    if (u) {
      db.prepare("UPDATE users SET google_id=?, name=?, avatar=?, email=?, last_login=datetime('now') WHERE id=?").run(profile.id, profile.displayName || u.name, avatar, email, u.id);
    } else {
      const id = db.prepare("INSERT INTO users(google_id,email,name,avatar,last_login) VALUES(?,?,?,?,datetime('now'))").run(profile.id, email, profile.displayName, avatar).lastInsertRowid;
      u = { id };
    }
    done(null, { id: u.id });
  }));
}
app.use(passport.initialize());

// ---------- Shared locals ----------
app.use((req, res, next) => {
  const s = getSettings();
  res.locals.site = s;
  res.locals.inr = inr;
  res.locals.path = req.path;
  res.locals.googleEnabled = googleEnabled;
  res.locals.devLogin = TEST_MODE || (!PROD && process.env.DEV_LOGIN === "1");
  res.locals.testMode = TEST_MODE;
  res.locals.languages = db.prepare("SELECT * FROM languages WHERE active=1 ORDER BY position").all();
  res.locals.user = null;
  if (req.session.userId) {
    const u = db.prepare("SELECT * FROM users WHERE id=?").get(req.session.userId);
    if (!u || u.blocked) delete req.session.userId; else res.locals.user = u;
  }
  req.user = res.locals.user;
  res.locals.lang = (req.user && req.user.preferred_lang) || req.session.lang || "en";
  res.locals.flash = req.session.flash; delete req.session.flash;
  next();
});
app.use(csrf);

app.use("/auth", require("./routes/auth")(passport, googleEnabled));
app.use("/admin", require("./routes/admin"));
app.use("/", require("./routes/checkout"));
app.use("/", require("./routes/learn"));
app.use("/", require("./routes/public"));

app.use((req, res) => res.status(404).render("pages/message", { title: "Page not found", heading: "Page not found", text: "The page you're looking for doesn't exist or has moved.", cta: { href: "/courses", label: "Browse courses" } }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render("pages/message", { title: "Something went wrong", heading: "Something went wrong", text: PROD ? "Please try again in a moment." : String(err && err.stack || err), cta: { href: "/", label: "Back to home" } });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  require("./bootstrap")();
  app.listen(PORT, () => console.log(`Site running at ${BASE_URL}`));
}
module.exports = app;
