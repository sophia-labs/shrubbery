/** Redrawing a picture: asked of the engine, which has the model key and calls the model itself. No key comes here. */
import { t } from '@shrubbery/nucleus'
import { ControlRefused, notHere, SelfHostControl, text, type SelfHostAccess } from './self-host-control.js'

export interface GenerateImageEditRequest {
  readonly imageDataUrl: string
  readonly prompt: string
  readonly signal?: AbortSignal
}

/** An image model takes its time. */
const TIMEOUT_MS = 180_000

export class EngineImageGeneration {
  /** `engine`: the person's own gardend, or null where there is none (the hosted site). */
  constructor(private readonly engine: () => SelfHostAccess | null, private readonly fetchImpl?: typeof fetch) {}

  async generateEdit(request: GenerateImageEditRequest): Promise<string> {
    const prompt = request.prompt.trim()
    if (!prompt) throw new Error(t('Describe the change to the picture first.'))
    const access = this.engine()
    if (!access) throw new Error(t('Generate works in a Sophia on your own computer.'))
    try {
      const said = await new SelfHostControl(access, this.fetchImpl).tool('edit_picture', { imageDataUrl: request.imageDataUrl, prompt }, TIMEOUT_MS, request.signal)
      return text(said.imageDataUrl)
    } catch (error) {
      if (error instanceof ControlRefused && error.code === 'no_model_key') {
        throw new Error(t('There is no OpenRouter key yet. The owner of this Sophia can add one in Settings, Model keys.'))
      }
      if (notHere(error)) throw new Error(t('This Sophia is too old to draw pictures. Update it first.'))
      throw error
    }
  }
}
