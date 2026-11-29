import { BOSS, BUG } from './bug-art.ts'
import { isMuted, music, setMuted, sfx } from './bug-sound.ts'
import { confirmDialog } from './confirm.ts'

/**
 * Bug attack. Bugs creep out from behind buttons, cards and letters, or in from the edges, and eat whatever is
 * on screen while the visitor squashes them. When a screenful is gone they move further down, and when a whole
 * page is gone they teleport to the next one. Killing all five waves wins; losing the last page loses. Nothing
 * in the page is rewritten: eaten things get a class, eaten letters are painted transparent with a custom
 * highlight, and another page's content only stands in for this one's, so ending the game puts it all back.
 */

type Kind = 'small' | 'big' | 'boss'

/** `bite` is the seconds between mouthfuls and `mouth` how many letters go in each. */
const KINDS: Record<Kind, { hits: number; size: number; speed: number; bite: number; mouth: number; points: number; name: string }> = {
  small: { hits: 2, size: 56, speed: 225, bite: 0.1, mouth: 1, points: 20, name: 'Bug' },
  big: { hits: 4, size: 84, speed: 165, bite: 0.09, mouth: 3, points: 50, name: 'Big bug' },
  boss: { hits: 20, size: 190, speed: 100, bite: 0.06, mouth: 6, points: 400, name: 'Boss bug' },
}

/**
 * Each wave: how many bugs, every how-manyth is a big blue one (0 for none), its bosses, and its rage, which
 * speeds up how fast they arrive, walk and bite.
 */
const WAVES = [
  { bugs: 14, bigEvery: 0, bosses: 0, rage: 1 },
  { bugs: 18, bigEvery: 4, bosses: 0, rage: 1.08 },
  { bugs: 22, bigEvery: 4, bosses: 1, rage: 1.16 },
  { bugs: 28, bigEvery: 2, bosses: 0, rage: 1.24 },
  { bugs: 30, bigEvery: 1, bosses: 2, rage: 1.32 },
  { bugs: 40, bigEvery: 1, bosses: 4, rage: 1.7 },
]
/** At most this share of the screen is bugs, so there is always room for them to stand apart. */
const CROWD = 0.35
/** Everything besides letters that can be eaten: cards, buttons, symbols, pictures and the floating controls. */
const THINGS =
  'svg, img, .btn, .tile, .panel, .toy, .photo, .live, .facts, .term, .chips li, .navlink, .brand__mark, .toggle, .desk__tools, .ruler, .fmenu__btn, .totop, .led, .washi, .route__node'
