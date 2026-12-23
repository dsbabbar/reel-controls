// What can be done to a video: jump, change speed, step through frames, save a
// picture, picture-in-picture and full screen.

(() => {
  "use strict";
  const RC = (globalThis.ReelControls = globalThis.ReelControls || {});
  if (RC.running) return;

  const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

  // What we know about each video. It disappears together with the video.
  const notes = new WeakMap();
  function noteOf(video) {
    let note = notes.get(video);
    if (!note) {
      note = {
        target: null, // where the newest jump should end up
        sent: null, // the jump that is being carried out
        sentAt: 0,
        begun: false, // the video really started moving to it
        timer: 0, // sends a newer jump when that takes too long
        rate: 1, // the last speed we gave this video
        own: 1, // its own speed, when speeds aren't remembered
        frozen: false, // we stopped its clock while you drag the seek bar
        frame: null, // how long one picture lasts, once we have seen a few
        shown: null, // the exact time of the picture on screen
        watched: false,
      };
      notes.set(video, note);
    }
    return note;
  }

  // ---------------------------------------------------------------------------
  // Play and pause
  // ---------------------------------------------------------------------------

  async function toggle(video) {
    if (!video.paused) {
      video.pause();
      return;
    }
    try {
      await video.play();
    } catch (error) {
      if (error.name !== "NotAllowedError") return; // interrupted by a pause or a new reel: fine
      // Chrome refuses sound until you have clicked the page once.
      video.muted = true;
      await video.play().catch(() => {});
    }
  }

  // ---------------------------------------------------------------------------
  // Jumping
  // ---------------------------------------------------------------------------

  // The very last moment is left out: landing on it would restart the reel.
  const lastMoment = (video) => Math.max(0, video.duration - 0.1);
  const canSeek = (video) => Number.isFinite(video.duration) && video.duration > 0;

  /** The note, without a jump that didn't begin within a second: it never will. */
  function jumpOf(video) {
    const note = noteOf(video);
    const lost = note.sent !== null && !note.begun && !video.seeking && performance.now() - note.sentAt > 1000;
    if (lost) note.target = note.sent = null;
    return note;
  }

  const isJumping = (video) => video.seeking || jumpOf(video).sent !== null;

  /** The current time, or where a jump that is still loading will end up. */
  function time(video) {
    const { target } = jumpOf(video);
    return target === null ? video.currentTime : target;
  }

  // While one jump is loading, only the newest wish is kept. Dragging then
  // shows as many pictures as the computer can keep up with. But when loading
  // takes long, the newest wish doesn't wait for it.
  function seek(video, seconds) {
    if (!canSeek(video)) return;
    if (video === dragging) freeze(video);
    const busy = isJumping(video);
    const note = noteOf(video);
    note.target = clamp(seconds, 0, lastMoment(video));
    clearTimeout(note.timer);
    const wait = busy ? note.sentAt + (video === dragging ? 800 : 300) - performance.now() : 0;
    if (wait > 0) note.timer = setTimeout(RC.guard("late jump", sendNewest), wait, video);
    else send(video, note);
  }

  function sendNewest(video) {
    const note = jumpOf(video);
    if (note.target !== null && note.target !== note.sent) send(video, note);
  }

  // The jump itself is made by page.js, the way Instagram does it. It can take a
  // moment before the video really starts to move.
  function send(video, note) {
    note.sent = note.target;
    note.sentAt = performance.now();
    note.begun = false;
    const jump = new CustomEvent("reel-controls:jump", { detail: note.sent, cancelable: true });
    const nobody = video.dispatchEvent(jump);
    if (nobody) video.currentTime = note.sent;
  }

  // Instagram's player can also skip ahead by itself on a slow connection: when
  // it runs out of loaded video and a later piece is there already, because you
  // jumped forward and back. You would miss everything in between, so go back.
  // Less than a second is fine: then it only steps over a tiny hole.
  function onSeeking(video) {
    const note = jumpOf(video);
    const to = video.currentTime;
    if (note.sent !== null && Math.abs(to - note.sent) < 0.05) {
      note.begun = true; // our own jump
      return;
    }
    const from = note.target === null ? note.shown : note.target;
    if (from === null || to - from < 1 || !skippedAhead(video, from, to)) return;
    RC.log(`Instagram skipped from ${from.toFixed(1)} to ${to.toFixed(1)} in ${RC.nameOf(video)}`);
    if (!RC.budget(video, "skipping ahead", 4, 4000)) return;
    note.target = from;
    send(video, note);
  }

  /** It always lands at the start of a loaded piece that begins after `from`. */
  function skippedAhead({ buffered }, from, to) {
    for (let i = 0; i < buffered.length; i++) {
      const start = buffered.start(i);
      if (from < start && to >= start && to < start + 0.75) return true;
    }
    return false;
  }

  function onSeeked(video) {
    const note = jumpOf(video);
    if (note.sent !== null && !note.begun) return; // that was an older one
    if (note.target === note.sent) note.target = note.sent = null;
    else sendNewest(video);
  }

  /** The element got a different video, or lost the one it had. */
  function onEmptied(video) {
    const note = noteOf(video);
    note.target = note.sent = note.shown = note.frame = null;
    note.own = 1;
  }

  const seekBy = (video, seconds) => seek(video, time(video) + seconds);

  // While you drag, the clock is stopped by setting the speed to 0. Instagram
  // does the same in its own player. Pausing instead would flash its big play
  // icon over the picture you are looking for.
  let dragging = null;

  function freeze(video) {
    if (video.paused || video.playbackRate === 0) return;
    noteOf(video).frozen = true;
    video.playbackRate = 0;
  }

  function unfreeze(video) {
    const note = noteOf(video);
    if (!note.frozen) return;
    note.frozen = false;
    if (video.playbackRate === 0) giveSpeed(video, speedOf(video));
    else keepSpeed(video);
  }

  function startDrag(video) {
    endDrag();
    dragging = video;
    freeze(video);
  }

  function endDrag() {
    const video = dragging;
    dragging = null;
    if (!video) return;
    unfreeze(video);
    const { target, sent } = noteOf(video);
    if (target !== sent) seek(video, target); // where you let go, now without the long wait
  }

  // ---------------------------------------------------------------------------
  // Speed
  // ---------------------------------------------------------------------------

  let speed = 1; // the newest speed you chose, for every video
  let shared = true; // false: each video has its own speed

  const speedOf = (video) => (shared ? speed : noteOf(video).own);

  function giveSpeed(video, value) {
    noteOf(video).rate = value;
    video.playbackRate = value;
  }

  function setSpeed(video, value) {
    speed = value;
    noteOf(video).own = value;
    // 0 means Instagram is waiting for data. It gets the new speed right after.
    if (video.playbackRate !== 0) giveSpeed(video, value);
    if (shared) RC.remember({ speed: value });
    return value;
  }

  function stepSpeed(video, direction) {
    const now = speedOf(video);
    const list = direction > 0 ? RC.SPEEDS : [...RC.SPEEDS].reverse();
    return setSpeed(video, list.find((s) => (s - now) * direction > 0.001) || now);
  }

  // Instagram stops the clock (speed 0) whenever a video has to load and then
  // sets it back to 1x, so without this your speed would be lost at random. A
  // speed we didn't set ourselves, such as Instagram's 2x while you press and
  // hold a reel, is left alone.
  function keepSpeed(video) {
    const rate = video.playbackRate;
    if (rate === 0) return;
    if (video === dragging) {
      // A fast drag makes Instagram start the clock dozens of times a second.
      if (RC.budget(video, "freeze", 200, 2000)) freeze(video);
      else RC.whenCalm(video, "freeze", 200, () => keepSpeed(video));
      return;
    }
    const want = speedOf(video);
    if (rate === want) return;
    if (rate !== 1 && rate !== noteOf(video).rate) return;
    if (RC.budget(video, "speed", 40, 2000)) giveSpeed(video, want);
    else RC.whenCalm(video, "speed", 1000, () => keepSpeed(video));
  }

  // ---------------------------------------------------------------------------
  // One picture at a time
  // ---------------------------------------------------------------------------

  // Reels come in 24, 25, 30 and 60 pictures a second. The browser tells us the
  // exact time of every picture it shows, which gives us the real step.
  function watch(video) {
    const note = noteOf(video);
    if (note.watched || !video.requestVideoFrameCallback) return;
    note.watched = true;
    const onPicture = (now, info) => {
      const step = note.shown === null ? 0 : info.mediaTime - note.shown;
      if (step > 0.008 && step < 0.12) note.frame = Math.min(note.frame || 1, step);
      note.shown = info.mediaTime;
      if (RC.running && video.isConnected) video.requestVideoFrameCallback(onPicture);
      else note.watched = false;
    };
    video.requestVideoFrameCallback(onPicture);
  }

  function stepFrame(video, direction) {
    if (!video.paused) video.pause();
    if (isJumping(video)) return; // one at a time, so holding the key stays smooth
    const { shown } = noteOf(video);
    const frame = noteOf(video).frame || 1 / 30;
    const at = video.currentTime;
    const near = shown !== null && Math.abs(shown - at) < frame * 2;
    const from = near ? shown : at;
    // Aim at the middle of the next or previous picture, never at its edge. Some
    // pictures last longer than others: then the last step didn't reach the next
    // one, and this step goes on from there.
    if (direction < 0) seek(video, from - frame * 0.5);
    else seek(video, Math.max(from + frame * 1.5, near && at > from + frame ? at + frame : 0));
  }

  // ---------------------------------------------------------------------------
  // Picture
  // ---------------------------------------------------------------------------

  const happens = (target, name, ms) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${name}`)), ms);
      const done = (fn) => () => {
        clearTimeout(timer);
        fn();
      };
      target.addEventListener(name, done(resolve), { once: true });
      target.addEventListener("error", done(() => reject(new Error("could not load"))), { once: true });
    });

  const draw = (video) =>
    new Promise((resolve, reject) => {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d").drawImage(video, 0, 0);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("empty picture"))), "image/png");
    });

  // Chrome doesn't let anyone read a video that came straight from another
  // server. In that case the same moment is taken from a readable copy.
  async function drawCopy(video, time) {
    const copy = document.createElement("video");
    copy.crossOrigin = "anonymous";
    copy.muted = true;
    copy.preload = "auto";
    copy.src = video.currentSrc;
    try {
      await happens(copy, "loadeddata", 10000);
      const arrived = happens(copy, "seeked", 10000);
      copy.currentTime = time;
      await arrived;
      return await draw(copy);
    } finally {
      copy.removeAttribute("src");
      copy.load();
    }
  }

  async function savePicture(video) {
    if (!video.videoWidth) throw new Error("The video is still loading");
    const time = video.currentTime;
    const at = Math.floor(time);
    let blob;
    try {
      blob = await draw(video);
    } catch (error) {
      if (error.name !== "SecurityError") throw error;
      blob = await drawCopy(video, time);
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `instagram-${RC.ig.code()}-${Math.floor(at / 60)}m${String(at % 60).padStart(2, "0")}s.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  // ---------------------------------------------------------------------------
  // Picture-in-picture and full screen
  // ---------------------------------------------------------------------------

  async function togglePip(video) {
    if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
    else await video.requestPictureInPicture();
  }

  // Chrome makes everything outside the full screen element unclickable, and a
  // video can't contain our bar. So the page itself goes full screen, the video
  // is lifted above everything (as a "popover"), and the bar goes above that.
  const MARK = "data-reel-controls-full";
  const page = document.documentElement;
  let full = null;
  let fullAt = 0;
  let pageWas = null;

  // The page behind a full screen video must stay where it is.
  const holdStill = (event) => {
    if (!event.ctrlKey) event.preventDefault();
    event.stopPropagation();
  };

  async function toggleFull(video) {
    if (full) {
      if (document.fullscreenElement) await document.exitFullscreen();
      else leaveFull();
      return;
    }
    pageWas = { x: scrollX, y: scrollY };
    full = video;
    fullAt = performance.now();
    // Otherwise the shortcuts would be typed into a comment box you can't see.
    if (document.activeElement) document.activeElement.blur();
    if (document.pictureInPictureElement === video) document.exitPictureInPicture().catch(() => {});
    try {
      page.setAttribute(MARK, "");
      video.setAttribute(MARK, "");
      video.popover = "manual";
      video.showPopover();
      video.addEventListener("wheel", holdStill, { passive: false });
      RC.bar.raise();
      await page.requestFullscreen({ navigationUI: "hide" });
    } catch (error) {
      leaveFull();
      throw error;
    }
    // You pressed the button again before Chrome was ready.
    if (!full && document.fullscreenElement) await document.exitFullscreen();
  }

  function leaveFull() {
    const video = full;
    full = null;
    if (!video) return;
    try {
      if (video.matches(":popover-open")) video.hidePopover();
    } catch {
      /* the video was already removed */
    }
    video.removeAttribute("popover");
    video.removeAttribute(MARK);
    page.removeAttribute(MARK);
    video.removeEventListener("wheel", holdStill);
    if (scrollX !== pageWas.x || scrollY !== pageWas.y) scrollTo(pageWas.x, pageWas.y);
    if (video.isConnected && RC.ig.visibleBox(video).share < 0.5) video.scrollIntoView({ block: "center" });
    RC.bar.raise();
  }

  function onFullscreenChange() {
    if (!document.fullscreenElement) leaveFull();
    RC.bar.raise();
  }

  function idleInFull(idle) {
    const value = idle ? "idle" : "";
    if (full && full.getAttribute(MARK) !== value) full.setAttribute(MARK, value);
  }

  // ---------------------------------------------------------------------------

  RC.player = {
    toggle,
    canSeek,
    time,
    seek,
    seekBy,
    onSeeking,
    onSeeked,
    onEmptied,
    startDrag,
    endDrag,
    speedOf,
    setSpeed,
    stepSpeed,
    keepSpeed,
    watch,
    stepFrame,
    savePicture,
    togglePip,
    toggleFull,
    onFullscreenChange,
    idleInFull,
    get full() {
      return full;
    },
    /** Did full screen begin only just now? */
    get fullIsNew() {
      return performance.now() - fullAt < 500;
    },

    configure(settings, memory) {
      if (memory && settings.rememberSpeed) speed = memory.speed;
      if (shared && !settings.rememberSpeed && !memory) {
        // What you are watching keeps its speed, only the next videos are normal.
        for (const video of RC.ig.allVideos()) if (video.currentTime > 0) noteOf(video).own = speed;
      }
      shared = settings.rememberSpeed;
    },

    // Safety net: a video must never stay frozen after a drag, or lose its speed.
    rescue(video) {
      if (video !== dragging && noteOf(video).frozen) unfreeze(video);
      else keepSpeed(video);
    },

    // Leaves every video the way Instagram had it.
    reset() {
      endDrag();
      if (full && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      leaveFull();
      for (const video of RC.ig.allVideos()) {
        const { rate } = noteOf(video);
        if (rate !== 1 && video.playbackRate === rate) video.playbackRate = 1;
      }
    },
  };
})();
