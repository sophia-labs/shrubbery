// Bibliographic facts from the linked publisher records. Dates belong to
// these editions. The downloadable file uses the same bytes as the import
// so another reader can check the original statements.
const book = {
  type: 'book',
  title: 'The Odyssey',
  author: [{ literal: 'Homer' }],
  language: 'en',
}
export const odysseyFile = 'Two Odysseys.json'
export const odyssey = JSON.stringify(
  [
    {
      ...book,
      id: 'isbn-9780679410478',
      translator: [{ given: 'Robert', family: 'Fitzgerald' }],
      publisher: 'Everyman’s Library',
      issued: { 'date-parts': [[1992, 11, 3]] },
      ISBN: '9780679410478',
      URL: 'https://www.penguinrandomhouse.com/books/600846/the-odyssey-by-homer-translated-by-robert-fitzgerald-introduction-by-seamus-heany/9780679410478/',
    },
    {
      ...book,
      id: 'isbn-9780143039952',
      translator: [{ given: 'Robert', family: 'Fagles' }],
      publisher: 'Penguin Classics',
      issued: { 'date-parts': [[2006, 10, 31]] },
      ISBN: '9780143039952',
      URL: 'https://www.penguinrandomhouse.com/books/299801/the-odyssey-by-homer-translated-by-robert-fagles-introduction-and-notes-by-bernard-knox/9780143039952/',
    },
  ],
  null,
  2,
)
