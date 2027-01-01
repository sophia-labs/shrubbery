import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// The context channels say what is open and what is selected. They are right only if every write of the variables
// behind them goes through the setter that publishes, so main's source is parsed and any other write is a failure.
const SETTER_OF: Readonly<Record<string, string>> = {
  openDocId: 'setOpenDocument',
  currentWhiteboard: 'setWhiteboard',
  currentTagLens: 'setTagLens',
}

const parse = (text: string): ts.SourceFile => ts.createSourceFile('main.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const main = parse(readFileSync(resolve('src/main.ts'), 'utf8'))

/** The name of the nearest function declaration around a node, or null at module level. */
function functionAround(node: ts.Node): string | null {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (ts.isFunctionDeclaration(at)) return at.name?.text ?? null
  }
  return null
}

/** Every write of a published variable outside its setter, as `line: name`. The declaration's first value is not one. */
function bareWrites(source: ts.SourceFile): string[] {
  const found: string[] = []
  const written = (target: ts.Node): void => {
    if (ts.isIdentifier(target)) {
      const setter = Object.hasOwn(SETTER_OF, target.text) ? SETTER_OF[target.text] : undefined
      if (setter && functionAround(target) !== setter) {
        found.push(`${source.getLineAndCharacterOfPosition(target.getStart(source)).line + 1}: ${target.text}`)
      }
      return
    }
    // Destructuring: `[openDocId] = …`, `({ id: openDocId } = …)`.
    if (ts.isArrayLiteralExpression(target)) target.elements.forEach(written)
    else if (ts.isSpreadElement(target) || ts.isParenthesizedExpression(target)) written(target.expression)
    else if (ts.isObjectLiteralExpression(target)) {
      for (const property of target.properties) {
        if (ts.isPropertyAssignment(property)) written(property.initializer)
        else if (ts.isShorthandPropertyAssignment(property)) written(property.name)
        else if (ts.isSpreadAssignment(property)) written(property.expression)
      }
    } else if (ts.isBinaryExpression(target)) written(target.left)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isBinaryExpression(node)
      && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) written(node.left)
    else if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node))
      && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) written(node.operand)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('the shell writes what its context channels publish through setters', () => {
  it('has no bare write in main', () => {
    expect(bareWrites(main)).toEqual([])
  })

  it('has one setter for each variable, which writes it and publishes', () => {
    for (const [name, setter] of Object.entries(SETTER_OF)) {
      const declared = main.statements.filter((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === setter)
      expect(declared, setter).toHaveLength(1)
      const body = declared[0].body!.getText(main)
      expect(body, setter).toContain(`${name} = `)
      expect(body, setter).toContain('publishActiveDocument()')
    }
  })

  // What is selected is kept in its channel and nowhere else: a copy of it in main could say otherwise than the channel,
  // which leaves write too.
  it('keeps the selection only in its channel, which main writes in one place', () => {
    const text = main.getFullText()
    expect(text).not.toMatch(/\bcurrentInspectorSelection\b/)
    const writers: string[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText(main) === 'shellServices.context.set'
        && node.arguments[0]?.getText(main) === "'selection'") writers.push(functionAround(node) ?? '(module)')
      ts.forEachChild(node, visit)
    }
    visit(main)
    expect(writers).toEqual(['setInspectorSelection'])
  })

  it('sees a bare write in each of its forms, and not a comparison or a local read', () => {
    expect(bareWrites(parse(`
      openDocId = 'a'
      function openThing() { currentTagLens ??= null }
      const close = () => { currentWhiteboard = null };
      [openDocId] = ['a'];
      ({ id: currentTagLens } = { id: null })
    `))).toEqual(['2: openDocId', '3: currentTagLens', '4: currentWhiteboard', '5: openDocId', '6: currentTagLens'])
    expect(bareWrites(parse(`
      let openDocId = null
      function setOpenDocument(id) { openDocId = id }
      const same = openDocId === 'a' && { openDocId }
    `))).toEqual([])
  })
})

// Opening something is `shellServices.navigation.open`. The openers behind it are called only by the navigation
// handlers, by each other, and by the few places below, each for its reason.
const OPENER_USERS: Readonly<Record<string, readonly string[]>> = {
  // `startCellMode` puts back what the URL names. The creators open what they just made, inside their own error handling.
  openWhiteboardDocument: ['createWhiteboardFromSidebar', 'navigateToDocument', 'openCellDocument', 'openDocumentFromShell', 'startCellMode'],
  // A being is looked up first; its page is a part of its workflow's.
  openWorkflowDocument: ['createWorkflowFromSidebar', 'navigateToDocument', 'openBeingPage'],
  openWorkflowPlan: ['navigateToDefinition', 'openWorkflowDocument', 'openWorkflowNamed'],
  openObjectPage: ['navigateToObject', 'startCellMode'],
  openArtifactFromSidebar: ['handleArtifactEditorGenerate', 'navigateToArtifact'],
  openZoteroSourceFromArtifact: ['navigateToArtifact', 'openArtifactFromSidebar', 'openDocumentFromShell'],
  handleTagIntent: ['navigateToTag'],
  openFilesRoute: ['navigateToPlace'],
  openContestedRoute: ['navigateToPlace'],
  openParkedWorkRoute: ['navigateToPlace'],
  // Back out of a tag or the tasks, from the window's own Back or the view's, when there is no place to go back to.
  // Back and Forward arrive at Home as they arrive at anything else that the address names.
  showHome: ['arriveFromHistory', 'navigateNativeWorkspace', 'navigateToPlace', 'renderConfigUntimed'],
  // A centre pane going back to a document of another graph acts on the pane. An extension's face is what the navigation
  // handler shows beside a document, which it opens first.
  openDocumentFromShell: ['activateCenterPaneLocation', 'navigateToDocument', 'openExtensionFace'],
  // Module level: the development rail's button, which opens whichever document comes first. History opens its document,
  // then itself.
  openCellDocument: ['(module)', 'createDocumentFromSidebar', 'importArtifactAsDocument', 'openDailyNoteByDate', 'openDocHistory', 'openDocumentFromShell', 'runDocumentImport'],
}

/** Who mentions each opener, called or handed over: the enclosing functions' names. Its own declaration is not a use. */
function openerUsers(source: ts.SourceFile): Record<string, string[]> {
  const users = new Map(Object.keys(OPENER_USERS).map(name => [name, new Set<string>()]))
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !(ts.isFunctionDeclaration(node.parent) && node.parent.name === node)) {
      users.get(node.text)?.add(functionAround(node) ?? '(module)')
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return Object.fromEntries([...users].map(([name, by]) => [name, [...by].sort()]))
}

describe('the shell opens things through its navigation service', () => {
  it('has no other user of an opener in main', () => {
    expect(openerUsers(main)).toEqual(OPENER_USERS)
  })

  it('sees a call and a function handed over', () => {
    const users = openerUsers(parse(`
      function showHome() {}
      function goBack() { void openDocumentFromShell({}) }
      addEventListener('home', showHome)
    `))
    expect(users.openDocumentFromShell).toEqual(['goBack'])
    expect(users.showHome).toEqual(['(module)'])
  })
})
