// Add TizenTube script to the page. Don't inject more than once.
//
// Restore 4k support by hooking window.MediaSource.isTypeSupported to remove the height/width parameters.
// I am not actually sure why this works since isTypeSupported still returns false for VP09 codecs.
// YouTube does detect spoofing by checking nonsensical values for height/width so maybe that affects something?
// HDR still does not work, but at least 4k works now.
//
// 4K60 cap (test build): stripping width/height hides every size limit from the native capability
// check, and the native HDR patches also lift Google's 4K60 rejection. On devices that decode VP9
// in software and are too slow for 4K60 (Apple TV 4K 1st gen, AppleTV6-2) the video then falls
// behind the audio. Google's own limit for that device is 1440p at any fps, or above 1440p at
// 30fps or less. So unless the device is a known-fast model (2nd gen AppleTV11-1, 3rd gen
// AppleTV14-1, or 4th gen AppleTV18-1), refuse formats above 2560x1440 that are over 30fps
// or have no framerate given.
// Native patches are left alone, they are fine on the 3rd gen.
//
// HDR cap: HDR is VP9 profile 2 (vp09.02, 10-bit), which is heavier to decode in software than
// SDR. The native vp09.02 hook skips every size/fps check, so on a slow box HDR above 1080p is
// refused when it is over 30fps (measured on a 1st gen: 1080p60 HDR, 1440p30 HDR and 4K30 HDR
// play, 1440p60 HDR stutters and drifts from the audio). BLOCK_4K_HDR also refuses HDR above
// 1440p entirely, for people who see hitches at 4K30 HDR.
//
// Apple TV HD (AppleTV5-3, A8, 1080p max): no hardware VP9, and Google's own native code only
// allows software VP9 up to 1080p at 30fps or less, or 720p at any fps, on boxes that are not
// the 4K 1st gen. We mirror that for VP9 formats. H.264 is left alone (hardware decoded).
//
// Hardware VP9 detection: on tvOS 26.2+ with A12+ Apple TV 4K models, patcher.py registers
// VideoToolbox's supplemental VP9 decoder before Cobalt queries VTIsHardwareDecodeSupported.
// Cobalt's native video check reports plain VP9 SDR as supported only when VTIsHardwareDecodeSupported
// said yes; its software VP9 path also requires an experimental=allowed parameter. Probing VP9 without
// that parameter therefore tells us at runtime whether hardware VP9 is active, so any hardware-VP9
// Apple TV, including unrecognised models, skips the software-decode caps automatically.
//
// SHOW_BANNER prints the cap state, VP9 decode path, and user agent for 15 seconds after load.
// Detection is confirmed on Apple TV HD (AppleTV5-3), 4K 1st gen (AppleTV6-2) and 4K 3rd gen
// (AppleTV14-1), so by default it only shows on models it does not recognise. Set it to true to force it.
//
(function () {
if (document.mutube) return;
document.mutube = true;

var originalIsTypeSupported = window.MediaSource.isTypeSupported.bind(window.MediaSource);
var vp9Hw = false;
try {
  vp9Hw = !!originalIsTypeSupported('video/webm; codecs="vp09.00.41.08"');
} catch (e) {}

var BLOCK_4K_HDR = false;
var ua = navigator.userAgent || '';
var fastBox = /AppleTV(11|14|18)[-,]1/.test(ua);
var hdBox = /AppleTV5[-,]3/.test(ua);
var capOn = !fastBox && !vp9Hw;
var SHOW_BANNER = !/AppleTV(5[-,]3|6[-,]2|11[-,]1|14[-,]1|18[-,]1)/.test(ua);

// Cobalt goes straight from readyState "loading" to "complete" without ever firing
// DOMContentLoaded. TizenTube is injected while still "loading", so its modules that
// wait for that event (player buttons incl. Speed Controls, extra subtitles) never
// start. Fire it ourselves at load if Cobalt didn't. Dispatched on document and
// window separately (non-bubbling) so listeners on either get it exactly once.
var dclFired = false;
document.addEventListener('DOMContentLoaded', function () { dclFired = true; });
window.addEventListener('load', function () {
  if (!dclFired) {
    document.dispatchEvent(new Event('DOMContentLoaded'));
    window.dispatchEvent(new Event('DOMContentLoaded'));
  }
  if (SHOW_BANNER && document.body) {
    var d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:40px;bottom:40px;right:40px;z-index:2147483647;background:#000;color:#fff;font:26px monospace;padding:14px;word-break:break-all;opacity:0.9';
    d.textContent = 'MuTube: ' + (hdBox ? 'CAP ON (Apple TV HD rules)' : (capOn ? 'CAP ON (4K60 blocked)' : 'CAP OFF')) + ' | VP9 ' + (vp9Hw ? 'HW' : 'SW') + ' | ' + ua;
    document.body.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 15000);
  }
});

var script = document.createElement('script');
script.src = "https://cdn.jsdelivr.net/npm/@foxreis/tizentube/dist/userScript.js?v=" + Date.now();
script.async = true;
document.head.appendChild(script);

// Dim Cobalt's video and caption planes without applying opacity to their
// parent, which blanks the paused video when the parent is composited.
var dimOverlayTimer = setInterval(function () {
  var container = document.getElementById('container');
  if (!container || !document.documentElement) return;

  var overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:#000;opacity:0;pointer-events:none;z-index:2147483646;';
  document.documentElement.appendChild(overlay);

  var style = container.style;
  var stylePrototype = Object.getPrototypeOf(style);
  var originalSetProperty = stylePrototype.setProperty;
  stylePrototype.setProperty = function (name, value, priority) {
    if (this === style && name === 'opacity') {
      var containerOpacity = parseFloat(value);
      if (isFinite(containerOpacity)) {
        overlay.style.opacity = String(Math.max(0, Math.min(1, 1 - containerOpacity)));
        return originalSetProperty.call(this, name, '1', priority);
      }
    }
    return originalSetProperty.apply(this, arguments);
  };

  var initialOpacity = parseFloat(window.getComputedStyle(container).opacity);
  if (isFinite(initialOpacity) && initialOpacity < 1) {
    overlay.style.opacity = String(1 - initialOpacity);
    originalSetProperty.call(style, 'opacity', '1', 'important');
  }

  clearInterval(dimOverlayTimer);
}, 250);

window.MediaSource.isTypeSupported = function (mimeType) {
  var parts = mimeType
    .split(';')
    .map(function (p) { return p.trim(); })
    .filter(function (p) { return p; });

  if (capOn) {
    var w = 0, h = 0, fps = 0;
    parts.forEach(function (p) {
      var kv = p.split('=');
      if (kv.length === 2) {
        var v = parseFloat(kv[1].replace(/"/g, ''));
        if (kv[0] === 'width') w = v;
        else if (kv[0] === 'height') h = v;
        else if (kv[0] === 'framerate') fps = v;
      }
    });
    if ((w > 2560 || h > 1440) && (!fps || fps > 30)) return false;
    if (hdBox && (mimeType.indexOf('vp09') !== -1 || mimeType.indexOf('vp9') !== -1)) {
      var ok720 = w <= 1280 && h <= 720;
      var ok1080 = w <= 1920 && h <= 1080 && fps > 0 && fps <= 30;
      if (!(ok720 || ok1080)) return false;
    }
    if (mimeType.indexOf('vp09.02') !== -1) {
      if ((w > 1920 || h > 1080) && (!fps || fps > 30)) return false;
      if (BLOCK_4K_HDR && (w > 2560 || h > 1440)) return false;
    }
  }

  var cleaned = parts
    .filter(function (p) { return !(p.indexOf('width=') === 0 || p.indexOf('height=') === 0); })
    .join('; ');
  return originalIsTypeSupported(cleaned);
};

var QUICK_SKIP_KEY = 'enableQuickSkip';
var QUICK_SKIP_CONFIG = 'ytaf-configuration';

function isQuickSkipEnabled() {
  try {
    var config = window.localStorage.getItem(QUICK_SKIP_CONFIG);
    return !config || !new RegExp('"' + QUICK_SKIP_KEY + '"\\s*:\\s*false').test(config);
  } catch (e) {
    return true;
  }
}

try {
  var quickSkipConfig = window.localStorage.getItem(QUICK_SKIP_CONFIG);
  var quickSkipSettings = quickSkipConfig ? JSON.parse(quickSkipConfig) : {};
  if (!quickSkipSettings || typeof quickSkipSettings !== 'object') quickSkipSettings = {};
  if (typeof quickSkipSettings[QUICK_SKIP_KEY] !== 'boolean') {
    quickSkipSettings[QUICK_SKIP_KEY] = true;
    window.localStorage.setItem(QUICK_SKIP_CONFIG, JSON.stringify(quickSkipSettings));
  }
} catch (e) {}

var pressedQuickSkipKeys = {};
var lastQuickSkipTime = 0;
var quickSkipControlSelector = 'ytlr-player-actions-container, ytlr-progress-bar';

function quickSkipComposedParent(el) {
  var p = el && el.parentNode;
  return p && p.nodeType === 11 && p.host ? p.host : p;
}

function isVisibleFromQuickSkip(el) {
  if (!el || !el.getClientRects().length) return false;
  for (var c = el; c && c !== document; c = quickSkipComposedParent(c)) {
    if (c.nodeType !== 1) continue;
    var s = window.getComputedStyle(c), op = parseFloat(s.opacity);
    if (c.getAttribute('aria-hidden') === 'true' ||
        (c.classList && c.classList.contains('zylon-hidden')) ||
        s.display === 'none' || s.visibility === 'hidden' || (isFinite(op) && op <= 0)) return false;
  }
  return true;
}

function hasVisibleQuickSkipNode(root, sel) {
  var list = root.querySelectorAll(sel);
  for (var i = 0; i < list.length; i++) if (isVisibleFromQuickSkip(list[i])) return true;
  return false;
}

function isQuickSkipBlockedByUi(e) {
  if (document.body && document.body.classList.contains('WEB_PAGE_TYPE_SHORTS')) return true;
  var paths = e.composedPath ? [e.composedPath()] : [];
  [document.activeElement, e.target].forEach(function (el) {
    var path = [];
    for (; el && el !== document; el = quickSkipComposedParent(el)) if (el.nodeType === 1) path.push(el);
    paths.push(path);
  });
  var relSel = '.ytlr-tile-renderer--focused, ytlr-player-related-videos-container, ytlr-player-related-videos-renderer';
  var browseSel = 'ytlr-button, ytlr-squeezeback-player, ytlr-tile-renderer, ytlr-guide-item, ytlr-pivot-bar-item, ' + relSel;
  var dlgSel = '[role="dialog"], [aria-modal="true"], ytlr-popup-container, ytlr-dialog-renderer';
  var paneSel = '.overlay-panel, ' + dlgSel;
  // SponsorBlock manual-skip buttons render as YouTube timely-action overlay
  // buttons (same mechanism as "Skip ads"). The actual DOM element is a
  // <yt-button-container> with role="button". Block quick-skip while one is
  // visible so the left/right arrows don't fire instead of activating it.
  // Regular player controls live inside ytlr-player-actions-container and are
  // already handled by quickSkipControlSelector, so this won't conflict.
  var timelySel = 'yt-button-container[role="button"], [class*="timelyAction"], [class*="timely-action"]';
  var inCtrls = false, inBrowse = false, inPane = false, inTimely = false;
  for (var p = 0; p < paths.length; p++) {
    for (var i = 0; i < paths[p].length; i++) {
      var n = paths[p][i];
      if (!n || n.nodeType !== 1 || !n.matches || !isVisibleFromQuickSkip(n)) continue;
      if (n.matches(quickSkipControlSelector)) inCtrls = true;
      if (n.matches(browseSel)) inBrowse = true;
      if (n.matches(paneSel)) inPane = true;
      if (n.matches(timelySel)) inTimely = true;
    }
  }
  if (inBrowse || (inPane && !inCtrls) || inTimely || hasVisibleQuickSkipNode(document, dlgSel + ', ' + relSel + ', ' + timelySel)) return true;
  var panels = document.querySelectorAll('.overlay-panel');
  for (var j = 0; j < panels.length; j++) {
    if (isVisibleFromQuickSkip(panels[j]) &&
        hasVisibleQuickSkipNode(panels[j], 'button, [role="button"], [tabindex], ytlr-overlay-panel-item-renderer')) return true;
  }
  return false;
}

function sendQuickSkipPointer(target, type, x) {
  try {
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: x,
      clientY: 0,
      screenX: x,
      screenY: 0,
      pointerId: 1,
      pointerType: 'touchpad',
      pressure: type === 'pointerup' ? 0 : 0.5,
      isPrimary: true
    }));
  } catch (e) {}
}

