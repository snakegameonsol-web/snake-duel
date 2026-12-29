"use strict";
// No authenticated response, URL or game state is stored. Reconnect before playing.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (
    req.mode !== "navigate" ||
    req.method !== "GET" ||
    new URL(req.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    fetch(req).catch(
      () =>
        new Response(
          '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Snake Duel · Offline</title><body style="background:#080f1e;color:white;font:18px system-ui;padding:10%"><h1>Snake Duel</h1><p>Reconnect to the internet, then reload this page to continue.</p><button style="font:inherit;padding:12px;background:#bbfc56" onclick="location.reload()">Retry</button></body></html>',
          {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            },
          },
        ),
    ),
  );
});
