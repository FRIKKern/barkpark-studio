import {useContext, type ReactNode} from 'react'
import {EditPathContext, FieldView, ParentContext, type OpenRef} from './Fields'
import type {Field} from '../lib/data'

// J54: a file type with fields of its own (description, title) draws as Sanity's does: as an object,
// the file box and then its fields, all inside one rule on the left. As ImageFrame (ImageBox.tsx) it
// sits outside the editors' chunk, so typing in a field never waits on the chunk, and each part is
// written beside the asset; replacing the file keeps them (FileInput spreads the value it had).

type Props = {id: string; field: Field; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; openRef: OpenRef; children: ReactNode}

export function FileFrame({id, field, value, onChange, readOnly, openRef, children}: Props) {
  const editPath = useContext(EditPathContext)
  if (!field.fields?.length) return children
  const file = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  // One path per part, so an editor on the description and one replacing the file both keep theirs.
  const setPart = (part: string, v: unknown) => (editPath ? editPath(`${id}.${part}`, v) : onChange({...file, [part]: v}))
  return (
    <div className="file-frame" data-fields="">
      {children}
      <ParentContext.Provider value={file}>
        {field.fields.map((f) => (
          <FieldView key={f.name} field={readOnly ? {...f, readOnly: true} : f} path={`${id}.${f.name}`} value={file[f.name]} openRef={openRef} onChange={(v) => setPart(f.name, v)} />
        ))}
      </ParentContext.Provider>
    </div>
  )
}
