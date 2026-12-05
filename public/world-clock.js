/* CEYLVARON TOURS — visitor-local live clock */
(() => {
  "use strict";
  const dateEl = document.getElementById("ct-live-date");
  const timeEl = document.getElementById("ct-live-time");
  const clockEl = document.getElementById("ct-live-clock");
  if (!dateEl || !timeEl || !clockEl) return;

  const locale = navigator.language || "en";
  let timeZone = "UTC";
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch (_) {}

  const dateFormatter = new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
  const timeFormatter = new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "short"
  });

  const label = clockEl.querySelector(".ct-live-clock-label");
  if (label) label.textContent = "YOUR LOCAL TIME · " + timeZone.replaceAll("_", " ");

  const update = () => {
    const now = new Date();
    dateEl.textContent = dateFormatter.format(now);
    timeEl.textContent = timeFormatter.format(now).replace(/\s+/g, " ").trim();
    clockEl.setAttribute("aria-label", "Your local date and time: " + dateEl.textContent + " " + timeEl.textContent);
  };

  update();
  window.setInterval(update, 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) update();
  });
})();
