'use strict';
// HavenCore phone notifications: turns this phone on once. Opened from the app with a one-time link:
//   <this page>#c=<one-time code>&a=<the app's address>  (&l=sw: in Kiswahili)
// The page asks for permission (allowed here, on its own address), subscribes to the browser's push service and
// hands the subscription to HavenCore. HavenCore returns this phone's own secret, kept for the service worker.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var CFG_CACHE = 'hc-push', CFG_URL = './hc-config';

  // Kiswahili for the page's own words. Anything not listed shows in English.
  var SW = {
    'HavenCore notifications': 'Arifa za HavenCore',
    'Phone notifications': 'Arifa za simu',
    'Get HavenCore notifications on this phone, even when the app is closed.': 'Pata arifa za HavenCore kwenye simu hii, hata programu ikiwa imefungwa.',
    'Turn on': 'Washa', 'Turn off on this phone': 'Zima kwenye simu hii', 'Open HavenCore': 'Fungua HavenCore', 'Turning on…': 'Inawashwa…', 'Done': 'Tayari',
    'Notifications are on': 'Arifa zimewashwa', 'This phone gets HavenCore notifications.': 'Simu hii inapata arifa za HavenCore.', 'Notifications are on for this phone.': 'Arifa zimewashwa kwenye simu hii.',
    'Notifications are off': 'Arifa zimezimwa', 'Turn them on again from your HavenCore profile.': 'Ziwashe tena kwenye wasifu wako wa HavenCore.',
    'Tap Share, then Add to Home Screen.': 'Gusa Share, kisha Add to Home Screen.', 'Open HavenCore notifications from your Home Screen.': 'Fungua arifa za HavenCore kutoka Skrini ya Mwanzo.', 'Tap Turn on there.': 'Gusa Washa hapo.',
    'On iPhone, notifications work from the Home Screen.': 'Kwenye iPhone, arifa hufanya kazi kutoka Skrini ya Mwanzo.',
    'This browser cannot show notifications. Try Chrome.': 'Kivinjari hiki hakiwezi kuonyesha arifa. Jaribu Chrome.',
    'Notifications are blocked in this browser\'s settings for this site.': 'Arifa zimezuiwa kwenye mipangilio ya kivinjari hiki.',
    'Notifications are blocked for this site. Allow them in the browser settings, then try again.': 'Arifa zimezuiwa kwa tovuti hii. Ziruhusu kwenye mipangilio ya kivinjari, kisha ujaribu tena.',
    'Open this page from your HavenCore profile: Phone notifications, Turn on.': 'Fungua ukurasa huu kutoka wasifu wako wa HavenCore: Arifa za simu, Washa.',
    'Open this page again from your HavenCore profile.': 'Fungua ukurasa huu tena kutoka wasifu wako wa HavenCore.',
    'Notifications were not allowed. Allow them for this site, then try again.': 'Arifa hazikuruhusiwa. Ziruhusu kwa tovuti hii, kisha ujaribu tena.',
    'Phone notifications are not set up yet. Ask the Chief Admin.': 'Arifa za simu bado hazijawekwa. Wasiliana na HavenCore.',
    'This link has expired. Open it again from your HavenCore profile.': 'Muda wa kiungo hiki umeisha. Kifungue tena kutoka wasifu wako wa HavenCore.',
    'Could not turn on. Try again.': 'Imeshindikana kuwasha. Jaribu tena.'
  };
  var lang = 'en';
  function t(text) { return lang === 'sw' && Object.prototype.hasOwnProperty.call(SW, text) ? SW[text] : text; }
  function useLang(l) {
    if (l !== 'sw') return;
    lang = 'sw'; document.documentElement.lang = 'sw'; document.title = t(document.title);
    [].forEach.call(document.querySelectorAll('#title, #lead, #ios li, #on, #open, #off'), function (e) { e.textContent = t(e.textContent); });
  }

  function say(text, kind) { var s = $('state'); s.textContent = t(text || ''); s.className = 'state' + (kind ? ' ' + kind : ''); }
  function readCfg() { return caches.open(CFG_CACHE).then(function (c) { return c.match(CFG_URL); }).then(function (r) { return r ? r.json() : {}; }).catch(function () { return {}; }); }
  function writeCfg(cfg) { return caches.open(CFG_CACHE).then(function (c) { return c.put(CFG_URL, new Response(JSON.stringify(cfg), { headers: { 'Content-Type': 'application/json' } })); }); }
  function b64ToBytes(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), out = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; }
  // Apps Script answers a plain-text POST without a pre-flight check, so the body is JSON sent as text.
  function post(api, body) { return fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }
  function label() {
    var u = navigator.userAgent;
    return /iPhone|iPad/.test(u) ? 'iPhone' : /Android/.test(u) ? (/SamsungBrowser/.test(u) ? 'Android (Samsung Internet)' : 'Android') : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'This device';
  }

  var hash = new URLSearchParams(location.hash.slice(1));
  var code = hash.get('c'), api = hash.get('a'), asked = hash.get('l') === 'sw' ? 'sw' : 'en';
  if (api && !/^https:\/\/script\.google(usercontent)?\.com\//.test(api)) api = null; // only HavenCore's own app address
  if (location.hash) history.replaceState(null, '', location.pathname); // the one-time code leaves the address bar

  var supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  var ios = /iPhone|iPad/.test(navigator.userAgent), standalone = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

  function showOn(cfg) {
    $('title').textContent = t('Notifications are on');
    $('lead').textContent = t('This phone gets HavenCore notifications.');
    $('on').hidden = true; $('off').hidden = false; $('ios').hidden = true;
    if (cfg.app) { $('open').hidden = false; $('open').href = cfg.app; }
  }

  readCfg().then(function (cfg) {
    if (code && api) { cfg.code = code; cfg.api = api; cfg.lang = asked; writeCfg(cfg); } // kept until used, so iPhone users can add to Home Screen first
    useLang(cfg.lang);
    if (!supported) {
      if (ios && !standalone) { $('ios').hidden = false; $('on').hidden = true; say('On iPhone, notifications work from the Home Screen.'); return; }
      $('on').disabled = true; say('This browser cannot show notifications. Try Chrome.', 'bad'); return;
    }
    if (cfg.t) { showOn(cfg); if (Notification.permission === 'denied') say('Notifications are blocked in this browser\'s settings for this site.', 'bad'); return; }
    if (!cfg.code || !cfg.api) { $('on').disabled = true; say('Open this page from your HavenCore profile: Phone notifications, Turn on.'); }
    if (Notification.permission === 'denied') say('Notifications are blocked for this site. Allow them in the browser settings, then try again.', 'bad');
  });

  $('on').addEventListener('click', function () {
    var btn = $('on'); btn.disabled = true; say('Turning on…');
    var cfg, reg;
    readCfg().then(function (c) {
      cfg = c;
      if (!cfg.code || !cfg.api) throw new Error('Open this page again from your HavenCore profile.');
      return Notification.requestPermission();
    }).then(function (p) {
      if (p !== 'granted') throw new Error('Notifications were not allowed. Allow them for this site, then try again.');
      return navigator.serviceWorker.register('sw.js');
    }).then(function () { return navigator.serviceWorker.ready; }).then(function (r) {
      reg = r;
      return fetch(cfg.api + (cfg.api.indexOf('?') >= 0 ? '&' : '?') + 'push=key').then(function (x) { return x.json(); });
    }).then(function (k) {
      if (!k.ok) throw new Error('Phone notifications are not set up yet. Ask the Chief Admin.');
      return reg.pushManager.getSubscription().then(function (old) { return old ? old.unsubscribe() : null; }).then(function () {
        return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(k.key) });
      });
    }).then(function (sub) {
      return post(cfg.api, { hcPush: 'subscribe', code: cfg.code, endpoint: sub.endpoint, label: label() });
    }).then(function (r) {
      if (!r.ok) throw new Error(r.error === 'link_expired' ? 'This link has expired. Open it again from your HavenCore profile.' : 'Could not turn on. Try again.');
      cfg.t = r.t; cfg.app = cfg.api; delete cfg.code;
      return writeCfg(cfg).then(function () {
        showOn(cfg); say('Done', 'ok');
        return reg.showNotification('HavenCore', { body: t('Notifications are on for this phone.'), icon: 'icon-192.png', badge: 'badge-96.png', tag: 'hc-on' }).catch(function () {}); // a greeting only
      });
    }).catch(function (e) { btn.disabled = false; say(e && e.message ? e.message : 'Could not turn on. Try again.', 'bad'); });
  });

  $('off').addEventListener('click', function () {
    $('off').disabled = true;
    readCfg().then(function (cfg) {
      var done = cfg.t && cfg.api ? post(cfg.api, { hcPush: 'unsubscribe', t: cfg.t }).catch(function () {}) : Promise.resolve();
      return done.then(function () { return navigator.serviceWorker.getRegistration(); })
        .then(function (r) { return r ? r.pushManager.getSubscription() : null; })
        .then(function (s) { return s ? s.unsubscribe() : null; })
        .then(function () { return writeCfg({ lang: lang }); });
    }).then(function () {
      $('title').textContent = t('Notifications are off'); $('lead').textContent = t('Turn them on again from your HavenCore profile.');
      $('off').hidden = true; $('open').hidden = true; $('on').hidden = false; $('on').disabled = true; say('');
    });
  });
})();
