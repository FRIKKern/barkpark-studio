import {mkdirSync, writeFileSync} from 'node:fs'
import {expect, test} from '../rig/test'
import {target} from '../rig/targets'

// The README's Studio picture: J05/J06 (live-edit.spec) filmed. Two browsers on one post,
// in dark mode: A types in the title, B in the excerpt, at once; B's screen is filmed (A's
// avatar on the title, A's words arriving while B types). Frames from Chrome's screencast at
// deviceScaleFactor 2, with their times, and a still at the moment both edits are on screen;
// .github/workflows/readme-capture.yml makes the WebP and MP4 from them. Only that workflow
// runs it (README_CAPTURE=1): @evidence keeps it out of CI's shards.
const ID = 'post-14'
const SEED = {title: 'Fixture post 14', excerpt: 'Short excerpt for post 14.'}
const OUT = 'test-results/readme-capture'
const VIEW = {viewport: {width: 1440, height: 900}, deviceScaleFactor: 2, colorScheme: 'dark' as const}

test('@evidence README: J05 J06 filmed, two editors in one post, dark', async ({browser}, info) => {
  const t = target(info)
  test.skip(t.name !== 'studio' || !process.env.README_CAPTURE, 'README_CAPTURE=1, ours')
  test.setTimeout(120_000)
  const [ctxA, ctxB] = await Promise.all([browser.newContext(VIEW), browser.newContext(VIEW)])
  await Promise.all([t.prepare(ctxA), t.prepare(ctxB)])
  const [a, b] = await Promise.all([ctxA.newPage(), ctxB.newPage()])
  try {
    await Promise.all([a.goto(t.docPath('post', ID)), b.goto(t.docPath('post', ID))])
    await Promise.all([t.settle(a), t.settle(b)])
    await expect(t.field(b, 'excerpt')).toHaveValue(SEED.excerpt)
    await expect(t.field(b, 'title')).toHaveValue(SEED.title)
    expect(await b.evaluate(() => getComputedStyle(document.body).backgroundColor), 'dark').toBe('rgb(19, 20, 27)')
    await b.waitForTimeout(1500) // images and avatars in, before the first frame

    mkdirSync(`${OUT}/frames`, {recursive: true})
    const frames: {file: string; at: number}[] = []
    const cdp = await ctxB.newCDPSession(b)
    cdp.on('Page.screencastFrame', (f) => {
      const file = `frames/${String(frames.length).padStart(4, '0')}.jpg`
      writeFileSync(`${OUT}/${file}`, Buffer.from(f.data, 'base64'))
      frames.push({file, at: Date.now() / 1000})
      void cdp.send('Page.screencastFrameAck', {sessionId: f.sessionId}).catch(() => {})
    })
    await cdp.send('Page.startScreencast', {format: 'jpeg', quality: 95, maxWidth: 2880, maxHeight: 1800, everyNthFrame: 1})
    const start = Date.now() / 1000
    await b.waitForTimeout(700)

    // A comes into the title: B sees A's avatar there.
    await t.field(a, 'title').click()
    await a.keyboard.press('End')
    await b.waitForTimeout(700)
    await a.keyboard.type(', second draft', {delay: 90})
    // B goes to the excerpt and both type at once (J05).
    await t.field(b, 'excerpt').click()
    await b.keyboard.press('End')
    await Promise.all([a.keyboard.type(' for the spring issue', {delay: 90}), b.keyboard.type(' Photos from the launch are in.', {delay: 65})])
    const title = `${SEED.title}, second draft for the spring issue`
    await expect(t.field(b, 'title')).toHaveValue(title, {timeout: 10_000})
    await expect(t.field(a, 'excerpt')).toHaveValue(`${SEED.excerpt} Photos from the launch are in.`, {timeout: 10_000})
    await b.locator('.save-state-text', {hasText: /^Saved$/}).waitFor({timeout: 10_000})
    await b.waitForTimeout(400)
    await b.screenshot({path: `${OUT}/hero.png`})
    await b.waitForTimeout(1500)
    const end = Date.now() / 1000
    await cdp.send('Page.stopScreencast')

    // ffconcat: each frame shown until the next one came (Chrome sends none while nothing changes).
    expect(frames.length, 'frames filmed').toBeGreaterThan(10)
    const lines = ['ffconcat version 1.0']
    frames.forEach((f, i) => lines.push(`file '${f.file}'`, `duration ${Math.max(0.001, (frames[i + 1]?.at ?? end) - f.at).toFixed(3)}`))
    lines.push(`file '${frames.at(-1)!.file}'`)
    writeFileSync(`${OUT}/frames.ffconcat`, lines.join('\n') + '\n')
    console.log(`[README capture] ${frames.length} frames over ${(end - start).toFixed(1)} s`)
  } finally {
    await Promise.all([t.restore(ID, SEED), ctxA.close(), ctxB.close()])
  }
})
