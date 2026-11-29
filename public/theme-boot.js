// Sets the colour theme on <html> before the first paint, so the page never
// flashes the wrong colours. Same rule as src/theme.ts: the viewer's saved
// choice (THEME_KEY there), or the browser's preference when nothing is saved.
// A file of its own, loaded without defer: a module would run after the paint.
;(function () {
  var choice = 'system'
  try {
    var saved = localStorage.getItem('868configurator.theme')
    if (saved === 'light' || saved === 'dark') choice = saved
  } catch {
    /* storage unavailable: follow the browser */
  }
  var light = choice === 'light' || (choice === 'system' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches)
  document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark')
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', light ? '#f6f7f9' : '#0e1116')
})()
