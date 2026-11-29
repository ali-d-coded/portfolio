/**
 * Bug attack. Bugs crawl in from the edges of the screen and eat the page, letter by letter and card by card,
 * and the visitor squashes them. One wave per section of the home page, with two bosses. Nothing in the page is
 * rewritten: eaten cards get a class and eaten letters are painted transparent with a custom highlight, so
 * ending the game puts everything back.
 */

type Kind = 'small' | 'big' | 'boss'

const KINDS: Record<Kind, { hits: number; size: number; speed: number; bite: number; points: number; name: string }> = {
  small: { hits: 1, size: 56, speed: 95, bite: 0.5, points: 10, name: 'Bug' },
  big: { hits: 3, size: 84, speed: 65, bite: 0.35, points: 30, name: 'Big bug' },
  boss: { hits: 14, size: 148, speed: 42, bite: 0.12, points: 250, name: 'Boss bug' },
}

const SECTIONS = ['.hero', '#work', '#skills', '#experience', '#contact-footer']
const BOSS_WAVES = [2, 4]
const CARDS = '.panel, .shot, .photo, .live, .btn, .tile, .toy, img'
const CARD_BITES = 6
const LETTER_DAMAGE = 0.45
const CARD_DAMAGE = 5

const BUG = `<svg viewBox="0 0 64 64" aria-hidden="true"><g class="bug__legs bug__legs--a"><path d="M22 26 9 18M42 34 56 36M22 44 10 54"/></g><g class="bug__legs bug__legs--b"><path d="M42 26 55 18M22 34 8 36M42 44 54 54"/></g><path class="bug__feelers" d="M27 12 20 3M37 12 44 3"/><ellipse class="bug__body" cx="32" cy="37" rx="14" ry="18"/><circle class="bug__head" cx="32" cy="16" r="8"/><path class="bug__seam" d="M32 22V54"/><circle class="bug__eye" cx="28.5" cy="14" r="2"/><circle class="bug__eye" cx="35.5" cy="14" r="2"/></svg>`

interface Target {
  x: number
  y: number
  range?: Range
  card?: Element
  bites: number
  eaten: boolean
}

interface Bug {
  el: HTMLButtonElement
  kind: Kind
  hits: number
  x: number
  y: number
  target: Target | null
  chew: number
}

let playing = false

