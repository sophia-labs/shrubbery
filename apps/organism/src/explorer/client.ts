import type { NotebookWorkspace } from '../cell/notebook-links.js'
import { rdfEndpoint } from '../cell/rdf-endpoint.js'

export function clientAddress(workspace: NotebookWorkspace | undefined) {
  if (!workspace?.rdf) return
  const { owner, generation, gateway, isCurrent } = workspace.rdf
  const { graphId } = workspace
  const endpoint = rdfEndpoint(gateway, owner, graphId)
  if (!endpoint || !Number.isSafeInteger(generation) || generation < 1 || !isCurrent()) return
  const verified = Object.freeze({ endpoint, generation, isCurrent })
  return Object.freeze({
    ...verified,
    notebook: (query: string, at: string) => jupyter(verified, query, at),
  })
}

export type ClientAddress = NonNullable<ReturnType<typeof clientAddress>>

function quoted(text: string) {
  // Python and JSON agree on double-quoted strings. Quote invisible line
  // separators too, so the query cannot introduce Python or IPython lines.
  return JSON.stringify(text).replace(/[\u0085\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}

/** A Python 3 example in nbformat 4.5. Static code, plain text output,
 * separate review and execution, no install or hidden startup hooks. */
export function jupyter(client: Omit<ClientAddress, 'notebook'>, query: string, when: string): string {
  if (!client.isCurrent()) throw Error('The workspace changed. Reopen Explorer to connect.')
  if (!query.trim() || new TextEncoder().encode(query).length > 1024 * 1024)
    throw Error('Use a query up to 1 MiB for the SPARQL endpoint.')
  const url = new URL(client.endpoint)
  const [, , owner, , graphId] = url.pathname.split('/')
  if (
    client.endpoint !== rdfEndpoint(url.origin, owner ?? '', graphId ?? '') ||
    !Number.isSafeInteger(client.generation) ||
    client.generation < 1
  )
    throw Error('This workspace has no verified endpoint.')
  const stamp = new Date(when).toISOString()
  const code = (id: string, source: string) => ({
    id,
    cell_type: 'code',
    metadata: {},
    execution_count: null,
    outputs: [],
    source,
  })
  const lines = query.split(/(?<=\n)/).map((line) => '    ' + quoted(line)).join('\n')
  const setup =
    'import getpass, http.client, json, warnings\n\n' +
    'host = ' + quoted(url.host) + '\n' +
    'path = ' + quoted(url.pathname) + '\n' +
    'generation = ' + quoted(String(client.generation)) + '\n' +
    'query = (\n' + lines + '\n)\n' +
    'print("https://" + host + path)\nprint(query)'
  const read = [
    'def read_sophia(text):',
    '    """Send one private, read-only query. HTTP redirects are never followed."""',
    '    with warnings.catch_warnings():',
    '        warnings.simplefilter("error", getpass.GetPassWarning)',
    '        key = getpass.getpass("Read key for " + host + " > ").strip()',
    '    if not key or not key.isascii() or not all(c.isalnum() or c in "_-" for c in key):',
    '        del key',
    '        raise ValueError("Enter a single Sophia read key")',
    '    conn = http.client.HTTPSConnection(host, timeout=90)',
    '    try:',
    '        conn.request("POST", path, body=text.encode("utf-8"), headers={',
    '            "Authorization": "Bearer " + key,',
    '            "Content-Type": "application/sparql-query",',
    '            "Accept": "application/sparql-results+json",',
    '            "X-Sophia-Graph-Generation": generation,',
    '        })',
    '        response = conn.getresponse()',
    '        if response.status != 200:',
    '            hint = {401: "Check the key and expiry.", 403: "Check the workspace and graphs.read permission.",',
    '                    409: "Reopen Explorer to confirm this workspace.", 422: "Narrow the query or add a LIMIT.",',
    '                    503: "The workspace may be waking. Retry in a moment."}',
    '            raise RuntimeError(f"HTTP {response.status} " + hint.get(response.status, "Check the endpoint and query."))',
    '        return json.loads(response.read())',
    '    finally:',
    '        del key',
    '        conn.close()',
    '',
    'result = read_sophia(query)',
    'if "boolean" in result:',
    '    print(result["boolean"])',
    'else:',
    '    rows = result["results"]["bindings"]',
    '    print(len(rows), "rows")',
    '    print("Variables", result["head"]["vars"])',
    '    for row in rows[:5]:',
    '        print(json.dumps(row, ensure_ascii=False))',
  ].join('\n')
  return JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' } },
    cells: [
      {
        id: 'read-first',
        cell_type: 'markdown',
        metadata: {},
        source:
          '# Rerun a Sophia query\n\nExplorer ran this query on ' + stamp + '. This file contains its address and text. ' +
          'Rerunning it reads the current workspace. Results can change.\n\n' +
          'Review the first code cell and its output. Check the owner, graph and server. ' +
          'To run the last cell, use a trusted Python 3 kernel and a key for this workspace alone ' +
          'with **graphs.read** from **Settings → API & MCP**. Enter the key only at the hidden prompt. ' +
          'Clear all outputs and review the query before sharing.\n\n' +
          'The response stays in the Python variable **result**. SELECT bindings include identifiers, datatypes and language tags.',
      },
      code('review', setup),
      code('run', read),
    ],
  }, null, 2)
}
