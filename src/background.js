// Runs in the background, only for a moment after the extension was installed,
// updated or switched back on.
//
// Chrome doesn't start an extension in tabs that are already open, so without
// this the bar would be missing (or an old version would keep running) until
// you refresh Instagram.

// Version 1 kept speed and sound together with the settings.
async function moveOldMemory() {
  const old = await chrome.storage.sync.get(null);
  const names = ["speed", "volume", "soundOn", "rememberVolume", "keepSound"];
  if (!names.some((name) => name in old)) return;
  const memory = {};
  if (typeof old.speed === "number" && old.rememberSpeed !== false) memory.speed = old.speed;
  if (typeof old.volume === "number" && old.volume > 0 && old.volume < 1) memory.volume = old.volume;
  if (old.soundOn === true) memory.soundOn = true;
  await chrome.storage.local.set(memory);
  if (old.keepSound === false) await chrome.storage.sync.set({ rememberSound: false });
  await chrome.storage.sync.remove(names);
}

async function startInOpenTabs() {
  const { started } = await chrome.storage.session.get("started");
  if (started) return;
  await chrome.storage.session.set({ started: true });
  await moveOldMemory();
  const scripts = chrome.runtime.getManifest().content_scripts;
  for (const tab of await chrome.tabs.query({ url: scripts[0].matches, discarded: false })) {
    const target = { tabId: tab.id };
    try {
      for (const { js, css, world = "ISOLATED" } of scripts) {
        if (css) await chrome.scripting.insertCSS({ target, files: css });
        await chrome.scripting.executeScript({ target, files: js, world });
      }
    } catch {
      // A tab that is closing or shows an error page. It gets the bar on its next load.
    }
  }
}

let job = null;
const once = () => (job ||= startInOpenTabs().catch(console.error));
chrome.runtime.onInstalled.addListener(once);
once();
