/* ==========================================================================
   Lyric Engine — Apple Music YRC Word-by-Word Glow, Float & Quartic Scroll
   ========================================================================== */

MD3E.LyricEngine = (function () {
  var ACTIVE_LINE_ANCHOR_RATIO = 0.36;
  var started = false;
  var startedAtPerf = 0;
  var clockBaseMs = 0;
  var clockBasePerf = 0;
  var lastNativeProgressPerf = 0;
  var lastBridgeProgressPerf = 0;
  var lastNativeStatePerf = 0;
  var lastReduxStatePerf = 0;
  var lastRawProgressMs = -1;
  var preSeekProgressMs = -1;
  var pendingSeekTargetMs = -1;
  var pendingSeekUntilPerf = 0;
  var seekConfirmPending = false;
  var seekConfirmUntilPerf = 0;
  var hasNativeProgress = false;
  var nativePlaying = null;
  var reduxPlaying = null;
  var activePlayId = '';
  var lastPlayIdChangePerf = 0;
  var trackSwitchPending = false;
  var lastTrackId = '';
  var lastTrackChangePerf = 0;
  var stalePlayId = '';
  var lastSelfHealPerf = 0;
  var operatorRecenterTimers = [];
  var nativeListenersBound = false;
  var nativeBridgeMode = '';
  var wpRequireCache = null;
  var wpProbeInstalled = false;
  var bridgeRetryTimer = null;
  var cmderFallbackBound = false;
  var cmderBoundEvents = { PlayProgress: false, Seek: false, PlayState: false };
  var bridgeFallbackTimer = null;
  var seekListenerBound = false;
  var progressGetter = null;
  var progressObsSub = null;
  var activeLineActivatedPerf = 0;
  var lastFocusHydratedActive = false;

  var observedLyricUl = null;
  var lyricObserver = null;
  var ulStyleObserver = null;
  var ulResizeObserver = null;
  var isApplyingClockClass = false;
  var observedTrackArea = null;
  var trackAreaObserver = null;
  var tabDelegationBound = false;
  var activeLineEl = null;
  var activeWords = null;
  var activeLineAllSung = false;
  var activeFirstUnsungIdx = 0;
  var lastWordUpdateTimeMs = -Infinity;
  var lastWordTickResult = null;
  var lastWordTickPerf = 0;
  var lastWordLoopTickPerf = 0;
  var forceWordTick = true;
  var lastScrollBtnCheckPerf = 0;
  var wordRafId = null;
  var wordTimerId = null;
  var scanTimer = null;
  var vinylOpenedAt = 0;
  var openingSnapRaf = null;
  var openingSnapRaf2 = null;
  var vinylMountWatchRaf = null;
  var vinylMountWatchStart = 0;
  var onLyricDataRafId = null;
  var onLyricDataSettleTimer = null;
  var settleTimer1 = null;
  var positionSafetyTimer = null;
  var noTransitionTimer = null;
  var visibilityResumeRaf = null;
  var visibilityResumeTimer = null;
  var rootLyricMountObserver = null;
  var rootLyricMountTarget = null;
  var nativeScrollTopDesc = (typeof Element !== 'undefined' && Element.prototype && typeof Object.getOwnPropertyDescriptor === 'function')
    ? Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
    : null;
  var hydrateBatchTimer = null;
  var activeYrcSig = '';
  var activeYrcOffsetMs = 0;
  var activeYrcLrcOffsetMs = 0;
  var baseLyricKey = '';
  var baseLyricOffsetMs = 0;
  var baseFirstDataTimeMs = NaN;
  var activeUserOffsetMs = 0;
  var ttmlUserOffsetMs = 0;
  var lastAppliedRawOffsetMs = 0;
  var freeStartTimeMs = 0;
  var userScrollActive = false;
  var userScrollStartedAt = 0;
  var backBtnEl = null;
  var lastYrcSignature = '';
  var parsedYrcCache = [];
  var LINE_LEAD_MS = 180;
  var WORD_LEAD_MS = 110;
  var TTML_LINE_LEAD_MS = 40;
  var TTML_WORD_LEAD_MS = 20;
  var AMLL_TTML_BASE = 'https://amll-ttml-db.gbclstudio.cn/ncm-lyrics/';
  var ttmlCache = typeof Map !== 'undefined' ? new Map() : null;
  var romaCache = typeof Map !== 'undefined' ? new Map() : null;
  var MAX_LYRIC_NET_CACHE = 24;
  var activeTtmlData = null;
  var activeTtmlSongId = '';
  var activeTtmlSignature = '';
  var ttmlMountEl = null;
  var ttmlNativeHostEl = null;
  var activeRomaLines = null;
  var activeRomaSongId = '';
  var activeOverlapLineEls = [];
  var pendingTtmlFetchId = '';
  var pendingRomaFetchId = '';

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function peekConfig() {
    if (!MD3E.Config) return null;
    return MD3E.Config.peek ? MD3E.Config.peek() : MD3E.Config.get();
  }

  function setUlScrollTop(ul, value) {
    if (!ul) return;
    if (ul.__md3eNativeScrollTopSet) {
      ul.__md3eNativeScrollTopSet.call(ul, value);
    } else {
      ul.scrollTop = value;
    }
  }

  function markUlPositioned(ul) {
    if (positionSafetyTimer !== null) {
      clearTimeout(positionSafetyTimer);
      positionSafetyTimer = null;
    }
    if (ul && ul.classList && !ul.classList.contains('md3e-lyric-positioned')) {
      ul.classList.add('md3e-lyric-positioned');
    }
    if (ul && typeof ul.setAttribute === 'function' &&
        (typeof ul.getAttribute !== 'function' || ul.getAttribute('data-md3e-positioned') !== '1')) {
      ul.setAttribute('data-md3e-positioned', '1');
    }
  }

  /**
   * Parse NetEase YRC verbatim lyric format:
   *   [lineStartMs,lineDurMs](wordStartMs,wordDurMs,0)text...
   * Preserves literal parentheses inside lyric text and skips JSON metadata lines.
   */
  function parseYrc(rawYrc) {
    if (!rawYrc || typeof rawYrc !== 'string') return [];
    var rawLines = rawYrc.split(/\r\n|\r|\n/);
    var result = [];
    var headerRe = /^\s*\[(\d+),(\d+)\]\s*/;
    var tokenRe = /\((\d+),(\d+),\d+\)((?:(?!\(\d+,\d+,\d+\)).)*)/g;

    for (var i = 0; i < rawLines.length; i++) {
      var line = rawLines[i].trim();
      if (!line || line.charAt(0) === '{') continue;
      var headerMatch = headerRe.exec(line);
      if (!headerMatch) continue;

      var lineStart = parseInt(headerMatch[1], 10);
      var lineDur = parseInt(headerMatch[2], 10);
      if (!Number.isFinite(lineStart) || !Number.isFinite(lineDur)) continue;

      var body = line.slice(headerMatch[0].length);
      var words = [];
      var textParts = [];
      tokenRe.lastIndex = 0;
      var m;
      while ((m = tokenRe.exec(body)) !== null) {
        var wStart = parseInt(m[1], 10);
        var wDur = parseInt(m[2], 10);
        var wText = m[3] || '';
        if (!Number.isFinite(wStart) || !Number.isFinite(wDur) || !wText) continue;
        var safeDur = Math.max(1, wDur);
        words.push({
          startMs: wStart,
          durMs: safeDur,
          endMs: wStart + safeDur,
          text: wText
        });
        textParts.push(wText);
      }

      if (words.length > 0) {
        result.push({
          startMs: lineStart,
          durMs: Math.max(1, lineDur),
          endMs: lineStart + Math.max(1, lineDur),
          text: textParts.join(''),
          words: words
        });
      }
    }

    result.sort(function (a, b) {
      return a.startMs - b.startMs;
    });
    return result;
  }

  function decodeXmlEntities(str) {
    return String(str || '')
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
        return String.fromCharCode(parseInt(hex, 16));
      })
      .replace(/&#(\d+);/g, function (_, dec) {
        return String.fromCharCode(parseInt(dec, 10));
      })
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function parseXmlAttributes(attrText) {
    var attrs = Object.create(null);
    if (!attrText) return attrs;
    var attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    var m;
    while ((m = attrRe.exec(attrText)) !== null) {
      var val = m[2] !== undefined ? m[2] : (m[3] || '');
      attrs[m[1]] = decodeXmlEntities(val);
    }
    return attrs;
  }

  function parseXmlSimpleTree(xmlStr) {
    var root = { tag: '#root', attrs: {}, children: [] };
    var stack = [root];
    var clean = String(xmlStr || '')
      .replace(/^\uFEFF/, '')
      .replace(/<\?[\s\S]*?\?>/g, '')
      .replace(/<!--[\s\S]*?-->/g, '');
    var tagRe = /<(\/?)([A-Za-z0-9:_-]+)([^>]*?)(\/?)>/g;
    var lastIdx = 0;
    var m;
    while ((m = tagRe.exec(clean)) !== null) {
      if (m.index > lastIdx) {
        var textChunk = decodeXmlEntities(clean.slice(lastIdx, m.index));
        if (textChunk) {
          stack[stack.length - 1].children.push({ type: 'text', text: textChunk });
        }
      }
      lastIdx = tagRe.lastIndex;
      var isClose = Boolean(m[1]);
      var tagName = m[2];
      var attrRaw = m[3] || '';
      var isSelfClose = Boolean(m[4]);
      if (isClose) {
        for (var s = stack.length - 1; s >= 1; s--) {
          if (stack[s].tag === tagName) {
            stack.length = s;
            break;
          }
        }
      } else {
        var node = {
          type: 'el',
          tag: tagName,
          localName: tagName.indexOf(':') !== -1 ? tagName.slice(tagName.indexOf(':') + 1) : tagName,
          attrs: parseXmlAttributes(attrRaw),
          children: []
        };
        stack[stack.length - 1].children.push(node);
        if (!isSelfClose) {
          stack.push(node);
        }
      }
    }
    return root;
  }

  function getXmlNodeAttr(node, name) {
    if (!node) return '';
    var shortName = name.indexOf(':') !== -1 ? name.slice(name.indexOf(':') + 1) : name;
    if (node.type === 'el') {
      if (node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, name)) return node.attrs[name];
      if (node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, shortName)) return node.attrs[shortName];
      if (node.attrs) {
        var attrKeys = Object.keys(node.attrs);
        for (var ak = 0; ak < attrKeys.length; ak++) {
          var key = attrKeys[ak];
          var ci = key.indexOf(':');
          if ((ci !== -1 ? key.slice(ci + 1) : key) === shortName) {
            return node.attrs[key];
          }
        }
      }
      return '';
    }
    if (typeof node.getAttribute === 'function') {
      var direct = node.getAttribute(name);
      if (direct !== null && direct !== undefined && direct !== '') return direct;
      if (shortName !== name) {
        var byLocal = node.getAttribute(shortName);
        if (byLocal !== null && byLocal !== undefined && byLocal !== '') return byLocal;
      }
      if (node.attributes && typeof node.attributes.length === 'number') {
        for (var ai = 0; ai < node.attributes.length; ai++) {
          var attr = node.attributes[ai];
          if (!attr) continue;
          var aName = attr.name || attr.nodeName || '';
          var aLocal = attr.localName || (aName.indexOf(':') !== -1 ? aName.slice(aName.indexOf(':') + 1) : aName);
          if (aLocal === shortName && attr.value !== null && attr.value !== undefined && attr.value !== '') {
            return attr.value;
          }
        }
      }
    }
    return '';
  }

  function getXmlTagLocal(node) {
    if (!node) return '';
    if (node.localName) return String(node.localName).toLowerCase();
    var raw = node.tag || node.tagName || '';
    var ci = raw.indexOf(':');
    return (ci !== -1 ? raw.slice(ci + 1) : raw).toLowerCase();
  }

  function getXmlChildren(node) {
    if (!node) return [];
    if (Array.isArray(node.children)) return node.children;
    if (node.childNodes && typeof node.childNodes.length === 'number') {
      var out = [];
      for (var i = 0; i < node.childNodes.length; i++) {
        out.push(node.childNodes[i]);
      }
      return out;
    }
    return [];
  }

  function collectXmlText(node) {
    if (!node) return '';
    if (node.type === 'text' || node.nodeType === 3 || node.nodeType === 4) {
      return node.type === 'text' ? (node.text || '') : (node.nodeValue || '');
    }
    var children = getXmlChildren(node);
    var buf = [];
    for (var i = 0; i < children.length; i++) {
      buf.push(collectXmlText(children[i]));
    }
    return buf.join('');
  }

  function collectDirectVocalText(node) {
    if (!node) return '';
    if (node.type === 'text' || node.nodeType === 3 || node.nodeType === 4) {
      return node.type === 'text' ? (node.text || '') : (node.nodeValue || '');
    }
    if ((node.type === 'el' || node.nodeType === 1) && getXmlTagLocal(node) === 'span') {
      var role = getXmlNodeAttr(node, 'ttm:role');
      if (role === 'x-translation' || role === 'x-roman' || role === 'x-bg') {
        return '';
      }
    }
    var children = getXmlChildren(node);
    var buf = [];
    for (var i = 0; i < children.length; i++) {
      buf.push(collectDirectVocalText(children[i]));
    }
    return buf.join('');
  }

  function collectXmlElementsByLocal(node, localName, out) {
    var list = out || [];
    var children = getXmlChildren(node);
    for (var i = 0; i < children.length; i++) {
      var ch = children[i];
      if (!ch || (ch.type !== 'el' && ch.nodeType !== 1)) continue;
      if (getXmlTagLocal(ch) === localName) {
        list.push(ch);
      } else {
        collectXmlElementsByLocal(ch, localName, list);
      }
    }
    return list;
  }

  function parseTtmlTimeMs(raw) {
    if (raw === null || raw === undefined) return NaN;
    var s = String(raw).trim().replace(',', '.');
    if (!s) return NaN;
    if (/ms$/i.test(s)) {
      var msVal = parseFloat(s.slice(0, -2));
      return Number.isFinite(msVal) ? Math.round(msVal) : NaN;
    }
    if (/s$/i.test(s)) {
      var secVal = parseFloat(s.slice(0, -1));
      return Number.isFinite(secVal) ? Math.round(secVal * 1000) : NaN;
    }
    var parts = s.split(':');
    if (parts.length === 1) {
      var plain = parseFloat(parts[0]);
      return Number.isFinite(plain) ? Math.round(plain * 1000) : NaN;
    }
    if (parts.length === 2) {
      var m = parseFloat(parts[0]);
      var sec = parseFloat(parts[1]);
      if (Number.isFinite(m) && Number.isFinite(sec)) {
        return Math.round((m * 60 + sec) * 1000);
      }
    }
    if (parts.length === 3) {
      if (parts[2].indexOf('.') === -1 && parts[2].length === 3) {
        var mm = parseFloat(parts[0]);
        var ss = parseFloat(parts[1]);
        var ms = parseFloat(parts[2]);
        if (Number.isFinite(mm) && Number.isFinite(ss) && Number.isFinite(ms)) {
          return Math.round((mm * 60 + ss) * 1000 + ms);
        }
      }
      var h = parseFloat(parts[0]);
      var m2 = parseFloat(parts[1]);
      var sec2 = parseFloat(parts[2]);
      if (Number.isFinite(h) && Number.isFinite(m2) && Number.isFinite(sec2)) {
        return Math.round((h * 3600 + m2 * 60 + sec2) * 1000);
      }
    }
    return NaN;
  }

  function pickPreferredTtmlTranslation(list) {
    if (!list || !list.length) return '';
    var pref = ['zh-cn', 'zh-hans', 'zh-tw', 'zh-hant', 'zh'];
    for (var p = 0; p < pref.length; p++) {
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].lang || '').toLowerCase().indexOf(pref[p]) === 0 && list[i].text) {
          return list[i].text;
        }
      }
    }
    for (var j = 0; j < list.length; j++) {
      if (list[j].text) return list[j].text;
    }
    return '';
  }

  function extractTtmlInlineContent(containerNode, fallbackStartMs, fallbackEndMs) {
    var words = [];
    var translations = [];
    var romans = [];
    var bgVocals = [];
    var pendingPrefix = '';

    function appendPlainToLastWordOrPrefix(txt) {
      if (!txt) return;
      if (words.length > 0) {
        words[words.length - 1].text += txt;
      } else {
        pendingPrefix += txt;
      }
    }

    function walkChildSpans(parent) {
      var children = getXmlChildren(parent);
      for (var i = 0; i < children.length; i++) {
        var ch = children[i];
        if (!ch) continue;
        if (ch.type === 'text' || ch.nodeType === 3 || ch.nodeType === 4) {
          var tVal = ch.type === 'text' ? (ch.text || '') : (ch.nodeValue || '');
          var cleanT = tVal.replace(/[\r\n\t]+/g, '');
          if (cleanT) {
            appendPlainToLastWordOrPrefix(cleanT);
          }
          continue;
        }
        if ((ch.type !== 'el' && ch.nodeType !== 1) || getXmlTagLocal(ch) !== 'span') continue;

        var role = getXmlNodeAttr(ch, 'ttm:role');
        if (role === 'x-translation') {
          var trTxt = collectXmlText(ch).replace(/\s+/g, ' ').trim();
          if (trTxt) {
            translations.push({
              lang: getXmlNodeAttr(ch, 'xml:lang') || getXmlNodeAttr(ch, 'lang') || '',
              text: trTxt
            });
          }
          continue;
        }
        if (role === 'x-roman') {
          var rmTxt = collectXmlText(ch).replace(/\s+/g, ' ').trim();
          if (rmTxt) romans.push(rmTxt);
          continue;
        }
        if (role === 'x-bg') {
          var bgStart = parseTtmlTimeMs(getXmlNodeAttr(ch, 'begin'));
          var bgEnd = parseTtmlTimeMs(getXmlNodeAttr(ch, 'end'));
          var nested = extractTtmlInlineContent(
            ch,
            Number.isFinite(bgStart) ? bgStart : fallbackStartMs,
            Number.isFinite(bgEnd) ? bgEnd : fallbackEndMs
          );
          var bgWords = nested.words;
          var bgText = bgWords.map(function (w) { return w.text; }).join('').trim();
          if (!bgText) {
            bgText = collectXmlText(ch).replace(/\s+/g, ' ').trim();
          }
          if (bgText) {
            if (!bgWords.length && Number.isFinite(bgStart)) {
              var bgSafeEnd = Number.isFinite(bgEnd) && bgEnd > bgStart ? bgEnd : bgStart + 1200;
              bgWords = [{
                startMs: bgStart,
                durMs: Math.max(1, bgSafeEnd - bgStart),
                endMs: bgSafeEnd,
                text: bgText
              }];
            }
            var maxBgWordEnd = -Infinity;
            for (var bwIdx = 0; bwIdx < bgWords.length; bwIdx++) {
              if (Number.isFinite(bgWords[bwIdx].endMs) && bgWords[bwIdx].endMs > maxBgWordEnd) {
                maxBgWordEnd = bgWords[bwIdx].endMs;
              }
            }
            var finalBgStart = Number.isFinite(bgStart)
              ? bgStart
              : (bgWords.length ? bgWords[0].startMs : fallbackStartMs);
            var finalBgEnd = Number.isFinite(bgEnd)
              ? bgEnd
              : (bgWords.length ? bgWords[bgWords.length - 1].endMs : fallbackEndMs);
            if (maxBgWordEnd > finalBgEnd) finalBgEnd = maxBgWordEnd;
            bgVocals.push({
              startMs: finalBgStart,
              endMs: Math.max(finalBgStart + 1, finalBgEnd),
              text: bgText,
              words: bgWords,
              translation: pickPreferredTtmlTranslation(nested.translations),
              roman: nested.romans.join(' ').trim()
            });
          }
          continue;
        }

        function hasChildSpan(el) {
          var sub = getXmlChildren(el);
          for (var si = 0; si < sub.length; si++) {
            var sCh = sub[si];
            if (!sCh || (sCh.type !== 'el' && sCh.nodeType !== 1)) continue;
            if (getXmlTagLocal(sCh) === 'span' || hasChildSpan(sCh)) return true;
          }
          return false;
        }

        var wStart = parseTtmlTimeMs(getXmlNodeAttr(ch, 'begin'));
        var wEnd = parseTtmlTimeMs(getXmlNodeAttr(ch, 'end'));
        if (Number.isFinite(wStart) && !hasChildSpan(ch)) {
          var wText = collectXmlText(ch);
          if (wText) {
            if (pendingPrefix) {
              wText = pendingPrefix + wText;
              pendingPrefix = '';
            }
            var safeWEnd = (Number.isFinite(wEnd) && wEnd > wStart) ? wEnd : (wStart + 250);
            words.push({
              startMs: wStart,
              durMs: Math.max(1, safeWEnd - wStart),
              endMs: safeWEnd,
              text: wText
            });
          }
        } else {
          walkChildSpans(ch);
        }
      }
    }

    walkChildSpans(containerNode);
    if (pendingPrefix && words.length > 0) {
      words[words.length - 1].text += pendingPrefix;
    }
    return {
      words: words,
      translations: translations,
      romans: romans,
      bgVocals: bgVocals
    };
  }

  function parseTtml(xmlStr) {
    if (!xmlStr || typeof xmlStr !== 'string') return null;
    var rootNode = null;
    if (typeof DOMParser === 'function') {
      try {
        var doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
        if (doc && doc.documentElement && doc.documentElement.nodeName !== 'parsererror') {
          rootNode = doc.documentElement;
        }
      } catch (e) {}
    }
    if (!rootNode) {
      rootNode = parseXmlSimpleTree(xmlStr);
    }

    var agents = Object.create(null);
    var agentOrder = [];
    var agentEls = collectXmlElementsByLocal(rootNode, 'agent');
    for (var ai = 0; ai < agentEls.length; ai++) {
      var id = getXmlNodeAttr(agentEls[ai], 'xml:id') || getXmlNodeAttr(agentEls[ai], 'id');
      if (id) {
        agents[id] = { id: id, type: getXmlNodeAttr(agentEls[ai], 'type') || 'person' };
        if (agentOrder.indexOf(id) === -1) agentOrder.push(id);
      }
    }

    var pEls = collectXmlElementsByLocal(rootNode, 'p');
    var rawLines = [];
    var seenLineAgents = [];
    var hasBgVocals = false;
    var hasRoman = false;

    for (var pi = 0; pi < pEls.length; pi++) {
      var pEl = pEls[pi];
      var startMs = parseTtmlTimeMs(getXmlNodeAttr(pEl, 'begin'));
      var endMs = parseTtmlTimeMs(getXmlNodeAttr(pEl, 'end'));
      var agent = getXmlNodeAttr(pEl, 'ttm:agent') || getXmlNodeAttr(pEl, 'agent') || '';
      var pRole = getXmlNodeAttr(pEl, 'ttm:role');
      if (agent && agent !== 'v1000' && seenLineAgents.indexOf(agent) === -1) {
        seenLineAgents.push(agent);
      }
      var content = extractTtmlInlineContent(pEl, startMs, endMs);
      var words = content.words;
      if (!Number.isFinite(startMs)) {
        if (words.length > 0) startMs = words[0].startMs;
        else if (content.bgVocals.length > 0) startMs = content.bgVocals[0].startMs;
        else continue;
      }
      if (!Number.isFinite(endMs) || endMs <= startMs) {
        if (words.length > 0) endMs = words[words.length - 1].endMs;
        else if (content.bgVocals.length > 0) endMs = content.bgVocals[content.bgVocals.length - 1].endMs;
        else endMs = startMs + 2000;
      }
      var mainText = words.length > 0
        ? words.map(function (w) { return w.text; }).join('').trim()
        : collectDirectVocalText(pEl).replace(/\s+/g, ' ').trim();
      var translation = pickPreferredTtmlTranslation(content.translations);
      var roman = content.romans.join(' ').trim();
      var bgVocals = content.bgVocals.slice();

      if (pRole === 'x-bg') {
        var standaloneBgText = mainText || collectDirectVocalText(pEl).replace(/\s+/g, ' ').trim();
        var standaloneBgWords = words;
        if (!standaloneBgWords.length && standaloneBgText) {
          standaloneBgWords = [{
            startMs: startMs,
            durMs: Math.max(1, endMs - startMs),
            endMs: endMs,
            text: standaloneBgText
          }];
        }
        if (standaloneBgText || standaloneBgWords.length) {
          bgVocals.unshift({
            startMs: startMs,
            endMs: Math.max(startMs + 1, endMs),
            text: standaloneBgText,
            words: standaloneBgWords,
            translation: translation,
            roman: roman
          });
        }
        mainText = '';
        words = [];
        translation = '';
        roman = '';
      }

      var maxBgEndMs = 0;
      for (var bi = 0; bi < bgVocals.length; bi++) {
        if (Number.isFinite(bgVocals[bi].endMs) && bgVocals[bi].endMs > maxBgEndMs) {
          maxBgEndMs = bgVocals[bi].endMs;
        }
      }
      if (maxBgEndMs > endMs) {
        endMs = maxBgEndMs;
      }

      if (!mainText && !bgVocals.length) continue;
      if (bgVocals.length > 0) hasBgVocals = true;
      if (roman || bgVocals.some(function (b) { return Boolean(b.roman); })) hasRoman = true;

      rawLines.push({
        startMs: startMs,
        durMs: Math.max(1, endMs - startMs),
        endMs: endMs,
        agent: agent,
        isDuet: false,
        text: mainText,
        words: words,
        translation: translation,
        roman: roman,
        bgVocals: bgVocals
      });
    }

    if (!rawLines.length) return null;

    var primaryAgent = '';
    for (var ao = 0; ao < agentOrder.length; ao++) {
      var candId = agentOrder[ao];
      if (candId === 'v1' || (agents[candId] && agents[candId].type === 'person')) {
        primaryAgent = candId;
        break;
      }
    }
    if (!primaryAgent) primaryAgent = agentOrder[0] || seenLineAgents[0] || 'v1';

    var hasDuet = false;
    var multiAgents = seenLineAgents.length >= 2 || agentOrder.length >= 2;
    for (var li = 0; li < rawLines.length; li++) {
      var ln = rawLines[li];
      var isSecondary = Boolean(
        ln.agent &&
        ln.agent !== primaryAgent &&
        ln.agent !== 'v1000' &&
        (multiAgents || /^v[2-9]$/i.test(ln.agent) || (agents[ln.agent] && agents[ln.agent].type === 'other'))
      );
      ln.isDuet = isSecondary;
      if (isSecondary) hasDuet = true;
    }

    rawLines.sort(function (a, b) {
      return a.startMs - b.startMs;
    });

    var hasOverlap = false;
    var maxPrevEnd = -Infinity;
    for (var oi = 0; oi < rawLines.length; oi++) {
      if (oi > 0 && rawLines[oi].startMs < maxPrevEnd - 20) {
        hasOverlap = true;
        break;
      }
      if (rawLines[oi].endMs > maxPrevEnd) {
        maxPrevEnd = rawLines[oi].endMs;
      }
    }

    return {
      lines: rawLines,
      agents: agents,
      primaryAgent: primaryAgent,
      hasDuet: hasDuet,
      hasOverlap: hasOverlap,
      hasBgVocals: hasBgVocals,
      hasRoman: hasRoman
    };
  }

  function parseRomaLrc(rawRoma, rawYroma) {
    var result = [];
    if (rawYroma && typeof rawYroma === 'string') {
      var yLines = rawYroma.split(/\r\n|\r|\n/);
      var headerRe = /^\s*\[(\d+),(\d+)\]\s*/;
      var stripTokRe = /\(\d+,\d+,\d+\)/g;
      for (var i = 0; i < yLines.length; i++) {
        var line = yLines[i].trim();
        if (!line || line.charAt(0) === '{') continue;
        var hm = headerRe.exec(line);
        if (!hm) continue;
        var st = parseInt(hm[1], 10);
        var txt = line.slice(hm[0].length).replace(stripTokRe, '').trim();
        if (Number.isFinite(st) && txt) {
          result.push({ startMs: st, text: txt });
        }
      }
    }
    if (!result.length && rawRoma && typeof rawRoma === 'string') {
      var lLines = rawRoma.split(/\r\n|\r|\n/);
      var tagRe = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
      for (var j = 0; j < lLines.length; j++) {
        var row = lLines[j].trim();
        if (!row || row.charAt(0) === '{') continue;
        tagRe.lastIndex = 0;
        var times = [];
        var lastTagEnd = 0;
        var tm;
        while ((tm = tagRe.exec(row)) !== null) {
          var min = parseInt(tm[1], 10);
          var sec = parseInt(tm[2], 10);
          var fracStr = tm[3] || '0';
          var fracMs = fracStr.length === 1 ? parseInt(fracStr, 10) * 100 : (fracStr.length === 2 ? parseInt(fracStr, 10) * 10 : parseInt(fracStr.slice(0, 3), 10));
          if (Number.isFinite(min) && Number.isFinite(sec)) {
            times.push((min * 60 + sec) * 1000 + (Number.isFinite(fracMs) ? fracMs : 0));
          }
          lastTagEnd = tagRe.lastIndex;
        }
        var content = row.slice(lastTagEnd).trim();
        if (times.length && content) {
          for (var t = 0; t < times.length; t++) {
            result.push({ startMs: times[t], text: content });
          }
        }
      }
    }
    result.sort(function (a, b) {
      return a.startMs - b.startMs;
    });
    return result;
  }

  function isVinylGlassEnabled() {
    var cfg = peekConfig();
    return !cfg || cfg.vinylGlass !== false;
  }

  function isVinylPlayerOpen() {
    if (!isVinylGlassEnabled()) return false;
    if (document.body.classList.contains('rnp-lyric-page-open') ||
        document.body.classList.contains('md3e-stage-keepalive-hidden')) {
      return false;
    }
    var htmlVinyl = Boolean(
      typeof document !== 'undefined' &&
      document.documentElement &&
      document.documentElement.classList &&
      document.documentElement.classList.contains('vinyl-mode')
    );
    return htmlVinyl || document.body.classList.contains('vinyl-mode') || document.body.classList.contains('md3e-vinyl-open');
  }

  function isLiveClockActive() {
    return Boolean(hasNativeProgress && (nowMs() - lastNativeProgressPerf) < 1800);
  }

  function hasClockGraceAuthority() {
    return Boolean(hasNativeProgress && (isLiveClockActive() || !isPlaybackRunning()));
  }

  function withSuppressedLyricObserver(fn) {
    var prev = isApplyingClockClass;
    isApplyingClockClass = true;
    try {
      return fn();
    } finally {
      drainOwnLyricMutations();
      isApplyingClockClass = prev;
    }
  }

  function isReduxPlayingCode(code) {
    return Number(code) === 2;
  }

  function isPlaybackRunning() {
    if (reduxPlaying === false && (nowMs() - lastReduxStatePerf) < 1200) {
      return false;
    }
    if (nativePlaying !== null) {
      if (nativePlaying === false && reduxPlaying === true && (nowMs() - lastNativeStatePerf) > 1500) {
        return true;
      }
      return nativePlaying;
    }
    if (reduxPlaying !== null) return reduxPlaying;
    return document.body.classList.contains('md3e-is-playing') || document.body.classList.contains('md3e-demo-playing');
  }

  function getCurrentTimeMs() {
    if (!isPlaybackRunning()) return clockBaseMs;
    var tNow = nowMs();
    if (seekConfirmPending && tNow < seekConfirmUntilPerf && (tNow - clockBasePerf) < 400) {
      return clockBaseMs;
    }
    var elapsed = Math.max(0, tNow - clockBasePerf);
    if (hasNativeProgress) {
      elapsed = Math.min(1100, elapsed);
    }
    return clockBaseMs + elapsed;
  }

  function getTrackDurationSec() {
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(document.body);
        var playing = store && typeof store.getState === 'function' ? store.getState().playing : null;
        var durMs = playing && playing.curTrack ? Number(playing.curTrack.duration) : 0;
        if (Number.isFinite(durMs) && durMs > 0) return durMs / 1000;
      } catch (e) {}
    }
    return 0;
  }

  function cancelWordTimerOnly() {
    if (wordTimerId !== null) {
      clearTimeout(wordTimerId);
      wordTimerId = null;
    }
  }

  function syncFreeStartTime() {
    var hasReduxState = false;
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(document.body);
        var playing = store && typeof store.getState === 'function' ? store.getState().playing : null;
        var st = playing && playing.freeTrialInfo ? Number(playing.freeTrialInfo.start) : 0;
        freeStartTimeMs = Number.isFinite(st) && st > 0 ? st * 1000 : 0;
        if (playing && typeof playing.playingState === 'number') {
          reduxPlaying = isReduxPlayingCode(playing.playingState);
          hasReduxState = true;
        }
      } catch (e) {}
    }
    return hasReduxState;
  }

  function isTtmlStageActive() {
    return Boolean(ttmlMountEl && ttmlMountEl.isConnected !== false);
  }

  function getLineTimeMs() {
    if (isTtmlStageActive()) {
      return getCurrentTimeMs() + freeStartTimeMs + ttmlUserOffsetMs + TTML_LINE_LEAD_MS;
    }
    return getCurrentTimeMs() + freeStartTimeMs + activeUserOffsetMs + LINE_LEAD_MS;
  }

  function getWordTimeMs() {
    if (isTtmlStageActive()) {
      return getCurrentTimeMs() + freeStartTimeMs + ttmlUserOffsetMs + TTML_WORD_LEAD_MS;
    }
    return getCurrentTimeMs() + freeStartTimeMs + activeUserOffsetMs + WORD_LEAD_MS;
  }

  function getEffectiveTimeMs() {
    return getWordTimeMs();
  }

  function clearAllWordStates(ul) {
    activeFirstUnsungIdx = 0;
    lastWordUpdateTimeMs = -Infinity;
    clearOverlapDuetLines();
    if (!ul || !ul.querySelectorAll) return;
    ul.__md3eLastScrolledLineEl = null;
    withSuppressedLyricObserver(function () {
      var items = ul.querySelectorAll('li.line');
      for (var i = 0; i < items.length; i++) {
        if (items[i].__md3eResetTimer) {
          clearTimeout(items[i].__md3eResetTimer);
          items[i].__md3eResetTimer = null;
        }
        setLineActiveMark(items[i], false);
        if (items[i].__md3eYrcWords) {
          resetWordStates(items[i].__md3eYrcWords);
        }
        if (items[i].__md3eBgWords) {
          resetWordStates(items[i].__md3eBgWords);
        }
      }
    });
  }

  function getWebpackRequire() {
    if (wpRequireCache) return wpRequireCache;
    if (typeof window === 'undefined' || !window.webpackJsonp || typeof window.webpackJsonp.push !== 'function') {
      return null;
    }
    if (!wpProbeInstalled) {
      wpProbeInstalled = true;
      try {
        var probeId = '__md3e_wp_probe_' + Date.now();
        var mods = {};
        mods[probeId] = function (m, e, req) {
          wpRequireCache = req;
          if (!nativeListenersBound || nativeBridgeMode === 'legacy-cmder') {
            setTimeout(initNativeClock, 0);
          }
        };
        window.webpackJsonp.push([[probeId], mods, [[probeId]]]);
      } catch (e) {}
    }
    return wpRequireCache;
  }

  function findInternalAudioHooks() {
    var req = getWebpackRequire();
    var foundBridge = null;
    var pairedBridge = null;
    var foundAudioPlayer = null;
    var foundProgressGetter = null;
    var foundProgressObs = null;
    var cmder = typeof window !== 'undefined' ? window.legacyNativeCmder : null;
    if (!req || !req.c) {
      return {
        bridge: null,
        audioPlayer: null,
        progressGetter: null,
        progressObs: null
      };
    }

    try {
      var keys = Object.keys(req.c);
      for (var i = 0; i < keys.length; i++) {
        var mod = req.c[keys[i]];
        var exp = mod && mod.exports;
        if (!exp || typeof exp !== 'object') continue;
        var candidates = exp.default && typeof exp.default === 'object' ? [exp, exp.default] : [exp];
        for (var c = 0; c < candidates.length; c++) {
          var cand = candidates[c];
          var hasCandBridge = Boolean(
            cand.Bridge && typeof cand.Bridge === 'object' &&
            typeof cand.Bridge.appendRegisterCall === 'function' && cand.Bridge !== cmder
          );
          var hasCandAudioPlayer = Boolean(
            cand.AudioPlayer && typeof cand.AudioPlayer === 'object' &&
            typeof cand.AudioPlayer.subscribePlayStatus === 'function'
          );
          if (hasCandBridge && hasCandAudioPlayer && !pairedBridge) {
            pairedBridge = cand.Bridge;
          }
          if (!foundBridge && hasCandBridge) {
            foundBridge = cand.Bridge;
          }
          if (!foundAudioPlayer && hasCandAudioPlayer) {
            foundAudioPlayer = cand.AudioPlayer;
          }
          if (!foundProgressGetter) {
            try {
              var propKeys = Object.keys(cand);
              var obsCount = 0;
              var zeroArgFns = [];
              for (var pk = 0; pk < propKeys.length; pk++) {
                var pv;
                try { pv = cand[propKeys[pk]]; } catch (ep) { continue; }
                if (pv && typeof pv === 'object' && typeof pv.subscribe === 'function' && typeof pv.pipe === 'function') {
                  obsCount++;
                } else if (typeof pv === 'function' && pv.length === 0) {
                  var fnStr = '';
                  try { fnStr = Function.prototype.toString.call(pv); } catch (e0) {}
                  if (fnStr && fnStr.length < 72) zeroArgFns.push(pv);
                }
              }
              if (obsCount >= 2 && zeroArgFns.length > 0) {
                for (var fi = 0; fi < zeroArgFns.length; fi++) {
                  try {
                    var snap = zeroArgFns[fi]();
                    if (snap && typeof snap === 'object' && typeof snap.current === 'number' &&
                        'cacheProgress' in snap && 'playId' in snap) {
                      foundProgressGetter = zeroArgFns[fi];
                      if (cand.e && typeof cand.e === 'object' && typeof cand.e.subscribe === 'function' && typeof cand.e.pipe === 'function') {
                        foundProgressObs = cand.e;
                      }
                      break;
                    }
                  } catch (e1) {}
                }
              }
            } catch (e2) {}
          }
        }
        if (pairedBridge && foundAudioPlayer && foundProgressGetter) break;
      }
    } catch (e) {}
    return {
      bridge: pairedBridge || foundBridge,
      audioPlayer: foundAudioPlayer,
      progressGetter: foundProgressGetter,
      progressObs: foundProgressObs
    };
  }

  function pollLiveProgressGetter(tNow, force) {
    if (!progressGetter) return;
    var nowT = typeof tNow === 'number' ? tNow : nowMs();
    if (!force && hasNativeProgress && !trackSwitchPending && (nowT - lastNativeProgressPerf) <= 250) return;
    try {
      var snap = progressGetter();
      if (!snap || typeof snap !== 'object') return;
      var cur = Number(snap.current);
      if (!Number.isFinite(cur) || cur < 0) return;
      var curMs = cur * 1000;
      var pid = snap.playId ? String(snap.playId) : '';
      if (force || !hasNativeProgress || trackSwitchPending || Math.abs(curMs - lastRawProgressMs) > 2 || (pid && pid !== activePlayId)) {
        handleProgressEvent(pid, cur, { fromPoll: true, source: 'poll', forcePoll: Boolean(force) });
      }
    } catch (e) {}
  }

  function handleProgressEvent(playId, progressSec, opts) {
    var sec = Number(progressSec);
    if (!Number.isFinite(sec) || sec < 0) return;
    var pid = playId ? String(playId) : '';
    var prevPid = activePlayId;
    var targetMs = sec * 1000;
    var tNow = nowMs();

    if (opts && (opts.source === 'obs' || opts.source === 'poll') && !opts.forcePoll) {
      if (lastBridgeProgressPerf > 0 && (tNow - lastBridgeProgressPerf) < 1200 &&
          !trackSwitchPending && (!pid || !prevPid || pid === prevPid)) {
        return;
      }
    } else if (opts && opts.source === 'bridge') {
      lastBridgeProgressPerf = tNow;
    }

    var isColdInit = Boolean(!hasNativeProgress && !trackSwitchPending && !prevPid);
    var inStaleWindow = Boolean(lastTrackChangePerf > 0 && (tNow - lastTrackChangePerf) < 1800);
    if (trackSwitchPending && !inStaleWindow) {
      trackSwitchPending = false;
      stalePlayId = '';
    }
    var pidJump = Boolean(pid && prevPid && pid !== prevPid && (trackSwitchPending || lastRawProgressMs < 0 || Math.abs(targetMs - lastRawProgressMs) > 2500 || (lastRawProgressMs > 3000 && targetMs < 2500)));
    var isRealTrackSwitch = Boolean(trackSwitchPending || pidJump);
    var isNewTrack = Boolean(isColdInit || isRealTrackSwitch);
    if (trackSwitchPending && inStaleWindow && stalePlayId && pid === stalePlayId && targetMs > 2500) {
      return;
    }
    if (!isNewTrack && !seekConfirmPending && pendingSeekTargetMs < 0 && hasNativeProgress && pid === prevPid && Math.abs(targetMs - lastRawProgressMs) < 0.5 && (tNow - lastNativeProgressPerf) < 25) {
      return;
    }

    var isPostSeekConfirm = false;
    if (isNewTrack) {
      pendingSeekTargetMs = -1;
      preSeekProgressMs = -1;
      pendingSeekUntilPerf = 0;
      seekConfirmPending = false;
      seekConfirmUntilPerf = 0;
    } else {
      if (pendingSeekTargetMs >= 0 && tNow < pendingSeekUntilPerf) {
        if (Math.abs(targetMs - pendingSeekTargetMs) <= 2000) {
          pendingSeekTargetMs = -1;
          preSeekProgressMs = -1;
          pendingSeekUntilPerf = 0;
          isPostSeekConfirm = true;
        } else if (preSeekProgressMs < 0 || Math.abs(targetMs - preSeekProgressMs) <= 2200) {
          return;
        } else {
          pendingSeekTargetMs = -1;
          preSeekProgressMs = -1;
          pendingSeekUntilPerf = 0;
          isPostSeekConfirm = true;
        }
      } else if (pendingSeekTargetMs >= 0 && tNow >= pendingSeekUntilPerf) {
        pendingSeekTargetMs = -1;
        preSeekProgressMs = -1;
        pendingSeekUntilPerf = 0;
      }
      if (seekConfirmPending) {
        if (tNow < seekConfirmUntilPerf) {
          isPostSeekConfirm = true;
        }
        seekConfirmPending = false;
        seekConfirmUntilPerf = 0;
      }
    }

    if (isColdInit) {
      if (reduxPlaying === null) {
        syncFreeStartTime();
      }
      var coldPaused = Boolean(
        reduxPlaying === false ||
        nativePlaying === false ||
        (opts && opts.fromPoll && !isPlaybackRunning())
      );
      if (coldPaused) {
        activePlayId = pid;
        lastPlayIdChangePerf = tNow;
        clockBaseMs = targetMs;
        clockBasePerf = tNow;
        lastRawProgressMs = targetMs;
        lastNativeProgressPerf = tNow;
        hasNativeProgress = true;
        if (isVinylPlayerOpen()) {
          var pausedUl = getLiveLyricUl();
          if (pausedUl) {
            syncActiveLineFromClock(pausedUl, { timeMs: getLineTimeMs(), checkStray: true });
            if (activeLineEl && parsedYrcCache.length > 0 && activeYrcSig &&
                activeLineEl.__md3eYrcBlockedSig !== activeYrcSig &&
                (!activeLineEl.__md3eYrcWords || activeLineEl.__md3eYrcSig !== activeYrcSig)) {
              withSuppressedLyricObserver(function () {
                hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(pausedUl, activeYrcSig), 0, activeYrcLrcOffsetMs);
              });
            }
            if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
              bindActiveWords(activeLineEl.__md3eYrcWords);
            }
            if (activeWords && activeWords.length > 0) {
              lastWordTickPerf = tNow;
              forceWordTick = false;
              updateWordsForCurrentLine(getWordTimeMs());
            }
          }
        }
        stopWordLoop();
        return;
      }
    }

    var prevEstMs = getCurrentTimeMs();
    var rawDeltaMs = lastRawProgressMs >= 0 ? (targetMs - lastRawProgressMs) : 0;
    var estDriftMs = targetMs - prevEstMs;
    var isRestart = Boolean(!isNewTrack && hasNativeProgress && lastRawProgressMs > 3000 && targetMs < 1500);
    var wallElapsedMs = lastNativeProgressPerf > 0 ? Math.max(0, tNow - lastNativeProgressPerf) : 0;
    var isSeekJump = Boolean(
      !isNewTrack && hasNativeProgress && lastRawProgressMs >= 0 &&
      (rawDeltaMs < -450 ||
       rawDeltaMs > Math.max(1200, wallElapsedMs + 900))
    );
    var forceSeekResync = Boolean(isSeekJump || isPostSeekConfirm);

    if (!isNewTrack && reduxPlaying === false && (!pid || pid === prevPid)) {
      var hasAuthoritativeRedux = false;
      if ((tNow - lastReduxStatePerf) >= 600) {
        hasAuthoritativeRedux = syncFreeStartTime();
      }
      var withinGracePause = (tNow - lastReduxStatePerf) < 600;
      var pausedForwardCap = Math.max(1200, wallElapsedMs + 420);
      if (reduxPlaying === false &&
          (withinGracePause || hasAuthoritativeRedux || forceSeekResync || rawDeltaMs <= 30 || rawDeltaMs > pausedForwardCap)) {
        var pausedJump = Boolean(Math.abs(rawDeltaMs) > 180 || isPostSeekConfirm);
        clockBaseMs = targetMs;
        clockBasePerf = tNow;
        lastRawProgressMs = targetMs;
        lastNativeProgressPerf = tNow;
        hasNativeProgress = true;
        if (pausedJump && isVinylPlayerOpen()) {
          var pausedJumpUl = getLiveLyricUl();
          if (pausedJumpUl) {
            pausedJumpUl.__md3eClockIdx = -1;
            pausedJumpUl.__md3eCheckStrayCurrent = true;
            clearAllWordStates(pausedJumpUl);
            syncActiveLineFromClock(pausedJumpUl, { timeMs: getLineTimeMs(), isSeek: true, checkStray: true });
            var hasPausedBg = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
            if ((activeWords && activeWords.length > 0) || hasPausedBg || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
              lastWordTickPerf = tNow;
              forceWordTick = false;
              updateWordsForCurrentLine(getWordTimeMs(), true);
            }
          }
        }
        return;
      }
    }

    if (isNewTrack) {
      if ((pid && pid !== stalePlayId) || targetMs <= 2500 || !stalePlayId || !inStaleWindow) {
        trackSwitchPending = false;
        stalePlayId = '';
      }
      activePlayId = pid || prevPid;
      lastPlayIdChangePerf = tNow;
      clockBaseMs = targetMs;
      clockBasePerf = tNow;
      lastRawProgressMs = targetMs;
      lastNativeProgressPerf = tNow;
      hasNativeProgress = true;
      nativePlaying = true;
      lastNativeStatePerf = tNow;
      if (reduxPlaying === false) reduxPlaying = true;
    } else {
      if (pid) activePlayId = pid;
      if (reduxPlaying === false && (tNow - lastReduxStatePerf) >= 600 &&
          !forceSeekResync && lastRawProgressMs >= 0 && rawDeltaMs > 30 && rawDeltaMs <= Math.max(1200, wallElapsedMs + 420)) {
        reduxPlaying = true;
        nativePlaying = true;
        lastNativeStatePerf = tNow;
      } else if (reduxPlaying !== false && (rawDeltaMs > 2 || isRestart)) {
        nativePlaying = true;
        lastNativeStatePerf = tNow;
      }
      var estMs = prevEstMs;
      var drift = estDriftMs;
      if (!isNewTrack && isSeekJump && !isPostSeekConfirm && Math.abs(rawDeltaMs) > 1500) {
        preSeekProgressMs = lastRawProgressMs;
        pendingSeekTargetMs = targetMs;
        pendingSeekUntilPerf = tNow + 450;
      }
      lastRawProgressMs = targetMs;
      lastNativeProgressPerf = tNow;
      hasNativeProgress = true;
      if (isRestart || forceSeekResync || drift > 0 || drift <= -350) {
        clockBaseMs = targetMs;
      } else {
        clockBaseMs = estMs + drift * 0.25;
      }
      clockBasePerf = tNow;
    }

    if (isVinylPlayerOpen()) {
      var liveUl = getLiveLyricUl();
      if (isNewTrack || isRestart || forceSeekResync) {
        if (isSeekJump) {
          userScrollActive = false;
          setBackBtnVisible(false);
        }
        lastWordUpdateTimeMs = -Infinity;
        activeFirstUnsungIdx = 0;
        activeLineAllSung = false;
        if (liveUl) {
          liveUl.__md3eClockIdx = -1;
          liveUl.__md3eCheckStrayCurrent = true;
          if (isNewTrack || isRestart || isSeekJump || estDriftMs < -40) {
            clearAllWordStates(liveUl);
          }
        }
        activeLineActivatedPerf = tNow;
        cancelWordTimerOnly();
      }

      if (!isNewTrack && !isRestart && !forceSeekResync && (wordRafId !== null || wordTimerId !== null) && (tNow - lastWordTickPerf) < 60) {
        forceWordTick = true;
      } else if (liveUl) {
        syncActiveLineFromClock(liveUl, { timeMs: getLineTimeMs(), checkStray: true, isSeek: forceSeekResync });
        if (activeLineEl && !(activeLineEl.classList && activeLineEl.classList.contains('md3e-ttml-line')) &&
            parsedYrcCache.length > 0 && activeYrcSig &&
            activeLineEl.__md3eYrcBlockedSig !== activeYrcSig &&
            (!activeLineEl.__md3eYrcWords || activeLineEl.__md3eYrcSig !== activeYrcSig)) {
          withSuppressedLyricObserver(function () {
            hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(liveUl, activeYrcSig), 0, activeYrcLrcOffsetMs);
          });
        }
        if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
          bindActiveWords(activeLineEl.__md3eYrcWords);
        }
        var hasActiveBg = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
        if ((activeWords && activeWords.length > 0) || hasActiveBg || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
          lastWordTickPerf = tNow;
          forceWordTick = false;
          updateWordsForCurrentLine(getWordTimeMs(), forceSeekResync);
        }
      }
    }
    ensureWordLoop();
  }

  // NCM's Seek payload is (playId, seekId, code, posSec) where code 0 means
  // success. Ignore failed seeks, and never mistake `code` for a position: a
  // missing posSec used to fall through to 0 and snap the lyric clock back to
  // the start of the track.
  function handleSeekCallback(playId, seekId, code, posSec) {
    if (code !== undefined && code !== null && Number(code) !== 0) return;
    handleSeekEvent(playId, posSec);
  }

  function handleSeekEvent(playId, posSec) {
    var pid = playId ? String(playId) : '';
    var tNow = nowMs();
    if (pid && stalePlayId && pid === stalePlayId && lastTrackChangePerf > 0 && (tNow - lastTrackChangePerf) < 1800) {
      return;
    }
    if (posSec === undefined || posSec === null) {
      seekConfirmPending = true;
      seekConfirmUntilPerf = tNow + 1200;
      lastWordUpdateTimeMs = -Infinity;
      activeFirstUnsungIdx = 0;
      activeLineAllSung = false;
      cancelWordTimerOnly();
      return;
    }
    var sec = Number(posSec);
    if (!Number.isFinite(sec) || sec < 0) return;
    var trackDurSec = getTrackDurationSec();
    if (trackDurSec > 0 && sec > trackDurSec + 5 && (sec / 1000) <= trackDurSec + 5) {
      sec = sec / 1000;
    }
    if (pid) activePlayId = pid;
    preSeekProgressMs = lastRawProgressMs >= 0 ? lastRawProgressMs : -1;
    clockBaseMs = sec * 1000;
    lastRawProgressMs = clockBaseMs;
    clockBasePerf = tNow;
    lastNativeProgressPerf = clockBasePerf;
    hasNativeProgress = true;
    pendingSeekTargetMs = clockBaseMs;
    pendingSeekUntilPerf = clockBasePerf + 650;
    seekConfirmPending = true;
    seekConfirmUntilPerf = clockBasePerf + 1500;
    userScrollActive = false;
    setBackBtnVisible(false);
    var ul = getLiveLyricUl();
    clearAllWordStates(ul);
    if (ul) {
      ul.__md3eClockIdx = -1;
      ul.__md3eCheckStrayCurrent = true;
      syncActiveLineFromClock(ul, { timeMs: getLineTimeMs(), isSeek: true, checkStray: true });
    }
    var hasBgSeek = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
    if ((activeWords && activeWords.length > 0) || hasBgSeek || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
      forceWordTick = false;
      lastWordTickPerf = clockBasePerf;
      updateWordsForCurrentLine(getWordTimeMs(), true);
    }
    cancelWordTimerOnly();
    ensureWordLoop();
  }

  function handlePlayStateEvent(playId, stateCode) {
    if (stateCode === undefined || stateCode === null || stateCode === '') return;
    var code = Number(stateCode);
    // Ignore payloads whose state cannot be parsed as a finite number: the
    // pause branch below would otherwise latch nativePlaying to false forever.
    if (!Number.isFinite(code)) return;
    var pid = playId ? String(playId) : '';
    var wasRunning = isPlaybackRunning();
    var tNow = nowMs();
    lastNativeStatePerf = tNow;
    if (code === 1) {
      if (pid) activePlayId = pid;
      if (!wasRunning) {
        clockBasePerf = tNow;
        if (hasNativeProgress) lastNativeProgressPerf = tNow;
        syncFreeStartTime();
      }
      nativePlaying = true;
    } else if (!activePlayId || !pid || pid === activePlayId) {
      if (wasRunning) {
        clockBaseMs = getCurrentTimeMs();
        clockBasePerf = tNow;
      }
      nativePlaying = false;
    }
    ensureWordLoop();
  }

  // On NCM 3.x, LegacyHacker wraps window.channel.registerCall with a SINGLE
  // 'websdk' slot per event. Both NCM's internal Bridge (Nt) and the separate
  // window.legacyNativeCmder (OrpheusCommand) tag callbacks with _from='websdk'.
  // Calling legacyNativeCmder.appendRegisterCall on an event whose own
  // registerCallMap slot is empty calls window.channel.registerCall and
  // OVERWRITES NCM's Nt listener — permanently freezing NCM's progress bar and
  // dropping audioplayer.onSeek (leaving loadingSeekDuration stuck non-zero so
  // the next track starts in the middle).
  // Therefore on NCM 3.x, only append to legacyNativeCmder events that already
  // have a non-empty Array in registerCallMap (append pushes in-place without
  // re-calling window.channel.registerCall).
  function isNcmV3Host() {
    if (typeof window === 'undefined') return false;
    if (window.webpackJsonp) return true;
    try {
      if (window.channel && window.channel.registerCall && window.channel.registerCall.__HACKED__) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function getCmderRegisterCallMap(cmder) {
    if (!cmder || typeof cmder !== 'object') return null;
    try {
      var adapter = cmder._envAdapter || cmder._Adapter;
      if (adapter && adapter.registerCallMap && typeof adapter.registerCallMap === 'object') {
        return adapter.registerCallMap;
      }
    } catch (e) {}
    return null;
  }

  function canSafelyAppendLegacyEvent(cmder, evt) {
    if (!cmder || typeof cmder.appendRegisterCall !== 'function') return false;
    var map = getCmderRegisterCallMap(cmder);
    if (!map) return false;
    var existing = map['audioplayer.on' + evt];
    return Array.isArray(existing) && existing.length > 0;
  }

  function bindLegacyCmder(cmder, onlyExisting) {
    if (!cmder || typeof cmder.appendRegisterCall !== 'function') return false;
    var strictExisting = Boolean(onlyExisting || isNcmV3Host());
    var boundAny = false;
    try {
      if (!cmderBoundEvents.PlayProgress && (!strictExisting || canSafelyAppendLegacyEvent(cmder, 'PlayProgress'))) {
        cmder.appendRegisterCall('PlayProgress', 'audioplayer', function (playId, progressSec) {
          try {
            handleProgressEvent(playId, progressSec, { source: 'bridge' });
          } catch (e) {}
        });
        cmderBoundEvents.PlayProgress = true;
        boundAny = true;
      }
      if (!cmderBoundEvents.Seek && (!strictExisting || canSafelyAppendLegacyEvent(cmder, 'Seek'))) {
        cmder.appendRegisterCall('Seek', 'audioplayer', function (playId, seekId, code, posSec) {
          try {
            handleSeekCallback(playId, seekId, code, posSec);
          } catch (e) {}
        });
        cmderBoundEvents.Seek = true;
        boundAny = true;
      }
      if (!cmderBoundEvents.PlayState && (!strictExisting || canSafelyAppendLegacyEvent(cmder, 'PlayState'))) {
        cmder.appendRegisterCall('PlayState', 'audioplayer', function (playId, resumeOrPauseId, stateCode) {
          try {
            handlePlayStateEvent(playId, stateCode);
          } catch (e) {}
        });
        cmderBoundEvents.PlayState = true;
        boundAny = true;
      }
    } catch (e) {}
    if (cmderBoundEvents.PlayProgress && cmderBoundEvents.Seek && cmderBoundEvents.PlayState) {
      cmderFallbackBound = true;
    }
    return boundAny;
  }

  function getLegacyCmder() {
    try {
      var cmder = (typeof window !== 'undefined' && window.legacyNativeCmder) ||
        (typeof legacyNativeCmder !== 'undefined' ? legacyNativeCmder : null);
      return cmder && typeof cmder.appendRegisterCall === 'function' ? cmder : null;
    } catch (e) { return null; }
  }

  // If the internal bridge stays silent because another plugin already moved an
  // audioplayer event onto legacyNativeCmder, safely append ONLY to events
  // already owned by legacyNativeCmder's registerCallMap array so we never
  // overwrite NCM's own Nt websdk callback slot.
  function scheduleBridgeFallbackCheck() {
    if (cmderFallbackBound || bridgeFallbackTimer !== null) return;
    if (nativeBridgeMode !== 'internal-bridge') return;
    if (!isPlaybackRunning() || isLiveClockActive()) return;
    bridgeFallbackTimer = setTimeout(function () {
      bridgeFallbackTimer = null;
      if (cmderFallbackBound || nativeBridgeMode !== 'internal-bridge') return;
      if (!isPlaybackRunning() || isLiveClockActive()) return;
      bindLegacyCmder(getLegacyCmder(), true);
    }, 1500);
    if (bridgeFallbackTimer && typeof bridgeFallbackTimer.unref === 'function') bridgeFallbackTimer.unref();
  }

  function initNativeClock() {
    if (!startedAtPerf) startedAtPerf = nowMs();
    var cmder = getLegacyCmder();
    var v3Host = isNcmV3Host();

    var hooks = null;
    if (!nativeListenersBound || !progressGetter || (nativeBridgeMode === 'legacy-cmder' && !hasNativeProgress)) {
      hooks = findInternalAudioHooks();
      if (hooks.progressGetter && !progressGetter) {
        progressGetter = hooks.progressGetter;
      }
      if (hooks.progressObs && !progressObsSub) {
        try {
          progressObsSub = hooks.progressObs.subscribe(function (ev) {
            try {
              if (ev && typeof ev.current === 'number') {
                handleProgressEvent(ev.playId, ev.current, { source: 'obs' });
              }
            } catch (e) {}
          });
        } catch (e) {}
      }
    }

    if (!nativeListenersBound || (nativeBridgeMode === 'legacy-cmder' && !hasNativeProgress)) {
      if (!hooks) hooks = findInternalAudioHooks();
      if (hooks.bridge) {
        nativeListenersBound = true;
        nativeBridgeMode = 'internal-bridge';
        if (bridgeRetryTimer !== null) {
          clearTimeout(bridgeRetryTimer);
          bridgeRetryTimer = null;
        }
        try {
          hooks.bridge.appendRegisterCall('PlayProgress', 'audioplayer', function (playId, progressSec) {
            try {
              handleProgressEvent(playId, progressSec, { source: 'bridge' });
            } catch (e) {}
          });
          hooks.bridge.appendRegisterCall('Seek', 'audioplayer', function (playId, seekId, code, posSec) {
            try {
              handleSeekCallback(playId, seekId, code, posSec);
            } catch (e) {}
          });
          hooks.bridge.appendRegisterCall('PlayState', 'audioplayer', function (playId, resumeOrPauseId, stateCode) {
            try {
              handlePlayStateEvent(playId, stateCode);
            } catch (e) {}
          });
        } catch (e) {}
      } else if (hooks.audioPlayer) {
        nativeListenersBound = true;
        nativeBridgeMode = 'audio-player';
        if (bridgeRetryTimer !== null) {
          clearTimeout(bridgeRetryTimer);
          bridgeRetryTimer = null;
        }
        try {
          hooks.audioPlayer.subscribePlayStatus({
            type: 'playprogress',
            callback: function (ev) {
              try {
                if (ev) handleProgressEvent(ev.playId, ev.current, { source: 'bridge' });
              } catch (e) {}
            }
          });
          hooks.audioPlayer.subscribePlayStatus({
            type: 'seek',
            callback: function (ev) {
              try {
                if (ev) handleSeekEvent(ev.playId, ev.position);
              } catch (e) {}
            }
          });
          hooks.audioPlayer.subscribePlayStatus({
            type: 'playstate',
            callback: function (ev) {
              try {
                if (ev) handlePlayStateEvent(ev.playId, ev.state);
              } catch (e) {}
            }
          });
        } catch (e) {}
      } else if (hooks.progressGetter || hooks.progressObs) {
        nativeListenersBound = true;
        nativeBridgeMode = 'progress-stream';
        if (bridgeRetryTimer !== null) {
          clearTimeout(bridgeRetryTimer);
          bridgeRetryTimer = null;
        }
      } else if (v3Host) {
        if (cmder && canSafelyAppendLegacyEvent(cmder, 'PlayProgress')) {
          bindLegacyCmder(cmder, true);
        }
        if ((nowMs() - startedAtPerf) < 12000 && bridgeRetryTimer === null) {
          bridgeRetryTimer = setTimeout(function () {
            bridgeRetryTimer = null;
            initNativeClock();
          }, 400);
          if (bridgeRetryTimer && typeof bridgeRetryTimer.unref === 'function') bridgeRetryTimer.unref();
        }
      } else if (!nativeListenersBound && cmder && typeof cmder.appendRegisterCall === 'function') {
        nativeListenersBound = true;
        nativeBridgeMode = 'legacy-cmder';
        bindLegacyCmder(cmder, false);
      }
    }

    // The internal bridge can register without error yet stay silent on NCM
    // 3.1.44. While playback is running and progress is stale, give it a 1.5 s
    // grace period and then append the legacy cmder as a safety net.
    if (nativeBridgeMode === 'internal-bridge' && !cmderFallbackBound) {
      scheduleBridgeFallbackCheck();
    }

    if (!seekListenerBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      seekListenerBound = true;
      window.addEventListener('md3e:lyric-seek', function (ev) {
        if (!ev || !ev.detail) return;
        var sec = Number(ev.detail.time);
        if (!Number.isFinite(sec) || sec < 0) return;
        preSeekProgressMs = lastRawProgressMs >= 0 ? lastRawProgressMs : -1;
        clockBaseMs = Math.max(0, sec * 1000 - freeStartTimeMs);
        lastRawProgressMs = clockBaseMs;
        clockBasePerf = nowMs();
        lastNativeProgressPerf = clockBasePerf;
        hasNativeProgress = true;
        pendingSeekTargetMs = clockBaseMs;
        pendingSeekUntilPerf = clockBasePerf + 650;
        seekConfirmPending = true;
        seekConfirmUntilPerf = clockBasePerf + 1500;
        userScrollActive = false;
        setBackBtnVisible(false);
        var ul = getLiveLyricUl();
        clearAllWordStates(ul);
        if (ul) {
          ul.__md3eClockIdx = -1;
          ul.__md3eCheckStrayCurrent = true;
          syncActiveLineFromClock(ul, { timeMs: getLineTimeMs(), isSeek: true, checkStray: true });
        }
        var hasBgSeek = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
        if ((activeWords && activeWords.length > 0) || hasBgSeek || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
          forceWordTick = false;
          lastWordTickPerf = clockBasePerf;
          updateWordsForCurrentLine(getWordTimeMs(), true);
        }
        cancelWordTimerOnly();
        ensureWordLoop();
      });
    }
  }

  function normalizeText(str) {
    return String(str || '')
      .replace(/[\s\u200b\u3000.,!?;:'"()\[\]{}\-—–~·•，。！？；：「」『』（）【】《》、…]+/g, '')
      .toLowerCase();
  }

  var baseAnchorIdx = -1;

  function normalizeOffsetToMs(raw) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) return 0;
    return Math.abs(raw) <= 20 ? Math.round(raw * 1000) : Math.round(raw);
  }

  function readAnchorLineMs(ul, anchorIdx) {
    if (!ul || typeof ul.querySelectorAll !== 'function') return { idx: -1, ms: NaN };
    var items = ul.querySelectorAll('li.line[data-time]');
    if (!items || !items.length) return { idx: -1, ms: NaN };
    if (anchorIdx >= 0 && anchorIdx < items.length) {
      var s0 = parseFloat(items[anchorIdx].getAttribute('data-time'));
      return { idx: anchorIdx, ms: Number.isFinite(s0) ? (s0 * 1000) : NaN };
    }
    var limit = Math.min(items.length, 6);
    for (var i = 0; i < limit; i++) {
      var s = parseFloat(items[i].getAttribute('data-time'));
      if (Number.isFinite(s) && s >= 2.0) {
        return { idx: i, ms: s * 1000 };
      }
    }
    var fallback = parseFloat(items[0].getAttribute('data-time'));
    return { idx: 0, ms: Number.isFinite(fallback) ? (fallback * 1000) : NaN };
  }

  function getLyricSourceData(ul) {
    var rawYrc = '';
    var offsetMs = 0;
    var lrcOffsetMs = 0;
    var userDeltaMs = 0;

    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(ul || document.body);
        var state = store && typeof store.getState === 'function' ? store.getState() : null;
        var asyncLyric = state && state['async:lyric'];
        if (asyncLyric) {
          if (asyncLyric.yrcInfo && typeof asyncLyric.yrcInfo.yrc === 'string') {
            rawYrc = asyncLyric.yrcInfo.yrc;
          }
          var curUsed = asyncLyric.currentUsedLyric || '';
          var rawOff = normalizeOffsetToMs(asyncLyric.offset);
          var lyricIdentity = (lastTrackId || '') + '|' + rawYrc.length + ':' + rawYrc.slice(0, 32) + '|' + curUsed;
          if (lyricIdentity !== baseLyricKey) {
            baseLyricKey = lyricIdentity;
            baseLyricOffsetMs = (curUsed === 'lrc') ? rawOff : 0;
            baseFirstDataTimeMs = NaN;
            baseAnchorIdx = -1;
          }
          var anchor = readAnchorLineMs(ul, baseAnchorIdx);
          if (!Number.isFinite(baseFirstDataTimeMs) && Number.isFinite(anchor.ms)) {
            baseAnchorIdx = anchor.idx;
            baseFirstDataTimeMs = anchor.ms;
          }
          userDeltaMs = (curUsed === 'lrc') ? (rawOff - baseLyricOffsetMs) : rawOff;
          ttmlUserOffsetMs = Number.isFinite(userDeltaMs) ? userDeltaMs : 0;
          var domDeltaMs = (Number.isFinite(anchor.ms) && Number.isFinite(baseFirstDataTimeMs))
            ? (anchor.ms - baseFirstDataTimeMs)
            : NaN;

          if (userDeltaMs !== 0 && Number.isFinite(domDeltaMs) && Math.abs(domDeltaMs + userDeltaMs) < 180) {
            activeUserOffsetMs = 0;
            offsetMs = userDeltaMs;
            lrcOffsetMs = rawOff;
          } else if (userDeltaMs !== 0 && Number.isFinite(domDeltaMs) && Math.abs(domDeltaMs - userDeltaMs) < 180) {
            activeUserOffsetMs = 0;
            offsetMs = -userDeltaMs;
            lrcOffsetMs = baseLyricOffsetMs - userDeltaMs;
          } else if (curUsed === 'yrc') {
            activeUserOffsetMs = 0;
            offsetMs = rawOff;
            lrcOffsetMs = 0;
          } else {
            activeUserOffsetMs = userDeltaMs;
            offsetMs = 0;
            lrcOffsetMs = baseLyricOffsetMs;
          }
          lastAppliedRawOffsetMs = rawOff;
        }
      } catch (e) {}
    }

    if (!rawYrc && typeof window !== 'undefined' && typeof window.__MD3E_DEMO_YRC__ === 'string') {
      rawYrc = window.__MD3E_DEMO_YRC__;
    }

    return { rawYrc: rawYrc, offsetMs: offsetMs, lrcOffsetMs: lrcOffsetMs, userDeltaMs: userDeltaMs };
  }

  function isMd3eOwnedNode(node) {
    return Boolean(
      node && node.classList && (
        node.classList.contains('md3e-yrc-line') ||
        node.classList.contains('md3e-yrc-word') ||
        node.classList.contains('md3e-yrc-clip') ||
        node.classList.contains('md3e-yrc-fill') ||
        node.classList.contains('md3e-lyric-back-btn') ||
        node.classList.contains('md3e-ttml-stage') ||
        node.classList.contains('md3e-ttml-line') ||
        node.classList.contains('md3e-ttml-trans') ||
        node.classList.contains('md3e-roma-line') ||
        node.classList.contains('md3e-bg-vocal-line') ||
        node.classList.contains('md3e-bg-vocal-trans') ||
        node.classList.contains('md3e-bg-vocal-roma')
      )
    );
  }

  function hasNonMd3eNode(list) {
    if (!list || !list.length) return false;
    for (var i = 0; i < list.length; i++) {
      if (!isMd3eOwnedNode(list[i])) return true;
    }
    return false;
  }

  function setLineHasYrcMark(li, on) {
    if (!li) return;
    var flag = Boolean(on);
    if (flag && typeof li.querySelector === 'function' && !li.querySelector('.md3e-yrc-line')) {
      flag = false;
    }
    if (li.classList) {
      if (li.classList.contains('md3e-has-yrc') !== flag) {
        li.classList.toggle('md3e-has-yrc', flag);
      }
    }
    if (flag) {
      if (typeof li.setAttribute === 'function' && (typeof li.getAttribute !== 'function' || li.getAttribute('data-md3e-has-yrc') !== '1')) {
        li.setAttribute('data-md3e-has-yrc', '1');
      }
    } else if (typeof li.removeAttribute === 'function' && (typeof li.getAttribute !== 'function' || li.getAttribute('data-md3e-has-yrc') !== null)) {
      li.removeAttribute('data-md3e-has-yrc');
    }
  }

  function stripYrcFromUl(ul) {
    if (!ul) return;
    if (hydrateBatchTimer !== null) {
      clearTimeout(hydrateBatchTimer);
      hydrateBatchTimer = null;
    }
    withSuppressedLyricObserver(function () {
      var items = ul.querySelectorAll('li.line.md3e-has-yrc, li.line[data-md3e-has-yrc="1"]');
      for (var i = 0; i < items.length; i++) {
        var li = items[i];
        if (li.classList && li.classList.contains('md3e-ttml-line')) continue;
        if (li.__md3eYrcWords) {
          resetWordStates(li.__md3eYrcWords);
        }
        setLineHasYrcMark(li, false);
        li.__md3eYrcWords = null;
        li.__md3eYrcStartMs = undefined;
        li.__md3eYrcIdx = undefined;
        li.__md3eYrcSig = '';
        li.__md3eYrcLineKey = '';
        li.__md3eYrcBlockedSig = '';
        var host = li.querySelector('.md3e-yrc-line');
        if (host && host.parentNode === li) {
          li.removeChild(host);
        }
      }
      ul.__md3eLineEntriesSig = '';
      ul.__md3eEntriesDirty = true;
      ul.__md3eYrcUsedMap = null;
      ul.__md3eHydratedSig = '';
      ul.__md3eHydratedCount = 0;
    });
  }

  function computeTextSimilarity(a, b) {
    if (!a || !b) return 1;
    if (a === b) return 1;
    if (a.indexOf(b) !== -1 || b.indexOf(a) !== -1) return 0.9;
    var minLen = Math.min(a.length, b.length);
    if (minLen <= 0) return 0;
    var freq = Object.create(null);
    for (var i = 0; i < a.length; i++) {
      var ch = a.charAt(i);
      freq[ch] = (freq[ch] || 0) + 1;
    }
    var common = 0;
    for (var j = 0; j < b.length; j++) {
      var ch2 = b.charAt(j);
      if (freq[ch2] > 0) {
        freq[ch2]--;
        common++;
      }
    }
    return common / minLen;
  }

  function findBestYrcMatch(yrcLines, liMs, liTextNorm, usedMap, minPreferredIdx, lrcOffsetMs) {
    var best = null;
    var bestIdx = -1;
    var bestScore = Infinity;
    var shiftedLiMs = lrcOffsetMs ? (liMs + lrcOffsetMs) : liMs;

    // Pass 1: timestamp window +/- 1800ms with strict text-compatibility rejection (prevents metadata/stale-DOM theft)
    for (var i = 0; i < yrcLines.length; i++) {
      if (usedMap && usedMap[i]) continue;
      var yl = yrcLines[i];
      var diff = lrcOffsetMs
        ? Math.min(Math.abs(yl.startMs - liMs), Math.abs(yl.startMs - shiftedLiMs))
        : Math.abs(yl.startMs - liMs);
      if (diff > 1800) continue;
      var score = diff;
      if (liTextNorm && yl.text) {
        var ylNorm = normalizeText(yl.text);
        if (ylNorm) {
          var sim = computeTextSimilarity(liTextNorm, ylNorm);
          if (liTextNorm.length >= 2 && ylNorm.length >= 2 && sim < 0.35) {
            continue;
          }
          if (sim >= 1) {
            score -= 1400;
          } else if (sim >= 0.75) {
            score -= 900;
          } else if (sim >= 0.35) {
            score -= 350;
          }
        }
      }
      if (typeof minPreferredIdx === 'number' && i >= minPreferredIdx) {
        score -= 180;
      }
      if (score < bestScore) {
        bestScore = score;
        best = yl;
        bestIdx = i;
      }
    }

    // Pass 2: wider +/- 3000ms fallback for matching lyric text when LRC & YRC drift apart
    if (!best && liTextNorm && liTextNorm.length >= 2) {
      var bestExactDiff = Infinity;
      for (var j = 0; j < yrcLines.length; j++) {
        if (usedMap && usedMap[j]) continue;
        var yl2 = yrcLines[j];
        var d2 = lrcOffsetMs
          ? Math.min(Math.abs(yl2.startMs - liMs), Math.abs(yl2.startMs - shiftedLiMs))
          : Math.abs(yl2.startMs - liMs);
        if (d2 > 3000) continue;
        var ylNorm2 = normalizeText(yl2.text);
        if (ylNorm2 && (ylNorm2 === liTextNorm || (ylNorm2.length >= 2 && computeTextSimilarity(liTextNorm, ylNorm2) >= 0.85)) && d2 < bestExactDiff) {
          bestExactDiff = d2;
          best = yl2;
          bestIdx = j;
        }
      }
    }

    if (best && usedMap && bestIdx >= 0) {
      usedMap[bestIdx] = true;
    }
    return best ? { line: best, index: bestIdx } : null;
  }

  function getLineContentKey(li, sig) {
    if (!li) return '';
    var sec = parseFloat(li.getAttribute('data-time'));
    var liMsStr = Number.isFinite(sec) ? String(Math.round(sec * 1000)) : 'na';
    var firstP = li.querySelector('p');
    var liTextNorm = normalizeText(firstP ? firstP.textContent : '');
    return sig + '|' + liMsStr + '|' + liTextNorm;
  }

  function buildLiveUsedMap(ul, sig) {
    var usedMap = Object.create(null);
    if (!ul || !sig) return usedMap;
    var items = ul.querySelectorAll('li.line[data-time]');
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item.__md3eYrcSig === sig && typeof item.__md3eYrcIdx === 'number') {
        if (!item.__md3eYrcLineKey || item.__md3eYrcLineKey === getLineContentKey(item, sig)) {
          usedMap[item.__md3eYrcIdx] = true;
        }
      }
    }
    ul.__md3eYrcUsedMap = usedMap;
    return usedMap;
  }

  function hydrateSingleLine(li, sig, offsetMs, usedMap, minPreferredIdx, lrcOffsetMs) {
    if (!li) return { hydrated: false, nextMinIdx: minPreferredIdx };
    if (li.classList && li.classList.contains('md3e-ttml-line')) {
      return { hydrated: false, nextMinIdx: minPreferredIdx };
    }
    var sec = parseFloat(li.getAttribute('data-time'));
    if (!Number.isFinite(sec)) return { hydrated: false, nextMinIdx: minPreferredIdx };
    var liMs = sec * 1000;
    var firstP = li.querySelector('p');
    var liTextNorm = normalizeText(firstP ? firstP.textContent : '');
    var lineKey = sig + '|' + Math.round(liMs) + '|' + liTextNorm;

    if (li.__md3eYrcLineKey === lineKey && li.querySelector('.md3e-yrc-line')) {
      if ((!li.classList.contains('md3e-has-yrc') || (typeof li.getAttribute === 'function' && li.getAttribute('data-md3e-has-yrc') !== '1')) &&
          li.__md3eYrcBlockedSig !== sig) {
        setLineHasYrcMark(li, true);
      }
      var existingIdx = typeof li.__md3eYrcIdx === 'number' ? li.__md3eYrcIdx + 1 : minPreferredIdx;
      return { hydrated: false, nextMinIdx: Math.max(minPreferredIdx, existingIdx) };
    }

    var found = findBestYrcMatch(parsedYrcCache, liMs, liTextNorm, usedMap, minPreferredIdx, lrcOffsetMs || 0);
    if (!found) {
      if (li.classList.contains('md3e-has-yrc') || (typeof li.getAttribute === 'function' && li.getAttribute('data-md3e-has-yrc') === '1')) {
        setLineHasYrcMark(li, false);
        li.__md3eYrcWords = null;
        li.__md3eYrcStartMs = undefined;
        li.__md3eYrcIdx = undefined;
        li.__md3eYrcSig = '';
        li.__md3eYrcLineKey = '';
        var staleHost = li.querySelector('.md3e-yrc-line');
        if (staleHost && staleHost.parentNode === li) li.removeChild(staleHost);
        if (li.parentElement) li.parentElement.__md3eEntriesDirty = true;
      }
      return { hydrated: false, nextMinIdx: minPreferredIdx };
    }

    var match = found.line;
    var nextMinIdx = found.index + 1 > minPreferredIdx ? found.index + 1 : minPreferredIdx;

    var oldHost = li.querySelector('.md3e-yrc-line');
    if (oldHost && oldHost.parentNode === li) li.removeChild(oldHost);

    var host = document.createElement('div');
    host.className = 'md3e-yrc-line';
    host.setAttribute('aria-hidden', 'true');

    var frag = typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : null;
    var targetContainer = frag || host;
    var wordObjs = [];
    for (var w = 0; w < match.words.length; w++) {
      var wd = match.words[w];
      var span = document.createElement('span');
      span.className = 'md3e-yrc-word';
      span.setAttribute('data-text', wd.text);
      span.textContent = wd.text;
      targetContainer.appendChild(span);
      wordObjs.push({
        el: span,
        text: wd.text,
        startMs: wd.startMs - offsetMs,
        durMs: wd.durMs,
        endMs: wd.endMs - offsetMs,
        state: 0,
        lastP: -1,
        lastMpStr: '',
        lastLong: false,
        clipEl: null,
        fillEl: null,
        clipAnim: null,
        fillAnim: null,
        waapiActive: false
      });
    }
    if (frag) host.appendChild(frag);

    li.appendChild(host);
    setLineHasYrcMark(li, true);
    li.__md3eYrcBlockedSig = '';
    li.__md3eYrcWords = wordObjs;
    var rawAnchorMs = (match.words.length > 0 && Math.abs(match.words[0].startMs - match.startMs) > 350)
      ? (match.words[0].startMs - offsetMs)
      : (match.startMs - offsetMs);
    var lineBaseStartMs = match.startMs - offsetMs;
    var curLineNowMs = getLineTimeMs();
    var anchorStartMs = (li === activeLineEl && rawAnchorMs > curLineNowMs && lineBaseStartMs <= curLineNowMs)
      ? lineBaseStartMs
      : rawAnchorMs;
    li.__md3eYrcStartMs = anchorStartMs;
    li.__md3eYrcIdx = found.index;
    li.__md3eYrcSig = sig;
    li.__md3eYrcLineKey = lineKey;
    if (li === activeLineEl) {
      bindActiveWords(wordObjs);
      forceWordTick = true;
    }
    if (li.parentElement) li.parentElement.__md3eEntriesDirty = true;
    return { hydrated: true, nextMinIdx: nextMinIdx };
  }

  function hydrateYrcLines(ul) {
    if (!ul || !isVinylGlassEnabled()) return 0;
    if (ul.classList && ul.classList.contains('md3e-ttml-stage')) {
      return ul.querySelectorAll('li.line').length;
    }
    var src = getLyricSourceData(ul);
    var rawYrc = src.rawYrc;
    var offsetMs = src.offsetMs;
    var lrcOffsetMs = src.lrcOffsetMs || 0;

    if (!rawYrc) {
      if (!isVinylPlayerOpen()) return 0;
      if (lastYrcSignature !== '') {
        lastYrcSignature = '';
        activeYrcSig = '';
        activeYrcOffsetMs = 0;
        activeYrcLrcOffsetMs = 0;
        parsedYrcCache = [];
        activeLineEl = null;
        activeWords = null;
        lastRawProgressMs = -1;
      }
      stripYrcFromUl(ul);
      return 0;
    }

    var sig = rawYrc.length + ':' + rawYrc.slice(0, 64) + '|' + offsetMs + '|' + lrcOffsetMs;
    if (sig !== lastYrcSignature) {
      var prevSig = lastYrcSignature;
      lastYrcSignature = sig;
      parsedYrcCache = parseYrc(rawYrc);
      activeLineEl = null;
      activeWords = null;
      if (prevSig !== '') {
        var maxEndMs = parsedYrcCache.length > 0 ? parsedYrcCache[parsedYrcCache.length - 1].endMs : 0;
        var curClockMs = getCurrentTimeMs();
        if (!isPlaybackRunning() || (maxEndMs > 0 && curClockMs > maxEndMs + 5000)) {
          hasNativeProgress = false;
          lastNativeProgressPerf = 0;
          lastRawProgressMs = -1;
          clockBaseMs = 0;
          clockBasePerf = nowMs();
        }
      }
      stripYrcFromUl(ul);
    }

    if (!parsedYrcCache.length) {
      activeYrcSig = '';
      activeYrcOffsetMs = 0;
      activeYrcLrcOffsetMs = 0;
      stripYrcFromUl(ul);
      return 0;
    }

    activeYrcSig = sig;
    activeYrcOffsetMs = offsetMs;
    activeYrcLrcOffsetMs = lrcOffsetMs;
    if (hydrateBatchTimer !== null) {
      clearTimeout(hydrateBatchTimer);
      hydrateBatchTimer = null;
    }

    var items = ul.querySelectorAll('li.line[data-time]');
    if (ul.__md3eHydratedSig === sig && ul.__md3eHydratedCount === items.length && items.length > 0 &&
        (!activeLineEl || activeLineEl.isConnected === false || activeLineEl.__md3eYrcSig === sig || activeLineEl.__md3eYrcBlockedSig === sig)) {
      return items.length;
    }
    var usedMap = buildLiveUsedMap(ul, sig);
    var minPreferredIdx = 0;
    var hydratedCount = 0;
    var alreadyHydratedCount = Object.keys(usedMap).length;

    if (items.length <= 24) {
      for (var i = 0; i < items.length; i++) {
        var r = hydrateSingleLine(items[i], sig, offsetMs, usedMap, minPreferredIdx, lrcOffsetMs);
        minPreferredIdx = r.nextMinIdx;
        if (r.hydrated) hydratedCount++;
      }
      ul.__md3eHydratedSig = sig;
      ul.__md3eHydratedCount = items.length;
    } else {
      var centerIdx = -1;
      var lineTimeMs = getLineTimeMs();
      for (var ci = 0; ci < items.length; ci++) {
        if (items[ci].classList && items[ci].classList.contains('current')) {
          centerIdx = ci;
          break;
        }
      }
      if (centerIdx === -1) {
        centerIdx = 0;
        for (var ti = 0; ti < items.length; ti++) {
          var lSec = parseFloat(items[ti].getAttribute('data-time'));
          if (Number.isFinite(lSec) && lSec * 1000 <= lineTimeMs) {
            centerIdx = ti;
          } else if (Number.isFinite(lSec)) {
            break;
          }
        }
      }

      var winStart = Math.max(0, centerIdx - 10);
      var winEnd = Math.min(items.length - 1, centerIdx + 14);
      var minPrefWin = 0;
      for (var p = 0; p < winStart; p++) {
        if (items[p].__md3eYrcSig === sig && typeof items[p].__md3eYrcIdx === 'number') {
          minPrefWin = Math.max(minPrefWin, items[p].__md3eYrcIdx + 1);
        }
      }
      for (var wi = winStart; wi <= winEnd; wi++) {
        var wr = hydrateSingleLine(items[wi], sig, offsetMs, usedMap, minPrefWin, lrcOffsetMs);
        minPrefWin = wr.nextMinIdx;
        if (wr.hydrated) hydratedCount++;
      }

      var remaining = [];
      for (var ri = 0; ri < items.length; ri++) {
        if (ri >= winStart && ri <= winEnd) continue;
        if (items[ri].__md3eYrcSig !== sig || !items[ri].querySelector('.md3e-yrc-line')) {
          remaining.push(ri);
        }
      }
      if (remaining.length > 0) {
        var cursor = 0;
        var processBatch = function () {
          hydrateBatchTimer = null;
          if (!isVinylGlassEnabled() || ul.isConnected === false || observedLyricUl !== ul || activeYrcSig !== sig) return;
          var anchorBefore = (!userScrollActive && !ul.__md3eIsGliding && activeLineEl && activeLineEl.isConnected !== false && typeof activeLineEl.getBoundingClientRect === 'function')
            ? activeLineEl.getBoundingClientRect().top
            : null;
          var endCursor = Math.min(remaining.length, cursor + 20);
          var batchHydrated = 0;
          withSuppressedLyricObserver(function () {
            for (; cursor < endCursor; cursor++) {
              var idx = remaining[cursor];
              var br = hydrateSingleLine(items[idx], sig, offsetMs, usedMap, 0, lrcOffsetMs);
              if (br.hydrated) batchHydrated++;
            }
          });
          if (batchHydrated > 0) {
            ul.__md3eLineEntriesSig = '';
            ul.__md3eEntriesDirty = true;
            if (anchorBefore !== null && activeLineEl && activeLineEl.isConnected !== false) {
              var anchorAfter = activeLineEl.getBoundingClientRect().top;
              var drift = anchorAfter - anchorBefore;
              if (Math.abs(drift) >= 0.5) {
                setUlScrollTop(ul, Math.max(0, Math.round((ul.scrollTop || 0) + drift)));
              }
            }
            if (ul.scrollHeight > 0) ul.__md3eLastScrollHeight = ul.scrollHeight;
          }
          if (cursor < remaining.length) {
            hydrateBatchTimer = setTimeout(processBatch, 24);
            if (hydrateBatchTimer && typeof hydrateBatchTimer.unref === 'function') hydrateBatchTimer.unref();
          } else {
            ul.__md3eHydratedSig = sig;
            ul.__md3eHydratedCount = items.length;
          }
        };
        hydrateBatchTimer = setTimeout(processBatch, 24);
        if (hydrateBatchTimer && typeof hydrateBatchTimer.unref === 'function') hydrateBatchTimer.unref();
      } else {
        ul.__md3eHydratedSig = sig;
        ul.__md3eHydratedCount = items.length;
      }
    }

    if (hydratedCount > 0) {
      ul.__md3eLineEntriesSig = '';
      ul.__md3eEntriesDirty = true;
    }
    return hydratedCount + alreadyHydratedCount;
  }

  function stopWaapiAnim(w) {
    if (!w) return;
    if (w.clipAnim) {
      try { if (typeof w.clipAnim.cancel === 'function') w.clipAnim.cancel(); } catch (e) {}
      w.clipAnim = null;
    }
    if (w.fillAnim) {
      try { if (typeof w.fillAnim.cancel === 'function') w.fillAnim.cancel(); } catch (e) {}
      w.fillAnim = null;
    }
    w.waapiActive = false;
    if (w.el && w.el.classList) {
      w.el.classList.remove('md3e-waapi-sweep');
    }
  }

  function detachWaapiSweep(w) {
    if (!w) return;
    stopWaapiAnim(w);
    if (w.clipEl && w.clipEl.parentNode === w.el && typeof w.el.removeChild === 'function') {
      try { w.el.removeChild(w.clipEl); } catch (e) {}
    }
    w.clipEl = null;
    w.fillEl = null;
  }

  function ensureWordWaapiSpans(w) {
    if (!w || !w.el || typeof w.el.animate !== 'function' ||
        typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return false;
    }
    if (w.clipEl && w.fillEl && w.clipEl.parentNode === w.el) {
      return true;
    }
    var clipEl = document.createElement('span');
    clipEl.className = 'md3e-yrc-clip';
    if (typeof clipEl.setAttribute === 'function') {
      clipEl.setAttribute('aria-hidden', 'true');
    }
    var fillEl = document.createElement('span');
    fillEl.className = 'md3e-yrc-fill';
    fillEl.textContent = w.text != null ? w.text : (w.el.getAttribute ? (w.el.getAttribute('data-text') || '') : '');
    if (typeof clipEl.appendChild !== 'function' || typeof w.el.appendChild !== 'function' ||
        typeof clipEl.animate !== 'function' || typeof fillEl.animate !== 'function') {
      return false;
    }
    clipEl.appendChild(fillEl);
    w.el.appendChild(clipEl);
    w.clipEl = clipEl;
    w.fillEl = fillEl;
    return true;
  }

  function prepareLineWaapiSpans(words) {
    if (!words || !words.length) return;
    for (var k = 0; k < words.length; k++) {
      var wk = words[k];
      if (wk && !wk.cachedW && wk.el && typeof wk.el.offsetWidth === 'number' && wk.el.offsetWidth > 0) {
        wk.cachedW = wk.el.offsetWidth;
      }
    }
    for (var i = 0; i < words.length; i++) {
      ensureWordWaapiSpans(words[i]);
    }
  }

  function bindActiveWords(words) {
    activeWords = (words && words.length > 0) ? words : null;
    activeFirstUnsungIdx = 0;
    activeLineAllSung = false;
    lastWordUpdateTimeMs = -Infinity;
    if (activeWords) {
      prepareLineWaapiSpans(activeWords);
    }
  }

  function pauseActiveWaapiSweeps() {
    if (!activeWords || !activeWords.length) return;
    for (var i = 0; i < activeWords.length; i++) {
      var w = activeWords[i];
      if (w.waapiActive && w.clipAnim && w.fillAnim) {
        try {
          if (typeof w.clipAnim.pause === 'function') w.clipAnim.pause();
          if (typeof w.fillAnim.pause === 'function') w.fillAnim.pause();
        } catch (e) {}
      }
    }
  }

  function syncWaapiSweep(w, elapsedMs, running, forceSync) {
    if (!ensureWordWaapiSpans(w)) {
      return false;
    }
    var dur = Math.max(16, w.durMs);
    var clampedElapsed = Math.max(0, Math.min(dur, elapsedMs));

    if (!w.waapiActive || !w.clipAnim || !w.fillAnim) {
      stopWaapiAnim(w);
      var opts = { duration: dur, easing: 'linear', fill: 'forwards' };
      var wordW = (w.cachedW > 0) ? w.cachedW : ((w.el && typeof w.el.offsetWidth === 'number' && w.el.offsetWidth > 0) ? (w.cachedW = w.el.offsetWidth) : 0);
      var clipStart = wordW > 0 ? ('translate3d(-' + Math.round(wordW + 20) + 'px, 0, 0)') : 'translate3d(-100%, 0, 0)';
      var fillStart = wordW > 0 ? ('translate3d(' + Math.round(wordW + 20) + 'px, 0, 0)') : 'translate3d(100%, 0, 0)';
      var clipAnim = w.clipEl.animate(
        [{ transform: clipStart }, { transform: 'translate3d(0%, 0, 0)' }],
        opts
      );
      var fillAnim = w.fillEl.animate(
        [{ transform: fillStart }, { transform: 'translate3d(0%, 0, 0)' }],
        opts
      );
      if (!clipAnim || !fillAnim) {
        stopWaapiAnim(w);
        return false;
      }
      try {
        if (!running) {
          if (typeof clipAnim.pause === 'function') clipAnim.pause();
          if (typeof fillAnim.pause === 'function') fillAnim.pause();
        }
        clipAnim.currentTime = clampedElapsed;
        fillAnim.currentTime = clampedElapsed;
      } catch (e) {}
      w.clipAnim = clipAnim;
      w.fillAnim = fillAnim;
      w.waapiActive = true;
      if (w.el.classList) w.el.classList.add('md3e-waapi-sweep');
      return true;
    }

    try {
      if (!running) {
        if (typeof w.clipAnim.pause === 'function') w.clipAnim.pause();
        if (typeof w.fillAnim.pause === 'function') w.fillAnim.pause();
        if (forceSync || (typeof w.clipAnim.currentTime === 'number' && Math.abs(w.clipAnim.currentTime - clampedElapsed) > 2)) {
          w.clipAnim.currentTime = clampedElapsed;
          w.fillAnim.currentTime = clampedElapsed;
        }
      } else {
        if (w.clipAnim.playState === 'paused') {
          if (typeof w.clipAnim.play === 'function') w.clipAnim.play();
          if (typeof w.fillAnim.play === 'function') w.fillAnim.play();
        }
        if (typeof w.clipAnim.currentTime === 'number') {
          var waapiDrift = clampedElapsed - w.clipAnim.currentTime;
          if (forceSync || waapiDrift > 75 || waapiDrift < -90) {
            w.clipAnim.currentTime = clampedElapsed;
            w.fillAnim.currentTime = clampedElapsed;
          }
        }
      }
    } catch (e) {}
    return true;
  }

  function resetWordStates(words) {
    activeLineAllSung = false;
    if (words === activeWords) {
      activeFirstUnsungIdx = 0;
      lastWordUpdateTimeMs = -Infinity;
    }
    if (!words) return;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      w.cachedW = 0;
      if (w.waapiActive || w.clipEl || w.clipAnim || w.fillAnim) {
        detachWaapiSweep(w);
      }
      if (w.state !== 0 || w.lastP !== -1 || w.lastLong || w.lastMpStr) {
        w.state = 0;
        w.lastP = -1;
        w.lastMpStr = '';
        w.lastLong = false;
        w.el.classList.remove('is-singing', 'is-sung', 'is-long-hold', 'md3e-waapi-sweep');
        w.el.style.removeProperty('--md3e-mp');
        w.el.style.transform = '';
      }
    }
  }

  function sweepWordArray(words, tMs, running, isPerf, cfg, opts) {
    var startIdx = (opts && opts.startIdx > 0 && opts.startIdx <= words.length) ? opts.startIdx : 0;
    if (startIdx > 0 && (words[0].state !== 2 || words[startIdx - 1].state !== 2)) {
      startIdx = 0;
    }
    var allowPulse = Boolean(opts && opts.pulseAudio && cfg && cfg.bgAudioReactive && MD3E.BgManager && typeof MD3E.BgManager.pulseAudioImpulse === 'function');
    var forceWordSync = Boolean(opts && opts.forceSync);
    var allSung = true;
    var anySinging = false;
    var allWaapi = true;
    var nextStartMs = Infinity;
    var nextEventMs = Infinity;
    var nextFirstUnsungIdx = startIdx;

    for (var i = startIdx; i < words.length; i++) {
      var w = words[i];
      if (tMs < w.startMs) {
        allSung = false;
        if (w.startMs < nextStartMs) nextStartMs = w.startMs;
        if (w.startMs < nextEventMs) nextEventMs = w.startMs;
        if (w.waapiActive || w.clipAnim || w.fillAnim) {
          stopWaapiAnim(w);
        }
        if (w.state !== 0 || w.lastP !== -1 || w.lastLong || w.lastMpStr) {
          w.state = 0;
          w.lastP = -1;
          w.lastMpStr = '';
          w.lastLong = false;
          w.el.classList.remove('is-singing', 'is-sung', 'is-long-hold', 'md3e-waapi-sweep');
          w.el.style.removeProperty('--md3e-mp');
          w.el.style.transform = '';
        }
      } else if (tMs >= w.endMs) {
        if (w.waapiActive || w.clipAnim || w.fillAnim) {
          stopWaapiAnim(w);
        }
        if (w.state !== 2) {
          w.state = 2;
          w.lastP = 1;
          w.lastMpStr = '';
          w.lastLong = false;
          w.el.classList.remove('is-singing', 'is-long-hold', 'md3e-waapi-sweep');
          w.el.classList.add('is-sung');
          w.el.style.removeProperty('--md3e-mp');
          w.el.style.transform = '';
        }
        if (i === nextFirstUnsungIdx) {
          nextFirstUnsungIdx++;
        }
      } else {
        allSung = false;
        anySinging = true;
        var p = Math.min(1, Math.max(0, (tMs - w.startMs) / w.durMs));
        var wasNotSinging = w.state === 0;
        var usedWaapi = syncWaapiSweep(w, tMs - w.startMs, running, forceWordSync);
        if (usedWaapi) {
          w.lastP = p;
          if (w.state !== 1) {
            w.state = 1;
            w.el.classList.remove('is-sung', 'is-long-hold');
            w.el.classList.add('is-singing');
            if (wasNotSinging && allowPulse) {
              MD3E.BgManager.pulseAudioImpulse(w.durMs >= 650 ? 0.65 : 0.42);
            }
          }
          if (w.lastMpStr) {
            w.lastMpStr = '';
            w.el.style.removeProperty('--md3e-mp');
          }
          if (w.endMs < nextEventMs) nextEventMs = w.endMs;
          continue;
        }
        allWaapi = false;
        var wordMinDelta = isPerf ? (w.durMs < 420 ? 0.045 : 0.028) : 0.022;
        if (w.state === 1 && Math.abs(p - w.lastP) < wordMinDelta) continue;
        w.lastP = p;
        if (w.state !== 1) {
          w.state = 1;
          w.el.classList.remove('is-sung', 'is-long-hold');
          w.el.classList.add('is-singing');
          if (wasNotSinging && allowPulse) {
            MD3E.BgManager.pulseAudioImpulse(w.durMs >= 650 ? 0.65 : 0.42);
          }
        }
        var mpStr = isPerf ? ((Math.round((86 - p * 86) * 2) / 2) + '%') : ((86 - p * 86).toFixed(1) + '%');
        if (mpStr !== w.lastMpStr) {
          w.lastMpStr = mpStr;
          w.el.style.setProperty('--md3e-mp', mpStr);
        }
      }
    }

    return {
      allSung: allSung,
      anySinging: anySinging,
      nextStartMs: nextStartMs,
      allWaapi: anySinging && allWaapi,
      nextEventMs: nextEventMs,
      nextFirstUnsungIdx: nextFirstUnsungIdx
    };
  }

  function clearOverlapDuetLines() {
    for (var i = 0; i < activeOverlapLineEls.length; i++) {
      var el = activeOverlapLineEls[i];
      if (!el) continue;
      if (el.classList) el.classList.remove('md3e-duet-overlap');
      if (typeof el.removeAttribute === 'function') el.removeAttribute('data-md3e-overlap');
      if (el.__md3eYrcWords && el !== activeLineEl) resetWordStates(el.__md3eYrcWords);
      if (el.__md3eBgWords && el !== activeLineEl) resetWordStates(el.__md3eBgWords);
    }
    activeOverlapLineEls = [];
  }

  function sweepOverlapDuetLines(tMs, running, isPerf, cfg, forceSync) {
    var emptyOv = { anyActive: false, allSung: true, anySinging: false, allWaapi: true, nextStartMs: Infinity, nextEventMs: Infinity };
    var ul = (activeLineEl && activeLineEl.parentElement) || ttmlMountEl;
    if (!ul || !ul.classList || !ul.classList.contains('md3e-ttml-stage') ||
        !activeTtmlData || (!activeTtmlData.hasDuet && !activeTtmlData.hasOverlap && !activeTtmlData.hasBgVocals) ||
        (activeTtmlData.hasDuet && !activeTtmlData.hasOverlap && !activeTtmlData.hasBgVocals && cfg && cfg.lyricDuetAlign === false)) {
      if (activeOverlapLineEls.length) clearOverlapDuetLines();
      return emptyOv;
    }
    var entries = getLineEntries(ul);
    var idx = typeof ul.__md3eClockIdx === 'number' ? ul.__md3eClockIdx : -1;
    if (!entries.length || idx < 0) {
      if (activeOverlapLineEls.length) clearOverlapDuetLines();
      return emptyOv;
    }
    var nextOverlaps = [];
    var scanFrom = Math.max(0, idx - 8);
    var scanTo = Math.min(entries.length - 1, idx + 4);
    for (var s = scanFrom; s <= scanTo; s++) {
      var adj = entries[s];
      if (!adj || !adj.el || adj.el === activeLineEl) continue;
      var adjEnd = Number(adj.el.__md3eLineEndMs) || 0;
      if (adj.el.__md3eBgWords && adj.el.__md3eBgWords.length > 0) {
        var lastBgEnd = adj.el.__md3eBgWords[adj.el.__md3eBgWords.length - 1].endMs;
        if (lastBgEnd > adjEnd) adjEnd = lastBgEnd;
      }
      if (adj.el.__md3eYrcWords && adj.el.__md3eYrcWords.length > 0) {
        var lastMainEnd = adj.el.__md3eYrcWords[adj.el.__md3eYrcWords.length - 1].endMs;
        if (lastMainEnd > adjEnd) adjEnd = lastMainEnd;
      }
      if (adj.startMs <= tMs + 40 && adjEnd > tMs - 60 && (adj.el.__md3eYrcWords || adj.el.__md3eBgWords)) {
        nextOverlaps.push(adj.el);
      }
    }
    for (var p = 0; p < activeOverlapLineEls.length; p++) {
      var oldEl = activeOverlapLineEls[p];
      if (nextOverlaps.indexOf(oldEl) === -1) {
        if (oldEl.classList) oldEl.classList.remove('md3e-duet-overlap');
        if (typeof oldEl.removeAttribute === 'function') oldEl.removeAttribute('data-md3e-overlap');
        if (oldEl !== activeLineEl) {
          if (oldEl.__md3eYrcWords) resetWordStates(oldEl.__md3eYrcWords);
          if (oldEl.__md3eBgWords) resetWordStates(oldEl.__md3eBgWords);
        }
      }
    }
    var ovAllSung = true;
    var ovAnySinging = false;
    var ovAllWaapi = true;
    var ovNextStartMs = Infinity;
    var ovNextEventMs = Infinity;
    for (var n = 0; n < nextOverlaps.length; n++) {
      var ovEl = nextOverlaps[n];
      var isNewlyAdded = activeOverlapLineEls.indexOf(ovEl) === -1;
      if (ovEl.classList && !ovEl.classList.contains('md3e-duet-overlap')) {
        ovEl.classList.add('md3e-duet-overlap');
      }
      if (typeof ovEl.setAttribute === 'function' && ovEl.getAttribute('data-md3e-overlap') !== '1') {
        ovEl.setAttribute('data-md3e-overlap', '1');
      }
      if (isNewlyAdded) {
        if (ovEl.__md3eYrcWords) prepareLineWaapiSpans(ovEl.__md3eYrcWords);
        if (ovEl.__md3eBgWords) prepareLineWaapiSpans(ovEl.__md3eBgWords);
      }
      if (ovEl.__md3eYrcWords) {
        var ovMainRes = sweepWordArray(ovEl.__md3eYrcWords, tMs, running, isPerf, cfg, { startIdx: 0, pulseAudio: false, forceSync: Boolean(forceSync) });
        if (!ovMainRes.allSung) ovAllSung = false;
        if (ovMainRes.anySinging) ovAnySinging = true;
        if (!ovMainRes.allWaapi) ovAllWaapi = false;
        if (ovMainRes.nextStartMs < ovNextStartMs) ovNextStartMs = ovMainRes.nextStartMs;
        if (ovMainRes.nextEventMs < ovNextEventMs) ovNextEventMs = ovMainRes.nextEventMs;
      }
      if (ovEl.__md3eBgWords && (!cfg || cfg.lyricBgVocals !== false)) {
        var ovBgRes = sweepWordArray(ovEl.__md3eBgWords, tMs, running, isPerf, cfg, { startIdx: 0, pulseAudio: false, forceSync: Boolean(forceSync) });
        if (!ovBgRes.allSung) ovAllSung = false;
        if (ovBgRes.anySinging) ovAnySinging = true;
        if (!ovBgRes.allWaapi) ovAllWaapi = false;
        if (ovBgRes.nextStartMs < ovNextStartMs) ovNextStartMs = ovBgRes.nextStartMs;
        if (ovBgRes.nextEventMs < ovNextEventMs) ovNextEventMs = ovBgRes.nextEventMs;
      }
    }
    activeOverlapLineEls = nextOverlaps;
    if (ul.__md3eOverlapClamped && nextOverlaps.length === 0 && !userScrollActive && activeLineEl && ul.clientHeight > 40) {
      ul.__md3eOverlapClamped = false;
      var recenterTop = getLineCenterScrollTop(ul, activeLineEl);
      if (Math.abs((ul.scrollTop || 0) - recenterTop) > 6) {
        if (typeof ul.__md3eGlideTo === 'function') ul.__md3eGlideTo(recenterTop, 520);
        else setUlScrollTop(ul, recenterTop);
      }
    }
    return {
      anyActive: nextOverlaps.length > 0,
      allSung: ovAllSung,
      anySinging: ovAnySinging,
      allWaapi: ovAllWaapi,
      nextStartMs: ovNextStartMs,
      nextEventMs: ovNextEventMs
    };
  }

  function updateWordsForCurrentLine(tMs, forceSync) {
    var cfg = peekConfig();
    var hasMain = Boolean(activeWords && activeWords.length);
    var hasBg = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0 && (!cfg || cfg.lyricBgVocals !== false));
    var ttmlOn = isTtmlStageActive();
    if (!hasMain && !hasBg && !ttmlOn) {
      return { allSung: false, anySinging: false, nextStartMs: Infinity, allWaapi: false, nextEventMs: Infinity };
    }
    var running = isPlaybackRunning();
    if (forceSync) {
      activeFirstUnsungIdx = 0;
      activeLineAllSung = false;
    } else if (tMs < lastWordUpdateTimeMs) {
      if (running && (lastWordUpdateTimeMs - tMs) < 450) {
        tMs = lastWordUpdateTimeMs;
      } else {
        activeFirstUnsungIdx = 0;
        activeLineAllSung = false;
      }
    }
    lastWordUpdateTimeMs = tMs;
    var isPerf = (!cfg || cfg.perfBoost !== false);

    if (activeLineAllSung && hasMain && !hasBg && tMs >= activeWords[activeWords.length - 1].endMs) {
      var fastOv = sweepOverlapDuetLines(tMs, running, isPerf, cfg, forceSync);
      if (!fastOv.anyActive || fastOv.allSung) {
        return { allSung: true, anySinging: false, nextStartMs: Infinity, allWaapi: false, nextEventMs: Infinity };
      }
      activeLineAllSung = false;
      return {
        allSung: false,
        anySinging: fastOv.anySinging,
        nextStartMs: fastOv.nextStartMs,
        allWaapi: fastOv.allWaapi,
        nextEventMs: fastOv.nextEventMs
      };
    }

    var res = hasMain
      ? sweepWordArray(activeWords, tMs, running, isPerf, cfg, {
          startIdx: activeFirstUnsungIdx,
          pulseAudio: Boolean(cfg && cfg.bgAudioReactive && cfg.motionIntensity !== 'reduced'),
          forceSync: Boolean(forceSync)
        })
      : { allSung: true, anySinging: false, nextStartMs: Infinity, nextFirstUnsungIdx: 0, allWaapi: true, nextEventMs: Infinity };
    activeFirstUnsungIdx = res.nextFirstUnsungIdx;
    activeLineAllSung = res.allSung;

    if (hasBg) {
      var bgRes = sweepWordArray(activeLineEl.__md3eBgWords, tMs, running, isPerf, cfg, {
        startIdx: 0,
        pulseAudio: false,
        forceSync: Boolean(forceSync)
      });
      if (!bgRes.allSung) {
        res.allSung = false;
        activeLineAllSung = false;
        if (bgRes.anySinging) res.anySinging = true;
        if (!bgRes.allWaapi) res.allWaapi = false;
        if (bgRes.nextStartMs < res.nextStartMs) res.nextStartMs = bgRes.nextStartMs;
        if (bgRes.nextEventMs < res.nextEventMs) res.nextEventMs = bgRes.nextEventMs;
      }
    }

    var ovRes = sweepOverlapDuetLines(tMs, running, isPerf, cfg, forceSync);
    if (ovRes.anyActive && !ovRes.allSung) {
      res.allSung = false;
      activeLineAllSung = false;
      if (ovRes.anySinging) res.anySinging = true;
      if (!ovRes.allWaapi) res.allWaapi = false;
      if (ovRes.nextStartMs < res.nextStartMs) res.nextStartMs = ovRes.nextStartMs;
      if (ovRes.nextEventMs < res.nextEventMs) res.nextEventMs = ovRes.nextEventMs;
    }

    return {
      allSung: res.allSung,
      anySinging: res.anySinging,
      nextStartMs: res.nextStartMs,
      allWaapi: res.allWaapi,
      nextEventMs: res.nextEventMs
    };
  }

  function getLineEntries(ul) {
    if (!ul) return [];
    if (!ul.__md3eEntriesDirty && ul.__md3eLineEntries && ul.children && ul.children.length === ul.__md3eCachedChildCount) {
      return ul.__md3eLineEntries;
    }
    var lines = ul.querySelectorAll('li.line, .lyric-line');
    var firstDt = lines.length ? (lines[0].getAttribute('data-time') || '') : '';
    var lastDt = lines.length ? (lines[lines.length - 1].getAttribute('data-time') || '') : '';
    var yrcCount = ul.querySelectorAll('li.line.md3e-has-yrc').length;
    var sig = lines.length + '|' + firstDt + '|' + lastDt + '|' + yrcCount;
    if (!ul.__md3eEntriesDirty && ul.__md3eLineEntriesSig === sig && ul.__md3eLineEntries) {
      return ul.__md3eLineEntries;
    }
    var entries = [];
    var prevMs = -Infinity;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var sec = parseFloat(line.getAttribute('data-time'));
      var ms = Number.isFinite(line.__md3eYrcStartMs) ? line.__md3eYrcStartMs : (Number.isFinite(sec) ? sec * 1000 : NaN);
      if (Number.isFinite(ms)) {
        if (ms < prevMs) ms = prevMs;
        prevMs = ms;
        entries.push({ el: line, startMs: ms, idx: i });
      }
    }
    ul.__md3eLineNodes = lines;
    ul.__md3eLineEntries = entries;
    ul.__md3eLineEntriesSig = sig;
    ul.__md3eCachedChildCount = ul.children ? ul.children.length : -1;
    ul.__md3eEntriesDirty = false;
    return entries;
  }

  function drainOwnLyricMutations() {
    if (lyricObserver && typeof lyricObserver.takeRecords === 'function') {
      try { lyricObserver.takeRecords(); } catch (e) {}
    }
  }

  function setLineActiveMark(el, on) {
    if (!el) return;
    if (el.classList) {
      el.classList.toggle('md3e-active', Boolean(on));
    }
    if (on) {
      if (typeof el.setAttribute === 'function') el.setAttribute('data-md3e-active', '1');
    } else if (typeof el.removeAttribute === 'function') {
      el.removeAttribute('data-md3e-active');
    }
  }

  function applyNearClassesForRange(lines, activeIdx, fromIdx, toIdx) {
    var start = Math.max(0, fromIdx);
    var end = Math.min(lines.length - 1, toIdx);
    for (var j = start; j <= end; j++) {
      var el = lines[j];
      var dist = activeIdx === -1 ? 99 : Math.abs(j - activeIdx);
      el.classList.toggle('md3e-near-1', dist === 1);
      el.classList.toggle('md3e-near-2', dist === 2);
      el.classList.toggle('md3e-near-3', dist === 3);
      el.classList.toggle('md3e-near-4', dist === 4);
      el.classList.toggle('md3e-near-5', dist === 5);
      el.classList.toggle('md3e-near-6', dist === 6);
      el.classList.toggle('md3e-past', activeIdx !== -1 && j < activeIdx);
      if (dist >= 1 && dist <= 6) {
        var nearStr = String(dist);
        if (typeof el.setAttribute === 'function' && (typeof el.getAttribute !== 'function' || el.getAttribute('data-md3e-near') !== nearStr)) {
          el.setAttribute('data-md3e-near', nearStr);
        }
      } else if (typeof el.removeAttribute === 'function') {
        if (typeof el.getAttribute !== 'function' || el.getAttribute('data-md3e-near') !== null) {
          el.removeAttribute('data-md3e-near');
        }
      }
    }
  }

  function updateLineFocusClasses(ul, preferredActiveEl) {
    if (!ul) return;
    var lines = (!ul.__md3eEntriesDirty && ul.__md3eLineNodes && ul.children && ul.children.length === ul.__md3eCachedChildCount)
      ? ul.__md3eLineNodes
      : ul.querySelectorAll('li.line, .lyric-line');
    var activeIdx = -1;
    var nextActiveEl = null;
    var isClockDriven = Boolean(
      (isLiveClockActive() || hasClockGraceAuthority()) &&
      ul.classList && ul.classList.contains('md3e-clock-driven')
    );

    if (preferredActiveEl) {
      for (var pIdx = 0; pIdx < lines.length; pIdx++) {
        if (lines[pIdx] === preferredActiveEl) {
          activeIdx = pIdx;
          nextActiveEl = preferredActiveEl;
          break;
        }
      }
    }
    // Prioritize clock-authoritative .md3e-active / data-md3e-active when clock-driven, then .current, then .selected
    if (!nextActiveEl && isClockDriven) {
      for (var c = 0; c < lines.length; c++) {
        if (lines[c].classList.contains('md3e-active') ||
            (typeof lines[c].getAttribute === 'function' && lines[c].getAttribute('data-md3e-active') === '1')) {
          activeIdx = c;
          nextActiveEl = lines[c];
          break;
        }
      }
    }
    if (!nextActiveEl) {
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].classList.contains('current')) {
          activeIdx = i;
          nextActiveEl = lines[i];
          break;
        }
      }
    }
    if (!nextActiveEl) {
      for (var s = 0; s < lines.length; s++) {
        if (lines[s].classList.contains('selected')) {
          activeIdx = s;
          nextActiveEl = lines[s];
          break;
        }
      }
    }

    if (nextActiveEl) {
      withSuppressedLyricObserver(function () {
        for (var k = 0; k < lines.length; k++) {
          if (lines[k] !== nextActiveEl && lines[k].classList &&
              (lines[k].classList.contains('md3e-active') ||
               (typeof lines[k].getAttribute === 'function' && lines[k].getAttribute('data-md3e-active') === '1'))) {
            setLineActiveMark(lines[k], false);
          }
        }
        if ((nextActiveEl.classList && !nextActiveEl.classList.contains('md3e-active')) ||
            (typeof nextActiveEl.setAttribute === 'function' && nextActiveEl.getAttribute('data-md3e-active') !== '1')) {
          setLineActiveMark(nextActiveEl, true);
        }
        if (nextActiveEl.__md3eYrcWords && activeYrcSig && nextActiveEl.__md3eYrcSig === activeYrcSig &&
            nextActiveEl.__md3eYrcBlockedSig !== activeYrcSig) {
          if (typeof nextActiveEl.querySelector === 'function' && !nextActiveEl.querySelector('.md3e-yrc-line')) {
            nextActiveEl.__md3eYrcWords = null;
            nextActiveEl.__md3eYrcSig = '';
            nextActiveEl.__md3eYrcLineKey = '';
            setLineHasYrcMark(nextActiveEl, false);
          } else {
            setLineHasYrcMark(nextActiveEl, true);
          }
        }
      });
    }

    var prevIdx = typeof ul.__md3eLastActiveIdx === 'number' ? ul.__md3eLastActiveIdx : -99;
    var nearLost = Boolean(
      (activeIdx > 0 && lines[activeIdx - 1] && lines[activeIdx - 1].classList && !lines[activeIdx - 1].classList.contains('md3e-near-1')) ||
      (activeIdx >= 0 && activeIdx + 1 < lines.length && lines[activeIdx + 1] && lines[activeIdx + 1].classList && !lines[activeIdx + 1].classList.contains('md3e-near-1'))
    );
    if (prevIdx !== activeIdx || ul.__md3eLastLineCount !== lines.length || nearLost) {
      withSuppressedLyricObserver(function () {
        if (nearLost || ul.__md3eLastLineCount !== lines.length || prevIdx < 0 || activeIdx < 0 || Math.abs(prevIdx - activeIdx) > 12) {
          applyNearClassesForRange(lines, activeIdx, 0, lines.length - 1);
        } else {
          applyNearClassesForRange(lines, activeIdx, prevIdx - 6, prevIdx + 6);
          applyNearClassesForRange(lines, activeIdx, activeIdx - 6, activeIdx + 6);
        }
      });
      ul.__md3eLastActiveIdx = activeIdx;
      ul.__md3eLastLineCount = lines.length;
    }

    if (nextActiveEl !== activeLineEl) {
      var prevLineEl = activeLineEl;
      if (nextActiveEl && nextActiveEl.__md3eResetTimer) {
        clearTimeout(nextActiveEl.__md3eResetTimer);
        nextActiveEl.__md3eResetTimer = null;
      }
      var isTtmlMultiLayerStage = Boolean(
        ul && ul.classList && ul.classList.contains('md3e-ttml-stage') &&
        activeTtmlData && (activeTtmlData.hasDuet || activeTtmlData.hasOverlap || activeTtmlData.hasBgVocals)
      );
      var nextStartMs = (nextActiveEl && typeof nextActiveEl.getAttribute === 'function')
        ? (parseFloat(nextActiveEl.getAttribute('data-time')) * 1000)
        : NaN;
      var overlapCutoffMs = isFinite(nextStartMs) ? (nextStartMs + 120) : (getWordTimeMs() + 120);
      var keepPrevAsOverlap = Boolean(
        isTtmlMultiLayerStage &&
        prevLineEl && Number(prevLineEl.__md3eLineEndMs) > overlapCutoffMs &&
        (prevLineEl.__md3eYrcWords || prevLineEl.__md3eBgWords)
      );
      if (keepPrevAsOverlap) {
        if (prevLineEl.classList) prevLineEl.classList.add('md3e-duet-overlap');
        if (typeof prevLineEl.setAttribute === 'function') prevLineEl.setAttribute('data-md3e-overlap', '1');
        if (activeOverlapLineEls.indexOf(prevLineEl) === -1) activeOverlapLineEls.push(prevLineEl);
      } else if (prevLineEl && (prevLineEl.__md3eYrcWords || prevLineEl.__md3eBgWords)) {
        var leavingWords = prevLineEl.__md3eYrcWords;
        if (leavingWords) {
          for (var lw = 0; lw < leavingWords.length; lw++) {
            var lWord = leavingWords[lw];
            if (lWord.waapiActive || lWord.clipAnim || lWord.fillAnim) {
              stopWaapiAnim(lWord);
            }
            if (lWord.state !== 0 || lWord.lastP !== -1 || lWord.lastLong || lWord.lastMpStr) {
              lWord.state = 0;
              lWord.lastP = -1;
              lWord.lastMpStr = '';
              lWord.lastLong = false;
              lWord.el.classList.remove('is-singing', 'is-sung', 'is-long-hold', 'md3e-waapi-sweep');
              lWord.el.style.removeProperty('--md3e-mp');
              lWord.el.style.transform = '';
            }
          }
        }
        if (prevLineEl.__md3eBgWords) {
          resetWordStates(prevLineEl.__md3eBgWords);
        }
        (function (leavingEl) {
          if (leavingEl.__md3eResetTimer) {
            clearTimeout(leavingEl.__md3eResetTimer);
            leavingEl.__md3eResetTimer = null;
          }
          var resetTimer = setTimeout(function () {
            if (leavingEl) leavingEl.__md3eResetTimer = null;
            if (leavingEl && leavingEl !== activeLineEl && activeOverlapLineEls.indexOf(leavingEl) === -1) {
              if (leavingEl.__md3eYrcWords) resetWordStates(leavingEl.__md3eYrcWords);
              if (leavingEl.__md3eBgWords) resetWordStates(leavingEl.__md3eBgWords);
            }
          }, 700);
          leavingEl.__md3eResetTimer = resetTimer;
          if (resetTimer && typeof resetTimer.unref === 'function') resetTimer.unref();
        })(prevLineEl);
      }
      activeLineEl = nextActiveEl;
      activeLineActivatedPerf = nowMs();
      activeLineAllSung = false;
      activeFirstUnsungIdx = 0;
      lastWordUpdateTimeMs = -Infinity;
      forceWordTick = true;
      if (activeLineEl && parsedYrcCache.length > 0 && activeYrcSig && activeLineEl.__md3eYrcBlockedSig !== activeYrcSig) {
        var needsFocusHydrate = !activeLineEl.__md3eYrcWords || activeLineEl.__md3eYrcSig !== activeYrcSig ||
          (activeLineEl.__md3eYrcLineKey && activeLineEl.__md3eYrcLineKey !== getLineContentKey(activeLineEl, activeYrcSig));
        if (needsFocusHydrate) {
          var focusHydrateRes = withSuppressedLyricObserver(function () {
            return hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(ul, activeYrcSig), 0, activeYrcLrcOffsetMs);
          });
          if (focusHydrateRes && focusHydrateRes.hydrated) {
            lastFocusHydratedActive = true;
          }
        }
      }
      bindActiveWords(activeLineEl && activeLineEl.__md3eYrcWords);

      if (activeLineEl) {
        var tNow = nowMs();
        if (!hasNativeProgress || (isPlaybackRunning() && (tNow - lastNativeProgressPerf) > 3000)) {
          var fallbackMs = (activeWords && activeWords.length > 0 && Number.isFinite(activeWords[0].startMs))
            ? activeWords[0].startMs
            : (Number.isFinite(activeLineEl.__md3eYrcStartMs)
              ? activeLineEl.__md3eYrcStartMs
              : parseFloat(activeLineEl.getAttribute('data-time')) * 1000);
          if (Number.isFinite(fallbackMs)) {
            var userOffMs = isTtmlStageActive() ? ttmlUserOffsetMs : activeUserOffsetMs;
            clockBaseMs = Math.max(0, fallbackMs - freeStartTimeMs - userOffMs);
            clockBasePerf = tNow;
          }
        }
        if (activeWords && activeWords.length > 0) {
          updateWordsForCurrentLine(getWordTimeMs());
        }
      }
    } else if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
      bindActiveWords(activeLineEl.__md3eYrcWords);
      updateWordsForCurrentLine(getWordTimeMs());
    }
  }

  function syncActiveLineFromClock(ul, opts) {
    if (!ul) return false;
    var hasExplicitTime = opts && Number.isFinite(opts.timeMs);
    if (!hasExplicitTime && !isLiveClockActive()) {
      if (!hasClockGraceAuthority() && ul.classList && ul.classList.contains('md3e-clock-driven')) {
        ul.classList.remove('md3e-clock-driven');
      }
      return false;
    }

    var entries = getLineEntries(ul);
    if (!entries.length) return false;

    var tMs = hasExplicitTime ? opts.timeMs : getLineTimeMs();
    var targetIdx = -1;
    var curIdx = typeof ul.__md3eClockIdx === 'number' ? ul.__md3eClockIdx : -1;

    if (curIdx >= 0 && curIdx < entries.length && entries[curIdx].startMs <= tMs &&
        (curIdx + 1 >= entries.length || entries[curIdx + 1].startMs > tMs)) {
      targetIdx = curIdx;
    } else {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].startMs <= tMs) targetIdx = i;
        else break;
      }
    }

    if (targetIdx < 0) {
      if (opts && opts.isSeek) {
        isApplyingClockClass = true;
        try {
          for (var z = 0; z < entries.length; z++) {
            var zEl = entries[z].el;
            if (zEl && zEl.classList) {
              zEl.classList.remove('current', 'selected', 'md3e-past', 'md3e-duet-overlap');
              for (var zn = 1; zn <= 6; zn++) zEl.classList.remove('md3e-near-' + zn);
            }
            setLineActiveMark(zEl, false);
            if (zEl && typeof zEl.removeAttribute === 'function') {
              zEl.removeAttribute('data-md3e-near');
              zEl.removeAttribute('data-md3e-overlap');
            }
          }
          clearOverlapDuetLines();
          activeLineEl = null;
          activeWords = null;
          ul.__md3eClockIdx = -1;
          ul.__md3eLastScrolledLineEl = null;
          ul.__md3eLastActiveIdx = -1;
        } finally {
          drainOwnLyricMutations();
          isApplyingClockClass = false;
        }
        if (!userScrollActive && (ul.clientHeight > 40)) {
          if (typeof ul.__md3eGlideTo === 'function') ul.__md3eGlideTo(0, 420);
          else setUlScrollTop(ul, 0);
        }
      }
      if (!hasClockGraceAuthority() && ul.classList && ul.classList.contains('md3e-clock-driven')) {
        ul.classList.remove('md3e-clock-driven');
      }
      return false;
    }
    var effectiveCurIdx = (curIdx >= 0 && curIdx < entries.length) ? curIdx : -1;
    if (effectiveCurIdx === -1 && activeLineEl && activeLineEl.isConnected !== false) {
      for (var ei = 0; ei < entries.length; ei++) {
        if (entries[ei].el === activeLineEl) {
          effectiveCurIdx = ei;
          break;
        }
      }
    }
    curIdx = effectiveCurIdx;
    // Monotonic forward hysteresis: prevent clock extrapolation/packet jitter vs next progress packet from snapping back 1-2 lines
    if ((!opts || !opts.isSeek) && isPlaybackRunning() && curIdx > 0 && curIdx < entries.length &&
        targetIdx < curIdx && (curIdx - targetIdx) <= 2 &&
        ((entries[curIdx].startMs - tMs) < 900 || (activeLineActivatedPerf > 0 && (nowMs() - activeLineActivatedPerf) < 750))) {
      targetIdx = curIdx;
    }

    var targetEl = entries[targetIdx].el;
    ul.__md3eClockIdx = targetIdx;
    if (ul.classList && !ul.classList.contains('md3e-clock-driven')) {
      ul.classList.add('md3e-clock-driven');
    }

    var shouldCheckStray = Boolean((opts && opts.checkStray) || ul.__md3eCheckStrayCurrent);
    var hasStrayCurrent = false;
    if (shouldCheckStray) {
      ul.__md3eCheckStrayCurrent = false;
      for (var c = 0; c < entries.length; c++) {
        if (entries[c].el !== targetEl && entries[c].el.classList &&
            (entries[c].el.classList.contains('current') || entries[c].el.classList.contains('md3e-active') ||
             (typeof entries[c].el.getAttribute === 'function' && entries[c].el.getAttribute('data-md3e-active') === '1'))) {
          hasStrayCurrent = true;
          break;
        }
      }
    }
    var supportsActiveAttr = typeof targetEl.setAttribute === 'function' && typeof targetEl.removeAttribute === 'function' && typeof targetEl.getAttribute === 'function';
    var hasActiveAttr = !supportsActiveAttr || targetEl.getAttribute('data-md3e-active') === '1';
    var needYrcMarkRepair = Boolean(
      targetEl.__md3eYrcWords && activeYrcSig &&
      targetEl.__md3eYrcSig === activeYrcSig &&
      targetEl.__md3eYrcBlockedSig !== activeYrcSig &&
      (!targetEl.classList.contains('md3e-has-yrc') || (supportsActiveAttr && targetEl.getAttribute('data-md3e-has-yrc') !== '1'))
    );
    var needWordRebind = Boolean(targetEl.__md3eYrcWords && activeWords !== targetEl.__md3eYrcWords);
    var isNewActiveLine = Boolean(targetEl !== activeLineEl);
    var needLineChange = Boolean(
      isNewActiveLine ||
      !targetEl.classList.contains('current') ||
      !targetEl.classList.contains('md3e-active') ||
      !hasActiveAttr ||
      needYrcMarkRepair ||
      hasStrayCurrent ||
      needWordRebind
    );
    var needScroll = Boolean(
      !userScrollActive &&
      (isNewActiveLine || (opts && opts.isSeek) || ul.__md3eLastScrolledLineEl !== targetEl) &&
      (ul.clientHeight > 40)
    );

    if (needLineChange || needScroll) {
      // Pre-compute scroll target BEFORE mutating .current / .md3e-active / .md3e-near-* classes (avoids forced sync layout flush)
      var scrollOverlaps = null;
      var isTtmlMultiLayer = Boolean(
        ul.classList && ul.classList.contains('md3e-ttml-stage') &&
        activeTtmlData && (activeTtmlData.hasDuet || activeTtmlData.hasOverlap || activeTtmlData.hasBgVocals)
      );
      if (needScroll && isTtmlMultiLayer) {
        var tWord = getWordTimeMs();
        var targetStartMs = (entries[targetIdx] && isFinite(entries[targetIdx].startMs)) ? entries[targetIdx].startMs : tWord;
        var sFrom = Math.max(0, targetIdx - 8);
        for (var so = sFrom; so < targetIdx; so++) {
          var adjOv = entries[so];
          if (!adjOv || !adjOv.el) continue;
          var adjOvEnd = Number(adjOv.el.__md3eLineEndMs) || 0;
          if (adjOv.el.__md3eBgWords && adjOv.el.__md3eBgWords.length > 0) {
            var ovBgEnd = adjOv.el.__md3eBgWords[adjOv.el.__md3eBgWords.length - 1].endMs;
            if (ovBgEnd > adjOvEnd) adjOvEnd = ovBgEnd;
          }
          if (adjOv.el.__md3eYrcWords && adjOv.el.__md3eYrcWords.length > 0) {
            var ovMainEnd = adjOv.el.__md3eYrcWords[adjOv.el.__md3eYrcWords.length - 1].endMs;
            if (ovMainEnd > adjOvEnd) adjOvEnd = ovMainEnd;
          }
          if (adjOv.startMs <= tWord + 40 && adjOvEnd > Math.max(tWord - 60, targetStartMs + 120) && (adjOv.el.__md3eYrcWords || adjOv.el.__md3eBgWords)) {
            if (!scrollOverlaps) scrollOverlaps = [];
            scrollOverlaps.push(adjOv.el);
          }
        }
      }
      var scrollTargetTop = needScroll ? getLineCenterScrollTop(ul, targetEl, scrollOverlaps) : null;
      if (needLineChange) {
        var prevActiveEl = activeLineEl;
        isApplyingClockClass = true;
        try {
          if (hasStrayCurrent || isNewActiveLine) {
            for (var j = 0; j < entries.length; j++) {
              if (entries[j].el !== targetEl && entries[j].el.classList) {
                entries[j].el.classList.remove('current');
                setLineActiveMark(entries[j].el, false);
                if (!userScrollActive) entries[j].el.classList.remove('selected');
              }
            }
          } else if (prevActiveEl && prevActiveEl !== targetEl && prevActiveEl.classList) {
            prevActiveEl.classList.remove('current');
            setLineActiveMark(prevActiveEl, false);
            if (!userScrollActive) prevActiveEl.classList.remove('selected');
          }
          targetEl.classList.add('current');
          setLineActiveMark(targetEl, true);
          lastFocusHydratedActive = false;
          updateLineFocusClasses(ul, targetEl);
          if (isNewActiveLine || needWordRebind) {
            forceWordTick = true;
          }
        } finally {
          drainOwnLyricMutations();
          isApplyingClockClass = false;
        }
      }

      if (needScroll && lastFocusHydratedActive) {
        lastFocusHydratedActive = false;
        scrollTargetTop = getLineCenterScrollTop(ul, targetEl, scrollOverlaps);
        if (ul.scrollHeight > 0) ul.__md3eLastScrollHeight = ul.scrollHeight;
      }

      if (scrollTargetTop !== null) {
        var isTrackSwitchFirstSnap = Boolean(ul.__md3eLastScrolledLineEl === null && lastTrackChangePerf > 0 && (nowMs() - lastTrackChangePerf) < 800);
        ul.__md3eLastScrolledLineEl = targetEl;
        if ((opts && opts.instant) || (nowMs() - vinylOpenedAt) < 400 || isTrackSwitchFirstSnap) {
          if (typeof ul.__md3eCancelScroll === 'function') ul.__md3eCancelScroll();
          setUlScrollTop(ul, scrollTargetTop);
        } else if (typeof ul.__md3eGlideTo === 'function') {
          ul.__md3eGlideTo(scrollTargetTop, 620);
        } else {
          setUlScrollTop(ul, scrollTargetTop);
        }
      }
      return true;
    }
    if (!userScrollActive && (ul.clientHeight > 40) && opts && opts.instant) {
      recenterActiveLineInstant(ul, 4, true);
    }
    return false;
  }

  function isVinylOpeningState() {
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(document.body);
        var vp = store && typeof store.getState === 'function' ? store.getState()['page:vinylPage'] : null;
        if (vp && vp.pageState === 'opening') return true;
      } catch (e) {}
    }
    return false;
  }

  function setBackBtnVisible(show) {
    if (!backBtnEl || !backBtnEl.classList) return;
    var next = Boolean(show);
    if (backBtnEl.__md3eVisible === next) return;
    backBtnEl.__md3eVisible = next;
    backBtnEl.classList.toggle('is-visible', next);
  }

  function ensureBackToPlayingBtn(ul) {
    var host = ul && ul.parentElement;
    if (!host || typeof host.querySelector !== 'function') return null;
    if (backBtnEl && backBtnEl.parentElement === host && backBtnEl.isConnected !== false) {
      return backBtnEl;
    }
    var btn = host.querySelector('.md3e-lyric-back-btn');
    if (!btn && typeof document.createElement === 'function') {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'md3e-lyric-back-btn';
      btn.setAttribute('aria-label', MD3E.I18n ? MD3E.I18n.t('lyric.backAria') : '回到正在播放的歌詞');
      btn.textContent = MD3E.I18n ? MD3E.I18n.t('lyric.backBtn') : '↺ 回到正在播放';
      btn.addEventListener('click', function (ev) {
        if (ev) {
          ev.stopPropagation();
          ev.preventDefault();
        }
        scrollBackToPlaying(findLyricUl() || ul);
      });
      host.appendChild(btn);
    }
    backBtnEl = btn;
    return btn;
  }

  function findTargetActiveLine(ul) {
    if (!ul) return null;
    var lines = ul.querySelectorAll('li.line, .lyric-line');
    if (!lines.length) return null;

    var curEl = null;
    var curIdx = -1;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].classList.contains('current') || lines[i].classList.contains('selected')) {
        curEl = lines[i];
        curIdx = i;
        break;
      }
    }

    if (hasNativeProgress) {
      var curMs = getEffectiveTimeMs();
      var timeIdx = -1;
      for (var j = 0; j < lines.length; j++) {
        var sec = parseFloat(lines[j].getAttribute('data-time'));
        if (Number.isFinite(sec) && sec * 1000 <= curMs) {
          timeIdx = j;
        }
      }
      if (timeIdx !== -1 && (curIdx === -1 || Math.abs(timeIdx - curIdx) > 1)) {
        return lines[timeIdx];
      }
    }
    return curEl || lines[0];
  }

  function refreshLocale() {
    if (!backBtnEl) return;
    backBtnEl.setAttribute('aria-label', MD3E.I18n ? MD3E.I18n.t('lyric.backAria') : '回到正在播放的歌詞');
    backBtnEl.textContent = MD3E.I18n ? MD3E.I18n.t('lyric.backBtn') : '↺ 回到正在播放';
  }

  function getElementUlBounds(ul, el) {
    if (!ul || !el) return { top: 0, bottom: 0, height: 0, ulHeight: 0 };
    var ulH = ul.clientHeight || 0;
    var elH = el.offsetHeight || 0;
    if (ulH > 40 && elH > 0) {
      var ulAncestors = null;
      if (ul.offsetParent) {
        ulAncestors = [];
        var up = ul.offsetParent;
        var upOff = typeof ul.offsetTop === 'number' ? ul.offsetTop : 0;
        var uh = 0;
        while (up && uh < 6) {
          ulAncestors.push({ el: up, top: upOff });
          upOff += (typeof up.offsetTop === 'number' ? up.offsetTop : 0);
          up = up.offsetParent;
          uh++;
        }
      }
      var topLayout = 0;
      var node = el;
      var reachedUl = false;
      var hops = 0;
      while (node && node !== ul && hops < 12) {
        topLayout += (node.offsetTop || 0);
        if (node.offsetParent === ul) {
          reachedUl = true;
          break;
        }
        if (ulAncestors && node.offsetParent) {
          for (var ai = 0; ai < ulAncestors.length; ai++) {
            if (node.offsetParent === ulAncestors[ai].el) {
              topLayout -= ulAncestors[ai].top;
              reachedUl = true;
              break;
            }
          }
          if (reachedUl) break;
        }
        node = node.offsetParent;
        hops++;
      }
      if (reachedUl) {
        return {
          top: topLayout,
          bottom: topLayout + elH,
          height: elH,
          ulHeight: ulH
        };
      }
    }
    if (typeof ul.getBoundingClientRect === 'function' && typeof el.getBoundingClientRect === 'function') {
      var ulRect = ul.getBoundingClientRect();
      var elRect = el.getBoundingClientRect();
      if (ulRect && elRect && ulRect.height > 40 && elRect.height > 0) {
        var topPos = (ul.scrollTop || 0) + (elRect.top - ulRect.top);
        return {
          top: topPos,
          bottom: (ul.scrollTop || 0) + (elRect.bottom - ulRect.top),
          height: elRect.height,
          ulHeight: ulRect.height
        };
      }
    }
    var relTop = (el.offsetParent && el.offsetParent === ul.offsetParent && typeof ul.offsetTop === 'number')
      ? (el.offsetTop - ul.offsetTop)
      : (el.offsetTop || 0);
    var h = el.offsetHeight || 0;
    return {
      top: relTop,
      bottom: relTop + h,
      height: h,
      ulHeight: ul.clientHeight || 0
    };
  }

  function getLineCenterScrollTop(ul, line, overlapEls) {
    if (!ul || !line) return 0;
    var lineB = getElementUlBounds(ul, line);
    var baseTop = Math.max(0, Math.round(lineB.top + lineB.height / 2 - lineB.ulHeight * ACTIVE_LINE_ANCHOR_RATIO));
    if (overlapEls && overlapEls.length > 0 && lineB.ulHeight > 40) {
      var minOvTop = Infinity;
      for (var i = 0; i < overlapEls.length; i++) {
        var ov = overlapEls[i];
        if (!ov || ov === line || ov.isConnected === false) continue;
        var ovB = getElementUlBounds(ul, ov);
        if (ovB.top < lineB.top && ovB.top < minOvTop) {
          minOvTop = ovB.top;
        }
      }
      if (minOvTop < lineB.top) {
        var topSafeMargin = Math.max(28, Math.round(lineB.ulHeight * 0.14));
        var maxScrollForOv = Math.max(0, Math.round(minOvTop - topSafeMargin));
        var minScrollForTarget = Math.max(0, Math.round(lineB.bottom - lineB.ulHeight * 0.82));
        if (baseTop > maxScrollForOv) {
          ul.__md3eOverlapClamped = true;
          return Math.max(minScrollForTarget, maxScrollForOv);
        }
      }
    }
    ul.__md3eOverlapClamped = false;
    return baseTop;
  }

  function recenterActiveLineInstant(ul, thresholdPx, allowInterruptGlide) {
    if (!ul || userScrollActive || !(ul.clientHeight > 40)) return false;
    if (!allowInterruptGlide && ul.__md3eIsGliding) return false;
    var line = (activeLineEl && activeLineEl.parentElement === ul && activeLineEl.isConnected !== false)
      ? activeLineEl
      : findTargetActiveLine(ul);
    if (!line) return false;
    var targetTop = getLineCenterScrollTop(ul, line, activeOverlapLineEls);
    var minDelta = typeof thresholdPx === 'number' ? thresholdPx : 4;
    if (Math.abs((ul.scrollTop || 0) - targetTop) > minDelta) {
      if (typeof ul.__md3eCancelScroll === 'function') ul.__md3eCancelScroll();
      setUlScrollTop(ul, targetTop);
      ul.__md3eLastScrolledLineEl = line;
      return true;
    }
    return false;
  }

  function updateBackToPlayingBtn(ul) {
    if (!ul) return;
    ensureBackToPlayingBtn(ul);
    if (!backBtnEl) return;
    if (!(ul.clientHeight > 40) || !isVinylPlayerOpen()) {
      setBackBtnVisible(false);
      return;
    }
    var targetLine = activeLineEl && activeLineEl.parentElement === ul ? activeLineEl : findTargetActiveLine(ul);
    if (!targetLine) {
      setBackBtnVisible(false);
      return;
    }
    var targetTop = getLineCenterScrollTop(ul, targetLine);
    var dist = Math.abs(ul.scrollTop - targetTop);
    if (userScrollActive && dist > 90) {
      setBackBtnVisible(true);
    } else if (dist <= 45 && (nowMs() - userScrollStartedAt) > 250) {
      userScrollActive = false;
      setBackBtnVisible(false);
    } else if (dist <= 45) {
      setBackBtnVisible(false);
    }
  }

  function snapToActiveLine(ul) {
    if (!ul || !(ul.clientHeight > 40)) return;
    if (typeof ul.__md3eCancelScroll === 'function') {
      ul.__md3eCancelScroll();
    }
    var line = findTargetActiveLine(ul);
    if (!line) return;
    setUlScrollTop(ul, getLineCenterScrollTop(ul, line));
  }

  function scrollBackToPlaying(ul) {
    var targetUl = ul || findLyricUl();
    if (!targetUl) return;
    userScrollActive = false;
    setBackBtnVisible(false);

    if (!targetUl.classList || !targetUl.classList.contains('md3e-ttml-stage')) {
      var mountedTtml = syncExternalLyricSources(targetUl);
      if (mountedTtml) targetUl = mountedTtml;
    }

    var selected = targetUl.querySelectorAll('.line.selected, .lyric-line.selected');
    for (var i = 0; i < selected.length; i++) {
      selected[i].classList.remove('selected');
    }
    if (targetUl.parentElement && typeof targetUl.parentElement.querySelector === 'function') {
      var timeline = targetUl.parentElement.querySelector('[class*="ScrollableLyricDisplayContainer_"]');
      if (timeline && timeline.style) timeline.style.display = 'none';
    }

    syncActiveLineFromClock(targetUl, { instant: false });
    var line = (activeLineEl && activeLineEl.parentElement === targetUl) ? activeLineEl : findTargetActiveLine(targetUl);
    if (!line) return;
    var targetTop = getLineCenterScrollTop(targetUl, line);
    if (typeof targetUl.__md3eGlideTo === 'function' && (targetUl.clientHeight > 40)) {
      targetUl.__md3eGlideTo(targetTop, 420, true);
    } else {
      setUlScrollTop(targetUl, targetTop);
    }
  }

  function patchSmoothScroll(ul) {
    if (!ul || !isVinylGlassEnabled() || ul.__md3eScrollPatched) return;
    ul.__md3eScrollPatched = true;
    ensureBackToPlayingBtn(ul);

    if (nativeScrollTopDesc && nativeScrollTopDesc.get && nativeScrollTopDesc.set &&
        typeof Element !== 'undefined' && ul instanceof Element && !ul.__md3eScrollTopGuarded) {
      try {
        ul.__md3eNativeScrollTopGet = nativeScrollTopDesc.get;
        ul.__md3eNativeScrollTopSet = nativeScrollTopDesc.set;
        ul.__md3eScrollTopGuarded = true;
        Object.defineProperty(ul, 'scrollTop', {
          configurable: true,
          get: function () {
            return nativeScrollTopDesc.get.call(this);
          },
          set: function (v) {
            if (!userScrollActive && isVinylPlayerOpen() && (isLiveClockActive() || (nowMs() - vinylOpenedAt) < 1200)) {
              return;
            }
            nativeScrollTopDesc.set.call(this, v);
          }
        });
      } catch (e) {}
    }

    ul.__md3eHasOwnScrollTo = Object.prototype.hasOwnProperty.call(ul, 'scrollTo');
    ul.__md3eOrigScrollTo = ul.scrollTo;
    var nativeScrollTo = typeof ul.scrollTo === 'function' ? ul.scrollTo.bind(ul) : null;
    var scrollRaf = null;
    var scrollCurrentTop = ul.scrollTop || 0;
    var scrollTargetTop = ul.scrollTop || 0;
    var scrollVelocity = 0;
    var scrollOmega = 9.2;
    var lastScrollPerf = 0;
    var lastWrittenScrollTop = -1;
    ul.__md3eIsGliding = false;

    function cancelScrollGlide() {
      if (scrollRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(scrollRaf);
        scrollRaf = null;
      }
      ul.__md3eIsGliding = false;
      scrollVelocity = 0;
      lastWrittenScrollTop = -1;
    }

    function stepSpringScroll() {
      scrollRaf = null;
      var tNow = nowMs();
      var dt = Math.min(0.032, Math.max(0.001, (tNow - lastScrollPerf) / 1000));
      lastScrollPerf = tNow;

      var diff = scrollCurrentTop - scrollTargetTop;
      var exp = Math.exp(-scrollOmega * dt);
      var vDiff = scrollVelocity + scrollOmega * diff;
      var nextDiff = (diff + vDiff * dt) * exp;
      scrollVelocity = (scrollVelocity - scrollOmega * vDiff * dt) * exp;
      scrollCurrentTop = scrollTargetTop + nextDiff;
      var nextRounded = Math.round(scrollCurrentTop);
      if (nextRounded !== lastWrittenScrollTop) {
        setUlScrollTop(ul, nextRounded);
        lastWrittenScrollTop = nextRounded;
      }

      if (Math.abs(nextDiff) < 0.6 && Math.abs(scrollVelocity) < 8) {
        if (lastWrittenScrollTop !== Math.round(scrollTargetTop)) {
          setUlScrollTop(ul, scrollTargetTop);
        }
        lastWrittenScrollTop = -1;
        scrollVelocity = 0;
        ul.__md3eIsGliding = false;
      } else if (typeof requestAnimationFrame === 'function') {
        ul.__md3eIsGliding = true;
        scrollRaf = requestAnimationFrame(stepSpringScroll);
      } else {
        ul.__md3eIsGliding = false;
      }
    }

    function glideTo(toTop, durationMs, forceSmooth) {
      var cfg = peekConfig();
      var fromTop = ul.scrollTop;
      var delta = toTop - fromTop;
      var absDelta = Math.abs(delta);
      var isOpeningWindow = (nowMs() - vinylOpenedAt) < 550 || isVinylOpeningState();
      var isLargeJump = !ul.__md3eIsGliding && Math.abs(delta) > Math.max(1100, (ul.clientHeight || 500) * 2.2);
      if ((!forceSmooth && (isOpeningWindow || isLargeJump)) || (cfg && cfg.motionIntensity === 'reduced') || typeof requestAnimationFrame !== 'function') {
        cancelScrollGlide();
        setUlScrollTop(ul, toTop);
        scrollCurrentTop = toTop;
        scrollTargetTop = toTop;
        return;
      }
      if (absDelta < 4 && scrollRaf === null) {
        cancelScrollGlide();
        setUlScrollTop(ul, toTop);
        scrollCurrentTop = toTop;
        scrollTargetTop = toTop;
        return;
      }

      var baseOmega = forceSmooth ? 11.2 : ((durationMs && durationMs < 400) ? 10.6 : 9.6);
      var distBoost = absDelta > 160 ? Math.min(2.6, (absDelta - 160) * 0.008) : 0;
      scrollOmega = Math.min(13.2, baseOmega + distBoost);
      scrollTargetTop = toTop;
      ul.__md3eLastGlideAt = nowMs();
      if (scrollRaf === null) {
        scrollCurrentTop = fromTop;
        scrollVelocity = 0;
        lastScrollPerf = nowMs();
        ul.__md3eIsGliding = true;
        scrollRaf = requestAnimationFrame(stepSpringScroll);
      }
    }

    var lyricScrollBlurTimer = null;
    function markLyricScrolling() {
      if (ul.classList && !ul.classList.contains('md3e-lyric-scrolling')) {
        ul.classList.add('md3e-lyric-scrolling');
      }
      if (lyricScrollBlurTimer !== null) {
        clearTimeout(lyricScrollBlurTimer);
      }
      lyricScrollBlurTimer = setTimeout(function () {
        lyricScrollBlurTimer = null;
        if (ul.classList) ul.classList.remove('md3e-lyric-scrolling');
      }, 180);
      if (lyricScrollBlurTimer && typeof lyricScrollBlurTimer.unref === 'function') {
        lyricScrollBlurTimer.unref();
      }
    }

    function onUserScrollGesture(ev) {
      if (ev && ev.target && ev.target.closest &&
          ev.target.closest('[class*="LyricOperatorContainer_"], .md3e-lyric-back-btn')) {
        return;
      }
      cancelScrollGlide();
      userScrollActive = true;
      userScrollStartedAt = nowMs();
      ul.__md3eLastScrolledLineEl = null;
      markLyricScrolling();
      updateBackToPlayingBtn(ul);
    }

    function clearScrollBlurTimer() {
      if (lyricScrollBlurTimer !== null) {
        clearTimeout(lyricScrollBlurTimer);
        lyricScrollBlurTimer = null;
      }
    }

    function onPointerDown(ev) {
      if (!ev || typeof ev.offsetX !== 'number' || !(ul.clientWidth > 0) || ev.offsetX < ul.clientWidth) {
        return;
      }
      onUserScrollGesture(ev);
    }

    function onScroll() {
      if (userScrollActive) {
        markLyricScrolling();
      }
      if (!userScrollActive && (!backBtnEl || !backBtnEl.__md3eVisible)) return;
      var tNow = nowMs();
      if (backBtnEl && backBtnEl.__md3eVisible && (tNow - lastScrollBtnCheckPerf) < 50) return;
      lastScrollBtnCheckPerf = tNow;
      updateBackToPlayingBtn(ul);
    }

    ul.__md3eCancelScroll = cancelScrollGlide;
    ul.__md3eClearScrollBlurTimer = clearScrollBlurTimer;
    ul.__md3eGlideTo = glideTo;
    ul.__md3eScrollHandlers = {
      wheel: onUserScrollGesture,
      pointerdown: onPointerDown,
      touchstart: onUserScrollGesture,
      scroll: onScroll
    };
    ul.addEventListener('wheel', onUserScrollGesture, { passive: true });
    ul.addEventListener('pointerdown', onPointerDown, { passive: true });
    ul.addEventListener('touchstart', onUserScrollGesture, { passive: true });
    ul.addEventListener('scroll', onScroll, { passive: true });

    ul.scrollTo = function (arg1, arg2) {
      var targetTop = null;
      if (arg1 && typeof arg1 === 'object' && typeof arg1.top === 'number') {
        targetTop = arg1.top;
      } else if (typeof arg1 === 'number' && typeof arg2 === 'number') {
        targetTop = arg2;
      }
      if (targetTop !== null) {
        if (userScrollActive) return;
        if (isLiveClockActive() ||
            (typeof arg1 === 'number' && (nowMs() - vinylOpenedAt) < 1200) ||
            (ul.classList && ul.classList.contains('md3e-clock-driven') && activeLineEl && activeLineEl.isConnected !== false)) {
          if ((nowMs() - vinylOpenedAt) < 1100) {
            recenterActiveLineInstant(ul, 4);
          } else if (ul.__md3eLastScrolledLineEl !== activeLineEl && activeLineEl && !ul.__md3eIsGliding) {
            var desiredTop = getLineCenterScrollTop(ul, activeLineEl);
            if (Math.abs((ul.scrollTop || 0) - desiredTop) > 14) {
              ul.__md3eLastScrolledLineEl = activeLineEl;
              recenterActiveLineInstant(ul, 24);
            }
          }
          return;
        }
        if (arg1 && typeof arg1 === 'object' && arg1.behavior === 'smooth') {
          glideTo(targetTop, 620);
          return;
        }
      }

      cancelScrollGlide();
      if (nativeScrollTo) {
        if (arguments.length >= 2) {
          nativeScrollTo(arg1, arg2);
        } else {
          nativeScrollTo(arg1);
        }
      } else if (targetTop !== null) {
        setUlScrollTop(ul, targetTop);
      }
    };
  }

  function stopWordLoop() {
    if (wordRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(wordRafId);
    }
    wordRafId = null;
    if (wordTimerId !== null) {
      clearTimeout(wordTimerId);
      wordTimerId = null;
    }
    pauseActiveWaapiSweeps();
  }

  function tickWordProgress() {
    wordRafId = null;
    wordTimerId = null;
    if (typeof document !== 'undefined' && document.hidden === true) return;
    var cfg = peekConfig();
    var tNow = nowMs();
    lastWordLoopTickPerf = tNow;
    if (!hasNativeProgress || (tNow - lastNativeProgressPerf) >= 100) {
      pollLiveProgressGetter(tNow);
    }
    var ul = getLiveLyricUl();
    if (!ul || !isVinylPlayerOpen() || (cfg && !cfg.vinylGlass) || !isPlaybackRunning()) {
      return;
    }

    var isPerf = (!cfg || cfg.perfBoost !== false);
    var isUnfocused = (typeof document !== 'undefined' && document.body && document.body.classList && document.body.classList.contains('md3e-window-unfocused')) ||
      (typeof document !== 'undefined' && typeof document.hasFocus === 'function' && !document.hasFocus());

    try {
      if ((tNow - lastSelfHealPerf) >= 500) {
        lastSelfHealPerf = tNow;
        if (ul.isConnected === false) {
          var freshUl = findLyricUl();
          if (freshUl) {
            ul = freshUl;
            restoreLyricInstant(ul);
          } else {
            attachRootLyricMountObserver();
          }
        } else if (ul.classList && !ul.classList.contains('md3e-lyric-positioned')) {
          markUlPositioned(ul);
        }
        if (parsedYrcCache.length > 0 && activeYrcSig && ul.__md3eHydratedSig !== activeYrcSig && !hydrateBatchTimer) {
          hydrateYrcLines(ul);
        }
        if (ul.scrollHeight > 0) {
          var inPostGlideCooldown = Boolean(
            ul.__md3eIsGliding ||
            (ul.__md3eLastGlideAt > 0 && (tNow - ul.__md3eLastGlideAt) < 900) ||
            (activeLineActivatedPerf > 0 && (tNow - activeLineActivatedPerf) < 900)
          );
          if (ul.__md3eLastScrollHeight > 0 &&
              Math.abs(ul.scrollHeight - ul.__md3eLastScrollHeight) > 36 &&
              !userScrollActive && !inPostGlideCooldown && activeLineEl) {
            ul.__md3eEntriesDirty = true;
            var recenterTop = getLineCenterScrollTop(ul, activeLineEl);
            if (Math.abs((ul.scrollTop || 0) - recenterTop) > 28) {
              if (isPlaybackRunning() && typeof ul.__md3eGlideTo === 'function') {
                ul.__md3eGlideTo(recenterTop, 340, false);
              } else {
                recenterActiveLineInstant(ul, 28, false);
              }
            }
          }
          ul.__md3eLastScrollHeight = ul.scrollHeight;
        }
        var isTtmlActiveLine = Boolean(activeLineEl && activeLineEl.classList && activeLineEl.classList.contains('md3e-ttml-line'));
        if (activeLineEl && !isTtmlActiveLine && parsedYrcCache.length > 0 && activeYrcSig && activeLineEl.__md3eYrcBlockedSig !== activeYrcSig &&
            activeLineEl.__md3eYrcLineKey && activeLineEl.__md3eYrcLineKey !== getLineContentKey(activeLineEl, activeYrcSig)) {
          withSuppressedLyricObserver(function () {
            hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(ul, activeYrcSig), 0, activeYrcLrcOffsetMs);
          });
        }
      }
      if (isLiveClockActive()) {
        syncActiveLineFromClock(ul);
      } else if (!hasClockGraceAuthority() && ul.classList && ul.classList.contains('md3e-clock-driven')) {
        ul.classList.remove('md3e-clock-driven');
      }
      if (!activeLineEl || activeLineEl.isConnected === false ||
          (!activeLineEl.classList.contains('current') && !activeLineEl.classList.contains('md3e-active')) ||
          !activeLineEl.classList.contains('md3e-active') ||
          (typeof activeLineEl.setAttribute === 'function' && activeLineEl.getAttribute('data-md3e-active') !== '1')) {
        updateLineFocusClasses(ul);
      }
      var isTtmlLineNow = Boolean(activeLineEl && activeLineEl.classList && activeLineEl.classList.contains('md3e-ttml-line'));
      if (activeLineEl && !isTtmlLineNow && parsedYrcCache.length > 0 && activeYrcSig && activeLineEl.__md3eYrcBlockedSig !== activeYrcSig) {
        if (activeLineEl.__md3eYrcWords &&
            typeof activeLineEl.querySelector === 'function' && !activeLineEl.querySelector('.md3e-yrc-line')) {
          activeLineEl.__md3eYrcWords = null;
          activeLineEl.__md3eYrcSig = '';
          activeLineEl.__md3eYrcLineKey = '';
          setLineHasYrcMark(activeLineEl, false);
          activeWords = null;
        }
        if (!activeLineEl.__md3eYrcWords || activeLineEl.__md3eYrcSig !== activeYrcSig) {
          withSuppressedLyricObserver(function () {
            hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(ul, activeYrcSig), 0, activeYrcLrcOffsetMs);
          });
        } else if (activeLineEl.__md3eYrcWords && activeLineEl.classList &&
            (!activeLineEl.classList.contains('md3e-has-yrc') || (typeof activeLineEl.getAttribute === 'function' && activeLineEl.getAttribute('data-md3e-has-yrc') !== '1'))) {
          var prevAppYrc = isApplyingClockClass;
          isApplyingClockClass = true;
          try {
            setLineHasYrcMark(activeLineEl, true);
          } finally {
            drainOwnLyricMutations();
            isApplyingClockClass = prevAppYrc;
          }
        }
      }
      if (activeLineEl && !activeLineEl.__md3eYrcWords && activeWords) {
        activeWords = null;
      }
      if (activeLineEl && activeLineEl.__md3eYrcWords && activeLineEl.classList.contains('md3e-has-yrc') && activeWords !== activeLineEl.__md3eYrcWords) {
        bindActiveWords(activeLineEl.__md3eYrcWords);
        forceWordTick = true;
      }
      lastWordTickResult = null;
      var hasBgActive = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0 && (!cfg || cfg.lyricBgVocals !== false));
      var hasOverlapActive = activeOverlapLineEls.length > 0;
      if ((!cfg || cfg.motionIntensity !== 'reduced') && ((activeLineEl && activeWords && activeWords.length > 0) || hasBgActive || hasOverlapActive || isTtmlStageActive())) {
        var wordTimeMs = getWordTimeMs();
        var wordIntervalMs = isPerf ? (isUnfocused ? 72 : 38) : 15;
        if (forceWordTick || (tNow - lastWordTickPerf) >= wordIntervalMs) {
          lastWordTickPerf = tNow;
          forceWordTick = false;
          lastWordTickResult = updateWordsForCurrentLine(wordTimeMs);
        }
        // Zero-grey safeguard: if NCM YRC timestamps lag >1.5s ahead after >1.2s active (skip TTML authoritative lines)
        if (!isTtmlLineNow && activeWords && activeWords.length > 0) {
          var isStuckGreyLive = isLiveClockActive() && activeLineActivatedPerf > 0 && (tNow - activeLineActivatedPerf) > 1200 &&
            activeWords[0].state === 0 && wordTimeMs < activeWords[0].startMs - 1500;
          var isStuckGreyUnclocked = !isLiveClockActive() && activeLineActivatedPerf > 0 && (tNow - activeLineActivatedPerf) > 1800 &&
            activeWords[0].state === 0;
          if (activeLineEl.classList && activeLineEl.classList.contains('md3e-has-yrc') &&
              (isStuckGreyLive || isStuckGreyUnclocked)) {
            resetWordStates(activeWords);
            setLineHasYrcMark(activeLineEl, false);
            activeLineEl.__md3eYrcBlockedSig = activeYrcSig;
            activeWords = null;
          }
        }
      }
    } catch (e) {}
    if (isPlaybackRunning() && isVinylPlayerOpen()) {
      var hasSweepingWords = Boolean((activeLineEl && activeWords && activeWords.length > 0) || (activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0 && (!cfg || cfg.lyricBgVocals !== false)) || activeOverlapLineEls.length > 0);
      var activelySweepingYrc = Boolean((!cfg || cfg.motionIntensity !== 'reduced') && hasSweepingWords && !activeLineAllSung);
      if (!activelySweepingYrc) {
        var idleWaitMs = 140;
        if (ul && ul.__md3eLineEntries && typeof ul.__md3eClockIdx === 'number' &&
            ul.__md3eClockIdx >= 0 && ul.__md3eClockIdx + 1 < ul.__md3eLineEntries.length) {
          var untilNextLine = ul.__md3eLineEntries[ul.__md3eClockIdx + 1].startMs - getLineTimeMs();
          if (Number.isFinite(untilNextLine)) {
            idleWaitMs = Math.min(200, Math.max(80, Math.round(untilNextLine - 50)));
          }
        }
        wordTimerId = setTimeout(tickWordProgress, idleWaitMs);
        if (wordTimerId && typeof wordTimerId.unref === 'function') wordTimerId.unref();
      } else if (isPerf && lastWordTickResult && lastWordTickResult.allWaapi) {
        var untilEvent = Number.isFinite(lastWordTickResult.nextEventMs)
          ? (lastWordTickResult.nextEventMs - getWordTimeMs())
          : 120;
        var waapiWaitMs = Math.min(isUnfocused ? 200 : 160, Math.max(24, Math.round(untilEvent)));
        wordTimerId = setTimeout(function () {
          wordTimerId = null;
          forceWordTick = true;
          if (typeof requestAnimationFrame === 'function') {
            wordRafId = requestAnimationFrame(tickWordProgress);
          } else {
            tickWordProgress();
          }
        }, waapiWaitMs);
        if (wordTimerId && typeof wordTimerId.unref === 'function') wordTimerId.unref();
      } else if (isPerf && lastWordTickResult && !lastWordTickResult.anySinging &&
          lastWordTickResult.nextStartMs < Infinity && (lastWordTickResult.nextStartMs - getWordTimeMs()) > 85) {
        var gapMs = Math.min(180, Math.max(36, Math.round(lastWordTickResult.nextStartMs - getWordTimeMs() - 40)));
        wordTimerId = setTimeout(tickWordProgress, gapMs);
        if (wordTimerId && typeof wordTimerId.unref === 'function') wordTimerId.unref();
      } else if (isPerf && typeof setTimeout === 'function') {
        var nextDelayMs = isUnfocused ? 64 : 32;
        wordTimerId = setTimeout(function () {
          wordTimerId = null;
          if (typeof requestAnimationFrame === 'function') {
            wordRafId = requestAnimationFrame(tickWordProgress);
          } else {
            tickWordProgress();
          }
        }, nextDelayMs);
        if (wordTimerId && typeof wordTimerId.unref === 'function') wordTimerId.unref();
      } else if (typeof requestAnimationFrame === 'function') {
        wordRafId = requestAnimationFrame(tickWordProgress);
      }
    }
  }

  function ensureWordLoop() {
    var cfg = peekConfig();
    var ul = getLiveLyricUl();
    var isHidden = typeof document !== 'undefined' && document.hidden === true;
    var hasWork = Boolean(hasNativeProgress || trackSwitchPending || progressGetter || parsedYrcCache.length > 0 || ttmlMountEl || (activeLineEl && activeWords && activeWords.length > 0));
    var shouldRun = Boolean(
      !isHidden &&
      ul &&
      isVinylPlayerOpen() &&
      (!cfg || cfg.vinylGlass) &&
      hasWork &&
      isPlaybackRunning() &&
      typeof requestAnimationFrame === 'function'
    );

    if (!shouldRun) {
      stopWordLoop();
      return;
    }
    if (wordRafId === null && wordTimerId === null) {
      wordRafId = requestAnimationFrame(tickWordProgress);
    }
  }

  function putLimitedCache(map, key, val) {
    if (!map) return;
    if (map.has(key)) map.delete(key);
    if (map.size >= MAX_LYRIC_NET_CACHE) {
      var oldest = map.keys().next().value;
      map.delete(oldest);
    }
    map.set(key, val);
  }

  function getCurrentSongId(ul) {
    if (MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function') {
      try {
        var store = MD3E.MotionEngine.getReduxStore(ul || document.body);
        var st = store && typeof store.getState === 'function' ? store.getState() : null;
        var pl = st && st.playing;
        var tid = (pl && pl.curTrack && pl.curTrack.id) || (pl && pl.resourceTrackId) || '';
        if (tid) return String(tid);
      } catch (e) {}
    }
    return lastTrackId ? String(lastTrackId) : '';
  }

  function getReduxRomajiLines(ul) {
    if (!MD3E.MotionEngine || typeof MD3E.MotionEngine.getReduxStore !== 'function') return null;
    try {
      var store = MD3E.MotionEngine.getReduxStore(ul || document.body);
      var st = store && typeof store.getState === 'function' ? store.getState() : null;
      var al = st && st['async:lyric'];
      if (!al) return null;
      var rawRoma = (al.romaInfo && typeof al.romaInfo.roma === 'string' && al.romaInfo.roma) ||
        (al.romalrc && typeof al.romalrc.lyric === 'string' && al.romalrc.lyric) ||
        (al.roma && typeof al.roma.lyric === 'string' && al.roma.lyric) ||
        (typeof al.roma === 'string' ? al.roma : '') ||
        (al.yrcInfo && typeof al.yrcInfo.roma === 'string' && al.yrcInfo.roma) ||
        (al.lrcInfo && typeof al.lrcInfo.roma === 'string' && al.lrcInfo.roma) ||
        (al.lyricInfo && typeof al.lyricInfo.roma === 'string' && al.lyricInfo.roma);
      var rawYroma = (al.yromalrc && typeof al.yromalrc.lyric === 'string' && al.yromalrc.lyric) ||
        (al.romaInfo && typeof al.romaInfo.yroma === 'string' && al.romaInfo.yroma) ||
        (al.yrcInfo && typeof al.yrcInfo.yroma === 'string' && al.yrcInfo.yroma) || '';
      if (!rawRoma && !rawYroma) return null;
      var parsed = parseRomaLrc(rawRoma, rawYroma);
      return parsed.length ? parsed : null;
    } catch (e) {}
    return null;
  }

  function findMatchingRomajiText(romaLines, targetMs, usedRomaMap) {
    if (!romaLines || !romaLines.length || !Number.isFinite(targetMs)) return '';
    var bestIdx = -1;
    var bestDiff = Infinity;
    for (var i = 0; i < romaLines.length; i++) {
      if (usedRomaMap && usedRomaMap[i]) continue;
      var diff = Math.abs(romaLines[i].startMs - targetMs);
      if (diff <= 2200 && diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1) {
      if (usedRomaMap) usedRomaMap[bestIdx] = true;
      return romaLines[bestIdx].text || '';
    }
    return '';
  }

  function stripRomajiFromUl(ul) {
    if (!ul || typeof ul.querySelectorAll !== 'function') return;
    withSuppressedLyricObserver(function () {
      var nodes = ul.querySelectorAll('.md3e-roma-line');
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i] && nodes[i].parentNode) {
          nodes[i].parentNode.removeChild(nodes[i]);
        }
      }
      ul.__md3eRomaSig = '';
    });
  }

  function hydrateRomajiLines(ul, romaLines) {
    if (!ul || typeof ul.querySelectorAll !== 'function' || (ul.classList && ul.classList.contains('md3e-ttml-stage'))) return;
    var cfg = peekConfig();
    if (!cfg || !cfg.lyricRomaji || !romaLines || !romaLines.length) {
      stripRomajiFromUl(ul);
      return;
    }
    var lines = ul.querySelectorAll('li.line[data-time]');
    var sig = (activeRomaSongId || '') + '|' + romaLines.length + '|' + lines.length;
    if (ul.__md3eRomaSig === sig) return;
    ul.__md3eRomaSig = sig;
    withSuppressedLyricObserver(function () {
      var usedMap = Object.create(null);
      for (var i = 0; i < lines.length; i++) {
        var li = lines[i];
        var oldRoma = li.querySelector('.md3e-roma-line');
        if (oldRoma && oldRoma.parentNode === li) li.removeChild(oldRoma);
        var sec = parseFloat(li.getAttribute('data-time'));
        if (!Number.isFinite(sec)) continue;
        var txt = findMatchingRomajiText(romaLines, sec * 1000, usedMap);
        if (!txt) continue;
        var p = document.createElement('p');
        p.className = 'md3e-roma-line';
        p.textContent = txt;
        li.appendChild(p);
      }
      ul.__md3eEntriesDirty = true;
    });
  }

  function unmountTtmlStage() {
    clearOverlapDuetLines();
    if (ttmlMountEl) {
      var lines = typeof ttmlMountEl.querySelectorAll === 'function' ? ttmlMountEl.querySelectorAll('li.line') : [];
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].__md3eYrcWords) resetWordStates(lines[i].__md3eYrcWords);
        if (lines[i].__md3eBgWords) resetWordStates(lines[i].__md3eBgWords);
      }
      if (ttmlMountEl.parentNode) {
        ttmlMountEl.parentNode.removeChild(ttmlMountEl);
      }
    }
    if (ttmlNativeHostEl && ttmlNativeHostEl.classList) {
      ttmlNativeHostEl.classList.remove('md3e-ttml-active');
    }
    if (observedLyricUl && observedLyricUl === ttmlMountEl) {
      observedLyricUl = null;
      activeLineEl = null;
      activeWords = null;
    }
    ttmlMountEl = null;
    ttmlNativeHostEl = null;
    activeTtmlSignature = '';
  }

  function buildWordSpansInto(container, rawWords) {
    var wordObjs = [];
    for (var w = 0; w < rawWords.length; w++) {
      var wd = rawWords[w];
      var span = document.createElement('span');
      span.className = 'md3e-yrc-word';
      span.setAttribute('data-text', wd.text);
      span.textContent = wd.text;
      container.appendChild(span);
      wordObjs.push({
        el: span,
        text: wd.text,
        startMs: wd.startMs,
        durMs: wd.durMs,
        endMs: wd.endMs,
        state: 0,
        lastP: -1,
        lastMpStr: '',
        lastLong: false,
        clipEl: null,
        fillEl: null,
        clipAnim: null,
        fillAnim: null,
        waapiActive: false
      });
    }
    return wordObjs;
  }

  function ensureTtmlStage(nativeUl, ttmlData, romaLines, songId) {
    if (!nativeUl || !nativeUl.parentElement || !ttmlData || !ttmlData.lines || !ttmlData.lines.length || typeof document.createElement !== 'function') {
      unmountTtmlStage();
      return null;
    }
    var host = nativeUl.parentElement;
    var romaCount = romaLines ? romaLines.length : 0;
    var sig = (songId || '') + '|' + ttmlData.lines.length + '|' + romaCount;
    if (ttmlMountEl && ttmlMountEl.parentElement === host && activeTtmlSignature === sig) {
      if (host.classList && !host.classList.contains('md3e-ttml-active')) {
        host.classList.add('md3e-ttml-active');
      }
      return ttmlMountEl;
    }

    unmountTtmlStage();
    var ul = document.createElement('ul');
    ul.className = 'lyric md3e-ttml-stage md3e-clock-driven md3e-lyric-positioned';
    ul.setAttribute('data-md3e-positioned', '1');
    if (nativeUl.style && nativeUl.style.paddingTop) ul.style.paddingTop = nativeUl.style.paddingTop;
    if (nativeUl.style && nativeUl.style.paddingBottom) ul.style.paddingBottom = nativeUl.style.paddingBottom;

    var usedRomaMap = Object.create(null);
    var frag = typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : null;
    var rootTarget = frag || ul;

    for (var i = 0; i < ttmlData.lines.length; i++) {
      var lineData = ttmlData.lines[i];
      var li = document.createElement('li');
      li.className = 'line md3e-ttml-line' + (lineData.isDuet ? ' is-duet' : '');
      li.setAttribute('data-time', (lineData.startMs / 1000).toFixed(3));
      li.__md3eYrcStartMs = lineData.startMs;
      li.__md3eLineEndMs = lineData.endMs;

      if (lineData.words && lineData.words.length > 0) {
        var wordHost = document.createElement('div');
        wordHost.className = 'md3e-yrc-line';
        li.__md3eYrcWords = buildWordSpansInto(wordHost, lineData.words);
        li.appendChild(wordHost);
        setLineHasYrcMark(li, true);
      } else if (lineData.text) {
        var mainP = document.createElement('p');
        mainP.textContent = lineData.text;
        li.appendChild(mainP);
      }

      var romaTxt = lineData.roman || (romaLines && romaLines.length ? findMatchingRomajiText(romaLines, lineData.startMs, usedRomaMap) : '');
      if (romaTxt) {
        var romaP = document.createElement('p');
        romaP.className = 'md3e-roma-line';
        romaP.textContent = romaTxt;
        li.appendChild(romaP);
      }

      if (lineData.translation) {
        var transP = document.createElement('p');
        transP.className = 'md3e-ttml-trans';
        transP.textContent = lineData.translation;
        li.appendChild(transP);
      }

      if (lineData.bgVocals && lineData.bgVocals.length > 0) {
        var allBgWords = [];
        for (var b = 0; b < lineData.bgVocals.length; b++) {
          var bg = lineData.bgVocals[b];
          var bgWrap = document.createElement('div');
          bgWrap.className = 'md3e-bg-vocal-line';
          if (bg.words && bg.words.length > 0) {
            var builtBgWords = buildWordSpansInto(bgWrap, bg.words);
            for (var bw = 0; bw < builtBgWords.length; bw++) {
              allBgWords.push(builtBgWords[bw]);
            }
          } else {
            bgWrap.textContent = bg.text || '';
          }
          if (bg.roman) {
            var bgRoma = document.createElement('p');
            bgRoma.className = 'md3e-roma-line md3e-bg-vocal-roma';
            bgRoma.textContent = bg.roman;
            bgWrap.appendChild(bgRoma);
          }
          if (bg.translation) {
            var bgTrans = document.createElement('p');
            bgTrans.className = 'md3e-bg-vocal-trans';
            bgTrans.textContent = bg.translation;
            bgWrap.appendChild(bgTrans);
          }
          li.appendChild(bgWrap);
        }
        if (allBgWords.length > 0) {
          li.__md3eBgWords = allBgWords;
        }
      }

      rootTarget.appendChild(li);
    }

    if (frag) ul.appendChild(frag);
    if (host.classList) host.classList.add('md3e-ttml-active');
    if (nativeUl.nextSibling) {
      host.insertBefore(ul, nativeUl.nextSibling);
    } else {
      host.appendChild(ul);
    }
    ensureUlVerticalPadding(ul);

    ttmlMountEl = ul;
    ttmlNativeHostEl = host;
    activeTtmlData = ttmlData;
    activeTtmlSongId = songId || '';
    activeTtmlSignature = sig;
    return ul;
  }

  function fetchAmllTtmlForTrack(songId) {
    if (!songId || !/^\d+$/.test(songId) || typeof fetch !== 'function') return;
    if (ttmlCache && ttmlCache.has(songId)) return;
    if (pendingTtmlFetchId === songId) return;
    pendingTtmlFetchId = songId;

    var timer = null;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    if (controller) {
      timer = setTimeout(function () {
        try { controller.abort(); } catch (e) {}
      }, 6500);
      if (timer && typeof timer.unref === 'function') timer.unref();
    }

    var opts = controller ? { signal: controller.signal } : {};
    fetch(AMLL_TTML_BASE + songId + '.ttml', opts)
      .then(function (resp) {
        if (!resp || !resp.ok) return null;
        return resp.text();
      })
      .then(function (xmlStr) {
        var parsed = xmlStr ? parseTtml(xmlStr) : null;
        putLimitedCache(ttmlCache, songId, parsed);
        if (pendingTtmlFetchId === songId) pendingTtmlFetchId = '';
        if (parsed && getCurrentSongId() === songId) {
          var cfg = peekConfig();
          if (cfg && cfg.lyricAmllTtml && cfg.vinylGlass !== false && isVinylPlayerOpen()) {
            var natUl = findNativeLyricUl();
            if (natUl) {
              var trackRoma = activeRomaSongId === songId ? activeRomaLines : null;
              var mounted = ensureTtmlStage(natUl, parsed, trackRoma, songId);
              if (mounted) restoreLyricInstant(mounted);
            }
          }
        }
      })
      .catch(function () {
        putLimitedCache(ttmlCache, songId, null);
        if (pendingTtmlFetchId === songId) pendingTtmlFetchId = '';
      })
      .then(function () {
        if (timer !== null) clearTimeout(timer);
      });
  }

  function fetchRomajiForTrack(songId) {
    if (!songId || !/^\d+$/.test(songId) || typeof fetch !== 'function') return;
    if (romaCache && romaCache.has(songId)) return;
    if (pendingRomaFetchId === songId) return;
    pendingRomaFetchId = songId;

    var primaryUrl = 'https://music.163.com/api/song/lyric?id=' + encodeURIComponent(songId) + '&lv=1&tv=1&rv=1&yv=1';
    var fallbackUrl = '/api/song/lyric/v1?id=' + encodeURIComponent(songId) + '&lv=1&tv=1&rv=1&yv=1';

    function fetchJsonSafe(url, opts) {
      return fetch(url, opts || {}).then(function (resp) {
        if (!resp || !resp.ok) return null;
        return resp.json();
      }).catch(function () {
        return null;
      });
    }

    fetchJsonSafe(primaryUrl)
      .then(function (data) {
        if (data && (data.romalrc || data.yromalrc)) return data;
        return fetchJsonSafe(fallbackUrl, { credentials: 'same-origin' });
      })
      .then(function (data) {
        var rawRoma = data && data.romalrc ? data.romalrc.lyric : '';
        var rawYroma = data && data.yromalrc ? data.yromalrc.lyric : '';
        var parsed = parseRomaLrc(rawRoma, rawYroma);
        var val = parsed.length ? parsed : null;
        putLimitedCache(romaCache, songId, val);
        if (pendingRomaFetchId === songId) pendingRomaFetchId = '';
        if (val && getCurrentSongId() === songId) {
          activeRomaLines = val;
          activeRomaSongId = songId;
          var cfg = peekConfig();
          if (cfg && cfg.lyricRomaji && cfg.vinylGlass !== false && isVinylPlayerOpen()) {
            var natUl = findNativeLyricUl();
            if (natUl) {
              syncExternalLyricSources(natUl);
              var curUl = findLyricUl();
              if (curUl) recenterActiveLineInstant(curUl, 6, true);
            }
          }
        }
      })
      .catch(function () {
        putLimitedCache(romaCache, songId, null);
        if (pendingRomaFetchId === songId) pendingRomaFetchId = '';
      });
  }

  function syncExternalLyricSources(nativeUl) {
    if (!isVinylGlassEnabled()) return null;
    var cfg = peekConfig();
    var targetNative = nativeUl || findNativeLyricUl();
    var songId = getCurrentSongId(targetNative);
    var romaLines = null;

    if (cfg && cfg.lyricRomaji) {
      romaLines = getReduxRomajiLines(targetNative);
      if (romaLines && romaLines.length) {
        activeRomaLines = romaLines;
        activeRomaSongId = songId;
      } else if (songId && romaCache && romaCache.has(songId)) {
        romaLines = romaCache.get(songId);
        activeRomaLines = romaLines;
        activeRomaSongId = songId;
      } else if (songId && /^\d+$/.test(songId)) {
        fetchRomajiForTrack(songId);
      }
    } else {
      romaLines = null;
    }

    if (cfg && cfg.lyricAmllTtml && cfg.vinylGlass !== false && isVinylPlayerOpen() && targetNative) {
      if (songId && ttmlCache && ttmlCache.has(songId)) {
        var cachedTtml = ttmlCache.get(songId);
        if (cachedTtml && cachedTtml.lines && cachedTtml.lines.length) {
          ensureTtmlStage(targetNative, cachedTtml, romaLines, songId);
          return ttmlMountEl;
        }
      } else if (songId && /^\d+$/.test(songId)) {
        fetchAmllTtmlForTrack(songId);
      }
    }

    unmountTtmlStage();
    if (targetNative) {
      if (cfg && cfg.lyricRomaji && romaLines && romaLines.length) {
        hydrateRomajiLines(targetNative, romaLines);
      } else {
        stripRomajiFromUl(targetNative);
      }
    }
    return null;
  }

  function onStageOptionsChange() {
    if (!isVinylGlassEnabled()) {
      unmountTtmlStage();
      return;
    }
    var natUl = findNativeLyricUl();
    if (natUl) {
      syncExternalLyricSources(natUl);
      var activeUl = findLyricUl();
      if (activeUl && isVinylPlayerOpen()) {
        restoreLyricInstant(activeUl);
      }
    } else {
      unmountTtmlStage();
    }
  }

  function getActiveSourceInfo() {
    if (ttmlMountEl && ttmlMountEl.isConnected !== false && activeTtmlData) {
      return {
        source: 'ttml',
        hasDuet: Boolean(activeTtmlData.hasDuet),
        hasBgVocals: Boolean(activeTtmlData.hasBgVocals),
        hasRoman: Boolean(activeTtmlData.hasRoman || (activeRomaLines && activeRomaLines.length))
      };
    }
    if (parsedYrcCache && parsedYrcCache.length > 0) {
      return {
        source: 'yrc',
        hasDuet: false,
        hasBgVocals: false,
        hasRoman: Boolean(activeRomaLines && activeRomaLines.length)
      };
    }
    return {
      source: 'lrc',
      hasDuet: false,
      hasBgVocals: false,
      hasRoman: Boolean(activeRomaLines && activeRomaLines.length)
    };
  }

  function findNativeLyricUl() {
    var rec = document.getElementById('mod_pc_lyric_record');
    if (rec && (!rec.classList || !rec.classList.contains('md3e-ttml-stage'))) {
      return rec;
    }
    return document.querySelector(
      '[class*="LyricDisplayInnerContainer_"] ul.lyric:not(.md3e-ttml-stage), ' +
      '[class*="LyricDisplayInnerContainer_"] .lyric:not(.md3e-ttml-stage), ' +
      '[class*="LyricDefaultPageContainer_"] .lyric:not(.md3e-ttml-stage)'
    );
  }

  function findLyricUl() {
    if (ttmlMountEl && ttmlMountEl.isConnected !== false) {
      return ttmlMountEl;
    }
    return findNativeLyricUl();
  }

  function getLiveLyricUl() {
    return (observedLyricUl && observedLyricUl.isConnected !== false) ? observedLyricUl : findLyricUl();
  }

  function cancelVinylOpenTasks() {
    if (settleTimer1 !== null) {
      clearTimeout(settleTimer1);
      settleTimer1 = null;
    }
    if (positionSafetyTimer !== null) {
      clearTimeout(positionSafetyTimer);
      positionSafetyTimer = null;
    }
    if (noTransitionTimer !== null) {
      clearTimeout(noTransitionTimer);
      noTransitionTimer = null;
    }
    if (openingSnapRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(openingSnapRaf);
      openingSnapRaf = null;
    }
    if (openingSnapRaf2 !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(openingSnapRaf2);
      openingSnapRaf2 = null;
    }
    if (vinylMountWatchRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(vinylMountWatchRaf);
      vinylMountWatchRaf = null;
    }
    if (observedLyricUl && observedLyricUl.classList) {
      observedLyricUl.classList.remove('md3e-no-transition');
    }
  }

  function onVinylClosing() {
    cancelVinylOpenTasks();
    stopWordLoop();
  }

  function watchForLyricMount() {
    if (vinylMountWatchRaf !== null || typeof requestAnimationFrame !== 'function') return;
    vinylMountWatchStart = nowMs();
    var stepWatch = function () {
      vinylMountWatchRaf = null;
      if (!isVinylPlayerOpen()) return;
      var ul = findLyricUl();
      if (ul && ul.querySelectorAll('li.line').length > 0) {
        attachTrackAreaObserver();
        restoreLyricInstant(ul);
        return;
      }
      if ((nowMs() - vinylMountWatchStart) < 1500) {
        vinylMountWatchRaf = requestAnimationFrame(stepWatch);
      } else if (ul) {
        markUlPositioned(ul);
      }
    };
    vinylMountWatchRaf = requestAnimationFrame(stepWatch);
  }

  function attachRootLyricMountObserver() {
    if (!isVinylGlassEnabled()) return;
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    var vinylContainer = document.querySelector('[class*="VinylPageContainer_"]') ||
      document.getElementById('page_pc_songplay') ||
      document.getElementById('vinyl-page-container');
    var target = vinylContainer || document.body;
    if (!target) return;
    if (rootLyricMountObserver && rootLyricMountTarget === target && target.isConnected !== false) {
      return;
    }
    if (!rootLyricMountObserver) {
      rootLyricMountObserver = new MutationObserver(function () {
        if (rootLyricMountTarget === document.body) {
          var nextVinyl = document.querySelector('[class*="VinylPageContainer_"]') ||
            document.getElementById('page_pc_songplay') ||
            document.getElementById('vinyl-page-container');
          if (nextVinyl && nextVinyl !== rootLyricMountTarget) {
            rootLyricMountTarget = nextVinyl;
            rootLyricMountObserver.disconnect();
            rootLyricMountObserver.observe(nextVinyl, { childList: true, subtree: true });
          }
        }
        if (observedLyricUl && observedLyricUl.isConnected !== false &&
            observedLyricUl.classList && observedLyricUl.classList.contains('md3e-lyric-positioned')) {
          return;
        }
        var ul = findLyricUl();
        if (ul && !ul.classList.contains('md3e-lyric-positioned') && ul.querySelectorAll('li.line').length > 0) {
          restoreLyricInstant(ul);
        }
      });
    } else {
      rootLyricMountObserver.disconnect();
    }
    rootLyricMountTarget = target;
    rootLyricMountObserver.observe(target, { childList: true, subtree: true });
  }

  function disconnectRootLyricMountObserver() {
    if (rootLyricMountObserver && typeof rootLyricMountObserver.disconnect === 'function') {
      rootLyricMountObserver.disconnect();
    }
    rootLyricMountTarget = null;
  }

  function ensureUlVerticalPadding(ul) {
    if (ul && ul.style && !ul.style.paddingTop && ul.clientHeight > 80 && typeof ul.getBoundingClientRect === 'function') {
      var halfH = Math.round(ul.clientHeight / 2);
      ul.style.paddingTop = Math.max(0, halfH - 20) + 'px';
      ul.style.paddingBottom = halfH + 'px';
      ul.__md3eInjectedPadding = true;
      ul.__md3eLastPaddingKey = ul.style.paddingTop + '|' + ul.style.paddingBottom;
    }
  }

  function restoreLyricInstant(ul) {
    if (!ul || !isVinylGlassEnabled()) return;
    cancelVinylOpenTasks();
    initNativeClock();
    syncFreeStartTime();
    vinylOpenedAt = nowMs();
    userScrollActive = false;
    setBackBtnVisible(false);

    if (!ul.classList || !ul.classList.contains('md3e-ttml-stage')) {
      var mountedTtml = syncExternalLyricSources(ul);
      if (mountedTtml) ul = mountedTtml;
    }

    var isSameHydratedUl = Boolean(
      ul === observedLyricUl &&
      ul.isConnected !== false &&
      activeYrcSig &&
      ul.__md3eHydratedSig === activeYrcSig &&
      ul.querySelectorAll('li.line').length > 0
    );

    if (!isSameHydratedUl) {
      ul.__md3eEntriesDirty = true;
      ul.__md3eCheckStrayCurrent = true;
    }
    if (ul.classList) ul.classList.add('md3e-no-transition');
    ensureUlVerticalPadding(ul);

    attachLyricObserver(ul);
    if (ul.isConnected !== false) {
      disconnectRootLyricMountObserver();
    }
    patchSmoothScroll(ul);
    ensureBackToPlayingBtn(ul);
    hydrateYrcLines(ul);

    var synced = syncActiveLineFromClock(ul, { instant: true, checkStray: !isSameHydratedUl });
    if (!synced) {
      updateLineFocusClasses(ul);
      snapToActiveLine(ul);
    }
    if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
      activeWords = activeLineEl.__md3eYrcWords;
    }
    if (activeWords && activeWords.length > 0) {
      forceWordTick = true;
      updateWordsForCurrentLine(getWordTimeMs());
    }
    if (ul.scrollHeight > 0) {
      ul.__md3eLastScrollHeight = ul.scrollHeight;
    }
    ensureWordLoop();

    if (ul.clientHeight > 40) {
      markUlPositioned(ul);
    } else {
      positionSafetyTimer = setTimeout(function () {
        positionSafetyTimer = null;
        var curUl = getLiveLyricUl() || ul;
        if (!curUl) return;
        if (curUl.clientHeight > 40 && !userScrollActive && isVinylPlayerOpen()) {
          if (!syncActiveLineFromClock(curUl, { instant: true, checkStray: true })) {
            updateLineFocusClasses(curUl);
            snapToActiveLine(curUl);
          }
        }
        markUlPositioned(curUl);
      }, 120);
      if (positionSafetyTimer && typeof positionSafetyTimer.unref === 'function') {
        positionSafetyTimer.unref();
      }
    }

    if (typeof requestAnimationFrame === 'function') {
      openingSnapRaf = requestAnimationFrame(function () {
        openingSnapRaf = null;
        var curUl = findLyricUl() || ul;
        if (curUl && curUl.clientHeight > 40 && !userScrollActive && isVinylPlayerOpen()) {
          if (!syncActiveLineFromClock(curUl, { instant: true, checkStray: !isSameHydratedUl })) {
            updateLineFocusClasses(curUl);
            snapToActiveLine(curUl);
          }
        }
        if (curUl && (curUl.clientHeight > 40 || !curUl.querySelectorAll('li.line').length)) {
          markUlPositioned(curUl);
        }
      });
    } else {
      markUlPositioned(ul);
    }

    noTransitionTimer = setTimeout(function () {
      noTransitionTimer = null;
      var curUl = getLiveLyricUl() || ul;
      if (curUl && curUl.classList) curUl.classList.remove('md3e-no-transition');
      if (ul && ul !== curUl && ul.classList) ul.classList.remove('md3e-no-transition');
    }, 340);
    if (noTransitionTimer && typeof noTransitionTimer.unref === 'function') {
      noTransitionTimer.unref();
    }
  }

  function scheduleOperatorRecenter() {
    userScrollActive = false;
    setBackBtnVisible(false);

    var curStage = getLiveLyricUl();
    if (!curStage || !curStage.classList || !curStage.classList.contains('md3e-ttml-stage')) {
      syncExternalLyricSources(curStage || findNativeLyricUl());
    }
    for (var i = 0; i < operatorRecenterTimers.length; i++) {
      clearTimeout(operatorRecenterTimers[i]);
    }
    operatorRecenterTimers = [];
    var recenterNow = function () {
      var curUl = getLiveLyricUl();
      if (!curUl || !isVinylPlayerOpen()) return;
      var prevRawOff = lastAppliedRawOffsetMs;
      var prevUserOff = activeUserOffsetMs;
      getLyricSourceData(curUl);
      if (lastAppliedRawOffsetMs !== prevRawOff || activeUserOffsetMs !== prevUserOff) {
        onLyricDataChange();
      }
      if (userScrollActive) return;
      curUl.__md3eEntriesDirty = true;
      if (isLiveClockActive()) {
        syncActiveLineFromClock(curUl, { instant: true, checkStray: true });
      }
      recenterActiveLineInstant(curUl, 10, true);
      if (curUl.scrollHeight > 0) curUl.__md3eLastScrollHeight = curUl.scrollHeight;
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(recenterNow);
    }
    var delays = [100, 260];
    for (var d = 0; d < delays.length; d++) {
      var tid = setTimeout(recenterNow, delays[d]);
      if (tid && typeof tid.unref === 'function') tid.unref();
      operatorRecenterTimers.push(tid);
    }
  }

  function attachTrackAreaObserver() {
    if (!isVinylGlassEnabled()) return;
    if (!observedTrackArea || !observedTrackArea.isConnected) {
      var area = document.querySelector('[class*="TrackDisplayContainer_"] .area');
      if (area && area !== observedTrackArea && typeof MutationObserver !== 'undefined') {
        observedTrackArea = area;
        if (!trackAreaObserver) {
          trackAreaObserver = new MutationObserver(function () {
            if (observedLyricUl && observedLyricUl.isConnected !== false) return;
            var ul = findLyricUl();
            if (ul && (ul !== observedLyricUl || (observedLyricUl && !observedLyricUl.isConnected))) {
              restoreLyricInstant(ul);
            }
          });
        } else {
          trackAreaObserver.disconnect();
        }
        trackAreaObserver.observe(area, { childList: true, subtree: true });
      }
    }

    if (!tabDelegationBound && document && typeof document.addEventListener === 'function') {
      tabDelegationBound = true;
      document.addEventListener('click', function (ev) {
        if (!ev || !ev.target || !ev.target.closest) return;
        if (isVinylPlayerOpen() && ev.target.closest(
          '[class*="LyricOperatorContainer_"], [class*="LyricSetting"], [class*="FontSize"]'
        )) {
          scheduleOperatorRecenter();
          return;
        }
        if (isVinylPlayerOpen() && ev.target.closest('.cmd-popover-wrapper') &&
            document.querySelector('[class*="VinylPageContainer_"] [class*="LyricOperatorContainer_"]')) {
          scheduleOperatorRecenter();
          return;
        }
        var tab = ev.target.closest('[class*="TrackDisplayContainer_"] .tab-group .tab, #demo-tab-lyrics');
        if (!tab) return;
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(function () {
            if (!isVinylGlassEnabled()) return;
            var ul = findLyricUl();
            if (ul && (ul !== observedLyricUl || (observedLyricUl && !observedLyricUl.isConnected))) {
              restoreLyricInstant(ul);
            }
          });
        }
      }, true);
    }
  }

  function attachLyricObserver(ul) {
    if (!ul || !isVinylGlassEnabled() || ul === observedLyricUl) return;
    observedLyricUl = ul;
    activeLineEl = null;
    activeWords = null;

    if (!lyricObserver) {
      lyricObserver = new MutationObserver(function (mutations) {
        if (isApplyingClockClass) return;
        var hasUlChildList = false;
        var hasInnerLineChildList = false;
        var hasLineClass = false;
        var hasDataTime = false;
        for (var i = 0; i < mutations.length; i++) {
          var m = mutations[i];
          var t = m.target;
          if (t && isMd3eOwnedNode(t)) continue;
          if (t && t.closest && t.closest('.md3e-yrc-line')) continue;
          if (m.type === 'childList') {
            if (hasNonMd3eNode(m.addedNodes) || hasNonMd3eNode(m.removedNodes)) {
              if (t === ul) {
                hasUlChildList = true;
              } else {
                hasInnerLineChildList = true;
              }
            }
          } else if (m.type === 'attributes' && t && t.classList &&
              (t.classList.contains('line') || t.classList.contains('lyric-line'))) {
            if (m.attributeName === 'data-time') {
              hasDataTime = true;
            } else if (m.attributeName === 'class') {
              hasLineClass = true;
            }
          }
        }
        if (hasUlChildList || hasDataTime) {
          ul.__md3eLineEntriesSig = '';
          ul.__md3eEntriesDirty = true;
          ul.__md3eCheckStrayCurrent = true;
          if (!activeLineEl || activeLineEl.isConnected === false) {
            ul.__md3eClockIdx = -1;
            activeLineEl = null;
            activeWords = null;
          }
          ul.__md3eYrcUsedMap = null;
          ul.__md3eHydratedSig = '';
          ul.__md3eHydratedCount = 0;
          if (hasUlChildList && !userScrollActive && isVinylPlayerOpen() && typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(function () {
              var curUl = getLiveLyricUl();
              if (curUl && !userScrollActive && isVinylPlayerOpen()) {
                if (!curUl.__md3eIsGliding && activeLineEl && activeLineEl.isConnected !== false) {
                  var driftTop = getLineCenterScrollTop(curUl, activeLineEl);
                  if (Math.abs((curUl.scrollTop || 0) - driftTop) > 24) {
                    if (typeof curUl.__md3eGlideTo === 'function') {
                      curUl.__md3eGlideTo(driftTop, 340, false);
                    } else {
                      recenterActiveLineInstant(curUl, 24, true);
                    }
                  }
                }
                if (curUl.scrollHeight > 0) curUl.__md3eLastScrollHeight = curUl.scrollHeight;
              }
            });
          }
          scheduleScan();
          return;
        }
        if (hasInnerLineChildList && activeLineEl && !(activeLineEl.classList && activeLineEl.classList.contains('md3e-ttml-line')) &&
            parsedYrcCache.length > 0 && activeYrcSig && activeLineEl.__md3eYrcBlockedSig !== activeYrcSig &&
            activeLineEl.__md3eYrcWords && typeof activeLineEl.querySelector === 'function' && !activeLineEl.querySelector('.md3e-yrc-line')) {
          var prevInnerApp = isApplyingClockClass;
          isApplyingClockClass = true;
          try {
            activeLineEl.__md3eYrcWords = null;
            activeLineEl.__md3eYrcSig = '';
            activeLineEl.__md3eYrcLineKey = '';
            hydrateSingleLine(activeLineEl, activeYrcSig, activeYrcOffsetMs, buildLiveUsedMap(ul, activeYrcSig), 0, activeYrcLrcOffsetMs);
            if (activeLineEl.__md3eYrcWords) {
              bindActiveWords(activeLineEl.__md3eYrcWords);
              forceWordTick = true;
              updateWordsForCurrentLine(getWordTimeMs(), true);
            }
          } finally {
            drainOwnLyricMutations();
            isApplyingClockClass = prevInnerApp;
          }
        }
        if (hasLineClass) {
          ul.__md3eCheckStrayCurrent = true;
          var pausedFrozen = Boolean(!isLiveClockActive() && hasNativeProgress && !isPlaybackRunning());
          if (isLiveClockActive() || pausedFrozen || hasClockGraceAuthority()) {
            var repairOpts = { instant: false, checkStray: true };
            if (!isLiveClockActive()) repairOpts.timeMs = getLineTimeMs();
            syncActiveLineFromClock(ul, repairOpts);
            if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
              bindActiveWords(activeLineEl.__md3eYrcWords);
              forceWordTick = true;
            }
            if (activeWords && activeWords.length > 0) {
              updateWordsForCurrentLine(getWordTimeMs(), pausedFrozen);
            }
            return;
          }
          scheduleScan();
        }
      });
    } else {
      lyricObserver.disconnect();
    }

    lyricObserver.observe(ul, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-time']
    });

    ul.__md3eLastScrollHeight = ul.scrollHeight || 0;
    ul.__md3eLastPaddingKey = ul.style ? ((ul.style.paddingTop || '') + '|' + (ul.style.paddingBottom || '')) : '';
    if (typeof MutationObserver !== 'undefined') {
      if (!ulStyleObserver) {
        ulStyleObserver = new MutationObserver(function () {
          var curUl = getLiveLyricUl();
          if (!curUl) return;
          var nextPaddingKey = curUl.style ? ((curUl.style.paddingTop || '') + '|' + (curUl.style.paddingBottom || '')) : '';
          if (nextPaddingKey !== curUl.__md3eLastPaddingKey) {
            curUl.__md3eLastPaddingKey = nextPaddingKey;
            if (!userScrollActive && isVinylPlayerOpen()) {
              recenterActiveLineInstant(curUl, 4);
            }
          }
        });
      } else {
        ulStyleObserver.disconnect();
      }
      ulStyleObserver.observe(ul, {
        childList: false,
        subtree: false,
        attributes: true,
        attributeFilter: ['style']
      });
    }

    if (typeof ResizeObserver === 'function') {
      if (!ulResizeObserver) {
        ulResizeObserver = new ResizeObserver(function () {
          var curUl = getLiveLyricUl();
          if (!curUl || userScrollActive || !isVinylPlayerOpen()) return;
          recenterActiveLineInstant(curUl, 12);
        });
      } else {
        ulResizeObserver.disconnect();
      }
      ulResizeObserver.observe(ul);
    }
  }

  function scanNow() {
    initNativeClock();
    if (!isVinylGlassEnabled()) {
      stopWordLoop();
      return;
    }
    attachRootLyricMountObserver();
    attachTrackAreaObserver();
    syncFreeStartTime();
    var nativeUl = findNativeLyricUl();
    if (nativeUl) syncExternalLyricSources(nativeUl);
    var ul = findLyricUl();
    if (!ul) {
      observedLyricUl = null;
      activeLineEl = null;
      activeWords = null;
      setBackBtnVisible(false);
      stopWordLoop();
      return;
    }
    var isNewMount = ul !== observedLyricUl;
    if ((isNewMount || (ul.classList && !ul.classList.contains('md3e-lyric-positioned'))) && isVinylPlayerOpen()) {
      restoreLyricInstant(ul);
      return;
    }
    attachLyricObserver(ul);
    patchSmoothScroll(ul);
    hydrateYrcLines(ul);
    var syncOpts = { instant: false };
    if (!isLiveClockActive() && hasNativeProgress && !isPlaybackRunning()) {
      // Paused: the live clock is cold, so re-apply the frozen position. This
      // runs from the lyric MutationObserver (pause re-renders clear our
      // classes), not from a polling loop.
      syncOpts.timeMs = getLineTimeMs();
    }
    if (!syncActiveLineFromClock(ul, syncOpts)) {
      updateLineFocusClasses(ul);
    }
    if (syncOpts.timeMs !== undefined) {
      // A paused re-render can also rebuild the per-word nodes; re-apply their
      // frozen state so the highlighted word does not reset to the line start.
      updateWordsForCurrentLine(getWordTimeMs(), true);
    }
    if (!ul.querySelectorAll('li.line').length) {
      markUlPositioned(ul);
    }
    ensureWordLoop();
  }

  function scheduleScan() {
    if (scanTimer !== null) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      scanNow();
    }, 32);
    if (scanTimer && typeof scanTimer.unref === 'function') scanTimer.unref();
  }

  function prepareForVinylOpen() {
    if (!isVinylGlassEnabled()) return;
    attachRootLyricMountObserver();
    initNativeClock();
    syncFreeStartTime();
    var nativeUl = findNativeLyricUl();
    if (nativeUl) syncExternalLyricSources(nativeUl);
    var ul = findLyricUl();
    if (ul && ul.querySelectorAll('li.line').length > 0) {
      attachTrackAreaObserver();
      restoreLyricInstant(ul);
    } else {
      vinylOpenedAt = nowMs();
      if (ul) attachLyricObserver(ul);
      watchForLyricMount();
    }
  }

  function onVinylOpening() {
    if (!isVinylGlassEnabled()) return;
    initNativeClock();
    syncFreeStartTime();
    attachRootLyricMountObserver();
    if (vinylMountWatchRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(vinylMountWatchRaf);
      vinylMountWatchRaf = null;
    }
    var ul = findLyricUl();
    if (ul && ul === observedLyricUl && ul.isConnected !== false &&
        ul.classList && ul.classList.contains('md3e-lyric-positioned') &&
        activeYrcSig && ul.__md3eHydratedSig === activeYrcSig &&
        (nowMs() - vinylOpenedAt) < 350 && (wordRafId !== null || wordTimerId !== null)) {
      ensureWordLoop();
      return;
    }
    if (ul && ul.querySelectorAll('li.line').length > 0) {
      attachTrackAreaObserver();
      restoreLyricInstant(ul);
    } else {
      vinylOpenedAt = nowMs();
      if (ul) attachLyricObserver(ul);
      watchForLyricMount();
    }
  }

  function onTrackChange(trackId) {
    var tid = trackId ? String(trackId) : '';
    if (tid && tid === lastTrackId) return;
    lastTrackId = tid;
    lastTrackChangePerf = nowMs();
    stalePlayId = activePlayId;
    trackSwitchPending = true;
    userScrollActive = false;
    setBackBtnVisible(false);

    clockBaseMs = 0;
    clockBasePerf = nowMs();
    lastRawProgressMs = -1;
    preSeekProgressMs = -1;
    pendingSeekTargetMs = -1;
    pendingSeekUntilPerf = 0;
    seekConfirmPending = false;
    seekConfirmUntilPerf = 0;
    hasNativeProgress = false;
    lastNativeProgressPerf = 0;
    baseLyricKey = '';
    baseLyricOffsetMs = 0;
    baseFirstDataTimeMs = NaN;
    baseAnchorIdx = -1;
    activeUserOffsetMs = 0;
    ttmlUserOffsetMs = 0;
    freeStartTimeMs = 0;
    syncFreeStartTime();
    lastAppliedRawOffsetMs = 0;
    activeLineEl = null;
    activeWords = null;
    activeLineAllSung = false;
    activeFirstUnsungIdx = 0;
    lastWordUpdateTimeMs = -Infinity;
    forceWordTick = true;
    activeLineActivatedPerf = 0;
    activeTtmlData = null;
    activeTtmlSongId = '';
    activeTtmlSignature = '';
    activeRomaLines = null;
    activeRomaSongId = '';
    unmountTtmlStage();

    if (hydrateBatchTimer !== null) {
      clearTimeout(hydrateBatchTimer);
      hydrateBatchTimer = null;
    }
    if (onLyricDataRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(onLyricDataRafId);
      onLyricDataRafId = null;
    }
    if (onLyricDataSettleTimer !== null) {
      clearTimeout(onLyricDataSettleTimer);
      onLyricDataSettleTimer = null;
    }

    if (!isVinylGlassEnabled()) return;
    if (isVinylPlayerOpen()) {
      attachRootLyricMountObserver();
    }
    var ul = getLiveLyricUl();
    if (ul) {
      ul.__md3eLineEntriesSig = '';
      ul.__md3eEntriesDirty = true;
      ul.__md3eCheckStrayCurrent = true;
      ul.__md3eClockIdx = -1;
      ul.__md3eYrcUsedMap = null;
      ul.__md3eHydratedSig = '';
      ul.__md3eHydratedCount = 0;
      ul.__md3eLastScrolledLineEl = null;
      if (ul.classList) ul.classList.remove('md3e-clock-driven');
      markUlPositioned(ul);
    }
    ensureWordLoop();
  }

  function runPostLyricCommitSync() {
    if (!isVinylGlassEnabled()) return;
    var nextUl = findLyricUl();
    if (!nextUl) return;
    attachTrackAreaObserver();
    attachLyricObserver(nextUl);
    patchSmoothScroll(nextUl);
    ensureUlVerticalPadding(nextUl);
    nextUl.__md3eLineEntriesSig = '';
    nextUl.__md3eEntriesDirty = true;
    nextUl.__md3eCheckStrayCurrent = true;
    nextUl.__md3eClockIdx = -1;
    var prevRawOff = lastAppliedRawOffsetMs;
    var prevUserOff = activeUserOffsetMs;
    hydrateYrcLines(nextUl);
    var postOffsetChanged = (lastAppliedRawOffsetMs !== prevRawOff || activeUserOffsetMs !== prevUserOff);
    if (postOffsetChanged) {
      clearAllWordStates(nextUl);
      activeLineAllSung = false;
    }
    var isRecentTrackSwitch = Boolean(trackSwitchPending || (lastTrackChangePerf > 0 && (nowMs() - lastTrackChangePerf) < 1500));
    if (isLiveClockActive()) {
      syncActiveLineFromClock(nextUl, {
        instant: isVinylPlayerOpen() && ((nowMs() - vinylOpenedAt) < 500 || isRecentTrackSwitch),
        isSeek: postOffsetChanged,
        checkStray: true
      });
    } else {
      updateLineFocusClasses(nextUl);
    }
    if (activeLineEl && activeLineEl.__md3eYrcWords && activeWords !== activeLineEl.__md3eYrcWords) {
      activeWords = activeLineEl.__md3eYrcWords;
    }
    if (activeWords && activeWords.length > 0) {
      forceWordTick = true;
      updateWordsForCurrentLine(getWordTimeMs());
    }
    if (!userScrollActive && isVinylPlayerOpen()) {
      recenterActiveLineInstant(nextUl, isRecentTrackSwitch ? 4 : 16, isRecentTrackSwitch);
      if (nextUl.scrollHeight > 0) nextUl.__md3eLastScrollHeight = nextUl.scrollHeight;
    }
    markUlPositioned(nextUl);
    ensureWordLoop();
  }

  function onLyricDataChange() {
    if (!isVinylGlassEnabled()) return;
    var nativeUl = findNativeLyricUl();
    if (nativeUl) syncExternalLyricSources(nativeUl);
    var ul = findLyricUl();
    if (!ul) return;
    attachLyricObserver(ul);
    patchSmoothScroll(ul);
    ensureUlVerticalPadding(ul);
    ul.__md3eLineEntriesSig = '';
    ul.__md3eEntriesDirty = true;
    ul.__md3eCheckStrayCurrent = true;
    ul.__md3eClockIdx = -1;
    ul.__md3eYrcUsedMap = null;
    ul.__md3eHydratedSig = '';
    ul.__md3eHydratedCount = 0;
    if (activeLineEl && activeLineEl.isConnected === false) {
      activeLineEl = null;
      activeWords = null;
    }
    var prevRawOff = lastAppliedRawOffsetMs;
    var prevUserOff = activeUserOffsetMs;
    var hydratedTotal = hydrateYrcLines(ul);
    var offsetChanged = (lastAppliedRawOffsetMs !== prevRawOff || activeUserOffsetMs !== prevUserOff);
    if (offsetChanged) {
      clearAllWordStates(ul);
      activeLineAllSung = false;
      forceWordTick = true;
    }
    var isRecentTrackSwitch = Boolean(trackSwitchPending || (lastTrackChangePerf > 0 && (nowMs() - lastTrackChangePerf) < 1500));
    var synced = false;
    if (isLiveClockActive()) {
      synced = syncActiveLineFromClock(ul, {
        instant: isVinylPlayerOpen() && ((nowMs() - vinylOpenedAt) < 400 || isRecentTrackSwitch),
        isSeek: offsetChanged,
        checkStray: true
      });
    }
    if (!synced) {
      updateLineFocusClasses(ul);
    }
    if (activeWords && activeWords.length > 0) {
      forceWordTick = offsetChanged;
      lastWordTickPerf = nowMs();
      updateWordsForCurrentLine(getWordTimeMs());
    }
    if (!userScrollActive && isVinylPlayerOpen() && (isRecentTrackSwitch || !synced)) {
      recenterActiveLineInstant(ul, 4, true);
      if (ul.scrollHeight > 0) ul.__md3eLastScrollHeight = ul.scrollHeight;
    }
    markUlPositioned(ul);

    // Schedule post-React commit pass whenever DOM lines aren't hydrated yet, within track-switch settle window, or offset changed
    var shouldPostSync = offsetChanged || isRecentTrackSwitch || (hydratedTotal === 0 && parsedYrcCache.length > 0);
    if (shouldPostSync && typeof requestAnimationFrame === 'function') {
      if (onLyricDataRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(onLyricDataRafId);
      }
      onLyricDataRafId = requestAnimationFrame(function () {
        onLyricDataRafId = null;
        runPostLyricCommitSync();
      });
    }
    if (shouldPostSync) {
      if (onLyricDataSettleTimer !== null) {
        clearTimeout(onLyricDataSettleTimer);
        onLyricDataSettleTimer = null;
      }
      onLyricDataSettleTimer = setTimeout(function () {
        onLyricDataSettleTimer = null;
        runPostLyricCommitSync();
      }, 160);
      if (onLyricDataSettleTimer && typeof onLyricDataSettleTimer.unref === 'function') {
        onLyricDataSettleTimer.unref();
      }
    }
    ensureWordLoop();
  }

  function onPlayingStateChange(val) {
    var nextPlaying = null;
    if (typeof val === 'boolean') {
      nextPlaying = val;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      nextPlaying = isReduxPlayingCode(val);
    }
    if (nextPlaying !== null) {
      var tNow = nowMs();
      lastReduxStatePerf = tNow;
      var wasRunning = isPlaybackRunning();
      reduxPlaying = nextPlaying;
      if (!nextPlaying) {
        if (wasRunning) {
          clockBaseMs = getCurrentTimeMs();
        }
        clockBasePerf = tNow;
        nativePlaying = false;
        lastNativeStatePerf = tNow;
        pauseActiveWaapiSweeps();
        stopWordLoop();
        return;
      }
      if (!wasRunning) {
        clockBasePerf = tNow;
        if (hasNativeProgress) lastNativeProgressPerf = tNow;
        syncFreeStartTime();
      }
      nativePlaying = true;
      lastNativeStatePerf = tNow;
      forceWordTick = true;
      scheduleBridgeFallbackCheck();
    }
    ensureWordLoop();
  }

  function clearVisibilityResumeTasks() {
    if (visibilityResumeRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(visibilityResumeRaf);
    }
    visibilityResumeRaf = null;
    if (visibilityResumeTimer !== null) {
      clearTimeout(visibilityResumeTimer);
      visibilityResumeTimer = null;
    }
  }

  function resyncAfterVisibilityWake() {
    if (typeof document !== 'undefined' && document.hidden === true) return;
    if (!isVinylPlayerOpen()) return;
    var tNow = nowMs();
    syncFreeStartTime();
    pollLiveProgressGetter(tNow, true);
    var ul = getLiveLyricUl() || findLyricUl();
    if (!ul) {
      scanNow();
      return;
    }
    if (typeof ul.__md3eCancelScroll === 'function') ul.__md3eCancelScroll();
    ul.__md3eEntriesDirty = true;
    ul.__md3eCheckStrayCurrent = true;
    ul.__md3eLastScrolledLineEl = null;
    var synced = syncActiveLineFromClock(ul, { instant: true, checkStray: true });
    if (!synced) {
      updateLineFocusClasses(ul);
      if (ul.clientHeight > 40) snapToActiveLine(ul);
    }
    var hasBgWake = Boolean(activeLineEl && activeLineEl.__md3eBgWords && activeLineEl.__md3eBgWords.length > 0);
    if ((activeWords && activeWords.length > 0) || hasBgWake || activeOverlapLineEls.length > 0 || isTtmlStageActive()) {
      activeLineAllSung = false;
      forceWordTick = false;
      lastWordTickPerf = tNow;
      updateWordsForCurrentLine(getWordTimeMs(), true);
    }
    lastWordLoopTickPerf = tNow;
    stopWordLoop();
    ensureWordLoop();
  }

  function onVisibilityChange(hidden) {
    clearVisibilityResumeTasks();
    if (hidden) {
      if (observedLyricUl && typeof observedLyricUl.__md3eCancelScroll === 'function') {
        observedLyricUl.__md3eCancelScroll();
      }
      stopWordLoop();
      return;
    }
    if (!isVinylPlayerOpen()) return;
    resyncAfterVisibilityWake();
    if (typeof requestAnimationFrame === 'function') {
      visibilityResumeRaf = requestAnimationFrame(function () {
        visibilityResumeRaf = null;
        resyncAfterVisibilityWake();
      });
    }
    visibilityResumeTimer = setTimeout(function () {
      visibilityResumeTimer = null;
      resyncAfterVisibilityWake();
    }, 160);
    if (visibilityResumeTimer && typeof visibilityResumeTimer.unref === 'function') {
      visibilityResumeTimer.unref();
    }
  }

  function onWindowFocus() {
    if (typeof document !== 'undefined' && document.hidden === true) return;
    if (!isVinylPlayerOpen()) return;
    var tNow = nowMs();
    var ulAlive = Boolean(observedLyricUl && observedLyricUl.isConnected !== false);
    var loopStalled = Boolean(
      isPlaybackRunning() && (
        (wordRafId === null && wordTimerId === null) ||
        (lastWordLoopTickPerf > 0 && (tNow - lastWordLoopTickPerf) > 1500)
      )
    );
    if (!ulAlive || loopStalled) {
      resyncAfterVisibilityWake();
      return;
    }
    pollLiveProgressGetter(tNow, false);
    ensureWordLoop();
  }

  function teardownLyricUl(ul) {
    if (!ul) return;
    if (typeof ul.__md3eCancelScroll === 'function') ul.__md3eCancelScroll();
    if (typeof ul.__md3eClearScrollBlurTimer === 'function') ul.__md3eClearScrollBlurTimer();
    if (ul.__md3eScrollHandlers && typeof ul.removeEventListener === 'function') {
      ul.removeEventListener('wheel', ul.__md3eScrollHandlers.wheel);
      ul.removeEventListener('pointerdown', ul.__md3eScrollHandlers.pointerdown);
      ul.removeEventListener('touchstart', ul.__md3eScrollHandlers.touchstart);
      ul.removeEventListener('scroll', ul.__md3eScrollHandlers.scroll);
    }
    if (ul.__md3eScrollPatched) {
      if (ul.__md3eHasOwnScrollTo) {
        ul.scrollTo = ul.__md3eOrigScrollTo;
      } else {
        try {
          delete ul.scrollTo;
        } catch (e) {
          ul.scrollTo = ul.__md3eOrigScrollTo;
        }
      }
    }
    if (ul.__md3eScrollTopGuarded) {
      try {
        delete ul.scrollTop;
      } catch (e) {}
      ul.__md3eScrollTopGuarded = false;
    }
    ul.__md3eScrollPatched = false;
    ul.__md3eScrollHandlers = null;
    ul.__md3eOrigScrollTo = undefined;
    ul.__md3eHasOwnScrollTo = false;
    ul.__md3eIsGliding = false;
    ul.__md3eLastScrolledLineEl = null;
    stripYrcFromUl(ul);
    stripRomajiFromUl(ul);
    if (typeof ul.querySelectorAll === 'function') {
      var allLines = ul.querySelectorAll('li.line, .lyric-line');
      for (var liIdx = 0; liIdx < allLines.length; liIdx++) {
        var lEl = allLines[liIdx];
        if (lEl.__md3eResetTimer) {
          clearTimeout(lEl.__md3eResetTimer);
          lEl.__md3eResetTimer = null;
        }
        if (lEl.classList) {
          lEl.classList.remove('md3e-active', 'md3e-past', 'md3e-duet-overlap', 'md3e-has-yrc');
          for (var nr = 1; nr <= 6; nr++) lEl.classList.remove('md3e-near-' + nr);
        }
        if (typeof lEl.removeAttribute === 'function') {
          lEl.removeAttribute('data-md3e-active');
          lEl.removeAttribute('data-md3e-near');
          lEl.removeAttribute('data-md3e-overlap');
          lEl.removeAttribute('data-md3e-has-yrc');
        }
      }
    }
    if (ul.classList) {
      ul.classList.remove('md3e-clock-driven', 'md3e-lyric-positioned', 'md3e-no-transition', 'md3e-lyric-scrolling');
    }
    if (typeof ul.removeAttribute === 'function') {
      ul.removeAttribute('data-md3e-positioned');
    }
    if (ul.__md3eInjectedPadding && ul.style) {
      ul.style.paddingTop = '';
      ul.style.paddingBottom = '';
      ul.__md3eInjectedPadding = false;
      ul.__md3eLastPaddingKey = '';
    }
    if (ul.parentElement && typeof ul.parentElement.querySelector === 'function') {
      var btn = ul.parentElement.querySelector('.md3e-lyric-back-btn');
      if (btn && btn.parentNode && typeof btn.parentNode.removeChild === 'function') {
        btn.parentNode.removeChild(btn);
      }
    }
  }

  function onVinylGlassChange(enabled) {
    clearVisibilityResumeTasks();
    if (enabled === false) {
      stopWordLoop();
      cancelVinylOpenTasks();
      if (hydrateBatchTimer !== null) {
        clearTimeout(hydrateBatchTimer);
        hydrateBatchTimer = null;
      }
      if (onLyricDataRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(onLyricDataRafId);
        onLyricDataRafId = null;
      }
      if (onLyricDataSettleTimer !== null) {
        clearTimeout(onLyricDataSettleTimer);
        onLyricDataSettleTimer = null;
      }
      if (scanTimer !== null) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      for (var opIdx = 0; opIdx < operatorRecenterTimers.length; opIdx++) {
        clearTimeout(operatorRecenterTimers[opIdx]);
      }
      operatorRecenterTimers = [];
      unmountTtmlStage();
      if (lyricObserver) {
        lyricObserver.disconnect();
      }
      if (ulStyleObserver) {
        ulStyleObserver.disconnect();
      }
      if (ulResizeObserver) {
        ulResizeObserver.disconnect();
      }
      disconnectRootLyricMountObserver();
      if (trackAreaObserver) {
        trackAreaObserver.disconnect();
      }
      observedTrackArea = null;
      var prevObserved = observedLyricUl;
      var nativeUl = findNativeLyricUl();
      if (prevObserved) teardownLyricUl(prevObserved);
      if (nativeUl && nativeUl !== prevObserved) teardownLyricUl(nativeUl);
      if (backBtnEl && backBtnEl.parentNode && typeof backBtnEl.parentNode.removeChild === 'function') {
        backBtnEl.parentNode.removeChild(backBtnEl);
      }
      setBackBtnVisible(false);
      backBtnEl = null;
      observedLyricUl = null;
      activeLineEl = null;
      activeWords = null;
      activeOverlapLineEls = [];
      return;
    }
    if (isVinylPlayerOpen()) {
      scanNow();
    }
  }

  function start() {
    if (started) return;
    started = true;
    startedAtPerf = nowMs();
    initNativeClock();
    if (isVinylGlassEnabled()) {
      attachRootLyricMountObserver();
      scanNow();
    }
    setInterval(function () {
      if (!nativeListenersBound) {
        initNativeClock();
      }
      // Re-arm safe bridge fallback from the heartbeat; only binds events
      // already owned by legacyNativeCmder so NCM's internal Nt is never clobbered.
      if (!cmderFallbackBound) scheduleBridgeFallbackCheck();
      if ((typeof document !== 'undefined' && document.hidden === true) || !isVinylPlayerOpen()) return;
      var tNow = nowMs();
      var liveUl = findLyricUl();
      var ulAlive = Boolean(observedLyricUl && observedLyricUl.isConnected !== false);
      var ulReplaced = Boolean(liveUl && liveUl !== observedLyricUl);
      var ulPositioned = Boolean(ulAlive && !ulReplaced && observedLyricUl.classList && observedLyricUl.classList.contains('md3e-lyric-positioned'));
      pollLiveProgressGetter(tNow);
      if (!ulAlive || ulReplaced || !ulPositioned || (activeLineEl && activeLineEl.isConnected === false)) {
        scanNow();
      } else if (isPlaybackRunning()) {
        var loopStalled = Boolean(
          (wordRafId === null && wordTimerId === null) ||
          (lastWordLoopTickPerf > 0 && (tNow - lastWordLoopTickPerf) > 2500)
        );
        if (loopStalled) {
          stopWordLoop();
          ensureWordLoop();
        }
      }
    }, 1500);
  }

    return {
    start: start,
    scanNow: scanNow,
    prepareForVinylOpen: prepareForVinylOpen,
    onVinylOpening: onVinylOpening,
    onVinylClosing: onVinylClosing,
    onTrackChange: onTrackChange,
    onLyricDataChange: onLyricDataChange,
    onPlayingStateChange: onPlayingStateChange,
    onVisibilityChange: onVisibilityChange,
    onWindowFocus: onWindowFocus,
    onVinylGlassChange: onVinylGlassChange,
    restoreLyricInstant: restoreLyricInstant,
    snapToActiveLine: snapToActiveLine,
    scrollBackToPlaying: scrollBackToPlaying,
    syncActiveLineFromClock: syncActiveLineFromClock,
    isLiveClockActive: isLiveClockActive,
    isPlaybackRunning: isPlaybackRunning,
    getNativeBridgeMode: function () { return nativeBridgeMode; },
    refreshLocale: refreshLocale,
    parseYrc: parseYrc,
    parseTtml: parseTtml,
    parseRomaLrc: parseRomaLrc,
    onStageOptionsChange: onStageOptionsChange,
    getActiveSourceInfo: getActiveSourceInfo,
    getCurrentTimeMs: getCurrentTimeMs,
    _ensureTtmlStage: ensureTtmlStage,
    _hydrateSingleLine: hydrateSingleLine
  };
})();
