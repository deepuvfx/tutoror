// Usage: npm run reset-owner -- you@example.com "new strong password"
// Resets the main admin's email and password if you get locked out.
const bcrypt = require("bcryptjs");
const { db } = require("../src/db");
const [email, pass] = process.argv.slice(2);
if (!email || !pass || pass.length < 10) { console.log('Usage: npm run reset-owner -- you@example.com "password with 10+ characters"'); process.exit(1); }
const owner = db.prepare("SELECT id FROM admins WHERE is_owner=1").get();
if (owner) db.prepare("UPDATE admins SET email=?, password_hash=?, active=1 WHERE id=?").run(email.toLowerCase(), bcrypt.hashSync(pass, 12), owner.id);
else db.prepare("INSERT INTO admins(email,name,password_hash,is_owner) VALUES(?,?,?,1)").run(email.toLowerCase(), "Main Admin", bcrypt.hashSync(pass, 12));
console.log("✓ Main admin updated:", email);
