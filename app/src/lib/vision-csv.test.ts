import {test} from 'node:test'
import assert from 'node:assert/strict'
import {toCsv} from './vision-csv.ts'

test('Vision CSV: a row per document, dotted columns, lists as JSON, quoting', () => {
  const body = {result: {documents: [
    {_id: 'post-1', title: 'A, "quoted"', slug: {current: 'a'}, tags: ['x', 'y']},
    {_id: 'post-2', title: 'Two\nlines', rating: 4, empty: null},
  ]}}
  assert.equal(toCsv(body), [
    '_id,title,slug.current,tags,rating,empty',
    'post-1,"A, ""quoted""",a,"[""x"",""y""]",,',
    'post-2,"Two\nlines",,,4,',
  ].join('\n'))
  assert.equal(toCsv({result: {documents: []}}), null)
  assert.equal(toCsv({result: 3}), null)
  assert.equal(toCsv({result: {_id: 'a'}}), '_id\na')
})

test('Vision CSV: a text cell a spreadsheet would run as a formula is kept as text (OWASP CSV injection)', () => {
  const body = {result: {documents: [
    {_id: 'a', title: '=HYPERLINK("http://x.test","y")', n: -5, plus: '+1', at: '@SUM(A1)', minus: '-2+3', tab: '\t=1', cr: '\r=1', lf: '\n=1', safe: 'a=b'},
  ]}}
  assert.equal(toCsv(body), [
    '_id,title,n,plus,at,minus,tab,cr,lf,safe',
    `a,"'=HYPERLINK(""http://x.test"",""y"")",-5,"'+1","'@SUM(A1)","'-2+3","'\t=1","'\r=1","'\n=1",a=b`,
  ].join('\n'))
  // A column named like a formula (a document's own key) is a cell too.
  assert.equal(toCsv({result: [{'=cmd': 1}]}), `"'=cmd"\n1`)
})
