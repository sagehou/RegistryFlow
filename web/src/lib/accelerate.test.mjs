import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAccelerateResult } from './accelerate.ts'

const origin = 'https://reg.example.com'
const allOn = { github: true, git: true, huggingface: true }

test('repo URLs become git clone commands via short path', () => {
  const r = buildAccelerateResult('https://github.com/sagehou/RegistryFlow', origin, allOn)
  assert.equal(r.kind, 'git')
  assert.equal(r.text, 'git clone https://reg.example.com/github.com/sagehou/RegistryFlow.git')
  const r2 = buildAccelerateResult('git clone https://github.com/octocat/Hello-World.git', origin, allOn)
  assert.equal(r2.kind, 'git')
  assert.equal(r2.text, 'git clone https://reg.example.com/github.com/octocat/Hello-World.git')
})

test('file, release download, archive and HF resolve become download URLs', () => {
  for (const input of [
    'https://github.com/cli/cli/releases/download/v2.60.0/cli.tar.gz',
    'https://github.com/cli/cli/archive/refs/tags/v2.60.0.tar.gz',
    'https://raw.githubusercontent.com/octocat/Hello-World/master/README',
    'https://huggingface.co/google-bert/bert-base-uncased/resolve/main/config.json',
  ]) {
    const r = buildAccelerateResult(input, origin, allOn)
    assert.equal(r.kind, 'download', input)
    assert.ok(r.text.startsWith(origin + '/https://'), r.text)
  }
})

test('HTML pages are rejected with actionable hints and module flags are respected', () => {
  assert.equal(buildAccelerateResult('https://github.com/cli/cli/releases', origin, allOn).kind, 'error')
  assert.equal(buildAccelerateResult('https://huggingface.co/google-bert/bert-base-uncased', origin, allOn).kind, 'error')
  assert.equal(buildAccelerateResult('https://github.com/a/b', origin, { ...allOn, git: false }).kind, 'error')
  assert.equal(buildAccelerateResult('https://github.com/a/b/releases/download/v1/x.tar.gz', origin, { ...allOn, github: false }).kind, 'error')
  assert.equal(buildAccelerateResult('https://huggingface.co/a/b/resolve/main/x', origin, { ...allOn, huggingface: false }).kind, 'error')
})
