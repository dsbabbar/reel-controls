// The only script that runs inside Instagram's own page code instead of next to
// it, because of one thing: jumping to another moment.
//
// Longer reels are loaded in pieces. When Instagram's player runs out of loaded
// video while a later piece is there already, it skips ahead to that piece. So
// jumping back to a part that isn't loaded would throw you forward again. For
// its own jumps Instagram avoids this: it replaced the video's "currentTime" by
// a version that throws the later pieces away first. Extensions don't get to
// see that version, so player.js asks this script.

(() => {
  "use strict";

  function jump(video, seconds) {
    if (Object.hasOwn(video, "currentTime")) {
      // It also skips ahead from the last moments of a loaded piece. The very
      // end of a piece counts as not loaded, so that gets rid of the later ones.
      const { buffered } = video;
      for (let i = 0; i < buffered.length - 1; i++) {
        const left = buffered.end(i) - seconds;
        if (seconds >= buffered.start(i) && left > 0 && left < 3) video.currentTime = buffered.end(i);
      }
    }
    video.currentTime = seconds;
  }

  document.addEventListener(
    "reel-controls:jump",
    (event) => {
      const { target, detail } = event;
      if (event.defaultPrevented || !(target instanceof HTMLVideoElement) || !Number.isFinite(detail)) return;
      jump(target, detail);
      event.preventDefault(); // tells player.js that it is done
    },
    true
  );
})();
