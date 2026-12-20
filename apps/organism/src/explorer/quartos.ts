/**
 * Public example used by the site, the guest reader and the workspace.
 * TLN is the through line number assigned by the edition, not a printed page.
 * Make the transcription we consulted the link target, rather than claiming
 * to have inspected a surviving copy. Two short excerpts, no silent emendation.
 */
export const quartos = [
  {
    title: 'First quarto',
    year: '1603',
    code: 'Q1',
    author: 'William Shakespeare',
    publication: 'Hamlet',
    source: 'Internet Shakespeare Editions',
    locator: 'TLN 1710 · Q1 line 836',
    url: 'https://internetshakespeare.uvic.ca/doc/Ham_Q1/complete/#tln-1710',
    text: "To be, or not to be, I there's the point,",
  },
  {
    title: 'Second quarto',
    year: '1604',
    code: 'Q2',
    author: 'William Shakespeare',
    publication: 'Hamlet',
    source: 'Internet Shakespeare Editions',
    locator: 'TLN 1710 · Q2 line 1630',
    url: 'https://internetshakespeare.uvic.ca/doc/Ham_Q2/complete/#tln-1710',
    text: 'To be, or not to be, that is the question,',
  },
] as const
export const question = 'Which Hamlet are you quoting?'
export const exampleDescription =
  'These transcriptions agree through the second “be”. The first quarto prints “I” for the sound we now write “ay”. The difference alone cannot tell us who changed the line.'
export const exampleContext = 'https://internetshakespeare.uvic.ca/doc/Ham_TextIntro/'
