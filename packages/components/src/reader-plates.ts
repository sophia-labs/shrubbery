import { svg } from 'lit'

/** Small monochrome printer’s ornaments for the four public studies.
 * Each link names its subject and question in text. */
const impressions = {
  hamlet: svg`
    <path d="M5 7h29v32H5zM8 10h23v26H8zM12 31h15M14 33h11"/>
    <path d="M12 27h15M13 25q-3-4 1-8l-1-3 4 3 3-5 3 5 4-3-1 3q4 4 0 8z"/>
    <path d="M15 19q4 3 10 0M14 22q5 2 12 0M15 24h10M19 16l1 2 1-2"/>
    <path d="M35 12h4v32H10v-4M12 42h25V14"/>
  `,
  letters: svg`
    <path d="M4 16l18-10 18 10v22H4zM4 16l18 13 18-13M5 37l13-11M39 37L26 26"/>
    <path d="M10 20v-8h24v8M14 15h13M14 18h16M15 21h13"/>
    <path d="M8 34l5-7M11 35l5-7M14 35l4-5M29 35l-4-5M32 35l-5-7M35 34l-5-7" stroke-width=".65"/>
    <circle cx="22" cy="30" r="3.5" fill="currentColor"/>
  `,
  nietzsche: svg`
    <path d="M7 9h10q4 0 5 4 1-4 5-4h10v26H27q-4 0-5 3-1-3-5-3H7zM22 13v25"/>
    <path d="M6 13H4v25h12l4 2h4l4-2h12V13h-2M10 13h8M11 16h6M13 30h3M26 13h8M27 16h6M28 19h4M28 30h4"/>
    <path d="M12 24h5M13 22l3 4M13 26l3-4M27 25h6M29 23l2 4M29 27l2-4" stroke-width=".8"/>
  `,
  claims: svg`
    <path d="M6 4h24v8M20 36H6V4M10 9h12M10 12h16M10 15h8M10 20h4M10 23h3M10 26h4M10 30h7"/>
    <circle cx="26" cy="24" r="10"/><circle cx="26" cy="24" r="7.5"/>
    <path d="M31 33l7 9 3-3-7-9M20 21h12M19 24h11M21 27h7"/>
    <path d="M33 34l6 7M36 35l3 4" stroke-width=".7"/>
  `,
}

export function readerPlate(kind: keyof typeof impressions) {
  return svg`<svg viewBox="0 0 44 46" width="39" height="41" aria-hidden="true" fill="none"
      stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.25">
    ${impressions[kind]}
  </svg>`
}
