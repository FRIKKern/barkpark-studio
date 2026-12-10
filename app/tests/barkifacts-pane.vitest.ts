// @vitest-environment happy-dom
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {act, createElement, type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {NB} from '../src/i18n/nb'
import {LocaleProvider} from '../src/lib/i18n'
import {BarkifactConflictError, BarkifactError} from '../src/lib/barkifacts'
import {BarkifactsGate, BarkifactsPane} from '../src/components/BarkifactsPane'

const {availability, api} = vi.hoisted(() => ({
  availability: vi.fn(),
  api: {list: vi.fn(), get: vi.fn(), publish: vi.fn(), versions: vi.fn(), snapshot: vi.fn(), rollback: vi.fn()},
}))
vi.mock('../src/lib/barkifacts-api', async () => {
  const {useQuery} = await import('@tanstack/react-query')
  return {barkifacts: api, useBarkifactsEnabled: () => useQuery({queryKey: ['barkifacts-availability'], queryFn: availability}).data === true}
})
vi.mock('../src/server/barkpark', () => ({workspaceLocale: vi.fn()}))

const current = {
  id: 'guide', rev: 'r2', title: '<Guide>', description: '<i>Notes</i>', icon: null, visibility: 'private',
  entry: '<!doctype html><html><head><script>globalThis.example = true</script></head><body><p>Two</p><a href="jav&#x61;script:0">Unsafe</a><a href="#intro">Intro</a></body></html>',
  files: [], capabilities: null, contract: null, typeRef: null, createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-02T10:00:00Z',
}
const old = {id: 'guide', rev: 'r1', title: 'Guide', entry: '<p>One</p>', description: null, icon: null, files: []}
const storedFilesMessage = "This version has stored files that Studio can't restore yet."
const prior = {rev: 'r1', title: 'Guide', inserted_at: current.createdAt, action: 'publish', actor: {label: null}}
const older = {...current, id: 'older', title: 'Older'}

let node: HTMLDivElement
let root: ReturnType<typeof createRoot>
let qc: QueryClient
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  availability.mockResolvedValue(true)
  api.list.mockImplementation(async ({cursor}: {cursor?: string}) => cursor
    ? {barkifacts: [older], nextCursor: null}
    : {barkifacts: [current], nextCursor: 'next'})
  api.get.mockResolvedValue(current)
  api.versions.mockResolvedValue({versions: [{...prior, rev: 'r2'}, prior]})
  api.snapshot.mockResolvedValue(old)
  qc = new QueryClient({defaultOptions: {queries: {retry: false, gcTime: Infinity}}})
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
})
afterEach(() => {
  act(() => root.unmount())
  node.remove()
  qc.clear()
  vi.unstubAllGlobals()
})

async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
}
async function until(assertion: () => void) {
  await vi.waitFor(async () => {
    await settle()
    assertion()
  })
}
async function render(content: ReactNode, locale: 'en' | 'nb-NO' = 'en') {
  await act(async () => root.render(createElement(QueryClientProvider, {client: qc, children:
    createElement(LocaleProvider, {data: {locale, ...(locale === 'nb-NO' && {strings: NB})}, children: content}),
  })))
  await settle()
}
function button(label: string) {
  const control = [...node.querySelectorAll('button')].find((b) => b.textContent?.includes(label))
  expect(control, label).toBeDefined()
  return control!
}
async function click(label: string) {
  await until(() => { button(label) })
  await act(async () => button(label).click())
  await settle()
}

