import type {EditorSelectionPoint} from '@portabletext/editor'
import {isKeyedSegment} from '@portabletext/editor/utils'
import {DIFF_DELETE, DIFF_EQUAL, DIFF_INSERT, makeDiff} from '@sanity/diff-match-patch'
import {isText, keyOf, OBJ, SEP, textOf} from './pt-merge.ts'

/** Follow the letter just before a caret when a remote paste moves it into a new block. */
export function caretAfterSplit(before: readonly unknown[], after: readonly unknown[], caret: EditorSelectionPoint): EditorSelectionPoint | undefined {
  const [block, children, span] = caret.path
  if (caret.path.length !== 3 || !isKeyedSegment(block) || children !== 'children' || !isKeyedSegment(span)) return
  const source = before.find((b) => keyOf(b) === block._key)
  if (!isText(source)) return
  const spanIndex = source.children.findIndex((c) => c._key === span._key && c._type === 'span')
  if (spanIndex < 0) return
  const offset = textOf({children: source.children.slice(0, spanIndex)}).length + caret.offset
  if (offset === 0) return

  const start = after.findIndex((b) => keyOf(b) === block._key)
  if (start < 0 || !isText(after[start])) return
  // The split keeps the original key on the first block. Its new paragraphs run up to
  // the next block already in the editor. Read their breaks as the save merge does.
  const oldKeys = new Set(before.map(keyOf))
  let end = start + 1
  while (end < after.length && !oldKeys.has(keyOf(after[end]))) end++
  if (end === start + 1) return
  const blocks = after.slice(start, end)
  const texts = blocks.map((b) => (isText(b) ? textOf(b) : OBJ))
  const old = textOf(source)
  if (old === texts[0] || texts.some((s) => s.includes(SEP)) || old.includes(SEP)) return

  let from = 0
  let to = 0
  for (const [op, text] of makeDiff(old, texts.join(SEP))) {
    if (op === DIFF_EQUAL && from < offset && offset <= from + text.length) {
      let left = to + offset - from
      if (left <= texts[0]!.length) return
      for (let i = 0; i < blocks.length; i++) {
        const length = texts[i]!.length
        if (left <= length) return spanAt(blocks[i], left)
        left -= length + 1
      }
      return
    }
    if (op !== DIFF_INSERT) from += text.length
    if (op !== DIFF_DELETE) to += text.length
  }
}

function spanAt(block: unknown, offset: number): EditorSelectionPoint | undefined {
  const key = keyOf(block)
  if (key === undefined || !isText(block)) return
  for (const child of block.children) {
    const span = child._type === 'span'
    const length = span ? String(child.text ?? '').length : 1
    if (span && offset >= 0 && offset <= length && typeof child._key === 'string') {
      return {path: [{_key: key}, 'children', {_key: child._key}], offset}
    }
    offset -= length
  }
}
