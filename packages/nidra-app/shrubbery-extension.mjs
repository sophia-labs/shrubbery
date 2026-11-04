// Nidra in Sophia, as a Shrubbery shell extension (organism's scripts/vite-shell-extensions.ts reads this).
// It is compiled only into a build that names this directory in SHRUBBERY_EXTENSIONS; the route talks to the
// local `nidra` service gardend supervises (/services/nidra) and reads the `nidra` graph.
export default {
  entry: './src/index.ts',
}
