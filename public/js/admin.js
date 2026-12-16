// Show only the sub-categories that belong to the chosen main category.
const mainSel = document.querySelector("[data-main-cat]"), subSel = document.querySelector("[data-sub-cat]");
if (mainSel && subSel) {
  const sync = () => { [...subSel.options].forEach((o) => { if (!o.value) return; o.hidden = o.dataset.parent !== mainSel.value; if (o.hidden && o.selected) subSel.value = ""; }); };
  mainSel.addEventListener("change", sync); sync();
}
// Upload progress for large video files.
document.querySelectorAll("form[data-upload]").forEach((f) => f.addEventListener("submit", (e) => {
  const file = f.querySelector("input[type=file]");
  if (!file || !file.files.length) return;
  e.preventDefault();
  const bar = f.querySelector("[data-progress]"); bar.hidden = false;
  const x = new XMLHttpRequest();
  x.open("POST", f.action);
  x.upload.onprogress = (ev) => { if (ev.lengthComputable) bar.textContent = "Uploading… " + Math.round((ev.loaded / ev.total) * 100) + "%"; };
  x.onload = () => { location.href = x.responseURL || location.href; };
  x.onerror = () => { bar.textContent = "Upload failed — check your connection and try again."; };
  x.send(new FormData(f));
}));
// Live thumbnail colour preview.
document.querySelectorAll("[data-grad]").forEach((el) => {
  const p = document.getElementById("gradprev"); if (!p) return;
  el.addEventListener("input", () => { p.style.background = `linear-gradient(135deg,${document.querySelector("[name=grad1]").value},${document.querySelector("[name=grad2]").value})`; });
});
