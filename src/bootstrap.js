const bcrypt = require("bcryptjs");
const { db } = require("./db");

// Creates the single main admin (owner) from .env the first time the site starts.
module.exports = function bootstrap() {
  require("./seed-claude")();
  // One-time: set every tutorial to ₹199 (Dec 2026 pricing).
  const { getSettings, setSetting } = require("./db");
  if (!getSettings().price_199_v1) { db.prepare("UPDATE courses SET price_paise=19900").run(); setSetting("price_199_v1", "1"); }
  const owner = db.prepare("SELECT id FROM admins WHERE is_owner=1").get();
  if (owner) return;
  const email = (process.env.OWNER_EMAIL || "").trim().toLowerCase();
  const pass = process.env.OWNER_PASSWORD || "";
  if (!email || pass.length < 10) {
    console.warn("⚠  No main admin yet. Set OWNER_EMAIL and OWNER_PASSWORD (10+ characters) in .env and restart.");
    return;
  }
  db.prepare("INSERT INTO admins(email,name,password_hash,is_owner) VALUES(?,?,?,1)").run(email, "Main Admin", bcrypt.hashSync(pass, 12));
  console.log(`✓ Main admin created for ${email}. You can remove OWNER_PASSWORD from .env now.`);
};
