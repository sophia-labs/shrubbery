/**
 * garden-dialogs.ts: the confirmation and the one-line prompt, as the app draws
 * them. The page that uses them loads the elements.
 */
import type { MnConfirmationDialog } from '@shrubbery/components/confirmation-dialog'
import type { MnInputDialog, MnInputDialogConfirmDetail } from '@shrubbery/components/input-dialog'
import type { ConfirmOpts, PromptOpts } from '@shrubbery/nucleus/contract'

/** Host override for non-DOM shells and deterministic tests. */
export type ConfirmPresenter = (opts: ConfirmOpts) => boolean | Promise<boolean>

export function presentGardenConfirmation(opts: ConfirmOpts): Promise<boolean> {
  if (typeof document === 'undefined' || !document.body) {
    throw new Error(
      'UiServices.confirm(): no DOM is available; pass GardendContractOptions.confirmPresenter',
    )
  }

  // The page registers the element (@shrubbery/components, or its `confirmation-dialog` alone).
  // One element per request keeps lifecycle and listeners request-scoped; no
  // singleton state can leak a prior title/label into the next confirmation.
  const dialog = document.createElement('mn-confirmation-dialog') as MnConfirmationDialog
  dialog.title = opts.title ?? 'Confirm Action'
  dialog.message = opts.message
  dialog.confirmText = opts.confirmLabel ?? 'Confirm'
  dialog.secondaryConfirmText = ''
  dialog.cancelText = opts.cancelLabel ?? 'Cancel'
  dialog.variant = opts.variant ?? 'default'
  dialog.loading = false
  document.body.appendChild(dialog)

  return new Promise<boolean>(resolve => {
    let settled = false
    const finish = (confirmed: boolean): void => {
      if (settled) return
      settled = true
      dialog.removeEventListener('mn-confirm', onConfirm)
      dialog.removeEventListener('mn-cancel', onCancel)
      dialog.hide()
      dialog.remove()
      resolve(confirmed)
    }
    const onConfirm = (): void => finish(true)
    const onCancel = (): void => finish(false)
    dialog.addEventListener('mn-confirm', onConfirm)
    dialog.addEventListener('mn-cancel', onCancel)
    dialog.show()
  })
}

/** Host override for non-DOM shells and deterministic tests. */
export type PromptPresenter = (opts: PromptOpts) => (string | null) | Promise<string | null>

export function presentGardenPrompt(opts: PromptOpts): Promise<string | null> {
  if (typeof document === 'undefined' || !document.body) {
    throw new Error(
      'UiServices.prompt(): no DOM is available; pass GardendContractOptions.promptPresenter',
    )
  }

  // Same request-scoped-element discipline as presentGardenConfirmation: one
  // <mn-input-dialog> per call, so no prior title/value/placeholder can leak
  // into the next prompt.
  const dialog = document.createElement('mn-input-dialog') as MnInputDialog
  dialog.title = opts.title ?? 'Enter a value'
  dialog.message = opts.message ?? ''
  dialog.value = opts.value ?? ''
  dialog.placeholder = opts.placeholder ?? ''
  dialog.confirmText = opts.confirmLabel ?? 'OK'
  dialog.cancelText = opts.cancelLabel ?? 'Cancel'
  dialog.loading = false
  document.body.appendChild(dialog)

  return new Promise<string | null>(resolve => {
    let settled = false
    const finish = (value: string | null): void => {
      if (settled) return
      settled = true
      dialog.removeEventListener('mn-confirm', onConfirm)
      dialog.removeEventListener('mn-cancel', onCancel)
      dialog.hide()
      dialog.remove()
      resolve(value)
    }
    const onConfirm = (event: Event): void =>
      finish((event as CustomEvent<MnInputDialogConfirmDetail>).detail.value.trim())
    const onCancel = (): void => finish(null)
    dialog.addEventListener('mn-confirm', onConfirm)
    dialog.addEventListener('mn-cancel', onCancel)
    dialog.show()
  })
}
