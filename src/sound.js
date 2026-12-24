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
  let busy = false; // Instagram is still carrying out our last change
  let next = null; // the video to change after that, if you were faster
  let clicks = 0; // how often you used Instagram's own controls
  let syncTimer = 0;
  let lastInput = -1e9; // your last click or key press on the page
  let holding = false; // you are dragging Instagram's volume slider
  let sliderAt = -1e9; // your last use of that slider
  let speakerAt = -1e9; // your last click on Instagram's speaker
  let used = null; // the video that slider or speaker belongs to
  let theirs = null; // the volume Instagram had saved when we were switched off
  let movedFrom = 1; // your volume before you began to move it
  let movedAt = -1e9;
  const startedAt = new WeakMap(); // when a video last started, Infinity after a pause

  const now = () => performance.now();
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const mayMakeSound = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;

  /** Is the sound on, as far as you are concerned? */
  function isOn(video) {
    // Instagram needs a moment to follow you, and a paused video only gets its
    // sound once it plays again. Until then your last choice counts.
    const behind = busy || video.paused || now() - startedAt.get(video) < 600;
    if (behind && wish !== null && !restoring) return wish;
    return !video.muted && video.volume > 0;
  }

  const levelOf = (video) => (level === null ? video.volume : level);

  // Instagram's slider only has steps of 10% and nothing between 0 and 10%. This
  // is where it belongs for a volume of yours.
  const stepFor = (volume) => Math.min(1, Math.max(0.1, Math.round(volume * 10) / 10));

  // Instagram's slider listens to the arrow keys, 10% at a time. That moves its
  // icon, its slider, its saved volume and every following reel along with us.
  // Returns false when it was already in the right place.
  function moveInstagram(video, slider) {
    const press = (key) =>
      slider.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
    const goal = Math.round(stepFor(level) * 10);
    let at = video.muted ? 0 : Math.round(Number(slider.getAttribute("aria-valuenow")) / 10);
    if (at === goal) return false;
    for (let i = 0; i < 12 && at !== goal; i++) {
      const before = `${video.muted} ${video.volume}`;
      press(at < goal ? "ArrowUp" : "ArrowDown");
      if (`${video.muted} ${video.volume}` === before && i > 0) break; // no answer
      // Whether it is muted says nothing here: Instagram's player can be out of
      // step with a paused video, and then only the volume moves along.
      at = Math.round(video.volume * 10);
    }
    // The key presses made the slider unfold as if it had focus. Fold it again.
    slider.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    return true;
  }

  /**
   * Turns the sound on or off for this video and all that follow. Resolves to
   * "silent" when the video has no sound at all, and to "waiting" when Chrome
   * doesn't allow any sound yet.
   */
  async function set(video, on) {
    const { state, slider, button } = RC.ig.soundControls(video);
    RC.log(`sound ${on ? "on" : "off"} for ${RC.nameOf(video)}, Instagram says ${state}${slider ? "" : ", no slider"}${button ? "" : ", no speaker"}`);
    if (state === "none") return "silent";

    if (on && !mayMakeSound()) {
      // Chrome wants a click or a key press first, and the mouse wheel is
      // neither. Trying anyway would stop the video.
      wish = restoring = true;
      RC.remember({ soundOn: true });
      return "waiting";
    }

    clearTimeout(syncTimer);
    sliderAt = speakerAt = -1e9; // from now on it's our own change
    wish = on;
    restoring = false;
    if (on && level === null) level = video.volume || 1;
    RC.remember({ soundOn: on });

    // Instagram's speaker is a switch: pressing it again before Instagram has
    // finished would undo the first press. So there is one change at a time,
    // and if you were faster than that, your newest wish follows right after.
    next = video;
    if (busy) return "done";
    busy = true;
    try {
      while (next) {
        const target = next;
        next = null;
        await carryOut(target, wish);
      }
    } finally {
      busy = false;
    }
    return "done";
  }

  async function carryOut(video, on) {
    const before = clicks;
    const { state, slider, button } = RC.ig.soundControls(video);
    let asked = false;
    const click = () => {
      button.click();
      asked = true;
    };
    if (on) {
      // A paused video can lag behind: Instagram's speaker already says off, but
      // the video isn't muted yet. Then only the speaker helps.
      const behind = state === "off" && !video.muted;
      if (slider) asked = moveInstagram(video, slider);
      if (button && (behind || (video.muted && state !== "on"))) click();
    } else if (button && state !== "off") {
      click();
    }

    const followed = () => {
      const icon = RC.ig.soundControls(video).state;
      return (video.paused || video.muted !== on) && (icon === null || icon === (on ? "on" : "off"));
    };
    for (const end = now() + (asked ? 250 : 0); now() < end && clicks === before && !followed(); ) await wait(15);
    if (clicks !== before || !video.isConnected) return; // you did something newer

    if (video.muted === on) {
      RC.log(`set ${RC.nameOf(video)} directly`);
      video.muted = !on;
    }
    if (on) video.volume = level;
  }

  const toggle = (video) => set(video, !isOn(video));

  /**
   * Your volume is moving. All the way down means muted, and then the volume
   * from before you began counts, so turning the sound on again brings it back.
   * A drag has a clear beginning. Key presses and the wheel belong together as
   * long as they follow each other.
   */
  function choose(to, drag) {
    const t = now();
    if (drag === "begins" || (!drag && t - movedAt > 1500)) movedFrom = level || 1;
    movedAt = t;
    level = to < 0.01 ? movedFrom : to;
    RC.remember({ volume: level });
  }

  /**
   * Moves the volume, from 0 to 1. Zero mutes. While the slider is dragged,
   * drag is "begins" for the first step and "goes on" for all others.
   */
  function setLevel(video, value, drag) {
    const to = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
    choose(to, drag);
    if (to < 0.01) {
      if (isOn(video)) set(video, false);
      return;
    }
    sliderAt = -1e9;
    video.volume = level;
    if (!isOn(video)) {
      set(video, true);
      return;
    }
    clearTimeout(syncTimer);
    syncTimer = setTimeout(tellInstagram, 200, video);
  }

  // Not for every step while you drag, only once you are done.
  function tellInstagram(video) {
    if (busy) {
      syncTimer = setTimeout(tellInstagram, 100, video);
      return;
    }
    const { slider } = RC.ig.soundControls(video);
    if (!slider || video.muted || !video.isConnected) return;
    moveInstagram(video, slider);
    video.volume = level;
    RC.remember({ volume: level }); // together with what Instagram saved now
  }

  // ---------------------------------------------------------------------------
  // Following along
  // ---------------------------------------------------------------------------

  // You used Instagram's own speaker or slider: that is your choice too. The
  // speaker only says on or off. Its volume is just yours, rounded to 10%.
  function learn(video, volumeToo) {
    const { state } = RC.ig.soundControls(video);
    const on = video.paused && state ? state === "on" : !video.muted && video.volume > 0;
    if (on !== wish) RC.log(`following Instagram: sound ${on ? "on" : "off"}`);
    wish = on;
    restoring = false;
    RC.remember({ soundOn: on });
    const drag = holding ? "goes on" : null;
    if (on && (volumeToo || level === null)) choose(video.volume, drag);
    if (!on && volumeToo && level !== null && video.volume < 0.01) choose(0, drag);
  }

  function onVolumeChange(video) {
    const t = now();
    RC.whenCalm(video, "compare volumes", 350, () => compare(video));
    if (!busy) {
      if (video === used && (holding || t - sliderAt < 700)) {
        learn(video, true);
        return;
      }
      // A change long after the start, right after you clicked something: you
      // used a sound button we didn't recognise.
      const settled = !video.paused && t - (startedAt.get(video) || 0) > 700;
      const news = wish === null ? !video.muted : video.muted === wish;
      const clicked = video === used && t - speakerAt < 700;
      if (clicked || (settled && news && t - lastInput < 600)) learn(video, false);
    }
    keepLevel(video);
  }

  // Instagram's volume moves in steps of 10%, yours can be anywhere in between.
  // A big difference is corrected at once, before you hear it. A rounded volume
  // can wait until Instagram has finished, because it often sets it repeatedly.
  function keepLevel(video, waited) {
    const off = level === null || video.muted ? 0 : Math.abs(video.volume - level);
    if (off < 0.004) return;
    if (!waited && off < 0.06) RC.whenCalm(video, "rounded volume", 60, () => keepLevel(video, true));
    else if (RC.budget(video, "volume", 40, 2000)) video.volume = level;
    else RC.whenCalm(video, "volume", 1000, () => keepLevel(video));
  }

  // From a pause until just after the next start, a video doesn't show your
  // newest choice yet.
  const onPause = (video) => startedAt.set(video, Infinity);
  const onPlay = (video) => startedAt.set(video, now());

  // The next reel starts at Instagram's volume, so that one must be yours too,
  // whatever happened in which order. This compares them once things are quiet.
  function compare(video) {
    if (busy || holding || video.paused || video.muted || wish !== true || level === null) return;
    const { slider } = RC.ig.soundControls(video);
    if (!slider) return;
    const shown = Number(slider.getAttribute("aria-valuenow")) / 100;
    if (Math.abs(shown - stepFor(level)) > 0.06 && RC.budget(video, "comparing volumes", 3, 5000)) tellInstagram(video);
  }

  // Normally Instagram gives a new reel the right sound by itself. This only
  // steps in when it didn't.
  function onPlaying(video) {
    startedAt.set(video, now());
    keepLevel(video);
    RC.whenCalm(video, "compare volumes", 350, () => compare(video));
    setTimeout(RC.guard("sound check", () => check(video)), 450);
  }

  function check(video) {
    if (video.paused || wish === null || holding || busy) return;
    if (!RC.ig.isPlayer(video) || RC.ig.isPreview(video)) return;
    if (now() - Math.max(sliderAt, speakerAt) < 900) return;
    if (video.muted === !wish) return;
    if (wish && !mayMakeSound()) return;
    // On a new visit the feed stays quiet until you touch a video. Reels
    // pages get their sound with your first click anywhere.
    if (restoring && RC.ig.kind() !== "reels") return;
    if (RC.budget(video, "sound", 2, 4000)) return set(video, wish);
  }

  // Instagram's slider keeps the keyboard focus after you used it, but only
  // these keys move it, and not when they were one of our own shortcuts.
  const movesSlider = (event) =>
    event.type !== "keydown" || (/^(Arrow|Home$|End$|Page)/.test(event.key) && !event.defaultPrevented);

  /** Every real click and key press on the page ends up here. */
  function onInput(event, video) {
    const { target } = event;
    const slider =
      movesSlider(event) && target.closest && target.closest('[role=slider][aria-orientation="vertical"]');
    if (event.type === "pointerdown") {
      holding = !!slider;
      if (holding) movedFrom = level || 1;
    }
    if (holding && (event.type === "pointerup" || event.type === "pointercancel")) {
      holding = false;
      sliderAt = now();
    }
    if (slider) {
      sliderAt = now();
      used = RC.ig.videoOf(slider);
      clicks += 1;
    }

    if (event.type === "click" && video) {
      const { button } = RC.ig.soundControls(video);
      if (button && button.contains(target)) {
        speakerAt = now();
        used = video;
        clicks += 1;
        next = null;
        setTimeout(RC.guard("speaker", () => busy || learn(video, false)), 150);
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
    onPause,
    onPlay,
    onPlaying,
    onInput,

    /** The sound comes on with your next click. */
    get waiting() {
      return restoring && !mayMakeSound();
    },

    stop() {
      clearTimeout(syncTimer);
      clicks += 1; // ends a change that is still being carried out
      wish = next = null;
      restoring = holding = false;
      theirs = RC.ig.savedVolume();
    },

    /** Switched on again. Meanwhile you may have used Instagram's own buttons. */
    startAgain() {
      const main = RC.ig.mainVideo();
      if (main) learn(main, RC.ig.savedVolume() !== theirs);
    },

    /** Starting point for this visit. */
    start(settings, memory) {
      const saved = RC.ig.savedVolume();
      if (!settings.rememberSound) {
        level = saved;
        return;
      }
      // If Instagram's volume isn't where we left it, you changed it on their side.
      const same =
        saved === null ||
        (memory.volume !== null && (saved === memory.theirVolume || Math.abs(saved - stepFor(memory.volume)) < 0.06));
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
