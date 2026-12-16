const crypto = require("crypto");
const express = require("express");
const { db } = require("../db");
const { markPaid } = require("../lib");

// Razorpay calls this when a payment is captured, so purchases are recorded
// even if the buyer closes the browser before returning to the site.
const r = express.Router();
r.post("/razorpay", express.raw({ type: "application/json", limit: "1mb" }), (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return res.sendStatus(503);
  const sig = req.get("x-razorpay-signature") || "";
  const expected = crypto.createHmac("sha256", secret).update(req.body).digest("hex");
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return res.sendStatus(400);
  let evt; try { evt = JSON.parse(req.body.toString("utf8")); } catch { return res.sendStatus(400); }
  const pay = evt.payload && evt.payload.payment && evt.payload.payment.entity;
  const orderId = (evt.payload && evt.payload.order && evt.payload.order.entity && evt.payload.order.entity.id) || (pay && pay.order_id);
  if (orderId && ["payment.captured", "order.paid"].includes(evt.event)) {
    const p = db.prepare("SELECT * FROM purchases WHERE razorpay_order_id=?").get(orderId);
    if (p && (!pay || pay.amount === p.amount_paise)) markPaid(p.id, pay && pay.id);
  }
  if (orderId && evt.event === "payment.failed") {
    db.prepare("UPDATE purchases SET status='failed' WHERE razorpay_order_id=? AND status='created'").run(orderId);
  }
  res.json({ ok: true });
});
module.exports = r;
