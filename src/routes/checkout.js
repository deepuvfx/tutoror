const crypto = require("crypto");
const express = require("express");
const Razorpay = require("razorpay");
const { db } = require("../db");
const { ownsCourse, markPaid } = require("../lib");
const { requireUser } = require("./learn");

const r = express.Router();
const KEY_ID = process.env.RAZORPAY_KEY_ID, KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const rzp = KEY_ID && KEY_SECRET ? new Razorpay({ key_id: KEY_ID, key_secret: KEY_SECRET }) : null;
// Lets you test the full purchase flow locally without Razorpay keys. Never active in production.
const TEST_CHECKOUT = !rzp && (process.env.TEST_MODE === "1" || (process.env.NODE_ENV !== "production" && process.env.ALLOW_TEST_CHECKOUT === "1"));

r.post("/checkout/verify", requireUser, (req, res) => {
  const { purchase_id, razorpay_order_id, razorpay_payment_id, razorpay_signature, test } = req.body;
  const p = db.prepare("SELECT * FROM purchases WHERE id=? AND user_id=?").get(purchase_id, req.user.id);
  if (!p) return res.status(404).json({ ok: false });
  if (test === "1") {
    if (!TEST_CHECKOUT || p.provider !== "test") return res.status(403).json({ ok: false });
    markPaid(p.id, "test_" + Date.now());
    return res.json({ ok: true, redirect: `/checkout/success/${p.id}` });
  }
  const expected = crypto.createHmac("sha256", KEY_SECRET || "").update(`${p.razorpay_order_id}|${razorpay_payment_id}`).digest("hex");
  const valid = p.razorpay_order_id && razorpay_order_id === p.razorpay_order_id && razorpay_signature &&
    expected.length === razorpay_signature.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(razorpay_signature));
  if (!valid) { db.prepare("UPDATE purchases SET status='failed', note='Signature mismatch' WHERE id=? AND status='created'").run(p.id); return res.status(400).json({ ok: false }); }
  markPaid(p.id, razorpay_payment_id);
  res.json({ ok: true, redirect: `/checkout/success/${p.id}` });
});

r.post("/checkout/:slug", requireUser, async (req, res, next) => {
  try {
    const c = db.prepare("SELECT * FROM courses WHERE slug=? AND published=1").get(req.params.slug);
    if (!c) return next();
    if (ownsCourse(req.user.id, c.id)) return res.redirect("/learn/" + c.slug);

    if (c.price_paise === 0) {
      const id = db.prepare("INSERT INTO purchases(user_id,course_id,amount_paise,provider) VALUES(?,?,0,'free')").run(req.user.id, c.id).lastInsertRowid;
      markPaid(id);
      return res.redirect(`/checkout/success/${id}`);
    }
    if (!rzp && !TEST_CHECKOUT) {
      return res.status(503).render("pages/message", { title: "Payments unavailable", heading: "Payments aren't set up yet", text: "The site owner needs to add Razorpay keys before tutorials can be purchased. Please try again later.", cta: { href: "/courses/" + c.slug, label: "Back to tutorial" } });
    }
    const pid = db.prepare("INSERT INTO purchases(user_id,course_id,amount_paise,provider) VALUES(?,?,?,?)").run(req.user.id, c.id, c.price_paise, rzp ? "razorpay" : "test").lastInsertRowid;
    let orderId = null;
    if (rzp) {
      const order = await rzp.orders.create({ amount: c.price_paise, currency: "INR", receipt: "p" + pid, notes: { purchase_id: String(pid), course: c.slug, user_email: req.user.email } });
      orderId = order.id;
      db.prepare("UPDATE purchases SET razorpay_order_id=? WHERE id=?").run(orderId, pid);
    }
    res.render("pages/checkout", { title: "Checkout", course: c, pid, orderId, keyId: KEY_ID, test: !rzp });
  } catch (e) { next(e); }
});

r.get("/checkout/success/:id", requireUser, (req, res, next) => {
  const p = db.prepare("SELECT p.*, c.title, c.slug FROM purchases p JOIN courses c ON c.id=p.course_id WHERE p.id=? AND p.user_id=?").get(req.params.id, req.user.id);
  if (!p) return next();
  res.render("pages/message", {
    title: "Payment successful", heading: p.status === "paid" ? "You're in! 🎉" : "Payment received",
    text: p.status === "paid" ? `“${p.title}” is now in your dashboard with lifetime access.` : "We're confirming your payment. Your tutorial will appear in your dashboard shortly.",
    cta: { href: p.status === "paid" ? "/learn/" + p.slug : "/dashboard", label: p.status === "paid" ? "Start watching" : "Go to dashboard" },
  });
});

module.exports = r;
