// Barkpark's codes for a fault that is not the request's own, in plain words: a raw
// "unknown error (Postgrex.Error)" told the editor nothing (task-bb3d759d9354bae9).
// Kept free of app imports so node's tests load it.

type Translate = (en: string, vars?: Record<string, string | number>) => string
const english: Translate = (en, vars) => en.replace(/\{(\w+)\}/g, (m, k: string) => (vars && k in vars ? String(vars[k]) : m))

/** The words for a server-side code, or undefined to keep Barkpark's own message. */
export function plainReason(code: string | undefined, t: Translate = english, details?: {action?: unknown; type?: unknown}): string | undefined {
  // A 500: the server failed on its side; nothing about the document was refused.
  if (code === 'internal_error') return t('Barkpark could not finish this. Try again.')
  // Another write to the same document landed first (a race, not a mistake).
  if (code === 'rev_mismatch' || code === 'precondition_failed') return t('Someone else changed this document at the same time. Try again.')
  // A busy or briefly unreachable database: transient.
  if (code === 'storage_unavailable') return t('Barkpark is busy. Try again in a moment.')
  // I6014: a Barkpark from before publish review (no publish-review route, 404): nothing goes unreviewed.
  if (code === 'publish_review_unsupported') return t('This Barkpark server cannot show a publish review yet, so nothing was published. Barkpark needs an update before you can publish from this studio.')
  // A type with a fixed set of documents (lib/fixed-documents.ts) refused a new one or a delete.
  if (code === 'fixed_document') {
    const type = typeof details?.type === 'string' ? details.type : ''
    // No type named: words without it, not a sentence starting with a space.
    if (!type) return details?.action === 'delete' ? t('This document is one of a fixed set of documents, so it cannot be deleted.') : t('This type has a fixed set of documents. A new one cannot be created.')
    return details?.action === 'delete' ? t('This document is one of the fixed documents of {type}, so it cannot be deleted.', {type}) : t('{type} has a fixed set of documents. A new one cannot be created.', {type})
  }
  return undefined
}

type ActionBody = {error?: {code?: string; message?: string} | string; message?: string}

/**
 * A failed schema action (lib/doc-actions.ts) in words: the plain sentence for a known
 * code, else Barkpark's own message, else a sentence of ours. Never the status: a
 * bare "502" tells the editor nothing.
 */
export function actionFailure(body: ActionBody, status: number, t: Translate = english): string {
  const err = typeof body.error === 'object' ? body.error : undefined
  const message = (typeof body.error === 'string' ? body.error : err?.message) || body.message
  return plainReason(err?.code, t) ?? (message || t('Barkpark could not run this action.'))
}
