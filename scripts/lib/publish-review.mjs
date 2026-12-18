// I6014 (Barkpark Core #37156, publish approval): a publish of a stored draft goes with
// Barkpark's signed review of that draft, confirmed (`publishApproval: {review, confirm: true}`).
// An identity-only `{publish: {id, type}}` is refused with 428 publish_approval_required. The
// seed publishes what it just stored as a reviewing client does, as the e2e rig's fixture
// helper does (e2e/rig/targets.ts bpPublishReviewed): the review of each stored draft first,
// then the publishes with those reviews confirmed.

/**
 * The confirmed publishes of `docs` (`{_id, _type}`, drafts stored now), in `docs`' order.
 * `review(id, type)` asks Barkpark's POST /v1/data/publish-review/:dataset and resolves to its
 * JSON answer (it throws, or exits, on a refusal); at most `concurrency` are asked at once.
 * An answer with no signed review throws: nothing is published unreviewed.
 */
export async function reviewedPublishes(docs, review, {concurrency = 8} = {}) {
  const out = new Array(docs.length)
  let next = 0
  const worker = async () => {
    while (next < docs.length) {
      const i = next++
      const {_id: id, _type: type} = docs[i]
      const answer = await review(id, type)
      const signed = answer && typeof answer === 'object' ? answer.review : undefined
      if (typeof signed !== 'string' || !signed) throw new Error(`publish-review ${id}: no signed review`)
      out[i] = {publish: {id, type, publishApproval: {review: signed, confirm: true}}}
    }
  }
  await Promise.all(Array.from({length: Math.min(concurrency, docs.length)}, worker))
  return out
}
