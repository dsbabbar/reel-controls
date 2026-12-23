// Sound.
//
// Instagram keeps one sound state for the whole site: on or off, plus a volume.
// It gives that state to every video the moment it starts playing. Setting
// video.muted or video.volume behind its back therefore goes wrong: its icon
// lies, the next reel ignores you, and a pause brings the old volume back. So
// we change Instagram's own state, through its own speaker button and volume
// slider, and only touch the video directly for the last bit of precision or
// when Instagram's controls can't be found.

(() => {
  "use strict";
  const RC = (globalThis.ReelControls = globalThis.ReelControls || {});
  if (RC.running) return;

  let wish = null; // true: sound on, false: muted, null: up to Instagram
  let level = null; // your volume from 0.01 to 1, null: up to Instagram
  let restoring = false; // sound was on last time, waiting for your first click
  let job = 0; // newest request, so an older one stops half way
  let syncTimer = 0;
  let lastInput = -1e9; // your last click or key press on the page
  let handsOn = -1e9; // your last use of Instagram's own sound controls
  let holding = false; // you are dragging Instagram's volume slider
  const startedAt = new WeakMap();

  const now = () => performance.now();
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const mayMakeSound = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;

  /** Is the sound on, as far as you are concerned? */
  function isOn(video) {
    // Instagram only updates a paused video once it plays again.
    if (video.paused && wish !== null && !restoring) return wish;
    return !video.muted && video.volume > 0;
  }

  const levelOf = (video) => (level === null ? video.volume : level);

  // Instagram's slider listens to the arrow keys, 10% at a time. That moves its
  // icon, its slider, its saved volume and every following reel along with us.
  function moveInstagram(video, slider) {
    const press = (key) =>
      slider.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
    const goal = Math.min(10, Math.max(1, Math.round(level * 10)));
    let at = video.muted ? 0 : Math.round(Number(slider.getAttribute("aria-valuenow")) / 10);
    for (let i = 0; i < 12 && at !== goal; i++) {
      const before = `${video.muted} ${video.volume}`;
      press(at < goal ? "ArrowUp" : "ArrowDown");
      if (`${video.muted} ${video.volume}` === before && i > 0) break; // no answer
      at = video.muted ? 0 : Math.round(video.volume * 10);
    }
    // The key presses made the slider unfold as if it had focus. Fold it again.
    slider.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }

  /**
   * Turns the sound on or off for this video and all that follow.
   * Resolves to false when the video has no sound at all.
   */
  async function set(video, on) {
    const mine = ++job;
    clearTimeout(syncTimer);
    const theirs = RC.ig.soundControls(video);
    RC.log(`sound ${on ? "on" : "off"} for ${RC.nameOf(video)}, Instagram says ${theirs.state}${theirs.slider ? "" : ", no slider"}${theirs.button ? "" : ", no speaker"}`);
    if (theirs.state === "none") return false;

    wish = on;
    restoring = false;
    RC.remember({ soundOn: on });

    if (on) {
      if (level === null) level = video.volume || 1;
      if (level < 0.05) level = 0.05;
      if (theirs.slider) moveInstagram(video, theirs.slider);
      if (video.muted && theirs.button && theirs.state !== "on") theirs.button.click();
    } else if (theirs.button && theirs.state !== "off") {
      theirs.button.click();
    }

    await wait(90);
    if (mine !== job || !video.isConnected) return true;
    if (video.muted === on) {
      RC.log(`set ${RC.nameOf(video)} directly`);
      video.muted = !on;
    }
    if (on && level !== null) video.volume = level;
    return true;
  }

  const toggle = (video) => set(video, !isOn(video));

  /** Moves the volume, from 0 to 1. Zero mutes and keeps the old level. */
  function setLevel(video, value) {
    const next = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
    if (next < 0.01) {
      if (isOn(video)) set(video, false);
      return;
    }
    level = next;
    RC.remember({ volume: level });
    video.volume = level;
    if (!isOn(video)) {
      set(video, true);
      return;
    }
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      const { slider } = RC.ig.soundControls(video);
      if (!slider || video.muted || !video.isConnected) return;
      moveInstagram(video, slider);
      video.volume = level;
    }, 200);
  }

  // ---------------------------------------------------------------------------
  // Following along
  // ---------------------------------------------------------------------------

  // You used Instagram's own speaker or slider: that is your choice too.
  function learn(video) {
    const { state } = RC.ig.soundControls(video);
    const on = video.paused && state ? state === "on" : !video.muted && video.volume > 0;
    if (on !== wish) RC.log(`you turned the sound ${on ? "on" : "off"} with Instagram's own button`);
    wish = on;
    restoring = false;
    if (on && video.volume > 0) level = video.volume;
    RC.remember(on ? { soundOn: true, volume: level } : { soundOn: false });
  }

  function onVolumeChange(video) {
    const t = now();
    if (holding || t - handsOn < 700) {
      learn(video);
      return;
    }
    // A change long after the start, right after you clicked something: you
    // used a sound button we didn't recognise.
    const settled = !video.paused && t - (startedAt.get(video) || 0) > 700;
    const news = wish === null ? !video.muted : video.muted === wish;
    if (settled && news && t - lastInput < 600) {
      learn(video);
      return;
    }
    // Otherwise Instagram has just given the video its own volume.
    if (level === null || video.muted || Math.abs(video.volume - level) < 0.004) return;
    if (RC.budget(video, "volume", 12, 2000)) video.volume = level;
  }

  // Normally Instagram gives a new reel the right sound by itself. This only
  // steps in when it didn't.
  function onPlaying(video) {
    startedAt.set(video, now());
    setTimeout(RC.guard("sound check", () => check(video)), 450);
  }

  function check(video) {
    if (video.paused || !video.isConnected || wish === null || holding) return;
    if (now() - handsOn < 900 || video.muted === !wish) return;
    if (wish && !mayMakeSound()) return;
    // On a new visit the feed stays quiet until you touch a video. Reels
    // pages get their sound with your first click anywhere.
    if (restoring && RC.ig.kind() !== "reels") return;
    if (RC.budget(video, "sound", 2, 4000)) return set(video, wish);
  }

  /** Every real click and key press on the page ends up here. */
  function onInput(event, video) {
    const slider = event.target.closest && event.target.closest('[role=slider][aria-orientation="vertical"]');
    if (event.type === "pointerdown") holding = !!slider;
    if (event.type === "pointerup" && holding) {
      holding = false;
      handsOn = now();
    }
    if (slider) handsOn = now();

    if (event.type === "click" && video) {
      const { button } = RC.ig.soundControls(video);
      if (button && button.contains(event.target)) {
        handsOn = now();
        setTimeout(RC.guard("speaker", () => learn(video)), 150);
      }
    }

    if (event.type === "click" || event.type === "keydown") {
      lastInput = now();
      const main = video || (RC.ig.kind() === "reels" ? RC.ig.mainVideo() : null);
      if (restoring && main && mayMakeSound()) {
        setTimeout(
          RC.guard("restore sound", () => {
            if (!restoring) return;
            restoring = false;
            check(main);
          }),
          200
        );
      }
    }
  }

  RC.sound = {
    isOn,
    levelOf,
    set,
    toggle,
    setLevel,
    onVolumeChange,
    onPlaying,
    onInput,

    /** Starting point for this visit. */
    start(settings, memory) {
      const saved = RC.ig.savedVolume();
      if (!settings.rememberSound) {
        level = saved;
        return;
      }
      // Instagram's slider moves in steps of 10%, ours is finer. If the two
      // differ by more than that, you changed it on Instagram's side.
      const same = saved === null || (memory.volume !== null && Math.abs(saved - memory.volume) < 0.06);
      level = same ? memory.volume : saved;
      if (level !== null) RC.ig.suggestVolume(level);
      if (memory.soundOn) {
        wish = true;
        restoring = true;
      }
    },

    describe: () => `wish ${wish}, level ${level}, restoring ${restoring}`,
  };
})();
