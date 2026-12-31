import { html } from 'lit'
import { fullMark, pocketMark } from './sophia-impression.js'

/**
 * Decorative only. The adjacent wordmark or control supplies the name.
 * Shared faces can live on other origins or in the desktop webview. Keep
 * the small print self-contained, with intrinsic dimensions on first paint.
 */
export function sophiaMark(size: number) {
  return html`<img class="sophia-mark" alt="" draggable="false" src=${size <= 24 ? pocketMark : fullMark} width=${size} height=${size} />`
}
