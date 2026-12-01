// Keep in sync with DEFAULTS in src/content.js.
const DEFAULTS = {
  enabled: true,
  showMode: "hover",
  skipSeconds: 5,
  rememberSpeed: true,
  speed: 1,
  rememberVolume: true,
  volume: 1,
  keepSound: true,
  soundOn: false,
  shortcuts: true,
  showRemaining: false,
};

const CHECKS = ["enabled", "rememberSpeed", "rememberVolume", "keepSound", "showRemaining", "shortcuts"];
const savedEl = document.getElementById("saved");
let savedTimer = 0;

function save(patch) {
  chrome.storage.sync.set(patch, () => {
    savedEl.textContent = "Saved";
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => (savedEl.textContent = ""), 1200);
  });
}

function fill(s) {
  for (const id of CHECKS) document.getElementById(id).checked = !!s[id];
  for (const r of document.querySelectorAll('input[name="showMode"]')) r.checked = r.value === s.showMode;
  document.getElementById("skipSeconds").value = String(s.skipSeconds);
}

chrome.storage.sync.get(DEFAULTS, fill);

for (const id of CHECKS) {
  document.getElementById(id).addEventListener("change", (e) => save({ [id]: e.target.checked }));
}
for (const r of document.querySelectorAll('input[name="showMode"]')) {
  r.addEventListener("change", (e) => e.target.checked && save({ showMode: e.target.value }));
}
document.getElementById("skipSeconds").addEventListener("change", (e) => save({ skipSeconds: Number(e.target.value) }));

document.getElementById("reset").addEventListener("click", () => {
  chrome.storage.sync.set(DEFAULTS, () => {
    fill(DEFAULTS);
    savedEl.textContent = "Defaults restored";
  });
});
