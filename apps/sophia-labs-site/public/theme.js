// Follow the reader's light or dark preference: @shrubbery/tokens switches
// theme on <html data-theme>. Classic and blocking, so it runs before paint.
;(function () {
  var root = document.documentElement
  var query = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)')
  function apply() { root.setAttribute('data-theme', query && query.matches ? 'dark' : 'light') }
  apply()
  if (query && query.addEventListener) query.addEventListener('change', apply)
})()
