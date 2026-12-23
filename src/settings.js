// Settings are what you choose in the popup. Memory is what the extension
// remembers by itself: your last speed, your volume and whether sound was on.
// This file is shared by the popup and by the script that runs on Instagram.

(() => {
  "use strict";
  const RC = (globalThis.ReelControls = globalThis.ReelControls || {});
  if (RC.running) return;

  RC.SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  RC.SKIPS = [2, 3, 5, 10, 15];

  RC.SETTINGS = {
    enabled: true,
    showMode: "hover", // "hover" or "always"
    skipSeconds: 5,
    rememberSpeed: true,
    rememberSound: true,
    showRemaining: false,
    shortcuts: true,
  };

  RC.MEMORY = {
    speed: 1,
    volume: null, // null: never chosen, so Instagram's own volume is used
    theirVolume: null, // what Instagram itself had saved at that moment
    soundOn: false,
  };

  const yesNo = (x) => typeof x === "boolean";
  const VALID = {
    enabled: yesNo,
    showMode: (x) => x === "hover" || x === "always",
    skipSeconds: (x) => RC.SKIPS.includes(x),
    rememberSpeed: yesNo,
    rememberSound: yesNo,
    showRemaining: yesNo,
    shortcuts: yesNo,
    speed: (x) => RC.SPEEDS.includes(x),
    volume: (x) => x === null || (typeof x === "number" && x > 0 && x <= 1),
    theirVolume: (x) => x === null || (typeof x === "number" && x > 0 && x <= 1),
    soundOn: yesNo,
  };

  // A missing or broken stored value becomes its default instead of a bug.
  const clean = (stored, defaults) => {
    const out = {};
    for (const key of Object.keys(defaults)) {
      out[key] = stored && VALID[key](stored[key]) ? stored[key] : defaults[key];
    }
    return out;
  };

  // False once the extension was reloaded, updated or removed while this page
  // stayed open. Every chrome.* call would fail from then on.
  RC.alive = () => {
    try {
      return !!chrome.runtime.id;
    } catch {
      return false;
    }
  };

  const read = async (area, defaults) => {
    try {
      return clean(await chrome.storage[area].get(Object.keys(defaults)), defaults);
    } catch {
      return { ...defaults };
    }
  };

  RC.loadSettings = () => read("sync", RC.SETTINGS);
  RC.loadMemory = () => read("local", RC.MEMORY);

  RC.saveSettings = async (patch) => {
    if (RC.alive()) await chrome.storage.sync.set(patch);
  };

  // Memory is written in short batches, so dragging the volume slider doesn't
  // write hundreds of times. Only the keys that changed are written, so two
  // Instagram tabs don't undo each other.
  let waiting = {};
  let timer = 0;
  RC.saveMemoryNow = () => {
    clearTimeout(timer);
    const patch = waiting;
    waiting = {};
    if ("volume" in patch) patch.theirVolume = RC.ig.savedVolume();
    if (Object.keys(patch).length && RC.alive()) chrome.storage.local.set(patch).catch(() => {});
  };
  RC.remember = (patch) => {
    Object.assign(waiting, patch);
    clearTimeout(timer);
    timer = setTimeout(RC.saveMemoryNow, 300);
  };

  RC.onSettingsChange = (callback) => {
    const listener = async (changes, area) => {
      if (area === "sync") callback(await RC.loadSettings());
    };
    chrome.storage.onChanged.addListener(listener);
    return () => {
      if (RC.alive()) chrome.storage.onChanged.removeListener(listener);
    };
  };
})();
