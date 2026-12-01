import {mkdirSync, writeFileSync} from 'node:fs'
import type {FullResult, Reporter, TestCase, TestResult, TestStep} from '@playwright/test/reporter'

// CI only: where a shard's seconds go, step by step (each action, expect, hook and fixture of
// every test, and each test's own start and end), into test-results/step-times.json, which the
// shard's artifact carries. Steps under 100 ms are left out. Read it to find what to take out
// of a spec when a shard nears the 60 s cap (e2e/time-cap.mjs).
type Row = {file: string; test: string; step: string; cat: string; start: number; ms: number}

export default class StepTimes implements Reporter {
  private rows: Row[] = []
  private began = Date.now()
  printsToStdio() {
    return false
  }
  onBegin() {
    this.began = Date.now()
  }
  onStepEnd(test: TestCase, _result: TestResult, step: TestStep) {
    if (step.duration < 100) return
    this.rows.push({file: test.location.file.split('/').pop()!, test: test.title, step: step.titlePath().join(' > ').slice(0, 240), cat: step.category, start: step.startTime.getTime() - this.began, ms: step.duration})
  }
  onTestEnd(test: TestCase, result: TestResult) {
    this.rows.push({file: test.location.file.split('/').pop()!, test: test.title, step: `(test, ${result.status})`, cat: 'test', start: result.startTime.getTime() - this.began, ms: result.duration})
  }
  onEnd(result: FullResult) {
    this.rows.push({file: '', test: '', step: `(run, ${result.status})`, cat: 'run', start: 0, ms: Date.now() - this.began})
    mkdirSync('test-results', {recursive: true})
    writeFileSync('test-results/step-times.json', JSON.stringify(this.rows))
  }
}
