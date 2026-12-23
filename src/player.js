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
        sent: null, // the jump the browser is working on
        sentAt: 0,
        rate: 1, // the last speed we gave this video
        own: 1, // its own speed, when speeds aren't remembered
        frozen: false, // we stopped its clock while you drag the seek bar
        frame: 1 / 30, // how long one picture lasts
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

  /** The current time, or where a jump that is still loading will end up. */
  function time(video) {
    const { target } = noteOf(video);
    return target === null ? video.currentTime : target;
  }

  // While one jump is loading, only the newest wish is kept. Dragging then
  // shows as many pictures as the computer can keep up with.
  function seek(video, seconds) {
    if (!canSeek(video)) return;
    const note = noteOf(video);
    if (video === dragging) freeze(video);
    note.target = clamp(seconds, 0, lastMoment(video));
    const waited = performance.now() - note.sentAt;
    if (!video.seeking || waited > 800) send(video, note);
  }

  function send(video, note) {
    note.sent = note.target;
    note.sentAt = performance.now();
    video.currentTime = note.sent;
  }

  function onSeeked(video) {
    const note = noteOf(video);
    if (note.target !== null && note.target !== note.sent) send(video, note);
    else note.target = note.sent = null;
  }

  /** The element got a new video, or lost the one it had. */
  function onEmptied(video) {
    const note = noteOf(video);
    note.target = note.sent = note.shown = null;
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
  }

  function startDrag(video) {
    endDrag();
    dragging = video;
    freeze(video);
  }

  function endDrag() {
    const video = dragging;
    dragging = null;
    if (video) unfreeze(video);
  }

  // ---------------------------------------------------------------------------
  // Speed
  // ---------------------------------------------------------------------------

  let speed = 1; // for every video, unless "remember speed" is off
  let shared = true;

  const speedOf = (video) => (shared ? speed : noteOf(video).own);

  function giveSpeed(video, value) {
    noteOf(video).rate = value;
    video.playbackRate = value;
  }

  function setSpeed(video, value) {
    if (shared) speed = value;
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
      if (RC.budget(video, "freeze", 40, 2000)) freeze(video);
      return;
    }
    const want = speedOf(video);
    if (rate === want) return;
    if (rate !== 1 && rate !== noteOf(video).rate) return;
    if (RC.budget(video, "speed", 10, 2000)) giveSpeed(video, want);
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
    let previous = null;
    let shortest = 1;
    const onPicture = (now, info) => {
      const step = previous === null ? 0 : info.mediaTime - previous;
      if (step > 0.008 && step < 0.12) {
        shortest = Math.min(shortest, step);
        note.frame = shortest;
      }
      previous = info.mediaTime;
      note.shown = info.mediaTime;
      if (RC.running && video.isConnected) video.requestVideoFrameCallback(onPicture);
      else note.watched = false;
    };
    video.requestVideoFrameCallback(onPicture);
  }

  function stepFrame(video, direction) {
    if (!video.paused) video.pause();
    if (video.seeking) return; // one at a time, so holding the key stays smooth
    const { frame, shown } = noteOf(video);
    const near = shown !== null && Math.abs(shown - video.currentTime) < frame * 2;
    const from = near ? shown : video.currentTime;
    // Aim at the middle of the next or previous picture, never at its edge.
    seek(video, direction > 0 ? from + frame * 1.5 : from - frame * 0.5);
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
  async function drawCopy(video) {
    const copy = document.createElement("video");
    copy.crossOrigin = "anonymous";
    copy.muted = true;
    copy.preload = "auto";
    copy.src = video.currentSrc;
    try {
      await happens(copy, "loadeddata", 10000);
      const arrived = happens(copy, "seeked", 10000);
      copy.currentTime = video.currentTime;
      await arrived;
      return await draw(copy);
    } finally {
      copy.removeAttribute("src");
      copy.load();
    }
  }

  async function savePicture(video) {
    if (!video.videoWidth) throw new Error("The video is still loading");
    const at = Math.floor(video.currentTime);
    let blob;
    try {
      blob = await draw(video);
    } catch (error) {
      if (error.name !== "SecurityError") throw error;
      blob = await drawCopy(video);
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
  let full = null;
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
    try {
      video.setAttribute(MARK, "");
      video.popover = "manual";
      video.showPopover();
      video.addEventListener("wheel", holdStill, { passive: false });
      RC.bar.raise();
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    } catch (error) {
      leaveFull();
      throw error;
    }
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

    configure(settings, memory) {
      shared = settings.rememberSpeed;
      if (memory) speed = settings.rememberSpeed ? memory.speed : 1;
    },

    // Safety net: a video must never stay frozen after a drag.
    rescue(video) {
      if (video !== dragging && noteOf(video).frozen) unfreeze(video);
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
