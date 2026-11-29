import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { heroStats, LEVELS } from './bug-hero.ts'

describe('bug game developer', () => {
  it('never gets weaker from one wave to the next', () => {
    for (let level = 1; level < LEVELS.length; level++) {
      let before = heroStats(level - 1, false)
      let after = heroStats(level, false)
      assert.ok(after.cooldown <= before.cooldown)
      assert.ok(after.damage >= before.damage)
      assert.ok(after.targets >= before.targets)
      assert.ok(after.reach >= before.reach)
    }
  })

  it('attacks twice as often with rapid fire', () => {
    assert.equal(heroStats(0, true).cooldown, heroStats(0, false).cooldown / 2)
  })

  it('keeps the last powers past the last wave', () => {
    assert.deepEqual(heroStats(99, false), heroStats(LEVELS.length - 1, false))
  })
})
