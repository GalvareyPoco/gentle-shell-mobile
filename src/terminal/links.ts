export const TERMINAL_LINKS = String.raw`
var terminalLinks = (function () {
  var TEXT_LIMIT = 4096;
  var PATH_LIMIT = 1024;
  var HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/;
  var SPACE = /[ \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/;
  var BREAK = /[ \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000"'\x60<>|;&\u00ab\u00b7\u00bb\u2018-\u201f\u2022\u2190-\u21ff\u2500-\u259f\u3001\u3002\u3008-\u3011\uff01\uff08\uff09\uff0c\uff1a\uff1b\uff1f\ue000-\uf8ff]/;
  var URL_BREAK = /[ \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000"\x60<>|\u00ab\u00bb\u2018-\u201f\u2500-\u259f\u3001\u3002\u3008-\u3011\uff08\uff09\uff0c\ue000-\uf8ff]/;
  var TAINTED = /[*?{}$\\#^\u2026]|:\/\//;
  var OPENERS = '([{';
  var CLOSERS = ')]}';
  var FRACTION = /^(?:[\d.,]+[A-Za-z%]{0,3}|[A-Za-z])$/;
  var DOMAIN = /^[^.].*\.(?:com|org|net|io|dev|ai|co|edu|gov)$/i;
  var MEDIA_TYPE = /^(?:application|audio|font|image|multipart|text|video)\/[^.\/]+$/;
  var DOTFILE = /^\.(?:env(?:\.[\w-]+)*|[\w-]+(?:rc|ignore|profile|config|attributes|modules))$/;
  var set = function (words) {
    var all = Object.create(null);
    words.split(' ').forEach(function (word) { all[word] = true; });
    return all;
  };
  var EXTENSIONS = set('7z aab aiff apk asm astro avi bak bash bat bin bmp bz2 c cc cfg cjs clj cmake cmd conf cpp crt cs css csv cts cxx dart dat db deb diff dll dmg doc docx ejs elm entitlements erl ex exe exs fish flac fsx gif gleam go gql gradle graphql gz h hbs hh hpp hs htm html ico ini ipa ipynb iso jar java jpeg jpg js json json5 jsonc jsonl jsx kt kts less lock log lua m md mdx mjs mk ml mm mov mp3 mp4 mts nix njk ogg orig otf patch pbxproj pdf pem php pl plist png podspec prisma properties proto ps1 psd pug py pyi rb rpm rs rst sass scala scss sh snap sol sql sqlite storyboard svelte svg swift tar tex tf tfvars tgz tmp toml ts tsv tsx ttf txt vim vue wasm wav webm webp woff woff2 xcconfig xls xlsx xml xsd xz yaml yml zig zip zsh zst');
  var NAMES = set('Makefile makefile GNUmakefile Dockerfile Justfile justfile Gemfile Rakefile Procfile go.mod go.sum go.work');
  var WORDS = set('and/or either/or yes/no on/off true/false tcp/ip a.m p.m console.log node.js next.js vue.js nuxt.js react.js express.js three.js');

  function isBreak(c) { return BREAK.test(c); }

  function hasExtension(name) {
    var dot = name.lastIndexOf('.');
    return dot > 0 && !!EXTENSIONS[name.slice(dot + 1).toLowerCase()] && !(/^[\d.,]+$/.test(name.slice(0, dot)) && name.length - dot === 2);
  }

  function isBareName(name) {
    if (name.indexOf('@') >= 0 && !/@\dx\./.test(name)) return false;
    if (WORDS[name.toLowerCase()]) return false;
    return !!NAMES[name] || DOTFILE.test(name) || hasExtension(name);
  }

  function isPath(path) {
    if (path.length < 2 || path.length > PATH_LIMIT || path.charAt(0) === '-' || path === '/dev/null') return false;
    if (HIDDEN.test(path) || path.indexOf('//') >= 0) return false;
    if (/^(?:\/|~\/|\.\.?\/)/.test(path)) return /^(?:~\/|(?:\.\.?\/)+(?:\.\.?)?)$/.test(path) || /[^\/.~ +-]/.test(path);
    if (path.charAt(0) === '~') return false;
    if (path.indexOf('/') < 0) return isBareName(path);
    var parts = path.split('/').filter(Boolean);
    if (parts[0].indexOf('@') >= 0 || DOMAIN.test(parts[0])) return false;
    if (hasExtension(parts[parts.length - 1])) return true;
    if (WORDS[path.toLowerCase()] || MEDIA_TYPE.test(path)) return false;
    return !parts.every(function (part) { return FRACTION.test(part); }) && /[A-Za-z_\u00aa-\uffff]/.test(path);
  }

  function isSpacedPath(path) {
    if (SPACE.test(path.charAt(0)) || SPACE.test(path.charAt(path.length - 1))) return false;
    if (/[:=]| [-\/~]| \.\.?\//.test(path)) return false;
    var rooted = /^(?:\/|~\/|\.\.?\/)/.test(path);
    return (rooted || /\.[A-Za-z0-9]{1,10}$/.test(path)) && isPath(path);
  }

  function count(text, c) {
    var n = 0;
    for (var i = text.indexOf(c); i >= 0; i = text.indexOf(c, i + 1)) n++;
    return n;
  }

  function trimmedEnd(text, from, to) {
    var body = text.slice(from, to);
    var extra = [0, 1, 2].map(function (i) { return count(body, CLOSERS.charAt(i)) - count(body, OPENERS.charAt(i)); });
    for (; to > from; to--) {
      var c = text.charAt(to - 1);
      var closer = CLOSERS.indexOf(c);
      var opener = OPENERS.indexOf(c);
      if (closer >= 0 && extra[closer] > 0) extra[closer]--;
      else if (opener >= 0) extra[opener]++;
      else if (c === '.' && /(?:^|\/)\.\.?$/.test(text.slice(Math.max(from, to - 3), to))) break;
      else if ('.,;:!?*=\'"'.indexOf(c) < 0) break;
    }
    return to;
  }

  function number(digits) {
    var n = Number(digits);
    return n > 0 ? n : undefined;
  }

  function locationAt(text, at) {
    var rest = text.slice(at, at + 60);
    var found = /^:(\d{1,7})(?:-\d{1,7})?(?!\w)/.exec(rest);
    if (found) {
      var column = /^:(\d{1,7})(?!\w)/.exec(rest.slice(found[0].length));
      return { end: at + found[0].length + (column ? column[0].length : 0), line: number(found[1]), column: column ? number(column[1]) : undefined };
    }
    found =
      /^\((\d{1,7})(?:[,:] ?(\d{1,7}))?\)/.exec(rest) ||
      /^\[(\d{1,7})(?:[,:] ?(\d{1,7}))?\]/.exec(rest) ||
      /^[,:]? (?:on |at )?line:? (\d{1,7})(?!\w)(?:,? (?:col|column|char):? (\d{1,7})(?!\w))?/i.exec(rest);
    return found ? { end: at + found[0].length, line: number(found[1]), column: found[2] ? number(found[2]) : undefined } : null;
  }

  function pathLink(start, end, path, location) {
    return { start: start, end: location ? location.end : end, path: path, line: location ? location.line : undefined, column: location && location.line ? location.column : undefined };
  }

  function blank(text, from, to) {
    return text.slice(0, from) + new Array(to - from + 1).join(' ') + text.slice(to);
  }

  function takeWebAddresses(text, links) {
    var scheme = /https?:\/\//gi;
    var masked = text;
    var match;
    while ((match = scheme.exec(text))) {
      var from = match.index;
      var to = scheme.lastIndex;
      if (from > 0 && /[\w.+-]/.test(text.charAt(from - 1))) continue;
      if (to >= text.length || /[\/?#.:]/.test(text.charAt(to))) continue;
      var quoted = text.charAt(from - 1) === "'";
      while (to < text.length && !URL_BREAK.test(text.charAt(to)) && !(quoted && text.charAt(to) === "'")) to++;
      scheme.lastIndex = Math.max(to, scheme.lastIndex);
      to = trimmedEnd(text, from, to);
      while (text.charAt(to) === '=') to++;
      if (to <= from + match[0].length) continue;
      links.push({ start: from, end: to, url: text.slice(from, to) });
      masked = blank(masked, from, to);
    }
    return masked;
  }

  function takeQuoted(text, links) {
    var none = {};
    for (var i = 0; i < text.length; i++) {
      var quote = text.charAt(i);
      if ('"\'\x60'.indexOf(quote) < 0 || none[quote] || (i > 0 && !/[\s(\[{=:,>]/.test(text.charAt(i - 1)))) continue;
      var close = text.indexOf(quote, i + 1);
      if (close < 0) { none[quote] = true; continue; }
      if (close - i > PATH_LIMIT + 20 || /\w/.test(text.charAt(close + 1))) continue;
      var content = text.slice(i + 1, close);
      var inside = /:(\d{1,7})(?::(\d{1,7}))?$/.exec(content);
      var path = inside ? content.slice(0, inside.index) : content;
      if (TAINTED.test(path) || !(SPACE.test(path) ? isSpacedPath(path) : path.indexOf(':') < 0 && path.indexOf('=') < 0 && isPath(path))) continue;
      var location = inside ? { end: close, line: number(inside[1]), column: inside[2] ? number(inside[2]) : undefined } : locationAt(text, close + 1);
      var link = pathLink(i + 1, close, path, location);
      links.push(link);
      text = blank(text, i, Math.max(link.end, close + 1));
      i = Math.max(link.end - 1, close);
    }
    return text;
  }

  function pieceEnd(text, from, to) {
    for (var i = from; i < to; i++) {
      var c = text.charAt(i);
      if (c === ',' || c === '=' || c === ':') return i;
      if ((c === '(' || c === '[') && i > from && text.charAt(i - 1) !== '/') return i;
    }
    return to;
  }

  function skipsLeading(text, at, to) {
    var c = text.charAt(at);
    var bracket = OPENERS.indexOf(c);
    if (bracket < 0) return '*!,=:'.indexOf(c) >= 0;
    var close = text.indexOf(CLOSERS.charAt(bracket), at);
    return !(close > at + 1 && close < to && text.charAt(close + 1) === '/');
  }

  function takeToken(text, from, to, links) {
    var tag = text.charAt(from - 1) === '<';
    if (text.slice(from, to).slice(-4) === '/...') return to;
    to = trimmedEnd(text, from, to);
    while (from < to && skipsLeading(text, from, to)) from++;
    to = trimmedEnd(text, from, to);
    var token = text.slice(from, to);
    if (token.length < 2 || TAINTED.test(token) || HIDDEN.test(token)) return to;
    if (/^[A-Za-z]:\//.test(token) || /^[^\/:]*@[^\/:]+:/.test(token)) return to;
    if (tag && (token.charAt(0) === '/' || token.charAt(token.length - 1) === '/')) return to;
    var word = '';
    for (var at = from; at < to; ) {
      if (skipsLeading(text, at, to)) { at++; continue; }
      var end = pieceEnd(text, at, to);
      if (end === at) { at++; continue; }
      var start = at;
      var mention = text.charAt(at) === '@';
      if (mention) start++;
      var stop = trimmedEnd(text, start, end);
      var path = text.slice(start, stop);
      var glued = text.charAt(at - 1) === ':' && (word === 'node' || (word && path.charAt(0) === '/'));
      if (!glued && isPath(path) && (!mention || hasExtension(path))) {
        var location = stop === end ? locationAt(text, stop) : null;
        var called = !location && text.charAt(stop) === '(' && path.indexOf('/') < 0;
        if (!called) {
          var link = pathLink(start, stop, path, location);
          links.push(link);
          word = '';
          at = Math.max(link.end, end);
          continue;
        }
      }
      word = path;
      at = end;
    }
    return Math.max(to, at);
  }

  function diffSide(text, from, to, side, links) {
    if (text.charAt(from) === '"' && text.charAt(to - 1) === '"') { from++; to--; }
    var path = text.slice(from + 2, to);
    if (text.slice(from, from + 2) !== side + '/' || !path || path.length > PATH_LIMIT || /["\\]/.test(path) || HIDDEN.test(path)) return false;
    links.push({ start: from, end: to, path: path });
    return true;
  }

  function takeDiffHeader(text, links) {
    var to = text.length;
    while (to > 0 && SPACE.test(text.charAt(to - 1))) to--;
    var side = /^(?:---|\+\+\+) "?([ab])\//.exec(text);
    if (side) {
      var tail = Math.max(4, to - 50);
      var stamp = / +\d{4}-\d\d-\d\d \d\d:\d\d.*$/.exec(text.slice(tail, to));
      return diffSide(text, 4, stamp ? tail + stamp.index : to, side[1], links);
    }
    if (text.slice(0, 11) !== 'diff --git ') return false;
    var both = text.slice(11, to);
    var half = (both.length - 1) / 2;
    var middle = both.charAt(half) === ' ' && both.slice(2, half) === both.slice(half + 3) ? half : both.indexOf(' ');
    if (middle < 0 || (middle !== half && both.indexOf(' ', middle + 1) >= 0)) return false;
    var made = [];
    if (!diffSide(text, 11, 11 + middle, 'a', made) || !diffSide(text, 12 + middle, to, 'b', made)) return false;
    links.push(made[0], made[1]);
    return true;
  }

  function find(text) {
    var links = [];
    if (takeDiffHeader(text, links)) return links;
    var rest = takeQuoted(takeWebAddresses(text, links), links);
    for (var i = 0; i < rest.length; ) {
      if (isBreak(rest.charAt(i))) { i++; continue; }
      var end = i;
      while (end < rest.length && !isBreak(rest.charAt(end))) end++;
      i = Math.max(end, takeToken(rest, i, end, links));
    }
    return links.sort(function (a, b) { return a.start - b.start; });
  }

  function readLine(term, row) {
    var buffer = term.buffer.active;
    var wraps = function (y) { var line = buffer.getLine(y); return !!line && line.isWrapped; };
    var reach = Math.max(1, Math.floor(TEXT_LIMIT / 2 / term.cols));
    var first = row;
    var last = row;
    while (first > 0 && row - first < reach && wraps(first)) first--;
    while (last - row < reach && wraps(last + 1)) last++;
    var text = '';
    var cells = [];
    for (var y = first; y <= last; y++) {
      var line = buffer.getLine(y);
      if (!line) break;
      for (var x = 0; x < term.cols; x++) {
        var cell = line.getCell(x);
        var width = cell ? cell.getWidth() : 1;
        if (!width) continue;
        var chars = cell ? cell.getChars() : '';
        if (!chars && x === term.cols - 1 && y < last) {
          var next = buffer.getLine(y + 1).getCell(0);
          if (next && next.getWidth() === 2) continue;
        }
        chars = chars || ' ';
        text += chars;
        for (var i = 0; i < chars.length; i++) cells.push({ x: x + 1, y: y + 1, width: width });
      }
    }
    return { text: text, cells: cells, cutBefore: first > 0 && wraps(first), cutAfter: wraps(last + 1) };
  }

  function onRow(term, row) {
    var top = term.buffer.active.viewportY;
    if (row < top || row >= top + term.rows) return [];
    var line = readLine(term, row);
    return find(line.text)
      .filter(function (link) {
        if (line.cutBefore && !SPACE.test(line.text.slice(0, link.start))) return false;
        return !(line.cutAfter && !SPACE.test(line.text.slice(link.end)));
      })
      .map(function (link) {
        var from = line.cells[link.start];
        var to = line.cells[link.end - 1];
        return { link: link, text: line.text.slice(link.start, link.end), range: { start: { x: from.x, y: from.y }, end: { x: to.x + to.width - 1, y: to.y } } };
      })
      .filter(function (found) { return found.range.start.y <= row + 1 && found.range.end.y >= row + 1; });
  }

  return { onRow: onRow, readLine: readLine };
})();
`;
