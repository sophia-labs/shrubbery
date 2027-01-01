/**
 * shell-services.ts: what a page offers whatever is drawn on it. It sits beside
 * `ShrubberyContract` and does not wrap it: the contract is the backend and
 * varies by deployment; these vary by page, and exist on a page with no backend.
 */

import type { CommandRegistry } from './command-registry.js'
import type { ContextChannels } from './context-channels.js'
import type { ShellNavigation } from './shell-navigation.js'

export interface ShellServices {
  readonly context: ContextChannels
  readonly navigation: ShellNavigation
  readonly commands: CommandRegistry
}
