// Apply saved theme before first paint to avoid a flash of the wrong theme.
// Kept as an external same-origin script so the page works under a strict
// Content-Security-Policy without 'unsafe-inline' scripts.
(function () {
  try {
    var t = localStorage.getItem('electrohub-theme');
    if (t === 'dark' || (!t && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark');
    }
  } catch (e) { /* storage or matchMedia unavailable */ }
})();
