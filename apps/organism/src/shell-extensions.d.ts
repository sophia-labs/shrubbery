/** The build's shell extension modules (scripts/vite-shell-extensions.ts); empty unless SHRUBBERY_EXTENSIONS names some. */
declare module 'virtual:shrubbery-shell-extensions' {
  const extensions: readonly unknown[]
  export default extensions
}
