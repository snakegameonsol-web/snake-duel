"use strict";
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker
    .register("/sw.js")
    .catch(() => console.warn("Install support unavailable"));
  const button = document.getElementById("installApp");
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    button.hidden = false;
    button.onclick = async () => {
      button.hidden = true;
      await event.prompt();
    };
  });
  window.addEventListener("appinstalled", () => (button.hidden = true));
  if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) {
    button.hidden = false;
    button.onclick = () =>
      notify("In Safari, tap Share, then Add to Home Screen.");
  }
}
