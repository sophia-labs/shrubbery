/* Puts the reader's stored skin and theme on <html> before the first paint, so no one sees another skin first.
   index.html starts as Sophia, the default. src/cell/settings-service.ts owns the record and its rules; this reads
   them the same way (scripts/appearance-browser.mts holds the two together) and never writes. */
(function () {
  var root = document.documentElement
  var record = null
  try { record = JSON.parse(localStorage.getItem('shrubbery.organism.settings.v1') || 'null') } catch (_) { /* no storage */ }
  if (!record || typeof record !== 'object') record = {}
  var skin = record.skin
  // An unmarked 'garden' is a former default, about to be moved to Sophia.
  if (skin === 'garden' && record.skinDefault !== undefined) root.removeAttribute('data-skin')
  else if (['98', 'glass', 'mithras', 'hotdog-stand'].indexOf(skin) >= 0) root.setAttribute('data-skin', skin)
  var dark = record.theme === 'dark'
    || (record.theme !== 'light' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches)
  root.setAttribute('data-theme', dark && skin !== 'mithras' ? 'dark' : 'light')
})()
