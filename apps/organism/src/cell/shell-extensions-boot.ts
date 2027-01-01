/**
 * Registers the build's shell extensions. main.ts imports this first, so every
 * extension route exists before the first route is detected. The module list
 * comes from scripts/vite-shell-extensions.ts; it is empty unless the build
 * names extensions in `SHRUBBERY_EXTENSIONS`.
 */
import extensions from 'virtual:shrubbery-shell-extensions'
import { registerShellExtensions } from './shell-extensions.js'

// Explorer is built into Garden. Neither the renderer nor its graph reads run until this route opens.
import { register as registerExplorer } from '../explorer/register.js'
// The vocabularies, likewise: a page and two faces.
import { register as registerEmporium } from '@shrubbery/emporium-views/register'

registerShellExtensions([{ register: registerExplorer }, { register: registerEmporium }, ...extensions])
