const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, "site.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS languages (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  native_name TEXT, position INTEGER DEFAULT 0, active INTEGER DEFAULT 1);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, color TEXT DEFAULT '#8b5cf6', position INTEGER DEFAULT 0);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, short_title TEXT,
  summary TEXT, description TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  subcategory_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  price_paise INTEGER NOT NULL DEFAULT 0, compare_price_paise INTEGER,
  duration_min INTEGER DEFAULT 0, thumb_image TEXT,
  grad1 TEXT DEFAULT '#7c3aed', grad2 TEXT DEFAULT '#0e7490',
  published INTEGER DEFAULT 1, featured INTEGER DEFAULT 0, position INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS course_translations (
  course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE, lang_code TEXT,
  title TEXT, summary TEXT, description TEXT, PRIMARY KEY (course_id, lang_code));

CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position INTEGER DEFAULT 0, title TEXT NOT NULL, duration_min INTEGER DEFAULT 0, is_preview INTEGER DEFAULT 0);

CREATE TABLE IF NOT EXISTS lesson_videos (
  id INTEGER PRIMARY KEY, lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  lang_code TEXT NOT NULL, source_type TEXT NOT NULL CHECK (source_type IN ('upload','url','embed')),
  source TEXT NOT NULL, original_name TEXT, UNIQUE (lesson_id, lang_code));

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, google_id TEXT UNIQUE, email TEXT UNIQUE NOT NULL, name TEXT, avatar TEXT,
  preferred_lang TEXT, blocked INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), last_login TEXT);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  amount_paise INTEGER NOT NULL DEFAULT 0, currency TEXT DEFAULT 'INR',
  provider TEXT NOT NULL DEFAULT 'razorpay', status TEXT NOT NULL DEFAULT 'created',
  razorpay_order_id TEXT UNIQUE, razorpay_payment_id TEXT, note TEXT,
  created_at TEXT DEFAULT (datetime('now')), paid_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_paid_per_course ON purchases(user_id, course_id) WHERE status = 'paid';

CREATE TABLE IF NOT EXISTS progress (
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, lesson_id INTEGER REFERENCES lessons(id) ON DELETE CASCADE,
  completed INTEGER DEFAULT 1, updated_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, lesson_id));

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, permissions TEXT NOT NULL DEFAULT '[]');

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, password_hash TEXT NOT NULL,
  role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL, is_owner INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')), last_login TEXT);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT, email TEXT NOT NULL, subject TEXT NOT NULL, message TEXT NOT NULL,
  status TEXT DEFAULT 'open', admin_note TEXT, created_at TEXT DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY, admin_id INTEGER, action TEXT, created_at TEXT DEFAULT (datetime('now')));