describe('Barkifacts pane', () => {
  it('offers five localized palettes without changing Studio appearance', async () => {
    document.documentElement.dataset.theme = 'dark'
    try {
      await render(createElement(BarkifactsPane), 'nb-NO')
      const select = node.querySelector('select')!
      expect([...select.options].map(({value, text}) => [value, text])).toEqual([
        ['neutral', 'Nøytral'], ['moss', 'Mose'], ['ember', 'Glød'], ['tide', 'Tidevann'], ['charple', 'Charple'],
      ])
      await act(async () => {
        select.value = 'tide'
        select.dispatchEvent(new Event('change', {bubbles: true}))
      })
      expect(document.documentElement.dataset.bpTheme).toBe('tide')
      expect(localStorage.getItem('barkpark-studio:barkifact-theme')).toBe('tide')
      expect(document.documentElement.dataset.theme).toBe('dark')
    } finally {
      delete document.documentElement.dataset.theme
      delete document.documentElement.dataset.bpTheme
      localStorage.removeItem('barkpark-studio:barkifact-theme')
    }
  })

  it('hides the pane when the workspace does not advertise Barkifact', async () => {
    availability.mockResolvedValue(false)
    await render(createElement(BarkifactsGate, {children: createElement(BarkifactsPane)}))
    await until(() => expect(qc.getQueryData(['barkifacts-availability'])).toBe(false))
    expect(node.textContent).toBe('')
    expect(api.list).not.toHaveBeenCalled()
  })

  it('shows recent rows, loads the next page and previews HTML in a locked-down iframe', async () => {
    await render(createElement(BarkifactsGate, {children: createElement(BarkifactsPane)}))
    expect(node.querySelector('h1')?.textContent).toBe('Barkifacts')
    expect(node.querySelector('i')).toBeNull()
    await until(() => expect(node.textContent).toContain('<i>Notes</i>'))
    expect(node.querySelector('time')?.dateTime).toBe(current.updatedAt)
    await click('Load more')
    expect(api.list).toHaveBeenLastCalledWith({limit: 25, cursor: 'next'})
    await until(() => expect(button('<Guide>').compareDocumentPosition(button('Older')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy())
    await click('<Guide>')
    await until(() => expect(node.querySelector('iframe')).not.toBeNull())
    const iframe = node.querySelector('iframe')!
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(iframe.getAttribute('src')).toBeNull()
    const src = iframe.getAttribute('srcdoc')!
    expect(src).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'">`)
    expect(src.indexOf('Content-Security-Policy')).toBeLessThan(src.indexOf('<script>'))
    expect(src).toContain('<p>Two</p>')
    expect(src).toContain('<a>Unsafe</a>')
    expect(src).toContain('<a href="#intro">Intro</a>')
  })

  it('compares a past entry, prompts on a conflict and can restore after reloading', async () => {
    await render(createElement(BarkifactsPane))
    await click('<Guide>')
    await click('Version history')
    await click('r1')
    expect(api.snapshot).toHaveBeenCalledWith('guide', 'r1')
    await until(() => expect(node.querySelector('del')?.textContent).toContain('<p>One</p>'))
    expect(node.querySelector('ins')?.textContent).toContain('<p>Two</p>')
    api.rollback.mockRejectedValueOnce(new BarkifactConflictError({...current, visibility: 'private', rev: 'r3'}, 'Changed'))
    await click('Restore this version')
    expect(api.rollback).toHaveBeenLastCalledWith(current, old)
    await until(() => expect(node.querySelector('[role="alert"]')?.textContent).toBe('A newer version was published. Reload before restoring.'))
    expect(button('Restore this version').disabled).toBe(true)
    const fresh = {...current, rev: 'r3'}
    let finishReload!: (value: typeof fresh) => void
    api.get.mockReturnValueOnce(new Promise<typeof fresh>((resolve) => { finishReload = resolve }))
    expect(button('Reload').textContent).toBe('Reload')
    await click('Reload')
    expect(button('Reloading…').disabled).toBe(true)
    await act(async () => finishReload(fresh))
    await until(() => expect(button('Restore this version').disabled).toBe(false))
    api.rollback.mockResolvedValue({...fresh, rev: 'r4'})
    api.get.mockResolvedValue({...fresh, rev: 'r4', entry: old.entry})
    await click('Restore this version')
    expect(api.rollback).toHaveBeenLastCalledWith(fresh, old)
    await until(() => expect(node.querySelector('iframe')?.getAttribute('srcdoc')).toContain(old.entry))
  })

  it('shows when saved HTML has become unavailable and hides Restore', async () => {
    api.snapshot.mockResolvedValue(null)
    await render(createElement(BarkifactsPane))
    await click('<Guide>')
    await click('Version history')
    await click('r1')
    await until(() => expect(node.textContent).toContain('Saved HTML is not available for this version.'))
    expect([...node.querySelectorAll('button')].some((b) => b.textContent === 'Restore this version')).toBe(false)
  })

  it('keeps the diff and hides Restore when a saved file is stored separately', async () => {
    api.snapshot.mockResolvedValue({...old, files: [{path: 'photo.png', contentType: 'image/png', size: 100}]})
    await render(createElement(BarkifactsPane))
    await click('<Guide>')
    await click('Version history')
    await click('r1')
    await until(() => expect(node.textContent).toContain(storedFilesMessage))
    expect(node.querySelector('del')?.textContent).toContain('<p>One</p>')
    expect(node.querySelector('ins')?.textContent).toContain('<p>Two</p>')
    expect([...node.querySelectorAll('button')].some((b) => b.textContent === 'Restore this version')).toBe(false)
  })

  it('offers Restore when all saved files have inline text, including empty text', async () => {
    api.snapshot.mockResolvedValue({...old, files: [{path: 'notes.txt', contentType: 'text/plain', size: 0, text: ''}]})
    await render(createElement(BarkifactsPane))
    await click('<Guide>')
    await click('Version history')
    await click('r1')
    await until(() => expect(button('Restore this version').disabled).toBe(false))
    expect(node.textContent).not.toContain(storedFilesMessage)
  })

  it.each([
    ['en', '1 unchanged line', '2 unchanged lines', 'Changes from the selected version to the current version'],
    ['nb-NO', '1 uendret linje', '2 uendrede linjer', 'Endringer fra valgt versjon til gjeldende versjon'],
  ] as const)('labels folded diff lines in %s', async (locale, singular, plural, caption) => {
    const entry = (body: string) => [
      '<!doctype html>', '<html lang="en">', '<body>', body, '<hr>', '<footer>Guide</footer>', '</body>', '</html>',
    ].join('\n')
    api.get.mockResolvedValue({...current, entry: entry('<p>Two</p>')})
    api.snapshot.mockResolvedValue({...old, entry: entry('<p>One</p>')})
    await render(createElement(BarkifactsPane), locale)
    await click('<Guide>')
    await click(locale === 'en' ? 'Version history' : 'Versjonshistorikk')
    await click('r1')
    await until(() => {
      const diff = node.querySelector('pre')
      expect(diff?.getAttribute('aria-label')).toBe(caption)
      const lines = [...diff!.querySelectorAll('.barkifacts-diff-line')].map((line) => line.textContent)
      expect(lines).toEqual(expect.arrayContaining([singular, plural]))
    })
  })

  it('clears a restore conflict when a background refetch already loaded the live revision', async () => {
    await render(createElement(BarkifactsPane))
    await click('<Guide>')
    await click('Version history')
    await click('r1')
    const fresh = {...current, rev: 'r3', entry: '<p>Three</p>'}
    api.rollback.mockRejectedValueOnce(new BarkifactConflictError({...fresh, visibility: 'private'}, 'Changed'))
    await click('Restore this version')
    await until(() => expect(button('Reload').textContent).toBe('Reload'))
    api.get.mockResolvedValue(fresh)
    api.versions.mockResolvedValue({versions: [{...prior, rev: 'r3'}, prior]})
    await act(async () => { await qc.refetchQueries({queryKey: ['barkifacts', 'guide', 'detail']}) })
    await until(() => expect(node.querySelector('ins')?.textContent).toContain('<p>Three</p>'))
    expect(button('Restore this version').disabled).toBe(true)
    await click('Reload')
    expect(node.querySelector('[role="alert"]')).toBeNull()
    expect(button('Restore this version').disabled).toBe(false)
    expect(button('Current version').textContent).toContain('r3')
    api.rollback.mockResolvedValue({...fresh, rev: 'r4'})
    await click('Restore this version')
    expect(api.rollback).toHaveBeenLastCalledWith(fresh, old)
  })

  it('publishes without a separate title when the pasted HTML has a title outside a comment', async () => {
    await render(createElement(BarkifactsPane))
    await click('New Barkifact')
    const form = node.querySelector('form')!
    expect(form.textContent).toContain('Title (if missing from HTML)')
    const entry = form.elements.namedItem('entry') as HTMLTextAreaElement
    const commented = '<!-- <title>Commented out</title> --><p>Guide</p>'
    await act(async () => {
      entry.value = commented
      entry.dispatchEvent(new Event('input', {bubbles: true}))
      form.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}))
    })
    expect(api.publish).not.toHaveBeenCalled()
    expect(form.querySelector('[role="alert"]')?.textContent).toBe('Paste HTML and add a title above or in <title>.')
    const html = commented + '<title> </title><TITLE lang="en">Guide</TITLE>'
    api.publish.mockResolvedValue(current)
    await act(async () => {
      entry.value = html
      entry.dispatchEvent(new Event('input', {bubbles: true}))
      form.requestSubmit()
    })
    await until(() => expect(api.publish).toHaveBeenCalledExactlyOnceWith({entry: html, title: 'Guide'}))
  })

  it('explains the title, HTML and size requirements after a rejected publish', async () => {
    api.publish.mockRejectedValue(new BarkifactError('Invalid input', 422))
    await render(createElement(BarkifactsPane))
    await click('New Barkifact')
    const form = node.querySelector('form')!
    await act(async () => {
      form.querySelector('textarea')!.value = '<title>Draft</title>'
      form.requestSubmit()
    })
    await until(() => expect(form.querySelector('[role="alert"]')?.textContent).toBe(
      "Could not publish. Make sure the HTML isn't empty, has a title (above or in <title>), and stays within the size limit.",
    ))
  })

  it('updates a sandboxed composer preview before publishing', async () => {
    await render(createElement(BarkifactsPane))
    await click('New Barkifact')
    const entry = node.querySelector('textarea')!
    await act(async () => {
      entry.value = '<title>Draft</title><p>First draft</p>'
      entry.dispatchEvent(new Event('input', {bubbles: true}))
    })
    const iframe = node.querySelector('form iframe')
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe?.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(iframe?.getAttribute('srcdoc')).toContain("default-src 'none'")
    expect(iframe?.getAttribute('srcdoc')).toContain('<p>First draft</p>')
    await act(async () => {
      entry.value = '<title>Draft</title><p>Edited draft</p>'
      entry.dispatchEvent(new Event('input', {bubbles: true}))
    })
    expect(iframe?.getAttribute('srcdoc')).toContain('<p>Edited draft</p>')
    expect(api.publish).not.toHaveBeenCalled()
  })

  it('publishes pasted HTML and opens the result with Norwegian labels', async () => {
    await render(createElement(BarkifactsPane), 'nb-NO')
    await click('Ny Barkifact')
    const form = node.querySelector('form')!
    expect(form.textContent).toContain('Lim inn HTML')
    expect(form.textContent).toContain('Tittel (hvis den mangler i HTML-en)')
    const title = form.elements.namedItem('title') as HTMLInputElement
    const entry = form.elements.namedItem('entry') as HTMLTextAreaElement
    await act(async () => {
      title.value = 'Ny guide'
      title.dispatchEvent(new Event('input', {bubbles: true}))
      entry.value = '<h1>Ny</h1>'
      entry.dispatchEvent(new Event('input', {bubbles: true}))
    })
    const published = {...current, id: 'published', title: title.value, entry: entry.value}
    api.publish.mockResolvedValue(published)
    api.get.mockResolvedValue(published)
    await act(async () => { form.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true})) })
    await settle()
    expect(api.publish).toHaveBeenCalledWith({title: 'Ny guide', entry: '<h1>Ny</h1>'})
    await until(() => expect(node.querySelector('iframe')?.getAttribute('srcdoc')).toContain('<h1>Ny</h1>'))
    expect(node.querySelector('iframe')?.title).toBe('Forhåndsvisning av Ny guide')
  })
})
