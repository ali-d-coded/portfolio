import { DEV } from './bug-art.ts'
import { sfx } from './bug-sound.ts'

/**
 * The visitor's developer in the bug game: it walks to wherever the pointer leads, carries its own life, gains
 * a power with each wave and picks up the timed bonuses that blue bugs, bosses and eaten things leave behind.
 */

/** What the developer fights with in each wave. `gain` is the power that wave adds. */
export const LEVELS = [
  { cooldown: 0.3, damage: 1, targets: 1, reach: 55, gain: '' },
  { cooldown: 0.23, damage: 1, targets: 1, reach: 55, gain: 'faster attacks' },
  { cooldown: 0.23, damage: 1, targets: 2, reach: 55, gain: 'two bugs at once' },
  { cooldown: 0.23, damage: 1, targets: 2, reach: 85, gain: 'longer reach' },
  { cooldown: 0.23, damage: 2, targets: 2, reach: 85, gain: 'double damage' },
  { cooldown: 0.2, damage: 2, targets: 3, reach: 100, gain: 'three bugs at once' },
]

export const BONUSES = {
  heal: { label: '+ Life', seconds: 0 },
  rapid: { label: 'Rapid fire', seconds: 8 },
  shield: { label: 'Shield', seconds: 6 },
}
export type Bonus = keyof typeof BONUSES

export const MAX_LIFE = 100
const HEAL = 30
/** How close a bug's body or a bonus has to come to count as touching. */
export const HERO_RADIUS = 22
const SPEED = 720
/** A finger would hide the developer, so it walks just above the touch. */
const FINGER_GAP = 60
const PICKUP_SECONDS = 10
const MAX_PICKUPS = 3

export function heroStats(level: number, rapid: boolean, scale = 1) {
  let base = LEVELS[Math.max(0, Math.min(level, LEVELS.length - 1))]!
  return { ...base, cooldown: base.cooldown * (rapid ? 0.5 : 1), reach: base.reach * scale }
}

interface Pickup {
  el: HTMLElement
  kind: Bonus
  x: number
  y: number
  life: number
}

export function createHero(layer: HTMLElement, floor: () => number) {
  let el = document.createElement('div')
  el.className = 'gamedev'
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML = `${DEV}<i class="bug__life gamedev__life"><i></i></i><b class="gamedev__buff"></b>`
  layer.append(el)

  let clampX = (x: number) => Math.max(HERO_RADIUS, Math.min(innerWidth - HERO_RADIUS, x))
  let clampY = (y: number) => Math.max(HERO_RADIUS, Math.min(floor() - HERO_RADIUS, y))
  let goal = { x: innerWidth / 2, y: floor() * 0.72 }
  let left: Record<Bonus, number> = { heal: 0, rapid: 0, shield: 0 }
  let pickups: Pickup[] = []
  let level = 0
  let cooldown = 0
  let flinch = 0

  let hero = {
    x: goal.x,
    y: goal.y,
    life: MAX_LIFE,

    stats: () => heroStats(level, left.rapid > 0, innerWidth < 520 ? 0.85 : 1),

    setLevel(next: number) {
      level = next
    },

    aim(x: number, y: number) {
      goal = { x: clampX(x), y: clampY(y) }
    },
    follow(event: PointerEvent) {
      if (event.pointerType === 'mouse') hero.aim(event.clientX, event.clientY)
      else hero.aim(event.clientX, event.clientY - FINGER_GAP)
    },
    nudge(dx: number, dy: number) {
      hero.aim(goal.x + dx, goal.y + dy)
    },

    walk(dt: number) {
      let dx = goal.x - hero.x
      let dy = goal.y - hero.y
      let distance = Math.hypot(dx, dy)
      if (distance > 0.5) {
        let step = Math.min(distance, SPEED * dt)
        hero.x += (dx / distance) * step
        hero.y += (dy / distance) * step
      }
      el.style.transform = `translate(${hero.x}px, ${hero.y}px)`
      el.classList.toggle('is-walking', distance > 4)
    },

    /** True once the weapon has recovered; `fired` starts the next wait. */
    ready: () => cooldown <= 0,
    fired() {
      cooldown = hero.stats().cooldown
    },

    hurt(amount: number) {
      if (left.shield > 0 || hero.life <= 0) return
      hero.life = Math.max(0, hero.life - amount)
      flinch = 0.2
      sfx.ouch()
    },
    heal(amount: number) {
      hero.life = Math.min(MAX_LIFE, hero.life + amount)
    },

    /** Leaves a bonus behind. A sure drop (a boss's) ignores the limit on how many may lie about. */
    drop(x: number, y: number, sure = false) {
      if (!sure && pickups.length >= MAX_PICKUPS) return
      // Life is what a hurt developer is most likely to be given.
      let pool: Bonus[] = hero.life < 50 ? ['heal', 'heal', 'rapid', 'shield'] : ['heal', 'rapid', 'rapid', 'shield']
      let kind = pool[Math.floor(Math.random() * pool.length)]!
      let item = document.createElement('span')
      item.className = `game__pickup game__pickup--${kind}`
      item.textContent = BONUSES[kind].label
      let pickup = { el: item, kind, x: clampX(Math.max(46, Math.min(innerWidth - 46, x))), y: clampY(y), life: PICKUP_SECONDS }
      item.style.left = `${pickup.x}px`
      item.style.top = `${pickup.y}px`
      layer.append(item)
      pickups.push(pickup)
    },
    pickups: () => pickups,
    /** Bonuses lie at places on the screen, so they go when the screen changes. */
    clearPickups() {
      for (let pickup of pickups) pickup.el.remove()
      pickups = []
    },

    /** Runs the clocks and picks up whatever is underfoot, naming each bonus taken. */
    update(dt: number): Bonus[] {
      cooldown -= dt
      flinch -= dt
      left.rapid = Math.max(0, left.rapid - dt)
      left.shield = Math.max(0, left.shield - dt)
      let taken: Bonus[] = []
      pickups = pickups.filter((pickup) => {
        pickup.life -= dt
        let got = Math.hypot(pickup.x - hero.x, pickup.y - hero.y) < HERO_RADIUS + 26
        if (got) {
          if (pickup.kind === 'heal') hero.heal(HEAL)
          else left[pickup.kind] = BONUSES[pickup.kind].seconds
          taken.push(pickup.kind)
          sfx.pickup()
        }
        if (got || pickup.life <= 0) {
          pickup.el.remove()
          return false
        }
        pickup.el.classList.toggle('is-fading', pickup.life < 3)
        return true
      })
      return taken
    },

    draw() {
      el.style.setProperty('--reach', `${hero.stats().reach + HERO_RADIUS}px`)
      el.querySelector<HTMLElement>('.gamedev__life i')!.style.width = `${(hero.life / MAX_LIFE) * 100}%`
      el.querySelector('.gamedev__buff')!.textContent = (['rapid', 'shield'] as const)
        .filter((kind) => left[kind] > 0)
        .map((kind) => `${BONUSES[kind].label} ${Math.ceil(left[kind])}s`)
        .join(' · ')
      el.classList.toggle('is-shielded', left.shield > 0)
      el.classList.toggle('is-rapid', left.rapid > 0)
      el.classList.toggle('is-hurt', flinch > 0)
      el.classList.toggle('is-low', hero.life < 30)
    },
  }
  return hero
}
