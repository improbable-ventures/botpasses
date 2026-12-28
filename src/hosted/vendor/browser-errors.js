// Sends this page's errors to the fleet's collector, which opens one ticket per cause (GEN-977).
// Serve it from your own site as the first script in <head>, apart from the app's bundle: agent-fleet docs/browser-errors.md
//   <script src="/browser-errors.js" data-product="films.io" data-release="abc123"></script>
// data-text="off": the message and stack never leave the browser, only the error's type, script, line and the first part of the page's path.
// It never reads cookies, storage, form text or who is signed in, and never the address's query or hash.
(function () {
  var tag = document.currentScript, left = 5, sent = {}, logged = null, due = 0, outsideDiv = false;
  if (!tag || !navigator.sendBeacon) return;
  var to = tag.getAttribute('data-to') || 'https://errors.infiniteimprobability.com/e';
  var textSetting = tag.getAttribute('data-text'), noText = textSetting !== null && textSetting !== 'on'; // a misspelt "off" is off (GEN-1331)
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
    if (/^\ue000.*\ue001$/.test(part)) return false; // a route's folder, below
    if (/\.[cm]?js(:\d+)*$|\.[cm]?[jt]sx?(:\d+)+$/.test(part)) return false; // a script, or a source file with its line; a key can end in .ts
    return uuid.test(part) || (part.match(/[a-z\d]{12,}/gi) || []).some(function (run) { return /\d/.test(run); }) // kid-<uuid>, kid-<token>
      || (part.length >= 8 && /\d/.test(part) && /[A-Z]/.test(part))
      || (part.length > 20 && !/^[a-z\d]{1,20}([-_][a-z\d]{1,20})+(:\d+)*$/.test(part));
  }
  function mask(path) {
    return path.split('/').map(function (p) { return isKey(p) ? '*' + (/(:\d+){1,2}$/.exec(p) || [''])[0] : p; }).join('/');
  }
  // GEN-1236: Next.js names a script's folder after its route: /_next/static/chunks/app/movie/%5Bslug%5D/page-1.js. The name is from our
  // code, and without it the fleet can't fetch the file. Its brackets are marks while the text is masked, and %5B and %5D after.
  function markRoutes(text) {
    return text.replace(/[\ue000-\ue002]/g, '').replace(/\/_next\/static\/[^\s"'?#,]*/g, function (address) {
      return address.replace(/\/(?:(?:\[|%5B)((?:\.{3})?[\w-]{1,60})(?:\]|%5D)|(?:\[|%5B){2}(\.{3}[\w-]{1,60})(?:\]|%5D){2})(?=\/)/gi, function (all, one, two) {
        if (/\d/.test(all.replace(/%5[BD]/gi, '')) && /[a-z]/.test(one || two) && /[A-Z]/.test(one || two)) return all; // a key, not a name (GEN-1243)
        return one ? '/\ue000' + one + '\ue001' : '/\ue000\ue000' + two + '\ue001\ue001';
      });
    });
  }
  // GEN-1278: a key by how it starts, wherever it stands; the start stays, to say what kind it was. First the starts only a key has, our
  // products' and vendors', then those a class or a name can have too (sk-button). The same as in index.js.
  var aKey = /((?:^|[^A-Za-z\d]|%[\dA-Fa-f]{2}|\\[nrt])(?:(sk-ant-|sk-proj-|[prs]k_(?:live|test)_|gh[oprsu]_|github_pat_|xox[abeprs]-|A[KS]IA|AIza|(?:wm|wf|vk|mc|waveform)_(?:live|test)_|wf_org_|gd_(?:pat|oat|ort)_|rt_(?:key|sess|ort|oac|grant)_|riptide_(?:agentgw|sharedstate)_)|sk-|[a-z]{2,10}_(?:live|test)_|(?:ak|pk|mc|vws|vvt|key)_))([\w-]+(?:\.[\w-]{16,})*)/g, maskedKey = new RegExp(aKey.source.replace('([\\w-]+(?:\\.[\\w-]{16,})*)', '\\*'), 'g');
  // The rest of a key's value, whatever joins it: key+rest, key:rest. Not a line and column at the end, nor the address in a stack line (key@https://…).
  var keyRest = /^(?:(?:(?!@(?:[a-z-]{1,40}:){1,2}\/\/|(?::\d{1,7}){1,2}[.:!]*(?:$|[\s"'`<>(),;&\\\/?#[\]{}\ue000\ue001]|%(?:0[ad]|2[0236-9cf]|3[bcef]|5[bcd]|7[bd])))[.:!=+~$@])*(?!%(?:0[ad]|2[0236-9cf]|3[bcef]|5[bcd]|7[bd]))[^\s"'`<>(),;&\\\/?#[\]{}\ue000\ue001.:!=+~$@])*/i;
  var lastWord = /(?:token|secret|password|api[_-]?key|(?:auth(?:orization)?|verif(?:y|ication)|login|reset|invite)code|[_-](?:code|state|session|sess|sid))$/i;
  var nameNext = /^\\*(?:["']|%22)?[ \t]{0,20}(?:[:=]|%3[ad])(?![ \t]{0,9}\\*(?:["']|%22)?[\w-]{0,40}(?:token|secret|password|api[_-]?key|code|state|session|sess|sid|bearer)\\*(?:["']|%22)?[ \t]{0,9}(?:[:=]|%3[ad]))/i; // not when the value is itself such a name
  function noStarts(text) { // a loop, not a replace: after a match that isn't a key it is still searched
    var out = '', from = 0, m, digit, mixed, runs, sure, body, script;
    aKey.lastIndex = 0;
    while ((m = aKey.exec(text))) {
      sure = m[2]; body = m[3];
      script = /^(\.(?:min|bundle|chunk|module|esm|umd|legacy|prod))?\.[cm]?[jt]sx?\b/.exec(text.slice(aKey.lastIndex, aKey.lastIndex + 16));
      if (script && !(sure && script[1])) continue; // a script's name: key_AbCdEf12.min.js, but no script is called sk-ant-….min.js
      digit = /\d/.test(body); mixed = /[a-z]/.test(body) && /[A-Z]/.test(body);
      runs = body.match(/[A-Za-z\d]{8,}/g) || [];
      if (!(runs.some(function (run) { return run.length > (sure ? 15 : 19) || /\d/.test(run); })
        || (digit && (sure ? body.length > 5 : mixed && body.length > 11)) || (sure && mixed && body.length > 11))) continue;
      // wf_org_v2_token: x is a name, so its last word stays until the value is found by it; noRest takes it after (GEN-1383)
      out += text.slice(from, m.index) + m[1] + '*' + (nameNext.test(text.slice(aKey.lastIndex, aKey.lastIndex + 120)) ? (lastWord.exec(body) || [''])[0] : '');
      from = aKey.lastIndex;
    }
    return out + text.slice(from);
  }
  // Last of all: the rest can hold a name (key:password="…") that the other steps need to find that name's value (GEN-1355).
  function noRest(text) {
    var out = '', from = 0, m, tail;
    maskedKey.lastIndex = 0;
    while ((m = maskedKey.exec(text))) {
      tail = keyRest.exec(text.slice(maskedKey.lastIndex))[0];
      out += text.slice(from, maskedKey.lastIndex) + (/\.[cm]?[jt]sx?$|^\.[a-z]{2,4}$/.exec(tail) || [''])[0]; // .json stays, .deadbee is the key's
      from = maskedKey.lastIndex += tail.length;
    }
    return out + text.slice(from);
  }
  function noKeys(text) {
    return noStarts(text.replace(/(whsec_)((?:[\w+/=-]|%2[bf]|%3d){12,})/gi, function (all, start, body) { // base64, so it can hold + / =
        return /\d|[a-z][A-Z]/.test(body) ? start + '*' : all;
      })).replace(/((?:^|[^a-z\d]|%[\da-f]{2}|\\[nrt])(?:set-)?cookie\\{0,9}["']?[ \t]{0,9}:)([^\r\n]*)/gi, function (all, start, line) { // the whole line
      if (line.indexOf('=') < 0) return all; // not "invalid cookie: no name"
      return start + ' *' + (/(?:@|\s?\()https?:\/\/[^\s?#;=,"'()]{1,300}(?:\?[^\s"'()]{0,300})?:\d+\)?$/.exec(line) || [''])[0]; // and the stack's address after it
    });
  }
  // GEN-1411: password: {api_key: "…"}. The name in the brackets is taken as the password's value, so a mark after it says that the next
  // value is one too, and noInner masks that. It only ever masks more: the rules above and below are as they were.
  function inner(value, masked, after) {
    if (/\ue002$/.test(value)) return '\ue002';
    return /^[{}[]/.test(value) && (/[:=]$/.test(value) || /^\\*["']?[ \t]{0,9}[:=]/.test(after)) && (masked || innerName.test(value)) ? '\ue002' : '';
  }
  function noInner(text) { // (?=(x))\2 is x that never gives a space back: when it did, 280 characters of spaces and colons took 0.6 s (GEN-1433)
    return text.replace(/\ue002((?:\\{0,9}["']?[ \t]{0,9}[:=]{1,9})?(?=([ \t]{0,9}))\2(?:(?=([{}[ \t]{1,9}))\3[\w-]{0,40}[ \t]{0,9}[:=](?=([ \t]{0,9}))\4){0,3})("(?:[^"\\\n]|\\.)*|'(?:[^'\\\n]|\\.)*|\\+["'][^"'\\\n]*|[^\s"'`<>(),;&\\\ue002]+)/g, function (all, start, s1, s2, s3, value) {
      var bare = value.length > 200 ? '' : value.replace(/^\\*["']|[\\"'\]}]+$/g, ''); // a longer one is masked: its end is slow to find in a long run of }
      return start + (empty.test(bare) || aState.test(bare) || errorCode.test(bare) || /^(PGRST\d{3}|[A-Z]{1,30}(_[A-Z]{1,30})+|\d{1,5})$/.test(bare) ? value : (/^\\*["']/.exec(value) || [''])[0] + '*');
    }).replace(/\ue002/g, '');
  }
  function noSession(text) { // the value of a session cookie; "session=expired" stays
    return text.replace(/((?:^|[^\w-]|%[\da-f]{2}|\\[nrt])(?:__(?:host|secure)-[\w.-]{1,60}|(?:[\w.-]{0,40}[_.-])?(?:session|sess|sid))(?:=|%3d)(?![=>])\\{0,9}["']?)([^\s"'`<>(),;&\\]+)/gi, function (all, start, value, at, whole) {
      if (/^([A-Z]?[a-z]{1,15}|\d{1,3})[.:]?$/.test(value)) return all;
      var own = /^[a-z_-]{0,40}((?:token|secret|password|api[_-]?key)(?:=|%3d))$/i.exec(value); // my-secret= "...": its last word stays, so noSecret finds the value after it
      return start + '*' + (own ? own[1] : inner(value, true, whole.slice(at + all.length, at + all.length + 24)));
    });
  }
  function noJson(text) { // the browser quotes what it couldn't parse, and that can be anything a person typed
    var end = text.lastIndexOf(' is not valid JSON'), start = text.indexOf('"');
    if (end >= 0 && start >= 0 && start < end) text = text.slice(0, start) + '"*"' + text.slice(end);
    return text.replace(/(JSON Parse error: [^"\n]{0,80})"[^"]*"/g, '$1"*"'); // Safari
  }
  var errorCode = /^(E(CONN|NOT|TIMED|HOST|NET|ADDR|PROTO|EXIST|ACCES|PERM|PIPE|INVAL|CANCELED)[A-Z]*|(ERR|EAI)_[A-Z\d_]+)[.:]?$/; // ECONNRESET, ERR_HTTP2_PROTOCOL_ERROR
  // The value after a password, a secret, any token, code, state or a name like authCode, and after Bearer; plain, in JSON or encoded (GEN-1061,
  // GEN-1077, GEN-1112). Bearer goes first, and each pass leaves a value that is itself such a name for its own value to be masked.
  var quote = '\\\\*(?:["\']|%22)?', value = '([^\\s&"\'`<>(),;\\\\]+)', any = 'token|secret|password|api[ _-]?key|(?:auth(?:orization)?|verif(?:y|ication)|login|reset|invite)code';
  var name = '(' + any + '|(?:^|[^a-z\\d]|%[\\da-f]{2})(?:code|state))';
  var innerName = new RegExp('^[{}[]+(?:[\\w*-]*[:=]+[{}[]+){0,3}[\\w*-]*(?:' + any + '|code|state)[:=]?$', 'i'); // {api_key: where a value starts (GEN-1411)
  var nested = '(?:[a-z_-]*(?:' + any + ')|(?:[a-z_-]*[_-])?(?:code|state))\\\\*["\']?'; // the same names where a value starts
  var apart = nested + '(?:[ \\t]+[=:]|:[\\s"\'\\\\]|=\\s)'; // its own value stands apart from it: code: abc
  var named = '[a-z_-]*(?:token|secret|password|api[_-]?key|code|state)' + quote + '(?:=|%3d)(?![=>])' + quote; // Bearer access_token="..."
  var bearer = new RegExp('((?:\\b|%[\\da-f]{2})bearer(?:[\\s:=]|%20|%3[ad])+(?:token(?:[\\s:]|%20|%3a)+)?' + quote + ')'
    + '(?!(?:token[\\s:]+|' + named + ')?bearer(?:[\\s:=]|%)|' + apart + ')(' + named + ')?([^\\s"\'`<>(),;\\\\]+(?:,+[^\\s"\'`<>(),;\\\\]+)*)', 'gi');
  var equals = new RegExp('(' + name + quote + '(?:=|%3d)' + quote + ')(?![=>]|' + apart + ')' + value, 'gi');
  var masked = new RegExp('(\\*(?:=|%3d)' + quote + ')(?![=>]|' + apart + ')' + value, 'gi');
  var colon = new RegExp('(' + name + '(\\\\*(?:["\']|%22))?[ \\t]*(?:[=:]|%3[ad])[ \\t]*(\\\\*(?:["\']|%22)|\\\\*))(?![=>]|' + nested + '[ \\t]*[=:])' + value, 'gi');
  var aWord = /^[A-Z]?[a-z]{1,15}[.:]?$/, random = /[bcdfghjklmnpqrstvwxz]{5}|[a-z][A-Z][a-z]?[A-Z]/; // XKQPLMRT, aBcD, not inProgress
  // GEN-1216: a quoted value with spaces in it goes up to its closing quote; "Bearer *" is masked already
  var phrase = new RegExp('((?:(\\\\{0,9}["\'])[\\w-]{0,40}(?:token|secret|password|api[ _-]?key)\\2|\\b(?:[a-z_-]{0,40}[_-])?(?:token|secret|password|api[ _-]?key))[ \\t]{0,9}[:=][ \\t]{0,9})'
    + '("(?:[^"\\\\\\n]|\\\\.)*|\'(?:[^\'\\\\\\n]|\\\\.)*|\\\\+"[^"\\\\\\n]*|\\\\+\'[^\'\\\\\\n]*)', 'gi');
  var errorWord = /^(error|status|exit|close|returned|sqlstate|postgres|(closed|exited|failed) with)$/i;
  var empty = /^(undefined|null|true|false)[.:]?$/;
  var aState = /^(denied|granted|prompt|pending|loading|loaded|ready|idle|open|opening|closed|closing|active|inactive|error|failed|success|done|complete|interactive|paused|playing|running|stopped|suspended|connected|connecting|disconnected|hidden|visible)[.:]?$/;
  // The word before "code": none, or one that says it is an error's. Any other ("login code: 4829") can be a sign-in code
  var plainCode = /[^a-z\d\s_-][\s_-]*$|(?:^|[^a-z])(?:error|status|exit|close|returned|sqlstate|postgres|(?:closed|exited|failed)[\s_-]with)[\s_-]*$/i;
  function isErrorCode(name, value, at, whole) { // after "code": 1006, 23505, PGRST116, INVALID_INPUT
    return /(^|[^a-z\d]|%[\da-f]{2})code$/i.test(name) && /^(PGRST\d{3}|[A-Z]{2,}(_[A-Z]{2,})+|\d{4,5})[.:]?$/.test(value)
      && plainCode.test((at > 24 ? '' : '.') + whole.slice(Math.max(0, at - 24), at));
  }
  // What follows "Basic": a secret's name (its value has rules of its own), a name with no value or a version stay
  var basicName = new RegExp('^[a-z_-]*(?:' + any + '|code|state)' + quote + '[ \\t]{0,9}(?:[:=]|%3[ad])', 'i');
  function looksRandom(value) { return value.length > 3 && /\d|[a-z][A-Z]|[!@#$%^&*+=]./.test(value); } // not "incorrect" or "wrong!"
  // Unexpected token: ' or ", got password: 'hunter2x': the quote that seems to close the first value opens the next one's
  var endsNamed = /(?:token|secret|password|api[ _-]?key)[ \t]{0,9}[:=][ \t]{0,9}$/i;
  function unnest(all, start, key, value, at, whole) {
    var next = endsNamed.exec(value);
    return next && /^\\*["'][^\s"',;:)\]}\\]/.test(whole.slice(at + all.length, at + all.length + 12)) ? start + '* ' + next[0] : all;
  }
  function andInner(rule) { // the rule, and the mark after a value that is a name in brackets
    return function (all) {
      var said = rule.apply(null, arguments), n = arguments.length, at = arguments[n - 2] + all.length;
      return said + inner(arguments[n - 3], said !== all, arguments[n - 1].slice(at, at + 24));
    };
  }
  function noSecret(text) {
    return noInner(text.replace(/\b(basic(?:\s|%20){1,9})([^\s"'`<>(),;&\\]{6,})/gi, function (all, start, value, at, whole) {
      if (basicName.test(whole.slice(at + start.length, at + start.length + 80)) || /^realm=$|^v?\d+(\.\d+)+$/i.test(value)) return all;
      return /\d|[a-z][A-Z]|=$|\*/.test(value) ? start + '*' : all; // not "Basic plan"
    }).replace(bearer, andInner(function (all, start, name, key) {
      return !name && aWord.test(key) ? all : start + (name || '') + '*'; // "Bearer token missing"
    })).replace(phrase, unnest).replace(phrase, function (all, start, key, value) {
      return /\s/.test(value) && !/^\\*["']bearer\s+\*$/i.test(value) ? start + /^\\*["']/.exec(value)[0] + '*' : all;
    }).replace(equals, andInner(function (all, start, name, value, at, whole) {
      if (empty.test(value) || (/state$/i.test(name) && aState.test(value)) || isErrorCode(name, value, at, whole)) return all;
      return /^(\d{1,3}[.:]?|bearer)$/i.test(value) || (/(^|[^h])code$/i.test(name) && errorCode.test(value)) ? all : start + '*'; // an HTTP status stays
    })).replace(colon, andInner(function (all, start, name, quote, open, value, at, whole) {
      if (/^bearer$/i.test(value) || errorCode.test(value) || isErrorCode(name, value, at, whole)) return all;
      if (/^(token|secret|password|api[ _-]?key)$/i.test(name) && quote && /["']|%22/.test(open)) return start + '*'; // JSON
      if (/^(secret|password|api[ _-]?key)$/i.test(name) ? !aWord.test(value) : /code$/i.test(name) && random.test(value.replace(/^[A-Z]+$/, function (v) { return v.toLowerCase(); }))) return start + '*';
      // "token: missing" is a sentence: only what looks like a key goes, not a status, a line and column, a script or an address
      return value.length < 4 || !/\d/.test(value) || /^\d{1,3}[.:\]}]*$|^\d+:\d+$|:\/\/|\.[cm]?[jt]sx?(:\d+)*$/.test(value) ? all : start + '*';
    })).replace(/eyJ[\w-]{5,}(?:\.[\w-]*)*/g, '*') // a JWT, wherever it stands
      .replace(/\b((?:([a-z]+(?: with)?) )?(?:code|token) (?:(?:is|was):? )?)(\d{4,8})(?!\w|\.\d)/gi, function (all, start, before, digits) { // "login code 482913"
        return errorWord.test(before) || /^1[01]\d\d$/.test(digits) ? all : start + '*'; // 1006: a closed WebSocket
      }).replace(/\b((?:([a-z]+(?: with)?) )?(code|token|secret|password|api[ _-]?key) (?:is|was):? ["']?)([^\s"'`<>(),;\\]+)/gi, function (all, start, before, name, value) { // "password is SeCr3tXy", "Your code is AB12CD"
        return looksRandom(value) && !/^\d{1,3}\.\d+[a-z]{0,2}$/i.test(value) && (/[a-z]/i.test(value) || !/^(code|token)$/i.test(name)) && !/:\/\/|\.[cm]?[jt]sx?(:\d+)*$/.test(value) && !errorWord.test(before) ? start + '*' : all;
      }).replace(/\b([a-z\d]{4,10})( is (?:your|the) ((?:[a-z-]{1,20} ){0,3})(?:code|token|password|pin)\b)/gi, function (all, value, rest, before) { // "482913 is your login code"
        return /\d/.test(value) && /^[A-Z\d]+$/.test(value) && !errorWord.test(before.trim()) ? '*' + rest : all;
      }));
  }
  function tidy(text) { // no queries, no keys in addresses, and none of this page's own keys anywhere
    text = String(text || '');
    if (text.length > 20000) { // the masking below takes seconds on a huge text: cut first, at a space, so no key is cut in two
      var end = 20000;
      while (end && !/\s/.test(text.charAt(end))) end--;
      text = text.slice(0, end) + (end ? ' ' : '') + '[long text removed]'; // seen only when little is left before the cut
    }
    // React's hydration error says whether text or HTML differed only in its link's query, which is cut below (FIL-330)
    text = noKeys(markRoutes(noJson(text))).replace(/(react\.dev\/errors\/418)\?args\[\]=(text|HTML)(?![a-z])[^\s)]*/gi, '$1 ($2)')
      .replace(/(:\/\/[^\s?#)]*)(?:[?#][^\s)]*?((?::\d+){0,2})(?=[\s)]|$))?/g, '$1$2')
      .replace(/(:\/\/[^\s\/)]+)(\/[^\s)"']*)/g, function (all, host, path) { return host + mask(path); })
      .replace(/[^\s()"'`<>]+/g, function (word) { // no email addresses, and the same for an address with no host: /api/calendar/<key>/x.ics, event?id=1
        if (!/^[^?#]*:\/\//.test(word) && /\/|^[^?]*\?.*=/.test(word)) word = mask(word.replace(/[?#].*?((?::\d+){0,2})$/, '$1'));
        return /@|%40/.test(word) ? word.replace(/[^,:;/]+/g, noEmail) : word; // after the query is cut: an email in it would hide where it starts
      });
    location.pathname.split('/').forEach(function (p) {
      if (isKey(p) && text.indexOf(p) >= 0) text = text.split(p).join('*').replace(masked, '$1*'); // and what is given as its value
    });
    text = noSecret(noSession(text)); // after the query is cut: in one it would take the line and column too. After the page's keys: it could change one
    return noRest(text.replace(uuids, '*').replace(/[\w-]+(\.[cm]?js)?/gi, noHex)).replace(/\ue000/g, '%5B').replace(/\ue001/g, '%5D');
  }

  function afterMessage(message, stack) { // Chrome puts the message first in the stack
    var said = message.replace(/^[\w$]+: /, ''), at = stack.indexOf(said), end = at + said.length;
    return at >= 0 && /^([\w$]+: )?$/.test(stack.slice(0, at)) && /^(\n|$)/.test(stack.slice(end)) ? stack.slice(end) : stack;
  }
  // With text off, a file may come only from the stack's own lines. A message changed after the error was made isn't found
  // above, and any line of it could pass for a frame: then nothing is read (GEN-1333)
  function framesOnly(type, message, stack) {
    var trace = afterMessage(message, stack), first = stack.split('\n')[0], name = /^[\w$]+: /;
    if (trace === stack && first.replace(name, '') === message.replace(name, '')) trace = stack.slice(first.length); // new Error('Error'): found in the name above
    if (trace !== stack) return trace.split('\n').filter(function (line) { return /^ {4}at /.test(line); }).join('\n'); // Chrome's: a message cut short can leave lines of its own
    var noMessage = /^\s*at |^@?([^:@]|:(?!\s))*@([a-z-]+:|\[native code\]$|$)|^\s*https?:.*:\d+$|^\[native code\]$/.test(first) // Safari, Firefox (Vue's functions have names like onUpdate:modelValue and @click) and our own 'at <address>'
      || first === type || /^\w*(Error|Exception)$/.test(first); // the error was made with no message
    return noMessage ? stack : '';
  }
  // The names browsers give errors, webpack's and ours. With text off any other name is sent as Error: it can be a person's (GEN-1333)
  var knownType = new RegExp('^(ScriptLoad|ChunkLoad|Eval|Range|Reference|Syntax|Type|URI|Aggregate|Suppressed|Internal|Compile|Link|Runtime|IndexSize|HierarchyRequest'
    + '|WrongDocument|InvalidCharacter|NoModificationAllowed|NotFound|NotSupported|InUseAttribute|InvalidState|InvalidModification|Namespace|InvalidAccess|TypeMismatch'
    + '|Security|Network|Abort|URLMismatch|QuotaExceeded|Timeout|InvalidNodeType|DataClone|Encoding|NotReadable|Unknown|Constraint|Data|TransactionInactive|ReadOnly'
    + '|Version|Operation|NotAllowed|OptOut|Overconstrained|RTC|WebTransport)Error$');
  function addresses(text) { return text.match(/[a-z][a-z-]{0,30}:\/\/[^\s)]+/gi) || []; }

  // A script from a bare IP address: adware or the visitor's network put it there (GEN-1228). True only when each line of
  // the whole stack after the message is such a script or the browser's own code: any other line can be ours (GEN-1240)
  function onlyBareIp(message, stack) {
    var seen = false;
    return afterMessage(message, stack).split('\n').every(function (line) {
      if (!line.trim() || /(\(<anonymous>\)|\(index \d+\)|@\[native code\])$/.test(line)) return true;
      if (!/^\s*(at |https?:)|@https?:/.test(line)) return false;
      return seen = (line.match(/[a-z-]{1,30}:\/\/[^\s)]+/gi) || ['']).every(function (f) {
        return /^https?:\/\/(\d{1,3}(\.\d{1,3}){3}|\[[\da-f:.]+\])(:\d+)?\//i.test(f) && !isOurs(f);
      });
    }) && seen;
  }

  function send(type, message, stack, crash, where) {
    type = String(type); // an error's name can be an object, which the collector refuses
    message = String(message);
    stack = String(stack || '');
    var injected = !crash && onlyBareIp(message, stack), trace = afterMessage(message, stack), whole = trace === stack; // before the stack is cut
    var own = noText ? tidy(framesOnly(type, message, stack)).slice(0, 4000) : '';
    message = tidy(message).slice(0, 500);
    var full = tidy(stack), files = addresses(full); // what to drop is decided on all of it: a frame of ours can come after the cut (GEN-1433)
    stack = full.slice(0, 4000);
    if (!left || sent[message + stack]) return;
    if (/^(uncaught )?script error\.?$/i.test(message) && !files.length) return; // another site's script: no details
    if (/resizeobserver loop/i.test(message)) return; // a browser notice, not a fault
    trace = whole ? full : tidy(trace);
    var ran = addresses(trace); // a link in the message is not a script that ran (GEN-1299)
    var frames = noText ? addresses(own.split('\n').filter(function (line) { // our file comes from the stack's own lines, never the message (GEN-1331)
      return /^\s*at |^(@?([^:@]|:(?!\s))*@|\s*)https?:.*:\d+$/.test(line);
    }).join('\n')) : [];
    if (!ran.length) { trace = full; ran = files; }
    if (ran.length && ran.every(function (f) { return /^([a-z]+-)*extension:|^webkit-masked-url:/i.test(f); })) return;
    var allNamed = ran.length && !/^[ \t]*at (?!.*(:\/\/|\(<anonymous>\)$|\(index \d+\)$))|^(?!.*(:\/\/|@\[native code\]$)).*@/m.test(trace); // a line with no address can be ours, Safari's "eval code@" too (GEN-1216, GEN-1433)
    if (allNamed && ran.every(function (f) { return /^https:\/\/static\.cloudflareinsights\.com\//i.test(f); })) return; // Cloudflare's own beacon: not ours to fix (GEN-1202)
    // Facebook's and Instagram's in-app browser puts its own scripts in the page; Sentry only wraps their calls (GEN-1426)
    if (!crash && allNamed && /^iabjs:/i.test(ran[0]) && ran.every(function (f) { return /^iabjs:|^https:\/\/browser\.sentry-cdn\.com\//i.test(f); })) return;
    if (injected) return;
    if (!crash && /^(Unhandled rejection: )?Error: Invalid call to runtime\.sendMessage\(\)/.test(message) && !files.some(isOurs)) return; // an extension's call, often with no stack (GEN-1225)
    if (outsideDiv && !crash && /^Error: Minified React error #418\b/.test(message)) return; // React took an extension's div for its own, then redrew the page right (GEN-1045)
    sent[message + stack] = true;
    left--;
    var body = { product: tag.getAttribute('data-product'), release: tag.getAttribute('data-release'), test: message.indexOf('[TEST]') >= 0, crash: !!crash };
    if (noText) {
      var at = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(frames.filter(isOurs)[0] || '');
      body.text = 'off';
      body.type = knownType.test(type) ? type : 'Error';
      body.file = at[1] ? new URL(at[1]).pathname : '';
      if (!/\.[cm]?js$/.test(body.file)) body.file = ''; // the page's own address can hold an id
      body.line = Number(at[2]) || 0;
      body.col = Number(at[3]) || 0;
      body.path = location.pathname.split('/').map(function (p, i) { return p && (i > 1 || /\d|[^\w.-]/.test(p) || p.length > 20) ? '*' : p; }).join('/'); // a later part can be a name: /people/janesmith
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
      if (e && typeof e === 'object' && e.message) {
        var message = (e.name || 'Error') + ': ' + e.message, stack = e.stack || at;
        // a script that can't be parsed never ran, so its stack is only the message: the browser's own file and line go after it (GEN-1428)
        if (at && e.stack && e.name === 'SyntaxError' && !addresses(afterMessage(message, String(stack))).length) stack += '\n    ' + at;
        send(e.name || 'Error', message, stack, crash, where);
      }
      else send('Error', text || 'Unhandled rejection: ' + String(e), at, crash, where);
    } catch (_) { /* never add an error of our own */ }
  }

  addEventListener('error', function (e) {
    var el = e.target;
    if (el && el.tagName === 'SCRIPT') { // one of our own scripts didn't load
      if (el.hasAttribute('data-webpack')) return; // webpack throws its own ChunkLoadError: sent below unless the app handles it (GEN-1033)
      if (el.src && isOurs(el.src)) read({ name: 'ScriptLoadError', message: 'a script did not load', stack: 'at ' + el.src });
    } else if (e.message) read(e.error, e.message, e.filename && typeof e.filename === 'string' ? 'at ' + e.filename.replace(/^(data:)[^]*|[?#].*/, '$1') + ':' + e.lineno + ':' + e.colno : '');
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