function handleQuickSkipKey(event) {
  if (!isQuickSkipEnabled()) return;
  var key = event.keyCode || event.which;
  if (key !== 37 && key !== 39) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  var dispatchTarget = event.target && event.target.dispatchEvent ? event.target : document;
  var target = (document.contains && !document.contains(dispatchTarget)) ? document : dispatchTarget;

  if (event.type === 'keyup') {
    if (pressedQuickSkipKeys[key]) {
      event.preventDefault();
      event.stopImmediatePropagation();
      delete pressedQuickSkipKeys[key];
      sendQuickSkipPointer(target, 'pointerup', 0);
      sendQuickSkipPointer(target, 'pointermove', 0);
    }
    return;
  }

  var video = document.querySelector('video');
  if (!video || video.paused || video.ended || isQuickSkipBlockedByUi(event)) return;

  var controls = quickSkipControlSelector.split(', ');
  for (var i = 0; i < controls.length; i++) {
    var control = document.querySelector(controls[i]);
    if (control && isVisibleFromQuickSkip(control)) return;
  }

  var now = Date.now();
  var state = pressedQuickSkipKeys[key];
  if (state || event.repeat) {
    if (!state) state = pressedQuickSkipKeys[key] = { start: now, last: now };
    if (now - state.start < 400 || now - state.last < 300) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    state.last = now;
  } else {
    if (now - lastQuickSkipTime < 200) {
      pressedQuickSkipKeys[key] = { start: now, last: now };
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    pressedQuickSkipKeys[key] = { start: now, last: now };
  }

  lastQuickSkipTime = now;
  event.preventDefault();
  event.stopImmediatePropagation();

  var x = (key === 37) ? -0.85 : 0.85;
  sendQuickSkipPointer(target, 'pointerdown', x);
  sendQuickSkipPointer(target, 'pointermove', x);

  var init = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
  target.dispatchEvent(new KeyboardEvent('keydown', init));
  target.dispatchEvent(new KeyboardEvent('keyup', init));

  sendQuickSkipPointer(target, 'pointerup', x);
  sendQuickSkipPointer(target, 'pointermove', 0);
}

document.addEventListener('keydown', handleQuickSkipKey, true);
document.addEventListener('keyup', handleQuickSkipKey, true);

function createQuickSkipSetting(index) {
  var enabled = isQuickSkipEnabled();
  return {
    compactLinkRenderer: {
      title: { simpleText: 'Quick Skip' },
      subtitle: { simpleText: 'Skip 10s with left/right button' },
      icon: { iconType: 'SKIP_NEXT' },
      secondaryIcon: { iconType: enabled ? 'CHECK_BOX' : 'CHECK_BOX_OUTLINE_BLANK' },
      serviceEndpoint: {
        commandExecutorCommand: {
          commands: [
            { setClientSettingEndpoint: { settingDatas: [{ clientSettingEnum: { item: QUICK_SKIP_KEY }, boolValue: !enabled }] } },
            { customAction: { action: 'SETTINGS_UPDATE', parameters: [index] } }
          ]
        }
      }
    }
  };
}

function addQuickSkipSetting(command) {
  if (!command || !command.openPopupAction || command.openPopupAction.uniqueId !== 'tt-settings') return;
  var items = command.openPopupAction.popup.overlaySectionRenderer.overlay.overlayTwoPanelRenderer.actionPanel.overlayPanelRenderer.content.overlayPanelItemListRenderer.items;
  if (!Array.isArray(items) || items.some(function (item) {
    return item && item.compactLinkRenderer && item.compactLinkRenderer.title &&
      item.compactLinkRenderer.title.simpleText === 'Quick Skip';
  })) return;
  items.push(createQuickSkipSetting(items.length));
}

setInterval(function () {
  if (!window._yttv) return;
  for (var key in window._yttv) {
    var instance = window._yttv[key] && window._yttv[key].instance;
    if (instance && typeof instance.resolveCommand === 'function' && !instance.resolveCommand._quickSkipHooked) {
      let original = instance.resolveCommand;
      instance.resolveCommand = function (command) {
        try { addQuickSkipSetting(command); } catch (e) {}
        return original.apply(this, arguments);
      };
      instance.resolveCommand._quickSkipHooked = true;
    }
  }
}, 300);

})();
