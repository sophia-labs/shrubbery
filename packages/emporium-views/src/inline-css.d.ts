// Components imported through @shrubbery/runtime load some stylesheets as strings (Vite's `?inline`), as
// @shrubbery/components declares for itself (`components/src/inline-css.d.ts`).
declare module '*.css?inline' {
  const css: string
  export default css
}
