export const TERMINAL_SELECT = String.raw`
var touchSelect = function (term, holder, post) {
  var SLOP = 8;
  var LONG_PRESS_MS = 500;
  var REACH = 44;
  var GRIP = 18;
  var EDGE = 6;
  var SCROLL_MS = 50;
  var FASTER_EVERY = 24;
  var FASTEST = 5;
  var NEAR = 2;
  var TEXT_LIMIT = 262144;
  var BREAK = /[\s()\[\]{}<>'"\x60,;|\u2500-\u259f]/;
  var held = null;
  var setting = false;
  var told = false;
  var press = null;
  var timer = null;
  var drag = null;
  var scroller = null;
  var scrolls = 0;
  var focusLost = false;
  var keyboardUp = false;
  var kept = false;
  var grips = { start: grip('start'), end: grip('end') };

  function grip(side) {
    var element = document.createElement('div');
    element.className = 'gn-grip gn-grip-' + side;
    element.style.display = 'none';
    holder.appendChild(element);
    return { element: element, box: null };
  }

  function mark(row) {
    var buffer = term.buffer.active;
    return term.registerMarker(row - buffer.baseY - buffer.cursorY);
  }
  function letGo() {
    if (!held) return;
    held.top.dispose();
    held.first.dispose();
    held.last.dispose();
    held = null;
  }
  // The first row is gone because the oldest rows were pushed out, up to it at least: the others are at the top now.
  function pushedOut() {
    return held.top.isDisposed && held.lastRow - held.last.line > held.firstRow;
  }
  function range() {
    if (held) {
      if (held.last.isDisposed || (held.first.isDisposed && !pushedOut())) return null;
      return { from: held.first.isDisposed ? 0 : held.first.line * term.cols + held.startX, to: held.last.line * term.cols + held.endX };
    }
    var at = term.getSelectionPosition();
    return at ? { from: at.start.y * term.cols + at.start.x, to: at.end.y * term.cols + at.end.x } : null;
  }
  function select(from, to) {
    letGo();
    var first = Math.floor(from / term.cols);
    var last = Math.floor((to - 1) / term.cols);
    held = { top: mark(0), first: mark(first), last: mark(last), firstRow: first, lastRow: last, startX: from - first * term.cols, endX: to - last * term.cols };
    setting = true;
    term.select(held.startX, first, to - from);
    setting = false;
    update();
  }
  function clear() {
    term.clearSelection();
  }
  function update() {
    var on = term.hasSelection();
    if (!on) {
      letGo();
      endDrag();
    }
    if (on !== told) {
      told = on;
      post({ type: 'selection', on: on });
    }
    place();
  }
  function settle() {
    if (!held) return;
    var now = range();
    var at = term.getSelectionPosition();
    if (!now) clear();
    else if (held.first.isDisposed || !at || at.start.y * term.cols + at.start.x !== now.from || at.end.y * term.cols + at.end.x !== now.to) select(now.from, now.to);
    else {
      held.firstRow = held.first.line;
      held.lastRow = held.last.line;
      if (held.top.isDisposed) held.top = mark(0);
    }
  }

  function grid() {
    var box = term.element.querySelector('.xterm-screen').getBoundingClientRect();
    return { left: box.left, right: box.left + box.width, top: box.top, bottom: box.top + box.height, column: box.width / term.cols, row: box.height / term.rows };
  }
  function clamp(value, low, high) {
    return Math.max(low, Math.min(high, value));
  }
  function rowAt(g, y) {
    return (term.buffer.active.viewportY + clamp(Math.floor((y - g.top) / g.row), 0, term.rows - 1)) * term.cols;
  }
  function cellAt(x, y) {
    var g = grid();
    return rowAt(g, y) + clamp(Math.floor((x - g.left) / g.column), 0, term.cols - 1);
  }
  function betweenAt(x, y) {
    var g = grid();
    return rowAt(g, y) + clamp(Math.round((x - g.left) / g.column), 0, term.cols);
  }
  // A wide character's second cell is empty: an end never falls between its two.
  function whole(offset, towards) {
    var column = offset % term.cols;
    var line = term.buffer.active.getLine(Math.floor(offset / term.cols));
    var cell = column && line ? line.getCell(column) : null;
    return cell && cell.getWidth() === 0 ? offset + towards : offset;
  }

  function wordAt(offset) {
    var row = Math.floor(offset / term.cols);
    var column = offset % term.cols;
    var line = terminalLinks.readLine(term, row);
    var under = -1;
    var gap = NEAR + 1;
    for (var i = 0; i < line.cells.length; i++) {
      var cell = line.cells[i];
      if (cell.y !== row + 1 || /\s/.test(line.text.charAt(i))) continue;
      var away = Math.max(cell.x - 1 - column, column - (cell.x - 2 + cell.width), 0);
      if (away < gap) {
        gap = away;
        under = i;
      }
    }
    if (under < 0) return null;
    var first = under;
    var last = under;
    if (!BREAK.test(line.text.charAt(under))) {
      while (first > 0 && !BREAK.test(line.text.charAt(first - 1))) first--;
      while (last + 1 < line.text.length && !BREAK.test(line.text.charAt(last + 1))) last++;
    }
    var start = line.cells[first];
    var end = line.cells[last];
    return { from: (start.y - 1) * term.cols + start.x - 1, to: (end.y - 1) * term.cols + end.x - 1 + end.width };
  }

  function placeGrip(name, g, column, row) {
    var one = grips[name];
    var line = row - term.buffer.active.viewportY;
    one.box = null;
    if (line < 0 || line >= term.rows) {
      one.element.style.display = 'none';
      return;
    }
    var x = g.left + column * g.column;
    var top = g.top + line * g.row;
    var above = top + g.row + REACH > g.bottom && top - REACH >= g.top;
    var left = name === 'start' ? x - GRIP : x;
    left = clamp(left, g.left, g.right - GRIP);
    var y = above ? top - GRIP : top + g.row;
    var reach = clamp(name === 'start' ? x - REACH : x, g.left, g.right - REACH);
    one.box = { left: reach, top: above ? top - REACH : top + g.row, x: left + GRIP / 2, y: y + GRIP / 2, pointX: x, pointY: top + g.row / 2 };
    var style = one.element.style;
    style.display = 'block';
    style.left = left + 'px';
    style.top = y + 'px';
    style.borderRadius = name === 'start' ? (above ? '50% 50% 0 50%' : '50% 0 50% 50%') : above ? '50% 50% 50% 0' : '0 50% 50% 50%';
  }
  function place() {
    var now = told ? range() : null;
    if (!now) {
      grips.start.element.style.display = grips.end.element.style.display = 'none';
      grips.start.box = grips.end.box = null;
      return;
    }
    var g = grid();
    var first = Math.floor(now.from / term.cols);
    var last = Math.floor((now.to - 1) / term.cols);
    placeGrip('start', g, now.from - first * term.cols, first);
    placeGrip('end', g, now.to - last * term.cols, last);
  }
  function gripAt(x, y) {
    var found = null;
    var nearest = Infinity;
    ['start', 'end'].forEach(function (name) {
      var box = grips[name].box;
      if (!box || x < box.left || x > box.left + REACH || y < box.top || y > box.top + REACH) return;
      var away = Math.pow(x - box.x, 2) + Math.pow(y - box.y, 2);
      if (away < nearest) {
        nearest = away;
        found = name;
      }
    });
    return found;
  }

  // What stays selected while the finger moves: the word pressed, or the other end's place.
  function beginDrag(from, to, word, dx, dy) {
    var row = Math.floor(Math.max(0, to - 1) / term.cols);
    drag = { from: from, to: to, word: word, dx: dx, dy: dy, row: row, mark: mark(row), x: 0, y: 0, moved: false };
  }
  function endDrag() {
    clearInterval(scroller);
    scroller = null;
    if (drag) drag.mark.dispose();
    drag = null;
  }
  function extend() {
    if (drag.mark.isDisposed) return;
    var pushed = (drag.mark.line - drag.row) * term.cols;
    var from = Math.max(0, drag.from + pushed);
    var to = drag.to + pushed;
    var x = drag.x + drag.dx;
    var y = drag.y + drag.dy;
    if (drag.word) {
      var cell = cellAt(x, y);
      select(Math.min(from, whole(cell, -1)), Math.max(to, whole(cell + 1, 1)));
      return;
    }
    var end = betweenAt(x, y);
    if (end < from) select(whole(end, -1), to);
    else if (end > to) select(from, whole(end, 1));
  }
  function follow(point) {
    if (!drag.moved && Math.abs(point.clientX - press.x) < SLOP && Math.abs(point.clientY - press.y) < SLOP) return;
    drag.moved = true;
    drag.x = point.clientX;
    drag.y = point.clientY;
    extend();
    if (!drag) return;
    var g = grid();
    var up = g.top + EDGE - Math.min(drag.y, drag.y + drag.dy);
    var down = Math.max(drag.y, drag.y + drag.dy) - (g.bottom - EDGE);
    var past = Math.max(up, down);
    scrolls = past > 0 ? Math.min(FASTEST, 1 + Math.floor(past / FASTER_EVERY)) * (up > down ? -1 : 1) : 0;
    if (!scrolls) {
      clearInterval(scroller);
      scroller = null;
    } else if (!scroller) {
      scroller = setInterval(function () {
        term.scrollLines(scrolls);
        extend();
      }, SCROLL_MS);
    }
  }

  function hold() {
    timer = null;
    press.held = true;
    var word = wordAt(cellAt(press.x, press.y));
    if (!word) return;
    beginDrag(word.from, word.to, true, 0, 0);
    select(word.from, word.to);
  }
  function forget() {
    clearTimeout(timer);
    timer = null;
    endDrag();
    press = null;
  }

  holder.addEventListener('touchstart', function (event) {
    forget();
    if (event.touches.length !== 1) return;
    var x = event.touches[0].clientX;
    var y = event.touches[0].clientY;
    press = { x: x, y: y, moved: false, held: false, selected: term.hasSelection() };
    var name = gripAt(x, y);
    var now = name && range();
    if (!now) {
      timer = setTimeout(hold, LONG_PRESS_MS);
      return;
    }
    press.held = true;
    var other = name === 'start' ? now.to : now.from;
    beginDrag(other, other, false, grips[name].box.pointX - x, grips[name].box.pointY - y);
  }, { capture: true, passive: true });

  holder.addEventListener('touchmove', function (event) {
    if (!press) return;
    var point = event.touches[0];
    if (press.held) {
      event.stopPropagation();
      if (drag) follow(point);
      return;
    }
    if (Math.abs(point.clientX - press.x) < SLOP && Math.abs(point.clientY - press.y) < SLOP) return;
    press.moved = true;
    clearTimeout(timer);
  }, { capture: true, passive: true });

  holder.addEventListener('touchend', function (event) {
    if (!press || !press.held) return;
    forget();
    kept = true;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, passive: false });

  holder.addEventListener('touchend', function (event) {
    var last = press;
    forget();
    if (!last || last.moved || event.defaultPrevented) return;
    if (!last.selected) {
      term.textarea.inputMode = '';
      return;
    }
    kept = true;
    event.preventDefault();
    clear();
  }, { passive: false });

  // In a web view that never had the focus, iOS sends its tap (mousedown to click) even after a touchend that was
  // prevented: xterm would clear the selection and take the focus. Every real press begins with a pointerdown.
  holder.addEventListener('pointerdown', function () { kept = false; }, true);
  ['mousemove', 'mousedown', 'mouseup', 'click'].forEach(function (type) {
    holder.addEventListener(type, function (event) {
      if (!kept) return;
      event.preventDefault();
      event.stopPropagation();
    }, true);
  });

  holder.addEventListener('touchcancel', forget, { capture: true, passive: true });

  // Android's own long press takes the focus from the text field, then sends contextmenu. Without the focus
  // the keyboard closes, the terminal grows and xterm clears the selection: it goes back in the same task,
  // and neither xterm nor a program that asked for focus reports sees it go.
  holder.addEventListener('blur', function (event) {
    if (!press || event.target !== term.textarea || !document.hasFocus()) return;
    event.stopPropagation();
    focusLost = true;
    setTimeout(regainFocus, 0);
  }, true);
  holder.addEventListener('focus', function (event) {
    if (focusLost) event.stopPropagation();
  }, true);
  function regainFocus() {
    if (!focusLost) return;
    // Focused again after a tap, it would open a keyboard the person had closed.
    if (!keyboardUp) term.textarea.inputMode = 'none';
    term.focus();
    focusLost = false;
  }

  // xterm's own would focus the terminal and move the selection to its text field.
  holder.addEventListener('contextmenu', function (event) {
    regainFocus();
    if (!press) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  term.onSelectionChange(function () {
    if (setting) return;
    letGo();
    // Two quick taps on an empty place are xterm's double click, which selects its spaces.
    if (term.hasSelection() && !term.getSelection().trim()) clear();
    else update();
  });
  term.onRender(function () { if (told) place(); });

  return {
    settle: settle,
    clear: clear,
    keyboard: function (up) {
      keyboardUp = up;
    },
    all: function () {
      var buffer = term.buffer.active;
      var row = buffer.length - 1;
      while (row >= 0 && !buffer.getLine(row).translateToString(true)) row--;
      if (row >= 0) select(0, (row + 1) * term.cols);
    },
    copy: function (id) {
      var text = term.getSelection();
      post(text.length > TEXT_LIMIT ? { type: 'copy', id: id, tooLong: true } : { type: 'copy', id: id, text: text });
    }
  };
};
`;
