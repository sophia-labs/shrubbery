import { startExplorer } from './mount.js'

// Keep this entry independent of the authenticated application. Guest files
// never acquire a transport, even when the browser is signed in to Garden.
const root = document.getElementById('reader')!
const example = new URL(location.href).searchParams.get('example')
startExplorer(root, { title: 'Guest', guest: true, example })
