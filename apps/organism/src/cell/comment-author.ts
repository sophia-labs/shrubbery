/**
 * The name a comment typed in this app is stored under. It goes into the shared document, so it is what every other
 * member reads: the writer's own name, never "You" (the byline adds that for the viewer alone).
 */

export interface CommentWriterContext {
  /** A public Sophia's signed-in visitor; `fence` is absent when it may only look. */
  readonly visitor: { readonly fence?: { readonly name: string; readonly account: string } | null } | null
  /** The hosted account signed in here; absent outside hosted mode. */
  readonly hosted: { readonly userId: string; readonly name: string | null } | null
  /** A self-host behind Access signs as the email. */
  readonly selfHostEmail: string | null
}

export interface CommentAuthorRecord {
  readonly author: string
  readonly authorId: string
}

export function commentAuthorFor(context: CommentWriterContext): CommentAuthorRecord {
  // gardend refuses any other signature in a visitor's room.
  const fence = context.visitor?.fence
  if (fence) return { author: fence.name, authorId: fence.account }
  if (context.visitor) return { author: 'Visitor', authorId: 'visitor' }
  const hosted = context.hosted
  if (hosted) {
    const principal = hosted.userId.startsWith('user:') ? hosted.userId : `user:${hosted.userId}`
    return { author: hosted.name?.trim() || principal, authorId: principal }
  }
  const email = context.selfHostEmail?.trim()
  if (email) return { author: email, authorId: email }
  // The owner's key, with no person's name anywhere: the name gardend itself signs for it.
  return { author: 'Owner', authorId: 'owner' }
}