const THING_BITES = 3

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
  /** Between teleports: out of sight until the next screen is measured. */
  away?: boolean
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
  let eatenLetters = new WeakMap<Node, Set<number>>()
  let startedAt = window.scrollY
  // Tallied for the end screen.
  let eaten = 0
  let squashed = 0

  // The pages the bugs will work through: this one first, then the others the menu links to.
  let links = [...document.querySelectorAll<HTMLAnchorElement>('.bar__nav a')]
    .map((link) => ({ path: link.getAttribute('href') ?? '', name: link.textContent!.trim() }))
    .filter((link) => link.path.startsWith('/') && !link.path.includes('#'))
  let others = [{ path: '/', name: 'Home' }, ...links]
  let pages = [{ path: location.pathname, name: 'this page' }, ...others.filter((page) => page.path !== location.pathname)]
  let page = 0
  let view = 0
  let views = 1
  let travelling = false
  // Other pages are shown by standing their content in for this page's, which is kept to be put back.
  let original = document.querySelector('main')!
  let shown = original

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
    if (shown !== original) shown.replaceWith(original)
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

  /** The room above the score bar: what is under the bar is out of sight, so out of reach. */
  function floor(): number {
    return innerHeight - find('.game__hud').offsetHeight - 12
  }

  /** How much of the whole site is left, counting finished pages, finished screens and this screen's bites. */
  function remaining(): number {
    let here = targets.length > 0 ? targets.filter((target) => target.eaten).length / targets.length : 0
    let done = page >= pages.length ? 1 : (page + Math.min(1, (view + here) / views)) / pages.length
    return Math.max(0, 100 * (1 - done))
  }

  function show() {
    health = remaining()
    find('[data-score]').textContent = String(score)
    find('[data-percent]').textContent = `${Math.ceil(health)}%`
    find('[data-health]').style.width = `${health}%`
  }

  /** Everything on screen that a bug could eat: each visible letter and each thing. */
  function collect(): Target[] {
    let found: Target[] = []
    let low = floor()
    let visible = (box: DOMRect) =>
      box.width > 0 && box.height > 0 && box.top >= 0 && box.bottom < low && box.left >= 0 && box.right <= innerWidth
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
        if (eatenLetters.get(node)?.has(match.index)) continue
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
      if (box.width > 0 && box.height > 0 && y > 0 && y < low) add(box.left + box.width / 2, y, { thing })
    }
    return found
  }

  function announce(text: string) {
    banner.textContent = text
    banner.classList.add('is-on')
  }

  function nextWave() {
    wave++
    let plan = WAVES[wave]
    if (!plan) return finish(true)
    let final = wave === WAVES.length - 1
    queue = Array.from({ length: plan.bugs }, (_, i) => (plan.bigEvery > 0 && (i + 1) % plan.bigEvery === 0 ? 'big' : 'small'))
    // A lone boss brings up the rear. Several are spread through the wave, the first almost at once.
    for (let i = 0; i < plan.bosses; i++) {
      queue.splice(plan.bosses > 1 ? 2 + i * Math.floor(plan.bugs / plan.bosses) : queue.length, 0, 'boss')
    }
    spawnIn = 0.6
    announce(
      wave === 0
        ? 'You squashed one. Here come the rest!'
        : final
          ? 'Final wave. Four bosses, and they are furious!'
          : plan.bosses > 0
            ? `Wave ${wave + 1}. ${plan.bosses > 1 ? 'Bosses are' : 'A boss is'} coming`
            : `Wave ${wave + 1}`,
    )
    if (wave > 0) {
      sfx.wave()
      window.setTimeout(() => settle <= 0 && !travelling && banner.classList.remove('is-on'), 1600)
    }
  }

  /** Moves the camera to the current screenful and gives it a moment to settle before it is measured. */
  function showView() {
    let step = Math.max(200, floor() - 80)
    let most = Math.max(0, root.scrollHeight - innerHeight)
    views = 1 + Math.ceil(most / step)
    window.scrollTo({ top: Math.min(view * step, most), behavior: 'instant' })
    targets = []
    for (let bug of bugs) {
      bug.away = true
      bug.target = null
      bug.el.classList.add('is-away')
    }
    settle = 1.1
  }

  /** This screenful is gone: further down the page, or on to the next page. */
  function moveOn() {
    view++
    if (view < views) {
      targets = []
      announce('All eaten here. The bugs move on!')
      sfx.teleport()
      showView()
    } else void teleport()
  }

  async function teleport() {
    travelling = true
    targets = []
    page++
    view = 0
    views = 1
    show()
    let next = pages[page]
    if (!next) return finish(false)
    for (let bug of bugs) {
      bug.away = true
      bug.el.classList.add('is-away')
    }
    announce(`Nothing left! The bugs teleport to ${next.name}`)
    sfx.teleport()
    try {
      let response = await fetch(next.path, { signal: listeners.signal })
      if (!response.ok) throw new Error(`${next.path} answered ${response.status}`)
      let main = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('main')
      if (!main) throw new Error(`${next.path} has no main content`)
      if (!playing || over) return
      let arrived = document.importNode(main, true)
      shown.replaceWith(arrived)
      shown = arrived
    } catch (error) {
      if (!playing || over) return
      // A page that will not load is passed over.
      console.error('The bugs could not reach a page', error)
      return void teleport()
    }
    travelling = false
    showView()
  }

  function sizeOf(kind: Kind): number {
    return Math.round(KINDS[kind].size * (innerWidth < 520 ? 0.72 : 1))
  }

  /** Whether another bug fits without the screen getting too crowded for them to keep apart. */
  function hasRoom(kind: Kind): boolean {
    let taken = bugs.reduce((sum, bug) => sum + bug.size ** 2, 0)
    return bugs.length === 0 || taken + sizeOf(kind) ** 2 <= innerWidth * innerHeight * CROWD
  }

  /** Pushes overlapping bugs apart. The heavier one gives less ground, and one busy eating less still. */
  function separate() {
    let present = bugs.filter((bug) => !bug.away)
    let weight = (bug: Bug) => bug.size ** 2 * (bug.el.classList.contains('is-eating') ? 3 : 1)
    for (let pass = 0; pass < 4; pass++) {
      for (let [i, a] of present.entries()) {
        for (let b of present.slice(i + 1)) {
          // The drawings fill about four fifths of their boxes.
          let apart = (a.size + b.size) * 0.44
          let dx = b.x - a.x
          let dy = b.y - a.y
          let distance = Math.hypot(dx, dy)
          if (distance >= apart) continue
          if (distance < 0.01) [dx, dy, distance] = [Math.random() - 0.5, Math.random() - 0.5, 0.5]
          let push = (apart - distance) / distance
          let share = weight(b) / (weight(a) + weight(b))
          a.x -= dx * push * share
          a.y -= dy * push * share
          b.x += dx * push * (1 - share)
          b.y += dy * push * (1 - share)
        }
      }
    }
    for (let bug of present) bug.el.style.transform = `translate(${bug.x - bug.size / 2}px, ${bug.y - bug.size / 2}px)`
  }

  function spawn(kind: Kind) {
    let spec = KINDS[kind]
    let size = sizeOf(kind)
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
    show()
    bugs = bugs.filter((other) => other !== bug)
    // The red alarm stays while another boss is still about.
    if (bug.kind === 'boss' && !bugs.some((other) => other.kind === 'boss')) {
      layer.classList.remove('is-boss')
      music.boss(false)
    }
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
    eaten++
    if (target.range) {
      let node = target.range.startContainer
      let letters = eatenLetters.get(node) ?? new Set<number>()
      eatenLetters.set(node, letters.add(target.range.startOffset))
    }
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
    // Food another bug is already standing at is left to that bug.
    let free = (target: Target) =>
      bugs.every(
        (other) => other === bug || !other.target || Math.hypot(other.target.x - target.x, other.target.y - target.y) > (other.size + bug.size) * 0.44,
      )
    if (bug.target?.range) {
      let next = targets[targets.indexOf(bug.target) + 1]
      if (next && !next.eaten && next.range && free(next)) return next
    }
    let left = targets.filter((target) => !target.eaten)
    let open = left.filter(free)
    // With little left, they have to jostle for it.
    let near = (open.length > 0 ? open : left)
      .map((target) => ({ target, far: Math.hypot(target.x - bug.x, target.y - bug.y) * (0.5 + Math.random()) }))
      .sort((a, b) => a.far - b.far)
    return near[0]?.target ?? null
  }

  function move(bug: Bug, dt: number) {
    if (bug.away) return
    let spec = KINDS[bug.kind]
    if (!bug.target || bug.target.eaten) bug.target = choose(bug)
    let goalX = bug.target?.x ?? innerWidth / 2
    let goalY = bug.target?.y ?? innerHeight / 2
    let dx = goalX - bug.x
    let dy = goalY - bug.y
    let distance = Math.hypot(dx, dy)
    let eating = bug.target !== null && distance < bug.size * 0.4
    let rage = WAVES[wave]?.rage ?? 1
    if (bug.chew < 0) bug.chew = Math.min(0, bug.chew + dt)
    else if (eating) {
      bug.chew += dt
      if (bug.chew >= spec.bite / rage) {
        bug.chew = 0
        bite(bug.target!, spec.mouth)
        sfx.munch()
      }
    } else if (distance > 1) {
      // Small screens are crossed in fewer pixels, so bugs there walk a little slower.
      let step = Math.min(distance, spec.speed * Math.min(1, 0.55 + innerWidth / 1600) * rage * dt)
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
    let prevented = won ? Math.floor(remaining()) : 0
    let lost = Math.min(page, pages.length)
    card.innerHTML = `<h2>${won ? 'You saved the site' : 'The bugs ate the site'}</h2><dl class="game__stats"><div><dt>Total score</dt><dd>${score}</dd></div><div><dt>Damage prevented</dt><dd>${prevented}%</dd></div><div><dt>Bugs squashed</dt><dd>${squashed}</dd></div></dl><p>The bugs ate ${eaten} pieces and finished off ${lost} of ${pages.length} pages. Your best score is ${best}.</p><div class="btns">${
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

    if (travelling) {
      // Waiting for the next page.
    } else if (settle > 0) {
      settle -= dt
      if (settle <= 0) {
        targets = collect()
        banner.classList.remove('is-on')
        if (targets.length === 0) moveOn()
        else {
          // The bugs that came along burst out of the new screen.
          for (let bug of bugs.filter((item) => item.away)) {
            let spot = targets[Math.floor(Math.random() * targets.length)]!
            Object.assign(bug, { x: spot.x, y: spot.y, away: false, chew: -0.45 })
            bug.el.style.transform = `translate(${bug.x - bug.size / 2}px, ${bug.y - bug.size / 2}px)`
            bug.el.classList.remove('is-away')
            bug.el.classList.add('is-new')
          }
          show()
        }
      }
    } else {
      spawnIn -= dt
      if (queue.length > 0 && spawnIn <= 0 && hasRoom(queue[0]!)) {
        spawn(queue.shift()!)
        spawnIn = Math.max(0.22, 0.7 - wave * 0.1)
      }
      for (let bug of bugs) move(bug, dt)
      separate()
      if (queue.length === 0 && bugs.length === 0) nextWave()
      else if (targets.every((target) => target.eaten)) moveOn()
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
  showView()
  frame = requestAnimationFrame(tick)
}
