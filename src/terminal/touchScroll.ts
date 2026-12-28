export const TERMINAL_TOUCH = String.raw`
var touchScroll = function (term, together) {
  var SLOP = 8;
  var LONG_PRESS_MS = 500;
  var RECENT_MS = 100;
  var SLOWING_MS = 325;
  var SLOWEST = 0.1;
  var FASTEST = 6;
  var touch = null;
  var coast = null;
  var from = null;
  var owed = 0;
  var asked = false;

  function destination() {
    var mouse = term.modes.mouseTrackingMode;
    if (mouse !== 'none' && mouse !== 'x10') return 'mouse';
    return term.buffer.active.type === 'alternate' ? 'keys' : 'history';
  }

  function scroll(rows, from) {
    if (destination() === 'history') {
      var top = term.buffer.active.viewportY;
      term.scrollLines(rows);
      return term.buffer.active.viewportY !== top;
    }
    together(function () {
      for (var left = Math.abs(rows); left > 0; left--) {
        term.element.dispatchEvent(new WheelEvent('wheel', { deltaY: rows < 0 ? -1 : 1, deltaMode: 1, clientX: from.x, clientY: from.y, cancelable: true }));
      }
    });
    return true;
  }

  function ask() {
    if (asked) return;
    asked = true;
    requestAnimationFrame(step);
  }
  function step(now) {
    asked = false;
    if (coast && coast.destination !== destination()) stop();
    if (coast) {
      var kept = Math.exp(-Math.max(0, now - coast.time) / SLOWING_MS);
      owed += coast.speed * SLOWING_MS * (1 - kept);
      coast.speed *= kept;
      coast.time = now;
      if (Math.abs(coast.speed) < SLOWEST) coast = null;
    }
    var rows = from ? Math.trunc(owed / from.row) : 0;
    if (rows) {
      owed -= rows * from.row;
      if (!scroll(rows, from)) coast = null;
    }
    if (coast) ask();
  }
  function stop() {
    coast = null;
    owed = 0;
  }

  function forgetOld(trail, now) {
    while (trail.length && now - trail[0].time > RECENT_MS) trail.shift();
  }

  term.element.addEventListener('touchstart', function (event) {
    var stopped = !!coast;
    stop();
    if (event.touches.length !== 1) {
      if (touch) touch.follows = false;
      return;
    }
    var point = event.touches[0];
    var box = term.element.querySelector('.xterm-screen').getBoundingClientRect();
    from = { x: point.clientX, y: point.clientY, row: box.height / term.rows };
    touch = { y: point.clientY, time: event.timeStamp, trail: [], follows: true, drags: stopped };
  }, { passive: true });

  term.element.addEventListener('touchmove', function (event) {
    if (!touch || !touch.follows) return;
    var point = event.touches[0];
    if (!touch.drags) {
      if (Math.abs(point.clientX - from.x) < SLOP && Math.abs(point.clientY - from.y) < SLOP) return;
      if (event.timeStamp - touch.time > LONG_PRESS_MS) {
        touch.follows = false;
        return;
      }
      touch.drags = true;
    }
    owed += touch.y - point.clientY;
    touch.y = point.clientY;
    touch.trail.push({ time: event.timeStamp, y: point.clientY });
    forgetOld(touch.trail, event.timeStamp);
    ask();
  }, { passive: true });

  // Not passive: without the browser's tap there is no mouse event for xterm to focus, select or open a link with.
  term.element.addEventListener('touchend', function (event) {
    if (!touch) return;
    if (touch.drags) event.preventDefault();
    if (event.touches.length) return;
    var last = touch;
    touch = null;
    if (!last.follows || !last.drags) return;
    forgetOld(last.trail, event.timeStamp);
    if (!last.trail.length) return;
    var speed = (last.trail[0].y - last.y) / Math.max(1, event.timeStamp - last.trail[0].time);
    if (Math.abs(speed) < SLOWEST) return;
    coast = { speed: Math.max(-FASTEST, Math.min(FASTEST, speed)), time: event.timeStamp, destination: destination() };
    ask();
  }, { passive: false });

  term.element.addEventListener('touchcancel', function () {
    touch = null;
    stop();
  }, { passive: true });
};
`;
