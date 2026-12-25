const journal = 'https://darwin-online.org.uk/content/contentblock?basepage=1&hitpage=1&itemID=F350&viewtype=text'
const edition = 'https://www.darwinproject.ac.uk/view/letters/DCP-LETT-2136'
export const dateQuestion = 'When did Darwin write to Asa Gray?'
export const sources = [
  {
    name: 'Journal · p. 45',
    date: 'October 1857',
    url: journal + '#1',
    citation:
      'Lyell and Hooker, introduction to Darwin and Wallace, Journal of the Proceedings of the Linnean Society, Zoology 3 (1858), p. 45, item 2. Darwin Online F350.',
    text: 'In the covering letter, Lyell and Hooker list the abstract under October. The editors of Darwin’s Correspondence explain that Lyell and Hooker took the date from Darwin’s note on the back of his draft of the abstract (letter 2299, note 6).',
  },
  {
    name: 'Journal · p. 50',
    date: '5 September 1857',
    url: journal + '#6',
    citation:
      'Darwin and Wallace, Journal of the Proceedings of the Linnean Society, Zoology 3 (1858), p. 50, heading to part II. Darwin Online F350.',
    text: 'The heading over the abstract dates the letter to 5 September. The abstract comes from the enclosure.',
  },
  {
    name: 'Letter 2136',
    date: '5 September 1857',
    url: edition,
    citation: 'Darwin Correspondence Project, letter 2136, Charles Darwin to Asa Gray, 5 September [1857].',
    text: 'The letter itself gives the day and month. The editors supply the year in brackets.',
  },
]
