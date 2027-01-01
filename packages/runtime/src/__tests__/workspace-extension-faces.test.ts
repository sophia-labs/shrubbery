/**
 * The faces of a build's shell extensions on the workspace surface: there from its first render, refused after it, and
 * never offered to a dashboard. Real renderWorkspace into happy-dom. The order of these matters: a surface is defined once.
 */
import { expect, it } from 'vitest'
import { GARDEN_DEFAULT } from '@shrubbery/nucleus'
import { renderWorkspace, setWorkspaceExtensionFaces, workspaceSurfaceReady } from '../index.js'
import { createFragmentFaceRegistry } from '../layout/fragment-face-set.js'
import { noFaceParams, type FaceRegistration, type ResourceAdapter } from '../layout/types.js'

const registration: FaceRegistration = {
  faceId: 'tides.reading', resourceAdapterId: 'tides.document', persistence: 'stamp',
  accepts: locator => locator.kind === 'document', paramsSchema: noFaceParams,
  mount({ target, descriptor, lease }) {
    target.textContent = lease.value as string
    return { focus: () => false, blur() {}, resize() {}, serialize: () => descriptor, dispose() { target.textContent = '' } }
  },
}
const adapter: ResourceAdapter = {
  adapterId: 'tides.document', shape: 'durable', accepts: locator => locator.kind === 'document',
  resourceKey: locator => JSON.stringify(locator), load: async locator => `read ${locator.kind === 'document' ? locator.documentId : ''}`, dispose() {},
}

it('a face given before the first render is drawn beside the centre', async () => {
  setWorkspaceExtensionFaces([{ registration, createAdapters: () => [adapter] }])
  const container = renderWorkspace(GARDEN_DEFAULT, {
    surface: true,
    companions: { centre: { schemaVersion: 1, faceId: 'tides.reading', resource: { kind: 'document', graphId: 'g', documentId: 'first' } } },
  })
  document.body.append(container)
  await workspaceSurfaceReady(container)
  await expect.poll(() => container.textContent).toContain('read first')
  container.remove()
})

it('one given after it is refused, by name', () => {
  expect(() => setWorkspaceExtensionFaces([{ registration, createAdapters: () => [] }])).toThrow(/already defined, so tides\.reading/)
})

it('a dashboard written into a graph cannot place it', () => {
  expect(createFragmentFaceRegistry().validate({ schemaVersion: 1, faceId: 'tides.reading', resource: { kind: 'document', graphId: 'g', documentId: 'first' } }).ok).toBe(false)
})
