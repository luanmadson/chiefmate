// The app's service worker, only for the calls' notifications (ui/calls.js): phones show a page's notification only
// through one. It caches nothing and answers no request: the app always comes from Chiefmate itself.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// A tap on a call's notification, or its Answer button, opens the app on that call, its answer ready in the bar: an app
// already open is told which call and brought to the front, else the app opens at the call's address (callLink in
// ui/calls.js). Nothing is answered from the notification itself, and the keyboard opens only when the owner taps the field.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data ?? {};
  const url = new URL(data.url ?? '/', self.location.origin).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = open.find(c => new URL(c.url).origin === self.location.origin);
    if (!app) return self.clients.openWindow(url);
    if (data.call) app.postMessage({ type: 'chiefmate-call', call: data.call });
    return app.focus();
  })());
});
