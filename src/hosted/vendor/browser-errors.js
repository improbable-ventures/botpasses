// Sends this page's errors to the fleet's collector, which opens one ticket per cause (GEN-977).
// Serve it from your own site as the first script in <head>, apart from the app's bundle: agent-fleet docs/browser-errors.md
//   <script src="/browser-errors.js" data-product="films.io" data-release="abc123"></script>
// data-text="off": the message and stack never leave the browser, only the error's type, script, line and page.
// It never reads cookies, storage, form text or who is signed in, and never the address's query or hash.
(function () {
  var tag = document.currentScript, left = 5, sent = {}, logged = null, due = 0, outsideDiv = false;
  if (!tag || !navigator.sendBeacon) return;
  var to = tag.getAttribute('data-to') || 'https://errors.infiniteimprobability.com/e';
  var noText = tag.getAttribute('data-text') === 'off';
  var site = location.hostname.split('.').slice(-2).join('.');

  function isOurs(url) {
    try { var h = new URL(url, location.href).hostname; return h === site || h.slice(-site.length - 1) === '.' + site; } catch (_) { return false; }
  }

  var uuid = /[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/i, uuids = new RegExp(uuid.source, 'gi');
  // Every pattern below reads a text once. One that tries again from each character freezes the page on a long text (GEN-999).
  function noHex(word, js) { // a code such as a gift's, anywhere in the text; script files keep their names
    return js ? word : word.replace(/[\da-f]{12,}/gi, function (run) { return /\d/.test(run) ? '*' : run; });
  }
  function noEmail(part) { // from the first name@ to the last .com
    var at = part.search(/[^@](?:@|%40)/), end = at < 0 ? null : /^.+\.[a-z]{2,}/i.exec(part.slice(at + 2));
    return end ? '[email]' + part.slice(at + 2 + end[0].length) : part;
  }

  // A part of an address that can be a key (a reset or invite link holds one), not words like how-to-make-a-film.
  function isKey(part) {
    if (/\.[cm]?[jt]sx?(:\d+)*$/.test(part)) return false;
    return uuid.test(part) || (part.match(/[a-z\d]{12,}/gi) || []).some(function (run) { return /\d/.test(run); }) // kid-<uuid>, kid-<token>
      || (part.length >= 8 && /\d/.test(part) && /[A-Z]/.test(part))
      || (part.length > 20 && !/^[a-z\d]{1,20}([-_][a-z\d]{1,20})+(:\d+)*$/.test(part));
  }
  function mask(path) {
    return path.split('/').map(function (p) { return isKey(p) ? '*' + (/(:\d+){1,2}$/.exec(p) || [''])[0] : p; }).join('/');
  }
  function noJson(text) { // the browser quotes what it couldn't parse, and that can be anything a person typed
    var end = text.lastIndexOf(' is not valid JSON'), start = text.indexOf('"');
    if (end >= 0 && start >= 0 && start < end) text = text.slice(0, start) + '"*"' + text.slice(end);
    return text.replace(/(JSON Parse error: [^"\n]{0,80})"[^"]*"/g, '$1"*"'); // Safari
  }
  var errorCode = /^(E(CONN|NOT|TIMED|HOST|NET|ADDR|PROTO|EXIST|ACCES|PERM|PIPE|INVAL|CANCELED)[A-Z]*|(ERR|EAI)_[A-Z\d_]+)[.:]?$/; // ECONNRESET, ERR_HTTP2_PROTOCOL_ERROR
  // The value after code, state, authCode or any token, and after Bearer; plain, in JSON or encoded (GEN-1061, GEN-1077).
  // Three passes, in this order: a value one pass keeps can hold the next one's name.
  function noSecret(text) {
    return text.replace(/((?:\b|%[\da-f]{2})bearer(?:[\s:]|%20|%3a)+(?:token(?:[\s:]|%20|%3a)+)?\\*(?:["']|%22)?)(?!(?:token[\s:]+)?bearer(?:[\s:]|%)|[a-z_]*(?:token|code|state)\\*["']?(?:=|%3d)(?![=>]))([^\s"'`<>(),;\\]+(?:,+[^\s"'`<>(),;\\]+)*)/gi, function (all, bearer, key) {
      return /^[A-Z]?[a-z]{1,15}[.:]?$/.test(key) ? all : bearer + '*'; // "Bearer token missing"
    }).replace(/((?:token|auth(?:orization)?code|(?:^|[^a-z\d]|%[\da-f]{2})(code|state))\\*(?:["']|%22)?(?:=|%3d)\\*(?:["']|%22)?)(?![=>])([^\s&"'`<>(),;\\]+)/gi, function (all, name, word, value) {
      return /^(\d{1,3}[.:]?|bearer)$/i.test(value) || (/^code$/i.test(word) && errorCode.test(value)) ? all : name + '*'; // an HTTP status stays
    }).replace(/((token|auth(?:orization)?code|(?:^|[^a-z\d]|%[\da-f]{2})(?:code|state))(\\*(?:["']|%22))?[ \t]*(?:[=:]|%3[ad])[ \t]*(\\*(?:["']|%22)|\\*))(?![=>]|[a-z_]*(?:token|code|state)\\*["']?[ \t]*[=:])([^\s&"'`<>(),;\\]+)/gi, function (all, start, name, quote, open, value) {
      if (/^bearer$/i.test(value) || errorCode.test(value)) return all;
      if (/^token$/i.test(name) && quote && /["']|%22/.test(open)) return start + '*'; // JSON
      // "token: missing" is a sentence: only what looks like a key goes, not a status, a line and column, a script or an address
      return value.length < 4 || !/\d/.test(value) || /^\d{1,3}[.:\]}]*$|^\d+:\d+$|:\/\/|\.[cm]?[jt]sx?(:\d+)*$/.test(value) ? all : start + '*';
    });
  }
  function tidy(text) { // no queries, no keys in addresses, and none of this page's own keys anywhere
    text = String(text || '');
    if (text.length > 20000) { // the masking below takes seconds on a huge text: cut first, at a space, so no key is cut in two
      var end = 20000;
      while (end && !/\s/.test(text.charAt(end))) end--;
      text = text.slice(0, end) + (end ? ' ' : '') + '[long text removed]'; // seen only when little is left before the cut
    }
    // React's hydration error says whether text or HTML differed only in its link's query, which is cut below (FIL-330)
    text = noJson(text).replace(/(react\.dev\/errors\/418)\?args\[\]=(text|HTML)(?![a-z])[^\s)]*/gi, '$1 ($2)')
      .replace(/(:\/\/[^\s?#)]*)(?:[?#][^\s)]*?((?::\d+){0,2})(?=[\s)]|$))?/g, '$1$2')
      .replace(/(:\/\/[^\s\/)]+)(\/[^\s)"']*)/g, function (all, host, path) { return host + mask(path); })
      .replace(/[^\s()"'`<>]+/g, function (word) { // no email addresses, and the same for an address with no host: /api/calendar/<key>/x.ics, event?id=1
        if (!/^[^?#]*:\/\//.test(word) && /\/|^[^?]*\?.*=/.test(word)) word = mask(word.replace(/[?#].*?((?::\d+){0,2})$/, '$1'));
        return /@|%40/.test(word) ? word.replace(/[^,:;/]+/g, noEmail) : word; // after the query is cut: an email in it would hide where it starts
      });
    location.pathname.split('/').forEach(function (p) { if (isKey(p)) text = text.split(p).join('*'); });
    text = noSecret(text); // after the query is cut: in one it would take the line and column too. After the page's keys: it could change one
    return text.replace(uuids, '*').replace(/[\w-]+(\.[cm]?js)?/gi, noHex);
  }

  function send(type, message, stack, crash, where) {
    message = tidy(message).slice(0, 500);
    stack = tidy(stack).slice(0, 4000);
    var files = stack.match(/[a-z][a-z-]*:\/\/[^\s)]+/gi) || [];
    if (!left || sent[message + stack]) return;
    if (/^(uncaught )?script error\.?$/i.test(message) && !files.length) return; // another site's script: no details
    if (/resizeobserver loop/i.test(message)) return; // a browser notice, not a fault
    if (files.length && files.every(function (f) { return /^([a-z]+-)*extension:|^webkit-masked-url:/i.test(f); })) return;
    if (outsideDiv && !crash && /^Error: Minified React error #418\b/.test(message)) return; // React took an extension's div for its own, then redrew the page right (GEN-1045)
    sent[message + stack] = true;
    left--;
    var body = { product: tag.getAttribute('data-product'), release: tag.getAttribute('data-release'), test: message.indexOf('[TEST]') >= 0, crash: !!crash };
    if (noText) {
      var at = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(files.filter(isOurs)[0] || '');
      body.text = 'off';
      body.type = /^[A-Za-z]{1,40}$/.test(type) ? type : 'Error';
      body.file = at[1] ? new URL(at[1]).pathname : '';
      if (!/\.[cm]?js$/.test(body.file)) body.file = ''; // the page's own address can hold an id
      body.line = Number(at[2]) || 0;
      body.col = Number(at[3]) || 0;
      body.path = location.pathname.split('/').map(function (p) { return /\d|[^\w.-]/.test(p) || p.length > 20 ? '*' : p; }).join('/');
    } else {
      body.message = message;
      body.where = where;
      body.stack = stack;
      body.path = mask(location.pathname);
    }
    navigator.sendBeacon(to, JSON.stringify(body));
  }

  function read(e, text, at, crash, where) {
    try {
      if (e && typeof e === 'object' && e.message) send(e.name || 'Error', (e.name || 'Error') + ': ' + e.message, e.stack || at, crash, where);
      else send('Error', text || 'Unhandled rejection: ' + String(e), at, crash, where);
    } catch (_) { /* never add an error of our own */ }
  }

  addEventListener('error', function (e) {
    var el = e.target;
    if (el && el.tagName === 'SCRIPT') { // one of our own scripts didn't load
      if (el.hasAttribute('data-webpack')) return; // webpack throws its own ChunkLoadError: sent below unless the app handles it (GEN-1033)
      if (el.src && isOurs(el.src)) read({ name: 'ScriptLoadError', message: 'a script did not load', stack: 'at ' + el.src });
    } else if (e.message) read(e.error, e.message, e.filename ? 'at ' + e.filename + ':' + e.lineno + ':' + e.colno : '');
  }, true);
  addEventListener('unhandledrejection', function (e) { read(e.reason); });

  // For an app's own error screen, which catches the error before the page does: window.fleetError?.(error, { where: 'editor' })
  window.fleetError = function (error, about) {
    read(error, typeof error === 'string' && error ? error : 'The app showed its error screen', '', true, about && about.where ? String(about.where).slice(0, 60) : undefined);
  };

  // React can catch an error before the page does, log it and show the framework's crash screen. The logged error is
  // sent only when that screen appears.
  var log = console.error;
  console.error = function () {
    for (var i = 0; i < arguments.length; i++) if (arguments[i] instanceof Error) logged = arguments[i];
    return log.apply(console, arguments);
  };
  // Next.js puts <div hidden><!--$--> first in <body>. True when another div, such as an extension's, stands before it.
  function divBeforeNext() {
    var el = document.body && document.body.firstElementChild, div = false;
    for (var i = 0; el && i < 10; i++, el = el.nextElementSibling) if (el.tagName === 'DIV') {
      if (el.hidden && el.firstChild && el.firstChild.nodeType === 8 && /^\$/.test(el.firstChild.data)) return div;
      div = true;
    }
    return false;
  }
  if (window.MutationObserver) new MutationObserver(function () {
    outsideDiv = outsideDiv || divBeforeNext();
    due = due || setTimeout(function () {
      due = 0;
      var h = document.getElementsByTagName('h2');
      for (var i = 0; i < h.length && i < 20; i++) if (/^Application error: a (client|server)-side exception/.test(h[i].textContent)) {
        read(logged, 'The page showed its crash screen', '', true);
        return;
      }
    }, 500);
  }).observe(document, { childList: true, subtree: true });
})();