`);

// Only the main admin (owner) can manage staff and roles; everything else is a permission.
const PERMISSIONS = {
  courses: "Courses, lessons & videos",
  categories: "Categories",
  languages: "Languages",
  orders: "Orders & payments",
  customers: "Customers & access",
  tickets: "Support tickets",
  settings: "Site settings & pages",
};

const DEFAULT_SETTINGS = {
  site_name: "Tutoror",
  tagline: "Short tutorials for AI & creative software.",
  hero_badge: "Short tutorials · Lifetime access",
  hero_title: "Learn AI & creative software in *short, focused* lessons.",
  hero_text:
    "Short, focused tutorials on Claude, ChatGPT, Photoshop, Premiere Pro and more. Pay once, keep it forever, watch in your own language.",
  support_email: "",
  support_phone: "",
  business_address: "",
  about_text:
    "We make short, practical tutorials on AI tools and creative software.\n\nEach tutorial focuses on one real task, such as building an assistant with Claude Projects, editing a reel in Premiere Pro or cleaning up a photo with Generative Fill, so you can learn it and use it the same day.\n\nTutorials are sold one at a time. You pay once and the tutorial stays in your dashboard for life, including any updates we make to it. Where a tutorial is recorded in more than one language, you can switch languages at any time.",
  faq: [
    "How do I sign in?|Click “Sign in with Google” and choose your Gmail account. No separate password is needed.",
    "How long can I access a tutorial I bought?|For life. Every tutorial you buy stays in your dashboard under My Tutorials.",
    "Can I watch in my own language?|Yes, where a tutorial has been recorded in your language. Use the language switcher on the tutorial page or in the player.",
    "Which payment methods are accepted?|UPI, debit and credit cards, net banking and wallets, processed securely by Razorpay.",
    "I paid but can't see my tutorial.|Refresh your dashboard after a minute. If it still isn't there, send us a message below with your Gmail address and payment ID.",
  ].join("\n"),
  terms_text:
    "By creating an account or buying a tutorial on this website you agree to these terms.\n\nAccount. You sign in with your Google account. You are responsible for activity on your account. Accounts are personal and may not be shared.\n\nPurchases and access. Each purchase gives you a personal, non-transferable licence to watch that tutorial for as long as this website operates. You may not download, copy, re-upload, resell or share tutorial videos.\n\nPrices. Prices are shown in Indian Rupees and may change at any time; a change never affects tutorials you have already bought.\n\nContent changes. We may update or improve a tutorial. Your access continues to the updated version.\n\nSuspension. We may suspend accounts that share or redistribute paid content.\n\nContact. Questions about these terms can be sent through the Support page.",
  privacy_text:
    "We collect only what we need to run this website.\n\nWhat we collect. When you sign in with Google we receive your name, email address and profile picture. When you buy a tutorial we store the order details and the payment ID from our payment provider. We never receive or store your card or bank details.\n\nHow we use it. To give you access to tutorials you bought, show your purchase history, respond to support requests and send important account messages.\n\nSharing. Payments are processed by Razorpay. We do not sell your personal information.\n\nCookies. We use one session cookie to keep you signed in and remember your language choice.\n\nYour choices. You can ask us to delete your account and data through the Support page.",
  refund_text:
    "Because tutorials are digital content that you can watch immediately, purchases are generally non-refundable.\n\nWe will refund a purchase if you were charged twice for the same tutorial, or if a tutorial cannot be played because of a problem on our side that we are unable to fix.\n\nTo request a refund, contact us through the Support page within 7 days of purchase with your Gmail address and payment ID. Approved refunds are returned to the original payment method by Razorpay, usually within 5–7 working days.",
};

function getSettings() {
  const rows = db.prepare("SELECT key, value FROM settings").all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return s;
}
function setSetting(key, value) {
  db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, value);
}

function seed() {
  const has = db.prepare("SELECT COUNT(*) n FROM languages").get().n;
  if (has) return;
  const tx = db.transaction(() => {
    const L = db.prepare("INSERT INTO languages(code,name,native_name,position) VALUES(?,?,?,?)");
    [["en", "English", "English"], ["hi", "Hindi", "हिन्दी"], ["ml", "Malayalam", "മലയാളം"], ["ta", "Tamil", "தமிழ்"], ["ar", "Arabic", "العربية"], ["es", "Spanish", "Español"]]
      .forEach((l, i) => L.run(l[0], l[1], l[2], i));

    const C = db.prepare("INSERT INTO categories(parent_id,name,slug,color,position) VALUES(?,?,?,?,?)");
    const cats = [
      ["Claude", "#8b5cf6", ["Prompting", "Projects", "Claude Code", "API"]],
      ["ChatGPT", "#10b981", ["Custom GPTs", "Prompting", "Data Analysis"]],
      ["Midjourney", "#3b82f6", ["Styles", "Product Shots", "Upscaling"]],
      ["Photoshop", "#0ea5e9", ["Retouching", "Generative Fill", "Compositing"]],
      ["Premiere Pro", "#ec4899", ["Reels", "Color", "Audio"]],
      ["Figma", "#22c55e", ["UI Basics", "Auto Layout", "Prototyping"]],
      ["n8n", "#f97316", ["Automations", "AI Agents"]],
      ["Excel", "#16a34a", ["Formulas", "Dashboards", "AI in Excel"]],
    ];
    const ids = {};
    const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    cats.forEach(([name, color, subs], i) => {
      const id = C.run(null, name, slug(name), color, i).lastInsertRowid;
      ids[name] = { id, subs: {} };
      subs.forEach((s, j) => { ids[name].subs[s] = C.run(id, s, slug(name + "-" + s), color, j).lastInsertRowid; });
    });

    const K = db.prepare(`INSERT INTO courses(slug,title,short_title,summary,description,category_id,subcategory_id,price_paise,compare_price_paise,duration_min,grad1,grad2,featured,position)
      VALUES(@slug,@title,@short,@summary,@description,@cat,@sub,@price,@old,@min,@g1,@g2,@featured,@pos)`);
    const courses = [
      ["Build a Personal Assistant with Claude Projects", "Claude Personal Assistant", "Claude", "Projects", 18, 299, 599, "#7c3aed", "#f97316",
        "Set up a Claude Project that knows your work and helps you every day.",
        "Learn how to create a Claude Project, add your own documents and instructions, and turn it into a personal assistant for writing, planning and research."],
      ["Custom GPTs for Small Business in 20 Minutes", "Custom GPTs for Business", "ChatGPT", "Custom GPTs", 21, 249, 499, "#059669", "#22d3ee",
        "Build a Custom GPT that answers customer questions about your business.",
        "Create a Custom GPT step by step: write its instructions, upload your business information, test it and share it with your customers."],
      ["Cinematic Product Shots in Midjourney", "Cinematic Product Shots", "Midjourney", "Product Shots", 14, 199, 399, "#1d4ed8", "#e879f9",
        "Create studio-quality product images with Midjourney prompts.",
        "Learn the prompt structure, lighting terms and camera settings that make Midjourney product shots look like professional studio photography."],
      ["Generative Fill: Clean Edits in Photoshop", "Generative Fill Edits", "Photoshop", "Generative Fill", 16, 249, 449, "#0ea5e9", "#1e3a8a",
        "Remove objects, extend backgrounds and fix photos with Generative Fill.",
        "Use Photoshop's Generative Fill and Generative Expand to remove distractions, extend backgrounds and make clean, natural-looking edits."],
      ["Edit Viral Reels Fast in Premiere Pro", "Viral Reels Editing", "Premiere Pro", "Reels", 24, 349, 699, "#be185d", "#7c3aed",
        "A fast workflow for editing vertical reels in Premiere Pro.",
        "Set up a vertical sequence, cut to the beat, add captions and export reels ready for Instagram and YouTube Shorts."],
      ["Claude Code: Ship a Website Without Coding", "Ship a Website, No Code", "Claude", "Claude Code", 27, 399, 799, "#ea580c", "#fde047",
        "Go from an idea to a live website using Claude Code.",
        "Describe the website you want, let Claude Code build it, review the result and publish it online — no programming background needed."],
      ["Auto Layout Mastery in Figma", "Auto Layout Mastery", "Figma", "Auto Layout", 15, 199, 349, "#16a34a", "#a3e635",
        "Build responsive Figma components with Auto Layout.",
        "Understand padding, spacing, alignment and resizing in Auto Layout and build buttons, cards and lists that adapt to their content."],
      ["AI Lead Agent with n8n + Claude", "AI Lead Agent", "n8n", "AI Agents", 29, 449, 899, "#dc2626", "#fb923c",
        "Automate lead replies with an n8n workflow powered by Claude.",
        "Build an n8n workflow that receives new leads, uses Claude to qualify and reply to them, and logs everything to a spreadsheet."],
    ];
    courses.forEach((c, i) => {
      K.run({ slug: slug(c[0]), title: c[0], short: c[1], cat: ids[c[2]].id, sub: ids[c[2]].subs[c[3]], min: c[4],
        price: c[5] * 100, old: c[6] * 100, g1: c[7], g2: c[8], summary: c[9], description: c[10], featured: i === 5 ? 1 : 0, pos: i });
    });
    db.prepare("INSERT INTO roles(name,permissions) VALUES(?,?)").run("Content Manager", JSON.stringify(["courses", "categories", "languages"]));
    db.prepare("INSERT INTO roles(name,permissions) VALUES(?,?)").run("Support Agent", JSON.stringify(["tickets", "customers", "orders"]));
  });
  tx();
}

seed();

module.exports = { db, getSettings, setSetting, PERMISSIONS, DEFAULT_SETTINGS, DATA_DIR };
