/**
 * footnote.ts — the query §1 prints, and the answer it prints under it.
 *
 * Both are text on the page. tests/footnote.test.ts runs this query over the
 * example's own statements and refuses any other answer; browser-check.mjs
 * runs it in the built reader.
 */
export const FOOTNOTE_QUERY = `PREFIX dct: <http://purl.org/dc/terms/>
PREFIX bibo: <http://purl.org/ontology/bibo/>
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>

SELECT ?text ?place WHERE {
  GRAPH ?g {
    ?passage dct:title ?text ;
             bibo:locator ?place ;
             rdf:value ?reading .
    FILTER(CONTAINS(?reading, "question"))
  }
}`

export const FOOTNOTE_ANSWER = [{ text: 'Second quarto', place: 'TLN 1710 · Q2 line 1630' }] as const
