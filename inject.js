// Add TizenTube script to the page. Don't inject more than once.
//
// Restore 4k support by hooking window.MediaSource.isTypeSupported to remove the height/width parameters.
// I am not actually sure why this works since isTypeSupported still returns false for VP09 codecs.
// YouTube does detect spoofing by checking nonsensical values for height/width so maybe that affects something?
// HDR still does not work, but at least 4k works now.
//
(function () {
if (document.mutube) return;
document.mutube = true;

// Cobalt goes straight from readyState "loading" to "complete" without ever firing
// DOMContentLoaded. TizenTube is injected while still "loading", so its modules that
// wait for that event (player buttons incl. Speed Controls, extra subtitles) never
// start. Fire it ourselves at load if Cobalt didn't. Dispatched on document and
// window separately (non-bubbling) so listeners on either get it exactly once.
var dclFired = false;
document.addEventListener('DOMContentLoaded', function () { dclFired = true; });
window.addEventListener('load', function () {
  if (dclFired) return;
  document.dispatchEvent(new Event('DOMContentLoaded'));
  window.dispatchEvent(new Event('DOMContentLoaded'));
});

var script = document.createElement('script');
script.src = "https://cdn.jsdelivr.net/npm/@foxreis/tizentube/dist/userScript.js?v=" + Date.now();
script.async = true;
document.head.appendChild(script);

const originalIsTypeSupported = window.MediaSource.isTypeSupported.bind(window.MediaSource);

window.MediaSource.isTypeSupported = function(mimeType) {
  const parts = mimeType
    .split(';')
    .map(part => part.trim())
    .filter(part => part);

  const filtered = parts.filter(part => {
    return !(part.startsWith('width=') || part.startsWith('height='));
  });

  const cleaned = filtered.join('; ');
  return originalIsTypeSupported(cleaned);
};

var HDR_CFG_KEY = 'ytaf-configuration';
var origJsonParse = JSON.parse;

function isHdrEnabled() {
  try {
    var raw = window.localStorage.getItem(HDR_CFG_KEY);
    return !raw || !/"enableHdr"\s*:\s*false/.test(raw);
  } catch (e) {
    return true;
  }
}

try {
  var rawCfg = window.localStorage.getItem(HDR_CFG_KEY);
  var parsedCfg = rawCfg ? origJsonParse(rawCfg) : {};
  if (!parsedCfg || typeof parsedCfg !== 'object') parsedCfg = {};
  if (typeof parsedCfg.enableHdr !== 'boolean') {
    parsedCfg.enableHdr = true;
    window.localStorage.setItem(HDR_CFG_KEY, JSON.stringify(parsedCfg));
  }
} catch (e) {}

var HDR_MIME_RE = /vp09\.02|vp9\.2|smpte2084|arib-std-b67|bt2020/i;
var hdrOrigIsSupported = window.MediaSource.isTypeSupported.bind(window.MediaSource);

window.MediaSource.isTypeSupported = function (mimeType) {
  if (!isHdrEnabled() && HDR_MIME_RE.test(String(mimeType))) return false;
  return hdrOrigIsSupported(mimeType);
};

function isHdrFormat(format) {
  if (!format || typeof format !== 'object') return false;
  return HDR_MIME_RE.test(format.mimeType || '') ||
    /HDR/i.test(format.qualityLabel || '') ||
    (format.colorInfo && /2084|B67|2020/i.test(JSON.stringify(format.colorInfo)));
}

JSON.parse = function () {
  var result = origJsonParse.apply(this, arguments);
  try {
    if (result && result.streamingData &&
        Array.isArray(result.streamingData.adaptiveFormats) &&
        !isHdrEnabled()) {
      var formats = result.streamingData.adaptiveFormats;
      var hasSdr = formats.some(function (format) {
        return format && format.mimeType && format.mimeType.indexOf('video/') === 0 && !isHdrFormat(format);
      });
      if (hasSdr) result.streamingData.adaptiveFormats = formats.filter(function (format) {
        return !isHdrFormat(format);
      });
    }
  } catch (e) {}
  return result;
};

function createHdrSetting(index) {
  var enabled = isHdrEnabled();
  return {
    compactLinkRenderer: {
      title: { simpleText: 'Allow HDR' },
      subtitle: { simpleText: 'Disable if HDR playback stutters' },
      icon: { iconType: 'VIDEO_QUALITY' },
      secondaryIcon: { iconType: enabled ? 'CHECK_BOX' : 'CHECK_BOX_OUTLINE_BLANK' },
      serviceEndpoint: {
        commandExecutorCommand: {
          commands: [
            { setClientSettingEndpoint: { settingDatas: [{ clientSettingEnum: { item: 'enableHdr' }, boolValue: !enabled }] } },
            { customAction: { action: 'SETTINGS_UPDATE', parameters: [index] } }
          ]
        }
      }
    }
  };
}

function patchHdrSettingsPopup(command) {
  if (!command || !command.openPopupAction || command.openPopupAction.uniqueId !== 'tt-settings') return;
  var items = command.openPopupAction.popup.overlaySectionRenderer.overlay.overlayTwoPanelRenderer.actionPanel.overlayPanelRenderer.content.overlayPanelItemListRenderer.items;
  if (!Array.isArray(items) || items.some(function (item) {
    return item && item.compactLinkRenderer && item.compactLinkRenderer.title &&
      item.compactLinkRenderer.title.simpleText === 'Allow HDR';
  })) return;
  items.push(createHdrSetting(items.length));
}

setInterval(function () {
  if (!window._yttv) return;
  for (var key in window._yttv) {
    var instance = window._yttv[key] && window._yttv[key].instance;
    if (instance && typeof instance.resolveCommand === 'function' && !instance.resolveCommand._hdrHooked) {
      var original = instance.resolveCommand;
      instance.resolveCommand = function (command) {
        try { patchHdrSettingsPopup(command); } catch (e) {}
        return original.apply(this, arguments);
      };
      instance.resolveCommand._hdrHooked = true;
    }
  }
}, 300);
})();
