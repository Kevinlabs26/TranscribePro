import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getCompletedUpdate, recordLaunchedVersion } from './update-completion'

describe('update completion on launch', () => {
  let profile: string
  beforeEach(() => {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'transcribepro-update-test-'))
  })
  afterEach(() => {
    for (const name of fs.readdirSync(profile)) fs.unlinkSync(path.join(profile, name))
    fs.rmdirSync(profile)
  })

  it('skips first install and repeat launches of the same version', () => {
    expect(getCompletedUpdate(profile, '1.0.49', false)).toBeNull()
    expect(getCompletedUpdate(profile, '1.0.49', false)).toBeNull()
  })

  it('shows a newer version until the renderer has displayed the notice', () => {
    recordLaunchedVersion(profile, '1.0.99')
    expect(getCompletedUpdate(profile, '1.0.100', false)).toBe('1.0.100')
    expect(getCompletedUpdate(profile, '1.0.100', false)).toBe('1.0.100')
    recordLaunchedVersion(profile, '1.0.100')
    expect(getCompletedUpdate(profile, '1.0.100', true)).toBeNull()
    expect(getCompletedUpdate(profile, '1.0.99', false)).toBeNull()
  })

  it('recognizes the updater launch before any version marker exists', () => {
    expect(getCompletedUpdate(profile, '1.0.50', true)).toBe('1.0.50')
  })

  it('recognizes a manual upgrade from an older app profile', () => {
    fs.writeFileSync(path.join(profile, 'Preferences'), '{}', 'utf8')
    expect(getCompletedUpdate(profile, '1.0.50', false)).toBe('1.0.50')
    recordLaunchedVersion(profile, '1.0.50')
    expect(getCompletedUpdate(profile, '1.0.50', false)).toBeNull()
  })
})
