import { BOSS, BUG } from './bug-art.ts'
import { isMuted, music, setMuted, sfx } from './bug-sound.ts'
import { confirmDialog } from './confirm.ts'

/**
 * Bug attack. Bugs creep out from behind buttons, cards and letters, or in from the edges, and eat whatever is
 * on screen while the visitor squashes them. Five waves, each further down the page, with two bosses. Nothing in
 * the page is rewritten: eaten things get a class and eaten letters are painted transparent with a custom
 * highlight, so ending the game puts everything back.
 */

type Kind = 'small' | 'big' | 'boss'

/** `bite` is the seconds between mouthfuls and `mouth` how many letters go in each. */
const KINDS: Record<Kind, { hits: number; size: number; speed: number; bite: number; mouth: number; points: number; name: string }> = {
  small: { hits: 1, size: 56, speed: 210, bite: 0.11, mouth: 1, points: 10, name: 'Bug' },
  big: { hits: 3, size: 84, speed: 150, bite: 0.1, mouth: 3, points: 30, name: 'Big bug' },
  boss: { hits: 14, size: 190, speed: 90, bite: 0.07, mouth: 6, points: 250, name: 'Boss bug' },
}

const WAVES = 5
const BOSS_WAVES = [2, 4]
/** Everything besides letters that can be eaten: cards, buttons, symbols, pictures and the floating controls. */
const THINGS =
  'svg, img, .btn, .tile, .panel, .toy, .photo, .live, .facts, .term, .chips li, .navlink, .brand__mark, .toggle, .desk__tools, .ruler, .fmenu__btn, .totop, .led, .washi, .route__node'
const THING_BITES = 3
const THING_WEIGHT = 3
/** How much of the site's health a wave is worth if every piece on screen is eaten. */
const WAVE_DAMAGE = 60

interface Target {
  x: number
  y: number
  range?: Range
  thing?: Element
  bites: number
  eaten: boolean
}

interface Bug {
  el: HTMLButtonElement
  kind: Kind
  size: number
  hits: number
  x: number
  y: number
  target: Target | null
  chew: number
}

let playing = false

