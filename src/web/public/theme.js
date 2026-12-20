// NFR-UI-015: applies the chosen appearance before the first paint, so there is no flash of the
// other colours. Kept in step with src/web/core/theme.ts.
(function () {
  try {
    var theme = localStorage.getItem('theme');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
      var colour = theme === 'dark' ? '#000000' : '#f2f2f7';
      var metas = document.querySelectorAll('meta[name="theme-color"]');
      for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', colour);
    }
  } catch {
    // Storage switched off: Auto.
  }
})();
