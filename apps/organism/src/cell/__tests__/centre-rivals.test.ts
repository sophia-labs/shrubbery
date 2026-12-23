import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { CENTRE_RIVALS, type Arrival, type Retirement } from '../centre-rivals.js'

const main = ts.createSourceFile('main.ts', readFileSync(resolve('src/main.ts'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const functionNamed = (name: string): ts.FunctionDeclaration =>
  main.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === name)!

/** `name('argument')` calls inside a node, in order. */
function callsIn(node: ts.Node): { name: string; first: string | null }[] {
  const found: { name: string; first: string | null }[] = []
  const visit = (at: ts.Node): void => {
    if (ts.isCallExpression(at) && ts.isIdentifier(at.expression)) {
      const [first] = at.arguments
      found.push({ name: at.expression.text, first: first && ts.isStringLiteral(first) ? first.text : null })
    }
    ts.forEachChild(at, visit)
  }
  visit(node)
  return found
}

/** What each opener retires, in order, and what it leaves standing (LEAF-CONTRACT.md 4.2, corrected from the code). */
const ROWS: Record<Arrival, { readonly retires: string; readonly leaves: readonly Retirement[] }> = {
  board: { retires: 'contested parked workflow object tag zotero artifact-and-board drop-document', leaves: ['history'] },
  workflow: { retires: 'contested parked workflow object tag zotero artifact-and-board drop-document', leaves: ['history'] },
  object: { retires: 'contested parked close-document tag zotero artifact', leaves: ['workflow', 'artifact-and-board'] },
  tag: { retires: 'contested parked zotero artifact-and-board reset-document history', leaves: ['object', 'workflow'] },
  zotero: { retires: 'contested parked object workflow tag artifact-and-board history reset-document', leaves: [] },
  artifact: { retires: 'contested parked object workflow tag zotero history reset-document artifact-and-board', leaves: [] },
  files: { retires: 'close-document object workflow tag zotero artifact-and-board history contested parked', leaves: [] },
  document: { retires: 'object', leaves: ['workflow'] },
  'document-surface': { retires: 'contested parked tag zotero artifact-and-board', leaves: ['object', 'workflow', 'history'] },
  'another-document': { retires: 'history', leaves: ['workflow'] },
  contested: { retires: 'parked', leaves: ['close-document', 'object', 'workflow', 'tag', 'zotero', 'artifact-and-board', 'history'] },
  parked: { retires: 'contested', leaves: ['close-document', 'object', 'workflow', 'tag', 'zotero', 'artifact-and-board', 'history'] },
  home: { retires: 'files close-document object workflow tag zotero artifact-and-board history contested parked', leaves: [] },
}

const OPENERS: Record<string, readonly Arrival[]> = {
  openWhiteboardDocument: ['board'],
  openWorkflowPlan: ['workflow'],
  openObjectPage: ['object'],
  switchToTagLens: ['tag'],
  openZoteroSourceFromArtifact: ['zotero'],
  openArtifactFromSidebar: ['artifact'],
  openFilesRoute: ['files'],
  openCellDocument: ['document'],
  activateDocumentSurface: ['document-surface', 'another-document'],
  openContestedRoute: ['contested'],
  openParkedWorkRoute: ['parked'],
}

describe('who gives way when something takes the centre', () => {
  it('is what each opener of the shell does, in its order', () => {
    expect(Object.fromEntries(Object.entries(CENTRE_RIVALS).map(([arrival, retires]) => [arrival, retires.join(' ')])))
      .toEqual(Object.fromEntries(Object.entries(ROWS).map(([arrival, row]) => [arrival, row.retires])))
    for (const [arrival, { leaves }] of Object.entries(ROWS)) {
      for (const standing of leaves) expect(CENTRE_RIVALS[arrival as Arrival], `${arrival} leaves ${standing}`).not.toContain(standing)
    }
  })

  it('is carried out by the openers, which clear no rival by hand', () => {
    const byHand = ['closeOpenDocumentSurface', 'resetOpenDocument', 'closeWorkflowPlan', 'closeWhiteboard', 'leaveObjectPage',
      'clearTagLensState', 'clearZoteroSourceState', 'clearArtifactSurfaceState', 'clearDocHistoryState', 'teardownEditorClaim']
    for (const [opener, arrivals] of Object.entries(OPENERS)) {
      const calls = callsIn(functionNamed(opener))
      expect(calls.filter(call => call.name === 'retireRivals').map(call => call.first), opener).toEqual(arrivals)
      expect(calls.filter(call => byHand.includes(call.name)).map(call => call.name), opener).toEqual([])
    }
  })

  it('is one change to whoever follows the context channels', () => {
    const body = functionNamed('retireRivals').body!.getText(main)
    expect(body).toContain('shellServices.context.transact(')
    expect(body).toContain('CENTRE_RIVALS[arrival]')
  })
})
