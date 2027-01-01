/**
 * Nidra in Sophia: NVIDIA Auto Ontology's engine on the Sophia engine, as a Sophia route.
 *
 * `/nidra` asks your databases questions in plain words (Ask), shows what is catalogued in the `nidra`
 * graph (Catalog), the terms compiled from it (Glossary), where the data comes from (Sources) and the
 * model the engine uses (Settings). It talks to the local `nidra` service gardend supervises.
 *
 * Nidra is built on NVIDIA Auto Ontology (Apache-2.0). Sophia Labs is not affiliated with NVIDIA.
 */
import { mountNidraRoute } from './route.js'
import type { ShellExtensionHost } from './shell.js'

export function register(shell: ShellExtensionHost): void {
  shell.addRoute({
    id: 'nidra',
    label: 'Nidra',
    icon: 'nidra',
    description: 'Ask your databases in plain words',
    stage: 'experimental',
    subject: 'own',
    mount: mountNidraRoute,
  })
}