export function startGame(opener: HTMLElement): void {
  if (playing) return
  playing = true

  let root = document.documentElement
  let layer = document.createElement('div')
  layer.className = 'game'
  layer.setAttribute('role', 'application')
  layer.setAttribute('aria-label', 'Bug attack. Tap the bugs to squash them. Press Escape to leave.')
  layer.innerHTML = `<div class="game__hud"><span>Score <b data-score>0</b></span><span class="game__health">Site <i><i data-health></i></i> <b data-percent>100%</b></span><button type="button" class="btn btn--ghost game__exit">Exit</button></div><p class="game__banner" aria-live="polite"></p>`
  document.body.append(layer)
  root.classList.add('is-playing')

  let find = <T extends Element = HTMLElement>(selector: string) => layer.querySelector<T & HTMLElement>(selector)!
  let banner = find('.game__banner')
  let exit = find<HTMLButtonElement>('.game__exit')

  let gone = 'highlights' in CSS ? new Highlight() : null
  if (gone) CSS.highlights.set('game-gone', gone)
  let marked = new Set<Element>()
  let sections = SECTIONS.map((s) => document.querySelector<HTMLElement>(s)).filter((s) => s !== null)
  let startedAt = window.scrollY

  let score = 0
  let health = 100
  let wave = -1
  let queue: Kind[] = []
  let bugs: Bug[] = []
  let targets: Target[] = []
  let settle = 0
  let spawnIn = 0
  let last = performance.now()
  let frame = 0
  let over = false
  let listeners = new AbortController()
  let on = { signal: listeners.signal }

  function end() {
    cancelAnimationFrame(frame)
    listeners.abort()
    layer.remove()
    for (let card of marked) card.classList.remove('game-gone', 'game-bitten')
    if (gone) CSS.highlights.delete('game-gone')
    root.classList.remove('is-playing')
    playing = false
  }

  function leave() {
    end()
    window.scrollTo({ top: startedAt, behavior: 'instant' })
    opener.focus({ preventScroll: true })
  }

  function show() {
    find('[data-score]').textContent = String(score)
    find('[data-percent]').textContent = `${Math.ceil(health)}%`
    find('[data-health]').style.width = `${health}%`
  }

  /** Everything on screen that a bug could eat: each visible letter, and each card or picture. */
  function collect(section: HTMLElement): Target[] {
    let found: Target[] = []
    let visible = (box: DOMRect) => box.width > 0 && box.top > 70 && box.bottom < innerHeight && box.left >= 0 && box.right <= innerWidth
    let add = (box: DOMRect, extra: Partial<Target>) =>
      found.push({ x: box.left + box.width / 2, y: box.top + box.height / 2, bites: 0, eaten: false, ...extra })
    let walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node && found.length < 1500; node = walker.nextNode()) {
      if (!node.parentElement?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      for (let match of node.textContent!.matchAll(/\S/g)) {
        let range = document.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + 1)
        let box = range.getBoundingClientRect()
        if (visible(box)) add(box, { range })
      }
    }
    for (let card of section.querySelectorAll(CARDS)) {
      if (marked.has(card)) continue
      let box = card.getBoundingClientRect()
      // A card only needs its middle on screen.
      let y = box.top + box.height / 2
      if (box.width > 0 && y > 70 && y < innerHeight) add(box, { card })
    }
    return found
  }

  function nextWave() {
    wave++
    if (wave >= sections.length) return finish(true)
    let section = sections[wave]!
    let top = wave === 0 ? 0 : section.getBoundingClientRect().top + window.scrollY - 60
    window.scrollTo({ top, behavior: 'instant' })
    queue = Array.from({ length: 6 + wave * 3 }, (_, i) => (wave > 0 && i % 4 === 3 ? 'big' : 'small'))
    if (BOSS_WAVES.includes(wave)) queue.push('boss')
    targets = []
    // Time for the section's own entrance to finish before its letters are measured.
    settle = 1.6
    spawnIn = 0.2
    banner.textContent = BOSS_WAVES.includes(wave) ? `Wave ${wave + 1}. A boss is coming` : `Wave ${wave + 1}. Squash the bugs`
    banner.classList.add('is-on')
  }

  function spawn(kind: Kind) {
    let spec = KINDS[kind]
    let side = Math.floor(Math.random() * 4)
    let out = spec.size / 2
    let x = side === 1 ? innerWidth + out : side === 3 ? -out : Math.random() * innerWidth
    let y = side === 0 ? -out : side === 2 ? innerHeight + out : 70 + Math.random() * (innerHeight - 70)
    let el = document.createElement('button')
    el.type = 'button'
    el.className = `bug bug--${kind}`
    el.setAttribute('aria-label', `${spec.name}, ${spec.hits} hits to squash`)
    el.innerHTML = BUG + (spec.hits > 1 ? '<i class="bug__life"><i></i></i>' : '')
    el.style.width = el.style.height = `${spec.size}px`
    let bug: Bug = { el, kind, hits: spec.hits, x, y, target: null, chew: 0 }
    // pointerdown answers the instant a finger lands; a click with no pointer behind it is the keyboard.
    el.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      hit(bug)
    })
    el.addEventListener('click', (event) => {
      if (event.detail === 0) hit(bug)
    })
    layer.append(el)
    bugs.push(bug)
  }

  function hit(bug: Bug) {
    if (over || bug.hits <= 0) return
    bug.hits--
    let spec = KINDS[bug.kind]
    if (bug.hits > 0) {
      let life = bug.el.querySelector<HTMLElement>('.bug__life i')
      if (life) life.style.width = `${(bug.hits / spec.hits) * 100}%`
      bug.el.classList.remove('is-hurt')
      void bug.el.offsetWidth // restart the flinch
      bug.el.classList.add('is-hurt')
      return
    }
    score += spec.points
    show()
    bugs = bugs.filter((other) => other !== bug)
    let splat = document.createElement('span')
    splat.className = 'game__splat'
    splat.textContent = `+${spec.points}`
    splat.style.left = `${bug.x}px`
    splat.style.top = `${bug.y}px`
    layer.append(splat)
    splat.addEventListener('animationend', () => splat.remove())
    bug.el.remove()
  }

  function bite(target: Target) {
    if (target.range) {
      target.eaten = true
      gone?.add(target.range)
      health -= LETTER_DAMAGE
    } else {
      let card = target.card!
      marked.add(card)
      target.bites++
      card.classList.remove('game-bitten')
      void (card as HTMLElement).offsetWidth
      card.classList.add('game-bitten')
      if (target.bites >= CARD_BITES) {
        target.eaten = true
        card.classList.add('game-gone')
        health -= CARD_DAMAGE
      }
    }
    health = Math.max(0, health)
    show()
  }

  /** The next thing this bug goes for: the neighbouring letter, so words are eaten through, or any other. */
  function choose(previous: Target | null): Target | null {
    if (previous?.range) {
      let next = targets[targets.indexOf(previous) + 1]
      if (next && !next.eaten && next.range) return next
    }
    let left = targets.filter((target) => !target.eaten)
    return left[Math.floor(Math.random() * left.length)] ?? null
  }

  function move(bug: Bug, dt: number) {
    let spec = KINDS[bug.kind]
    if (!bug.target || bug.target.eaten) bug.target = choose(bug.target)
    let goalX = bug.target?.x ?? innerWidth / 2
    let goalY = bug.target?.y ?? innerHeight / 2
    let dx = goalX - bug.x
    let dy = goalY - bug.y
    let distance = Math.hypot(dx, dy)
    let eating = bug.target !== null && distance < spec.size * 0.2
    if (eating) {
      bug.chew += dt
      if (bug.chew >= spec.bite) {
        bug.chew = 0
        bite(bug.target!)
      }
    } else if (distance > 1) {
      // Small screens are crossed in fewer pixels, so bugs there walk a little slower.
      let step = Math.min(distance, spec.speed * Math.min(1, 0.55 + innerWidth / 1600) * (1 + wave * 0.08) * dt)
      bug.x += (dx / distance) * step
      bug.y += (dy / distance) * step
    }
    bug.el.classList.toggle('is-eating', eating)
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90
    bug.el.style.transform = `translate(${bug.x - spec.size / 2}px, ${bug.y - spec.size / 2}px)`
    bug.el.querySelector('svg')!.style.rotate = `${angle}deg`
  }

  function finish(won: boolean) {
    over = true
    cancelAnimationFrame(frame)
    let best = score
    try {
      best = Math.max(score, Number(localStorage.getItem('bugs-best')) || 0)
      localStorage.setItem('bugs-best', String(best))
    } catch {}
    let mail = document.querySelector('a[href^="mailto:"]')?.getAttribute('href')
    let card = document.createElement('div')
    card.className = 'panel game__end'
    card.innerHTML = `<h2>${won ? 'You saved the site' : 'The bugs ate the site'}</h2><p>Score <b>${score}</b>. Your best is <b>${best}</b>.</p><div class="btns">${
      mail ? '<a class="btn btn--primary" data-end="mail">Tell me what you\'re building</a>' : ''
    }<button type="button" class="btn btn--ghost" data-end="again">Play again</button><button type="button" class="btn btn--ghost" data-end="back">Back to the site</button></div>`
    if (mail) card.querySelector('a')!.setAttribute('href', mail)
    card.addEventListener('click', (event) => {
      let choice = (event.target as Element).closest<HTMLElement>('[data-end]')?.dataset.end
      if (!choice) return
      if (choice === 'back') return leave()
      // The mail link carries on to the page's own listener, which opens the message form.
      end()
      if (choice === 'again') startGame(opener)
    })
    for (let bug of bugs) bug.el.remove()
    layer.classList.add('is-over')
    layer.append(card)
    card.querySelector<HTMLElement>('[data-end]')!.focus()
  }

  function tick(now: number) {
    // Capped, so coming back to a hidden tab does not let the bugs leap ahead.
    let dt = Math.min(0.05, (now - last) / 1000)
    last = now

    if (settle > 0) {
      settle -= dt
      if (settle <= 0) {
        targets = collect(sections[wave]!)
        banner.classList.remove('is-on')
      }
    } else {
      spawnIn -= dt
      if (queue.length > 0 && spawnIn <= 0) {
        spawn(queue.shift()!)
        spawnIn = Math.max(0.45, 1.1 - wave * 0.15)
      }
      for (let bug of bugs) move(bug, dt)
      if (health <= 0) return finish(false)
      if (queue.length === 0 && bugs.length === 0) nextWave()
    }
    if (!over) frame = requestAnimationFrame(tick)
  }

  exit.addEventListener('click', leave)
  // The game decides where the page is: the wheel and a finger must not move it.
  let block = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  layer.addEventListener('wheel', block, { ...on, passive: false })
  layer.addEventListener('touchmove', block, { ...on, passive: false })
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') return leave()
      // Tab stays inside the game.
      if (event.key === 'Tab') {
        let stops = [...layer.querySelectorAll<HTMLElement>('button, a[href]')]
        let at = stops.indexOf(document.activeElement as HTMLElement)
        event.preventDefault()
        stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus()
      } else if (event.key.startsWith('Arrow') || event.key.startsWith('Page')) event.preventDefault()
    },
    on,
  )

  exit.focus({ preventScroll: true })
  nextWave()
  frame = requestAnimationFrame(tick)
}
