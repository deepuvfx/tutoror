(function () {
  const box = document.getElementById("checkout");
  if (!box) return;
  const d = box.dataset, msg = document.getElementById("msg"), btn = document.getElementById("pay");
  async function verify(payload) {
    msg.textContent = "Confirming your payment…";
    const res = await fetch("/checkout/verify", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": d.csrf, Accept: "application/json" }, body: JSON.stringify({ purchase_id: d.pid, ...payload }) });
    const j = await res.json().catch(() => ({}));
    if (j.ok) location.href = j.redirect;
    else { msg.textContent = "We couldn't confirm the payment. If money was deducted, it will appear in your dashboard shortly, or contact support."; btn.disabled = false; }
  }
  function open() {
    btn.disabled = true;
    if (d.test) return verify({ test: "1" });
    const rz = new Razorpay({
      key: d.key, order_id: d.order, amount: d.amount, currency: "INR", name: d.name, description: d.desc,
      prefill: { email: d.email, name: d.uname }, theme: { color: "#8b5cf6" },
      handler: (r) => verify(r),
      modal: { ondismiss: () => { btn.disabled = false; msg.textContent = "Payment cancelled. You can try again."; } },
    });
    rz.on("payment.failed", () => { msg.textContent = "Payment failed. Please try again or use another method."; btn.disabled = false; });
    rz.open();
  }
  btn.addEventListener("click", open);
  if (!d.test) open();
})();
