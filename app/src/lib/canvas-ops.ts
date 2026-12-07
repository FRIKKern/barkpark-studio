import type {Block, BlockOp} from './blocks.ts'

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const isBlock = (value: unknown): value is Block => isRecord(value) && typeof value.id === 'string' && typeof value.type === 'string'

function mentionsBlockId(value: unknown, id: unknown): boolean {
  if (Array.isArray(value)) return value.some((child) => mentionsBlockId(child, id))
  return isRecord(value) && (value.id === id || Object.values(value).some((child) => mentionsBlockId(child, id)))
}

/**
 * Preview the field canvas's top-level DocPatchOps. A target outside the top-level list
 * or an op we cannot model leaves the batch unjudged, so a protected field refuses it.
 */
export function previewCanvasOps(value: unknown, ops: BlockOp[]): Block[] | null {
  const stored = isRecord(value) ? value.blocks : undefined
  if (stored != null && !Array.isArray(stored)) return null
  const blocks = [...(stored ?? [])]
  if (!blocks.every(isBlock) || new Set(blocks.map((b) => b.id)).size !== blocks.length) return null
  const indexOf = (id: unknown) => {
    const index = blocks.findIndex((b) => b.id === id)
    // The server searches containers too. A reused id could resolve to a different block.
    if (index < 0 || blocks.some((b, i) => (i !== index && b.id === id) || Object.values(b).some((child) => mentionsBlockId(child, id)))) return -1
    return index
  }
  for (const op of ops) {
    const block = isBlock(op.block) ? op.block : null
    if (op.op === 'append-block' || op.op === 'insert-after') {
      const anchor = op.op === 'append-block' ? blocks.length - 1 : indexOf(op.afterId)
      if ((op.op === 'insert-after' && anchor < 0) || !block || blocks.some((b) => b.id === block.id)) return null
      blocks.splice(anchor + 1, 0, block)
      continue
    }
    const index = indexOf(op.id)
    if (index < 0) return null
    const current = blocks[index]!
    switch (op.op) {
      case 'remove-block':
        blocks.splice(index, 1)
        break
      case 'replace-block':
        if (!block || blocks.some((b, i) => i !== index && b.id === block.id)) return null
        blocks[index] = block
        break
      case 'patch-block': {
        if (!isRecord(op.patch)) return null
        // Field canvas prose and custom objects use Barkpark's shallow merge. Bound field
        // blocks have their own coercion, and are not part of this preview.
        if (current.type.startsWith('field-')) return null
        const {id, type, locked, role, ...changes} = op.patch
        if (type != null && type !== current.type) return null
        blocks[index] = {...current, ...changes}
        break
      }
      case 'move-block': {
        if (op.after === current.id) break
        blocks.splice(index, 1)
        const anchor = op.after == null ? -1 : blocks.findIndex((b) => b.id === op.after)
        if (op.after != null && anchor < 0) return null
        blocks.splice(anchor + 1, 0, current)
        break
      }
      default:
        return null
    }
  }
  return blocks
}
