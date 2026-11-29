import { BUG } from './bug-art.ts'

/**
 * Two stray bugs that creep out from behind things on any page, walk over to whatever they can see and chew
 * it. Their bites heal after a few seconds, so the page stays readable. Squashing one offers the bug game,
 * which is only downloaded then.
 */

const SIZE = 50
const STRAYS = 2
const FOOD = 'main .btn, main .tile, main img, main h1, main h2, main h3, main p, main li, main dd, footer a, .navlink, .brand__name'
/** How long a bitten letter stays missing. */
const HEAL_MS = 4000

interface Stray {
  el: HTMLButtonElement
  x: number
  y: number
  food: { element: Element; range?: Range } | null
  chew: number
  life: number
  rest: number
}

function onScreen(box: DOMRect): boolean {
  return box.width > 0 && box.top > 60 && box.bottom < innerHeight - 10 && box.left >= 0 && box.right <= innerWidth
}

/** Something visible to eat: a single letter of a text, or the whole thing where there is no text of its own. */
function findFood(): Stray['food'] {
  let places = [...document.querySelectorAll(FOOD)].filter((element) => onScreen(element.getBoundingClientRect()))
  let element = places[Math.floor(Math.random() * places.length)]
  if (!element) return null
  let text = [...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())
  if (!text) return { element }
  let letters = [...text.textContent!.matchAll(/\S/g)]
  let at = letters[Math.floor(Math.random() * letters.length)]!.index
  let range = document.createRange()
  range.setStart(text, at)
  range.setEnd(text, at + 1)
  return { element, range }
}

export function initLurker(): void {
  let bites = 'highlights' in CSS ? new Highlight() : null
  if (bites) CSS.highlights.set('stray-bite', bites)
  let strays: Stray[] = []
  // Set while the visitor is being asked, or a game is running: nothing moves and nothing new appears.
  let busy = false
  let waiting = 3
  let calling = 2
  let last = performance.now()

  function spawn() {
    let food = findFood()
    let box = food && (food.range ?? food.element).getBoundingClientRect()
    let el = document.createElement('button')
    el.type = 'button'
    el.className = 'bug bug--small bug--stray is-new'
    el.setAttribute('aria-label', 'A bug is loose on the page. Squash it to play the bug game.')
    // One bug is enough for the keyboard and screen readers; the rest are scenery to them.
    if (strays.length > 0) {
      el.tabIndex = -1
      el.setAttribute('aria-hidden', 'true')
    }
    el.innerHTML = BUG
    el.style.width = el.style.height = `${SIZE}px`
    let stray: Stray = {
      el,
      x: box ? box.left + box.width / 2 : Math.random() * innerWidth,
      y: box ? box.top + box.height / 2 : innerHeight * 0.6,
      food: null,
      chew: 0,
      life: 20 + Math.random() * 20,
      rest: 0.6,
    }
    el.style.transform = `translate(${stray.x - SIZE / 2}px, ${stray.y - SIZE / 2}px)`
    el.addEventListener('click', () => void offer(stray))
    document.body.append(el)
    strays.push(stray)
  }

  function remove(stray: Stray) {
    stray.el.remove()
    strays = strays.filter((other) => other !== stray)
  }

  function clear() {
    for (let stray of [...strays]) remove(stray)
    bites?.clear()
  }

  async function offer(stray: Stray) {
    if (busy) return
    busy = true
    try {
      let [game, dialog, sound] = await Promise.all([import('./bugs.ts'), import('./confirm.ts'), import('./bug-sound.ts')])
      stray.el.classList.add('is-squashed')
      sound.unlockSound()
      sound.sfx.squish()
      let yes = await dialog.confirmDialog({
        title: 'You squashed a bug!',
        text: 'More are on the way, and they want to eat this site. Do you want to play? The game has sound.',
        yes: "OK, let's play",
        no: 'Not now',
        onYes: sound.unlockSound,
      })
      remove(stray)
      if (!yes) {
        busy = false
        waiting = 8
        return
      }
      clear()
      game.startGame(() => {
        busy = false
        waiting = 15
      })
    } catch (error) {
      console.error('The game could not load', error)
      busy = false
    }
  }

  function crawl(stray: Stray, dt: number) {
    stray.life -= dt
    stray.rest -= dt
    if (stray.life <= 0) {
      stray.el.classList.add('is-leaving')
      if (stray.life < -0.5) remove(stray)
      return
    }
    if (stray.rest > 0) return
    let food = stray.food
    let box = food && (food.range ?? food.element).getBoundingClientRect()
    // Nothing chosen, or it has scrolled out of sight.
    if (!food || !box || !food.element.isConnected || !onScreen(box)) {
      stray.food = findFood()
      stray.chew = 0
      stray.el.classList.remove('is-eating')
      return
    }
    // A letter is bitten head on; a larger thing is gnawed at its left edge, leaving it usable.
    let goalX = food.range ? box.left + box.width / 2 : box.left + 4
    let goalY = box.top + box.height / 2
    let dx = goalX - stray.x
    let dy = goalY - stray.y
    let distance = Math.hypot(dx, dy)
    let eating = distance < SIZE * 0.3
    if (eating) {
      let before = stray.chew
      stray.chew += dt
      if (Math.floor(before / 0.5) !== Math.floor(stray.chew / 0.5)) {
        food.element.classList.remove('stray-nibbled')
        void food.element.getBoundingClientRect()
        food.element.classList.add('stray-nibbled')
      }
      if (stray.chew > 1.6) {
        let range = food.range
        if (range && bites) {
          bites.add(range)
          window.setTimeout(() => bites.delete(range), HEAL_MS)
        }
        stray.food = null
        stray.rest = 0.3
      }
    } else {
      let step = Math.min(distance, 95 * dt)
      // A scuttle: it weaves a little on the way.
      let sway = Math.sin(performance.now() / 140 + stray.life) * 0.5
      stray.x += ((dx - dy * sway) / distance) * step
      stray.y += ((dy + dx * sway) / distance) * step
    }
    stray.el.classList.toggle('is-eating', eating)
    stray.el.style.transform = `translate(${stray.x - SIZE / 2}px, ${stray.y - SIZE / 2}px)`
    stray.el.querySelector('svg')!.style.rotate = `${(Math.atan2(dy, dx) * 180) / Math.PI + 90}deg`
  }

  function tick(now: number) {
    requestAnimationFrame(tick)
    let dt = Math.min(0.05, (now - last) / 1000)
    last = now
    // Not over the message form either.
    if (busy || document.querySelector('dialog[open]')) return
    waiting -= dt
    if (waiting <= 0 && strays.length < STRAYS) {
      spawn()
      // The first few arrive close together; replacements take a little longer.
      waiting = strays.length < STRAYS ? 1.2 : 4
    }
    // Now and then one of them asks for it.
    calling -= dt
    if (calling <= 0) {
      for (let stray of strays) stray.el.classList.remove('is-calling')
      let caller = strays[Math.floor(Math.random() * strays.length)]
      caller?.el.classList.add('is-calling')
      calling = caller ? 5 : 1
    }
    for (let stray of [...strays]) crawl(stray, dt)
  }

  requestAnimationFrame(tick)
}
