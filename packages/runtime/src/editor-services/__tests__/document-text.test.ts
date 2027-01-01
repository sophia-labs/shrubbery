import { describe, expect, it } from 'vitest'
import { documentTextFromXml } from '../document-text.js'

describe('documentTextFromXml', () => {
  it('gives each block a line and keeps marks, links and atoms', () => {
    expect(documentTextFromXml(
      '<heading level="3">A &amp; B</heading>'
      + '<paragraph>x <bold>b</bold> <link href="https://a.b/?c=1&amp;d=2">here</link> <tagChip name="t"></tagChip></paragraph>'
      + '<paragraph></paragraph>'
      + '<horizontalRule/>',
    )).toBe('### A & B\nx **b** [here](https://a.b/?c=1&d=2) #t\n\n---')
  })

  it('marks list items once, indents them, and keeps their later lines under them', () => {
    expect(documentTextFromXml(
      '<listItem indent="0" listType="bullet"><paragraph>a</paragraph><paragraph>more</paragraph></listItem>'
      + '<listItem indent="1" listType="ordered"><paragraph>b</paragraph></listItem>'
      + '<listItem indent="0" listType="task" checked="true"><paragraph>c</paragraph></listItem>',
    )).toBe('- a\n  more\n  1. b\n- [x] c')
  })

  it('puts a table row on one line', () => {
    expect(documentTextFromXml(
      '<table><tableRow><tableCell><paragraph>a</paragraph><paragraph>b</paragraph></tableCell><tableCell><paragraph></paragraph></tableCell></tableRow></table>',
    )).toBe('| a b |  |')
  })

  it('names what it does not know, so that a change to it is a change', () => {
    const figure = (id: string) => documentTextFromXml(`<figure src="${id}.png"></figure><paragraph>a <newThing id="${id}"/></paragraph>`)
    expect(figure('one')).toBe('[figure: one.png]\na [newThing: one]')
    expect(figure('two')).not.toBe(figure('one'))
  })
})
