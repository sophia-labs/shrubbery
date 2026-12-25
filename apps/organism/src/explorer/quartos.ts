/**
 * Public example used by the site, the guest reader and the workspace.
 * TLN is the through line number, taken from the First Folio of 1623 to align
 * the texts. It is not a printed page. The Q line numbers are the edition's.
 * Make the page we consulted the link target, rather than claiming to have
 * inspected a surviving copy. The Q1 page is an old-spelling transcription.
 * The Q2 page serves modern-spelling text, though the edition's menu calls it
 * a transcription: do not cite it for the quarto's spelling.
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
    year: '1604/5',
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
  'These excerpts agree through the second “be”. In the first quarto “I” is a usual spelling of the time for the word we write “ay”. The first link is an old-spelling transcription; the second is modern-spelling text. The difference alone cannot tell us which reading came first, or how the first quarto’s came to be printed.'
export const exampleContext = 'https://internetshakespeare.uvic.ca/doc/Ham_TextIntro/'
