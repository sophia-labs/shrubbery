import { startExplorer } from './workspace.js'

// Keep this entry independent of the authenticated application. Guest files
// never acquire a transport, even when the browser is signed in to Garden.
const root = document.getElementById('reader')!
const query = new URL(location.href).searchParams
startExplorer(root, {
  title: 'Guest',
  guest: true,
  example: query.get('example'),
  mentions: query.get('mentions') === '1',
})
