'use strict';
// HavenCore phone notifications: the service worker. A push from HavenCore carries nothing; it wakes this worker,
// which asks HavenCore for the newest notifications with this phone's own secret and shows them.
var CFG_CACHE = 'hc-push', CFG_URL = './hc-config';

function readCfg() {
  return caches.open(CFG_CACHE).then(function (c) { return c.match(CFG_URL); }).then(function (r) { return r ? r.json() : {}; }).catch(function () { return {}; });
}

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (event) {
  event.waitUntil(readCfg().then(function (cfg) {
    var fallback = function () {
      return self.registration.showNotification('HavenCore', { body: cfg.lang === 'sw' ? 'Una arifa mpya.' : 'You have something new.', icon: 'icon-192.png', badge: 'badge-96.png', tag: 'hc-new', data: { app: cfg.app || '' } });
    };
    if (!cfg.t || !cfg.api) return fallback();
    return fetch(cfg.api + (cfg.api.indexOf('?') >= 0 ? '&' : '?') + 'push=feed&t=' + encodeURIComponent(cfg.t))
      .then(function (r) { return r.json(); })
      .then(function (f) {
        if (!f.ok || !f.items || !f.items.length) return fallback();
        if (f.app) cfg.app = f.app;
        return Promise.all(f.items.map(function (n) {
          return self.registration.showNotification(String(n.title || 'HavenCore'), { body: String(n.body || ''), icon: 'icon-192.png', badge: 'badge-96.png',
            tag: 'hc-' + n.id, data: { app: cfg.app || '' } });
        }));
      })
      .catch(fallback);
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var app = event.notification.data && event.notification.data.app;
  if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(app || '')) app = './';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if (list[i].url === app && 'focus' in list[i]) return list[i].focus();
    return self.clients.openWindow(app);
  }));
});
