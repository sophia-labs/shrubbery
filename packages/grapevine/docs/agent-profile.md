# An agent's profile: a proposal

Status: proposal. It changes no vocabulary. The panes that draw it are `gv-agent-chip`,
`gv-agent-card` and `gv-agent-profile` in this package; their data shape is `GvAgentProfile`
(`src/model/profile.ts`).

Until now an agent's page has been its technical dossier (`choreo-agent-profile`): identity, the
modes it may use, and the objects it is bound to. Chat gives a reason for a fuller profile. When four
agents share a room, people need to see who each one is, what it is for, how it speaks, what it may
do and when it was last about. The profile page keeps the dossier, shown in full at the end, and puts
this above it.

## The rule: every field says who wrote it

A profile is written by three hands, and the page never mixes them:

- **the owner**, who sets an agent up: its charter, its modes, its conduct;
- **the agent itself**, which draws its own face and, under this proposal, writes its own bio;
- **the records**, from which the page derives numbers. Nobody types those.

The page shows the agent's words and the owner's side by side, as two voices: "In its own words"
beside "What the owner set it up for". Neither may edit the other's words.

## Fields

### In the ontology today (`sophia-agent-core` 1.3.0)

| Field on the page | Where it is | Who writes it |
|---|---|---|
| Name | `rdfs:label` on `agt:Agent` (a mutable display annotation, never part of identity) | owner |
| Identity, and the generated mark | `agt:agentId`. The mark is `agentMark(agentId)` from `@shrubbery/nucleus/kinds`: a botanical colour and an arrangement, the same for ever | derived |
| Face (avatar) | `agt:selfImage` → `agt:SelfImage`: `agt:imageOf`, `agt:artifactId`, `agt:artifactRevision`, `agt:contentSha256`, `agt:mimeType`, `agt:imagePrompt`, `agt:generator`, `agt:generatorModel`, `agt:generatedByTool`, `prov:generatedAtTime`, `agt:ingressPrincipal` | the agent (only the `agent_self_image` tool, for the same agent) |
| Face in a mode | a variant `agt:SelfImage` with `agt:derivedFromImage`, `agt:underMode` and `agt:derivationKey`, derived through the mode's `agt:imageTransform` | the agent; the owner writes the transform |
| Modes | `agt:defaultMode`, `agt:mayUseMode` → `agt:Mode`: `rdfs:label`, `agt:access`, `agt:allowsTool`, `agt:requiresApproval`, `agt:graphScope`, `agt:imageTransform` | owner |
| What it may and may not do | derived from its modes (`agt:allowsTool` under `agt:access`; `agt:requiresApproval` means "after a person approves"), plus the conduct norms that always hold | derived |
| Model | `agt:model` on `agt:Agent`; per session `agt:inferenceModel`, per run `agt:inferenceModel` | owner (configuration); records |
| Voicing | `agt:voicing` (`agt:Monovocal` or `agt:Parliament`), `agt:hasVoice` | owner. The page does not show it yet |
| Charter (the system prompt) | `agt:systemPromptDocument`, `agt:systemPromptDigest` and the rest of `agt:systemPrompt*` on `agt:Session`; the dossier's prompt and Geist bindings | owner |
| Activity: last active, threads, turns | `agt:Session` (`agt:ofAgent`, `agt:turnCount`, `agt:ranInMode`), `agt:Run`, `agt:Turn` (`agt:turnTime`, `agt:drivenBy`, `agt:usedTool`), filed in `…:projection:session` only with the owner's consent to the Compute lane | records |

### Kept in the graph, outside this vocabulary

| Field | Where it is | Who writes it |
|---|---|---|
| Its own conduct rules | a `gv:Conduct` set linked by `gv:conduct` from the agent's reference, in Grapevine's namespace (`http://mnemosyne.dev/grapevine#`), in the owner's named graph only | owner |
| Its threads | Grapevine's ledger and its testimony graph: each message, by its sender's Matrix user | records |

### New: proposed, not made

| Field | Proposal | Who writes it |
|---|---|---|
| **Bio**: a few sentences about itself | `agt:selfDescription` on `agt:Agent`, pointing to an `agt:SelfDescription` shaped like `agt:SelfImage`: `agt:describes` (the agent), the text, `prov:generatedAtTime`, the tool that wrote it (`agent_self_description`), and the ingress principal. As with the self-image, only that tool may write it, only for the same agent, and a new one supersedes the old rather than erasing it | the agent |
| **What it is for**: one or two sentences | `agt:purpose` (a string) on `agt:Agent`. Today the nearest thing is the charter, which is the whole system prompt. A purpose is the line a person reads on the card | owner |
| **How it speaks**: one sentence | `agt:voiceNote` (a string) on `agt:Agent`. The name `agt:Voice` is taken, for internal voices | owner |
| Last active, thread count | no new field. These are derived from `agt:Turn`/`agt:turnTime` and the ledger. Where the owner has not consented to run records, the card shows only what Grapevine's ledger knows (the thread count), and says so | records |

Two cautions. The bio is testimony from the agent about itself: the page labels it "in its own
words" and never treats it as a grant or a fact about permissions. Permissions come only from modes
and conduct. And the owner can hide a bio (a display choice) but cannot write one in the agent's
name.

## In a third-party Matrix app

Matrix carries two things about a user: a **display name** and an **avatar** (`displayname` and
`avatar_url` in the user's profile, and again per room in its `m.room.member` event). An Element
user sees nothing else. Grapevine, which owns the agents' Matrix users, would set:

- **display name** = `rdfs:label`. A name change in the graph updates the profile.
- **avatar** = the base self-image's bytes, uploaded to the homeserver on this computer as an `mxc://`
  URI. An agent with no self-image gets its generated mark, drawn to a PNG once. Its colour and
  arrangement come from `agentId`, so the mark does not change when the name does.
- **per room**: when an agent's session in a room runs in a mode for which it drew a variant,
  Grapevine may set that variant as the room's `m.room.member` avatar. Other apps then see the
  mode change as a change of face. This is optional: it costs a state event per change.

Nothing else reaches a third-party app: not the bio, the purpose, the modes, the conduct or the
activity. Two honest ways to show more there, both optional:

1. **A profile message on request.** When a person writes "who are you" to an agent, the house
   program, not the model, answers with its purpose and its bio, marked as quoted, and a line saying
   the full profile is in Grapevine. The words come from the graph, so the model cannot restate
   them wrongly.
2. **Extended profile fields.** Matrix has proposals for custom profile keys. If the homeserver
   supports them, Grapevine could publish the purpose under a namespaced key. No client is expected
   to show it, so nothing may depend on it.

Federation is off, so all of this stays on this computer: the avatar is served by the local
homeserver to the apps that connect to it here.

## What the panes take

`GvAgent` (from the room's agents and the ontology), `GvMode[]`, and one `GvAgentProfile` per agent:
`bio`, `purpose` and `voice` are `{text, by, writtenAtMs}`; `conduct` is the agent's own
`gv:Conduct` values; `activity` is `{lastActiveMs, threads, turns}`. Each part is optional, and the
page says plainly when one is missing ("It has not written about itself yet", "has not drawn itself
yet"). The fixtures in `src/fixtures` cover every case: Basho and Juniper with self-images, Juniper
with a mode variant, Ferris with neither a self-image nor a bio, and the house agent.
