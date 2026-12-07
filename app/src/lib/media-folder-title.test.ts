import {test} from 'node:test'
import assert from 'node:assert/strict'
import media from '../i18n/nb/media.ts'
import {folderTitle} from './media-folder-title.ts'

const nbT = (en: string) => (media as Record<string, string>)[en] ?? en

test('an untitled media folder reads in Norwegian in an nb-NO workspace', () => {
  assert.ok('Untitled folder' in media)
  assert.equal(folderTitle({title: ''}, nbT), media['Untitled folder'])
  assert.notEqual(folderTitle({title: ''}, nbT), 'Untitled folder')
})

test('a titled media folder keeps its own title', () => {
  assert.equal(folderTitle({title: 'Logos'}, nbT), 'Logos')
})
