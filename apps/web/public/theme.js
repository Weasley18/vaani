// Runs before first paint, so a dark-mode visitor never sees a white flash.
(function () {
  var saved = localStorage.getItem('vaani-theme');
  var dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.classList.toggle('dark', dark);
})();
