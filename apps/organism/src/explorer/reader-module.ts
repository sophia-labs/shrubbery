// Vite replaces this import with the content-addressed .wasm?url only
// in a web build supplied with Gardend. The plain and single-file
// readers can still initialize their engines entirely inside a worker.
export default undefined as string | undefined
