/** The Emporium app: the vocabularies of an engine on a page of their own. Vite's `/cell` proxy reaches the engine. */
import '@shrubbery/tokens/tokens.css'
import { bootShell } from './shell.js'

bootShell({
  appBarMount: document.getElementById('app-bar') as HTMLElement,
  contentMount: document.getElementById('content') as HTMLElement,
})