/** `done` is called once the visitor has left the game. */
export function startGame(done: () => void): void {
  if (playing) return
  playing = true

  let root = document.documentElement
  let layer = document.createElement('div')
  layer.className = 'game'
  layer.setAttribute('role', 'application')
  layer.setAttribute('aria-label', 'Bug attack. Tap the bugs to squash them. Press Escape to leave.')
  layer.innerHTML = `<div class="game__flash"></div><div class="game__hud"><span>Score <b data-score>0</b></span><span class="game__health">Site <i><i data-health></i></i> <b data-percent>100%</b></span><button type="button" class="btn btn--ghost game__sound"></button><button type="button" class="btn btn--ghost game__exit">Exit</button></div><p class="game__banner" aria-live="polite"></p>`
  document.body.append(layer)
  root.classList.add('is-playing')

  let find = <T extends Element = HTMLElement>(selector: string) => layer.querySelector<T & HTMLElement>(selector)!
  let banner = find('.game__banner')
  let exit = find<HTMLButtonElement>('.game__exit')

  let gone = 'highlights' in CSS ? new Highlight() : null
  if (gone) CSS.highlights.set('game-gone', gone)
  let marked = new Set<Element>()
  let sections = [...document.querySelectorAll<HTMLElement>('main > section, footer.foot')]
  let startedAt = window.scrollY
  // Tallied for the end screen: pieces that were ever on screen, pieces eaten, and bugs squashed.
  let seen = 0
  let eaten = 0
  let squashed = 0
  let waveSize = 1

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
  let paused = false
  let listeners = new AbortController()
  let on = { signal: listeners.signal }

  function end() {
    music.stop()
    cancelAnimationFrame(frame)
    listeners.abort()
    layer.remove()
    for (let thing of marked) thing.classList.remove('game-gone', 'game-bitten')
    if (gone) CSS.highlights.delete('game-gone')
    root.classList.remove('is-playing')
    playing = false
  }

  function leave() {
    end()
    window.scrollTo({ top: startedAt, behavior: 'instant' })
    done()
  }

  /** Leaving mid-game is asked about first, with the game and its sound held still meanwhile. */
  async function askToLeave() {
    if (paused) return
    if (over) return leave()
    paused = true
    music.pause()
    let yes = await confirmDialog({
      title: 'Leave the game?',
      text: 'Your score will be lost, and the bugs will stop eating.',
      yes: 'OK, leave',
      no: 'Keep playing',
    })
    if (!playing) return
    if (yes) {
      music.resume()
      return leave()
    }
    paused = false
    music.resume()
  }

  function show() {
    find('[data-score]').textContent = String(score)
    find('[data-percent]').textContent = `${Math.ceil(health)}%`
    find('[data-health]').style.width = `${health}%`
  }

  /** Everything on screen that a bug could eat: each visible letter and each thing. */
  function collect(): Target[] {
    let found: Target[] = []
    // Whatever lies under the score bar is out of sight, so out of reach.
    let floor = innerHeight - find('.game__hud').offsetHeight - 12
    let visible = (box: DOMRect) =>
      box.width > 0 && box.height > 0 && box.top >= 0 && box.bottom < floor && box.left >= 0 && box.right <= innerWidth
    let edible = (element: Element) =>
      !element.closest('.game, .bug, dialog, .cursor, .curtain, .opening, .skip-link, .game-gone') &&
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    let add = (x: number, y: number, extra: Partial<Target>) => found.push({ x, y, bites: 0, eaten: false, ...extra })
    let walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node && found.length < 2000; node = walker.nextNode()) {
      let parent = node.parentElement
      if (!parent || !node.textContent!.trim() || !edible(parent)) continue
      let around = parent.getBoundingClientRect()
      if (around.bottom < 0 || around.top > innerHeight) continue
      for (let match of node.textContent!.matchAll(/\S/g)) {
        let range = document.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + 1)
        let box = range.getBoundingClientRect()
        if (visible(box)) add(box.left + box.width / 2, box.top + box.height / 2, { range })
      }
    }
    for (let thing of document.querySelectorAll(THINGS)) {
      if (!edible(thing)) continue
      let box = thing.getBoundingClientRect()
      // A big card only needs its middle on screen.
      let y = box.top + box.height / 2
      if (box.width > 0 && box.height > 0 && y > 0 && y < floor) add(box.left + box.width / 2, y, { thing })
    }
    return found
  }

  function nextWave() {
    wave++
    if (wave >= WAVES) return finish(true)
    // The waves walk down the page; the last one is always its end.
    let index = wave === WAVES - 1 ? sections.length - 1 : Math.round((wave / WAVES) * (sections.length - 1))
    let section = sections[index]
    let top = wave === 0 || !section ? window.scrollY : section.getBoundingClientRect().top + window.scrollY - 60
    // On a short page the same view can come round again, so what was eaten is put back for the new wave.
    for (let thing of marked) thing.classList.remove('game-gone', 'game-bitten')
    marked.clear()
    gone?.clear()
    window.scrollTo({ top, behavior: 'instant' })
    queue = Array.from({ length: 8 + wave * 3 }, (_, i) => (wave > 0 && i % 4 === 3 ? 'big' : 'small'))
    if (BOSS_WAVES.includes(wave)) queue.push('boss')
    targets = []
    // Time for the section's own entrance to finish before its letters are measured.
    settle = wave === 0 ? 0.9 : 1.4
    spawnIn = 0.1
    banner.textContent = wave === 0 ? 'You squashed one. Here come the rest!' : BOSS_WAVES.includes(wave) ? `Wave ${wave + 1}. A boss is coming` : `Wave ${wave + 1}`
    banner.classList.add('is-on')
    if (wave > 0) sfx.wave()
  }

  function spawn(kind: Kind) {
    let spec = KINDS[kind]
    let size = Math.round(spec.size * (innerWidth < 520 ? 0.82 : 1))
    // Most creep out from behind something on the page; the rest, and every boss, march in from an edge.
    let hiding = targets.filter((target) => !target.eaten)
    let from = kind !== 'boss' && Math.random() < 0.75 ? hiding[Math.floor(Math.random() * hiding.length)] : undefined
    let side = Math.floor(Math.random() * 4)
    let out = size / 2
    let x = from?.x ?? (side === 1 ? innerWidth + out : side === 3 ? -out : Math.random() * innerWidth)
    let y = from?.y ?? (side === 0 ? -out : side === 2 ? innerHeight + out : Math.random() * innerHeight)
    let el = document.createElement('button')
    el.type = 'button'
    el.className = `bug bug--${kind}${from ? ' is-new' : ''}`
    el.setAttribute('aria-label', `${spec.name}, ${spec.hits} hits to squash`)
    el.innerHTML = (kind === 'boss' ? BOSS : BUG) + (spec.hits > 1 ? '<i class="bug__life"><i></i></i>' : '')
    el.style.width = el.style.height = `${size}px`
    el.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px)`
    // Creeping out takes a moment, then the bug gets to work.
    let bug: Bug = { el, kind, size, hits: spec.hits, x, y, target: null, chew: from ? -0.45 : 0 }
    if (kind === 'boss') {
      banner.textContent = 'The boss is here!'
      banner.classList.add('is-on')
      window.setTimeout(() => banner.classList.remove('is-on'), 1600)
      layer.classList.add('is-boss')
      sfx.roar()
      music.boss(true)
    }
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
      sfx.hurt()
      let life = bug.el.querySelector<HTMLElement>('.bug__life i')
      if (life) life.style.width = `${(bug.hits / spec.hits) * 100}%`
      bug.el.classList.remove('is-new', 'is-hurt')
      void bug.el.offsetWidth // restart the flinch
      bug.el.classList.add('is-hurt')
      return
    }
    sfx.squish()
    score += spec.points
    squashed++
    if (bug.kind === 'boss') {
      layer.classList.remove('is-boss')
      music.boss(false)
    }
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

  function lose(target: Target) {
    if (target.eaten) return
    target.eaten = true
    let weight = target.thing ? THING_WEIGHT : 1
    eaten += weight
    health = Math.max(0, health - (weight / waveSize) * WAVE_DAMAGE)
  }

  function bite(target: Target, mouth: number) {
    if (target.range) {
      // A mouthful takes the letters that follow as well.
      let from = targets.indexOf(target)
      for (let next of targets.slice(from, from + mouth)) {
        if (!next.range || next.eaten) continue
        gone?.add(next.range)
        lose(next)
      }
    } else {
      let thing = target.thing!
      marked.add(thing)
      target.bites += Math.ceil(mouth / 2)
      thing.classList.remove('game-bitten')
      void thing.getBoundingClientRect()
      thing.classList.add('game-bitten')
      if (target.bites >= THING_BITES) {
        thing.classList.add('game-gone')
        lose(target)
        // Whatever sat on it has gone with it.
        for (let other of targets) {
          if (thing.contains(other.thing ?? other.range!.startContainer)) lose(other)
        }
      }
    }
    show()
  }

  /** The next thing this bug goes for: the neighbouring letter, so words are eaten through, or something near. */
  function choose(bug: Bug): Target | null {
    if (bug.target?.range) {
      let next = targets[targets.indexOf(bug.target) + 1]
      if (next && !next.eaten && next.range) return next
    }
    let near = targets
      .filter((target) => !target.eaten)
      .map((target) => ({ target, far: Math.hypot(target.x - bug.x, target.y - bug.y) * (0.5 + Math.random()) }))
      .sort((a, b) => a.far - b.far)
    return near[0]?.target ?? null
  }

  function move(bug: Bug, dt: number) {
    let spec = KINDS[bug.kind]
    if (!bug.target || bug.target.eaten) bug.target = choose(bug)
    let goalX = bug.target?.x ?? innerWidth / 2
    let goalY = bug.target?.y ?? innerHeight / 2
    let dx = goalX - bug.x
    let dy = goalY - bug.y
    let distance = Math.hypot(dx, dy)
    let eating = bug.target !== null && distance < bug.size * 0.25
    if (bug.chew < 0) bug.chew = Math.min(0, bug.chew + dt)
    else if (eating) {
      bug.chew += dt
      if (bug.chew >= spec.bite) {
        bug.chew = 0
        bite(bug.target!, spec.mouth)
        sfx.munch()
      }
    } else if (distance > 1) {
      // Small screens are crossed in fewer pixels, so bugs there walk a little slower.
      let step = Math.min(distance, spec.speed * Math.min(1, 0.55 + innerWidth / 1600) * (1 + wave * 0.08) * dt)
      bug.x += (dx / distance) * step
      bug.y += (dy / distance) * step
    }
    bug.el.classList.toggle('is-eating', eating && bug.chew >= 0)
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90
    bug.el.style.transform = `translate(${bug.x - bug.size / 2}px, ${bug.y - bug.size / 2}px)`
    bug.el.querySelector('svg')!.style.rotate = `${angle}deg`
  }

  function finish(won: boolean) {
    over = true
    cancelAnimationFrame(frame)
    music.stop()
    if (won) sfx.win()
    else sfx.lose()
    let best = score
    try {
      best = Math.max(score, Number(localStorage.getItem('bugs-best')) || 0)
      localStorage.setItem('bugs-best', String(best))
    } catch {}
    let mail = document.querySelector('a[href^="mailto:"]')?.getAttribute('href')
    let card = document.createElement('div')
    card.className = 'panel game__end'
    let saved = Math.max(0, seen - eaten)
    let prevented = seen > 0 ? Math.round((saved / seen) * 100) : 100
    card.innerHTML = `<h2>${won ? 'You saved the site' : 'The bugs ate the site'}</h2><dl class="game__stats"><div><dt>Total score</dt><dd>${score}</dd></div><div><dt>Damage prevented</dt><dd>${prevented}%</dd></div><div><dt>Bugs squashed</dt><dd>${squashed}</dd></div></dl><p>You protected ${saved} of ${seen} pieces of the page. Your best score is ${best}.</p><div class="btns">${
      mail ? '<a class="btn btn--primary" data-end="mail">Tell me what you\'re building</a>' : ''
    }<button type="button" class="btn btn--ghost" data-end="again">Play again</button><button type="button" class="btn btn--ghost" data-end="back">Back to the site</button></div>`
    if (mail) card.querySelector('a')!.setAttribute('href', mail)
    card.addEventListener('click', (event) => {
      let choice = (event.target as Element).closest<HTMLElement>('[data-end]')?.dataset.end
      if (!choice) return
      if (choice === 'back') return leave()
      // The mail link carries on to the page's own listener, which opens the message form.
      end()
      if (choice === 'again') startGame(done)
      else done()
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
    if (paused) {
      frame = requestAnimationFrame(tick)
      return
    }

    if (settle > 0) {
      settle -= dt
      if (settle <= 0) {
        targets = collect()
        let size = targets.reduce((sum, target) => sum + (target.thing ? THING_WEIGHT : 1), 0)
        seen += size
        waveSize = Math.max(60, size)
        banner.classList.remove('is-on')
      }
    } else {
      spawnIn -= dt
      if (queue.length > 0 && spawnIn <= 0) {
        spawn(queue.shift()!)
        spawnIn = Math.max(0.28, 0.7 - wave * 0.1)
      }
      for (let bug of bugs) move(bug, dt)
      if (health <= 0) return finish(false)
      if (queue.length === 0 && bugs.length === 0) nextWave()
    }
    if (!over) frame = requestAnimationFrame(tick)
  }

  exit.addEventListener('click', () => void askToLeave())
  let sound = find<HTMLButtonElement>('.game__sound')
  let label = () => {
    sound.textContent = isMuted() ? 'Sound off' : 'Sound on'
    sound.setAttribute('aria-pressed', String(!isMuted()))
  }
  sound.addEventListener('click', () => {
    setMuted(!isMuted())
    label()
  })
  label()
  // A hidden tab holds the music; the bugs already stand still there.
  document.addEventListener('visibilitychange', () => (document.hidden ? music.pause() : paused || music.resume()), on)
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
      // The question about leaving looks after its own keys.
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        return void askToLeave()
      }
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
  music.start()
  nextWave()
  frame = requestAnimationFrame(tick)
}
