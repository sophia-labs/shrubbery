import { correspondence } from '../../organism/src/explorer/correspondence.ts'
import { shortest } from '../../organism/src/explorer/routes.ts'

/** The static page can render both answers without a graph client, script or API key.
 * Calculate them with the same records and algorithm as Explorer at build time. */
export function letterCard(e:(value:string)=>string){
  const graph=correspondence()
  const {rows,terms,graphs}=graph
  const {start,end}=graph.correspondence!
  const value=(i:number)=>terms[i][1]
  const ids=rows.map((_,i)=>i)
  const paths=(mentions:boolean)=>shortest({
    rows, literal:i=>terms[i][0]==='l',
    allowed:p=>['sender','recipient',...(mentions?['mentions']:[])].some(name=>value(p)==='https://schema.org/'+name),
    out:s=>ids.filter(i=>rows[i][0]===s),
    inc:o=>ids.filter(i=>rows[i][2]===o)
  },start,end).paths
  function name(i:number){
    const row=rows.find(([s,p])=>s===i&&value(p)==='http://www.w3.org/2000/01/rdf-schema#label')
    if(!row)throw Error('Every letter and correspondent must have a name.')
    return e(value(row[2]))
  }
  const senders=paths(false)
  const all=paths(true)
  if(!senders.length||senders.some(path=>path.length!==4)||all.length!==1||all[0].length!==2||
    value(rows[all[0][0][0]][1])!=='https://schema.org/mentions')throw Error('Recheck the letter example after the change in its evidence.')
  const entries=senders.map(path=>{
    const via=path[1][1]
    const sources=[...new Set(path.map(([j])=>graphs[rows[j][3]][0].replace(/^Letter /,'')))]
    return `<li><span>via ${name(via)}</span><span>${sources.map(e).join('<i aria-hidden="true"></i>')}</span></li>`
  })
  const covering=e(graphs[rows[all[0][0][0]][3]][0])
  return `<div class="journal letter-card">
      <div class="headnote"><span>Letter numbers, Darwin Correspondence Project</span><span>1857–58</span></div>
      <label><input type="checkbox" aria-controls="path-sample"> Include mentions</label>
      <div id="path-sample" aria-live="polite" aria-atomic="true">
        <div class="by-address">
          <strong>${senders.length} paths through the correspondence</strong>
          <ul>${entries.join('')}</ul>
        </div>
        <div class="by-mention">
          <strong>One shorter path</strong>
          <p>${covering} mentions ${name(start)}. It was sent to the ${name(end)}.</p>
          <p>It rests on two statements. Each path without mentions rests on four.</p>
        </div>
      </div>
    </div>`
}
