document.querySelectorAll("[data-autosubmit]").forEach((el) => el.addEventListener("change", () => el.form.submit()));
const burger = document.querySelector("[data-burger]");
if (burger) burger.addEventListener("click", () => document.getElementById("nav").classList.toggle("open"));
document.querySelectorAll("[data-confirm]").forEach((el) => el.addEventListener("submit", (e) => { if (!confirm(el.dataset.confirm)) e.preventDefault(); }));
document.querySelectorAll("video").forEach((v)=>v.addEventListener("contextmenu",(e)=>e.preventDefault()));
