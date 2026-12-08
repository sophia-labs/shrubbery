/**
 * Registers the build's shell extensions. main.ts imports this first, so every
 * extension route exists before the first route is detected. The module list
 * comes from scripts/vite-shell-extensions.ts; it is empty unless the build
 * names extensions in `SHRUBBERY_EXTENSIONS`.
 */
import extensions from 'virtual:shrubbery-shell-extensions'
import { registerShellExtensions } from './shell-extensions.js'

registerShellExtensions(extensions)
