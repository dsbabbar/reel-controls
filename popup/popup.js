// The settings window behind the toolbar icon.

const RC = globalThis.ReelControls;
const $ = (id) => document.getElementById(id);
const CHECKS = ["enabled", "rememberSpeed", "rememberSound", "showRemaining", "shortcuts"];

let statusTimer = 0;
function say(message) {
  $("status").textContent = message;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => ($("status").textContent = ""), 2500);
}

async function save(patch) {
  await RC.saveSettings(patch);
  say("Saved");
}

function fill(settings) {
  for (const id of CHECKS) $(id).checked = settings[id];
  for (const input of document.querySelectorAll("input[type=radio]")) {
    input.checked = input.value === String(settings[input.name]);
  }
  document.body.classList.toggle("off", !settings.enabled);
}

for (const seconds of RC.SKIPS) {
  const label = document.createElement("label");
  const input = Object.assign(document.createElement("input"), { type: "radio", name: "skipSeconds", value: seconds });
  const span = Object.assign(document.createElement("span"), { textContent: `${seconds} s` });
  label.append(input, span);
  $("skips").append(label);
}

for (const id of CHECKS) {
  $(id).addEventListener("change", (event) => {
    save({ [id]: event.target.checked });
    if (id === "enabled") document.body.classList.toggle("off", !event.target.checked);
  });
}
for (const input of document.querySelectorAll("input[type=radio]")) {
  input.addEventListener("change", () => {
    save({ [input.name]: input.name === "skipSeconds" ? Number(input.value) : input.value });
  });
}

$("reset").addEventListener("click", async () => {
  await RC.saveSettings(RC.SETTINGS);
  fill(RC.SETTINGS);
  say("Back to the defaults");
});

// The report of the tab you are looking at. Nothing is sent, only copied.
let tab = null;
const askTab = () => chrome.tabs.sendMessage(tab.id, "report");

$("report").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(await askTab());
    say("Copied, paste it anywhere");
  } catch {
    say("No report from this tab");
  }
});

$("refresh").addEventListener("click", async () => {
  await chrome.tabs.reload(tab.id);
  window.close();
});

async function lookAtTab() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const onInstagram = !!tab && /^https:\/\/www\.instagram\.com\//.test(tab.url || "");
  $("report").disabled = !onInstagram;
  if (!onInstagram) return;
  // A page that has only just opened needs a moment before it can answer.
  for (const wait of [0, 400, 800]) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (await askTab().catch(() => null)) return;
  }
  $("notice").hidden = false;
  $("report").disabled = true;
}

RC.loadSettings().then(fill);
lookAtTab();
