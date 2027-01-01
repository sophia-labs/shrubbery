/**
 * Registers the build's shell extensions. main.ts imports this first, so every
 * extension route exists before the first route is detected. The module list
 * comes from scripts/vite-shell-extensions.ts; it is empty unless the build
 * names extensions in `SHRUBBERY_EXTENSIONS`.
 */
import extensions from 'virtual:shrubbery-shell-extensions'
import { registerShellExtensions } from './shell-extensions.js'

// Explorer, Koch and Emporium are built in. None draws nor reads a graph until its page or one of its faces opens.
import { register as registerExplorer } from '../explorer/register.js'
import { register as registerKoch } from '@shrubbery/koch/register'
import { register as registerEmporium } from '@shrubbery/emporium-views/register'

registerShellExtensions([{ register: registerExplorer }, { id: 'koch', register: registerKoch }, { register: registerEmporium }, ...extensions])
