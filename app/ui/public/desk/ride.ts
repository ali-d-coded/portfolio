import { gsap } from 'gsap'

/**
 * The paper plane ride. The page scrolls itself from top to bottom under a plane the visitor steers, shooting
 * words and cards off it. Nothing in the page is rewritten: shot cards get a class, shot words are painted
 * transparent with a custom highlight, and the debris lives in the ride's own layer. Ending removes all three.
 */

const CARDS = '.panel, .shot, .photo, .live, .prow, .gets li, .btn, .tile, .toy, img'
const CARD_HITS = 3
const MAX_DEBRIS = 40
const PLANE = `<svg viewBox="0 0 52 52" aria-hidden="true"><path class="cp__flap" d="M27 27 L40 15 L37 33 Z"/><path class="cp__wing cp__wing--b" d="M3 3 Q6 23 15 40 L27 27 Z"/><path class="cp__wing cp__wing--a" d="M3 3 Q23 6 40 15 L27 27 Z"/><path class="cp__fold" d="M3 3 L27 27"/></svg>`

let riding = false

export function startRide(opener: HTMLElement): void {
  if (riding) return
  riding = true

  let root = document.documentElement
  let layer = document.createElement('div')
  layer.className = 'ride'
  layer.setAttribute('role', 'application')
  layer.setAttribute('aria-label', 'Paper plane ride. Press Escape to leave.')
  let coarse = matchMedia('(pointer: coarse)').matches
  layer.innerHTML = `<div class="ride__hud"><span class="ride__score">Score <b>0</b></span><span class="ride__hint">${
    coarse ? 'Drag to steer' : 'Move to steer. Hold click or Space to shoot'
  }</span><button type="button" class="btn btn--ghost ride__exit">Exit</button></div><div class="ride__plane">${PLANE}</div>`
  document.body.append(layer)
  root.classList.add('is-riding')

  let plane = layer.querySelector<HTMLElement>('.ride__plane')!
  let board = layer.querySelector<HTMLElement>('.ride__score b')!
  let exit = layer.querySelector<HTMLButtonElement>('.ride__exit')!

  let gone = 'highlights' in CSS ? new Highlight() : null
  if (gone) CSS.highlights.set('ride-gone', gone)
  let shotWords = new WeakMap<Node, Set<number>>()
  let damage = new Map<Element, number>()
  let shots: Array<{ el: HTMLElement; x: number; y: number }> = []

  let x = innerWidth / 2
  let y = innerHeight * 0.28
  let scroll = 0
  window.scrollTo({ top: 0, behavior: 'instant' })
  // About three quarters of a minute for the whole page, and never slower than a gentle glide.
  let speed = Math.max(180, (root.scrollHeight - innerHeight) / 45)
  let score = 0
  let auto = coarse
  let held = false
  let keys = new Set<string>()
  let drag: { x: number; y: number } | null = null
  let cooldown = 0
  let landing = 0
  let last = performance.now()
  let frame = 0
  let listeners = new AbortController()
  let on = { signal: listeners.signal }

  function end() {
    cancelAnimationFrame(frame)
    listeners.abort()
    gsap.killTweensOf(layer.querySelectorAll('*'))
    layer.remove()
    for (let card of damage.keys()) card.classList.remove('ride-gone', 'ride-hit')
    if (gone) CSS.highlights.delete('ride-gone')
    root.classList.remove('is-riding')
    riding = false
  }

  function leave() {
    end()
    opener.focus({ preventScroll: true })
  }

  function add(points: number) {
    score += points
    board.textContent = String(score)
  }

  function fling(piece: HTMLElement, spread: number) {
    layer.append(piece)
    gsap.to(piece, {
      x: gsap.utils.random(-spread, spread),
      y: gsap.utils.random(-spread * 0.4, spread),
      rotation: gsap.utils.random(-220, 220),
      opacity: 0,
      duration: gsap.utils.random(0.7, 1.3),
      ease: 'power2.out',
      onComplete: () => piece.remove(),
    })
  }

  function place(piece: HTMLElement, box: DOMRect) {
    piece.classList.add('ride__debris')
    piece.setAttribute('aria-hidden', 'true')
    Object.assign(piece.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
  }

  function hitCard(card: Element) {
    let hits = (damage.get(card) ?? 0) + 1
    damage.set(card, hits)
    if (hits < CARD_HITS) {
      card.classList.remove('ride-hit')
      void (card as HTMLElement).offsetWidth // restart the shake
      card.classList.add('ride-hit')
      return
    }
    let box = card.getBoundingClientRect()
    let piece = card.cloneNode(true) as HTMLElement
    piece.removeAttribute('id')
    for (let node of piece.querySelectorAll('[id]')) node.removeAttribute('id')
    place(piece, box)
    card.classList.add('ride-gone')
    fling(piece, 320)
    add(100)
  }

  function hitWord(element: Element, px: number, py: number): boolean {
    for (let node of element.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue
      for (let match of node.textContent!.matchAll(/\S+/g)) {
        if (shotWords.get(node)?.has(match.index)) continue
        let range = document.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        let box = range.getBoundingClientRect()
        if (px < box.left - 6 || px > box.right + 6 || py < box.top - 6 || py > box.bottom + 6) continue
        let set = shotWords.get(node) ?? new Set<number>()
        shotWords.set(node, set.add(match.index))
        gone?.add(range)
        let style = getComputedStyle(element)
        let step = box.width / match[0].length
        for (let [index, letter] of [...match[0]].entries()) {
          if (layer.childElementCount > MAX_DEBRIS) break
          let piece = document.createElement('span')
          piece.textContent = letter
          place(piece, new DOMRect(box.left + index * step, box.top, step, box.height))
          Object.assign(piece.style, { font: style.font, color: style.color })
          fling(piece, 140)
        }
        add(10)
        return true
      }
    }
    return false
  }

  /** Whether a shot at this point struck something; the ride's own layer is looked through. */
  function strike(px: number, py: number): boolean {
    let element = document.elementsFromPoint(px, py).find((item) => !layer.contains(item))
    if (!element?.closest('main, footer')) return false
    let card = element.closest(CARDS)
    if (card) {
      hitCard(card)
      return true
    }
    return hitWord(element, px, py)
  }

  function land() {
    cancelAnimationFrame(frame)
    let best = score
    try {
      best = Math.max(score, Number(localStorage.getItem('ride-best')) || 0)
      localStorage.setItem('ride-best', String(best))
    } catch {}
    let mail = document.querySelector<HTMLAnchorElement>('a[href^="mailto:"]')?.getAttribute('href')
    let card = document.createElement('div')
    card.className = 'panel ride__end'
    card.innerHTML = `<h2>Landed</h2><p>Score <b>${score}</b>. Your best is <b>${best}</b>.</p><div class="btns">${
      mail ? '<a class="btn btn--primary" data-end="mail">Tell me what you\'re building</a>' : ''
    }<button type="button" class="btn btn--ghost" data-end="again">Fly again</button><button type="button" class="btn btn--ghost" data-end="back">Back to the site</button></div>`
    if (mail) card.querySelector('a')!.setAttribute('href', mail)
    card.addEventListener('click', (event) => {
      let choice = (event.target as Element).closest<HTMLElement>('[data-end]')?.dataset.end
      if (!choice) return
      // The mail link carries on to the page's own listener, which opens the message form.
      if (choice === 'back') leave()
      else end()
      if (choice === 'again') startRide(opener)
    })
    layer.classList.add('is-landed')
    layer.append(card)
    card.querySelector<HTMLElement>('[data-end]')!.focus()
  }

  function tick(now: number) {
    let dt = Math.min(0.05, (now - last) / 1000)
    last = now

    let max = root.scrollHeight - innerHeight
    scroll = Math.min(max, scroll + speed * dt)
    window.scrollTo({ top: scroll, behavior: 'instant' })

    x += ((keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)) * 520 * dt
    y += ((keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0)) * 420 * dt
    x = gsap.utils.clamp(28, innerWidth - 28, x)
    // Near the end of the page the plane may go all the way down to reach what is left.
    y = gsap.utils.clamp(90, innerHeight * (scroll >= max ? 0.92 : 0.6), y)
    plane.style.transform = `translate(${x}px, ${y}px)`

    cooldown -= dt
    if (cooldown <= 0 && (auto || held || keys.has(' '))) {
      cooldown = 0.16
      let el = document.createElement('i')
      el.className = 'ride__shot'
      layer.append(el)
      shots.push({ el, x, y: y + 40 })
    }
    shots = shots.filter((shot) => {
      // Two steps a frame, so a fast shot does not skip over a line of text.
      for (let step = 0; step < 2; step++) {
        shot.y += 380 * dt
        if (strike(shot.x, shot.y) || shot.y > innerHeight) {
          shot.el.remove()
          return false
        }
      }
      shot.el.style.transform = `translate(${shot.x}px, ${shot.y}px)`
      return true
    })

    if (scroll >= max) landing += dt
    if (landing > 3) return land()
    frame = requestAnimationFrame(tick)
  }

  exit.addEventListener('click', leave)
  layer.addEventListener(
    'pointerdown',
    (event) => {
      if ((event.target as Element).closest('button, a')) return
      if (event.pointerType === 'mouse') held = true
      else {
        auto = true
        // A finger drags the plane by its movement, so it never has to cover the plane.
        drag = { x: event.clientX, y: event.clientY }
        layer.setPointerCapture(event.pointerId)
      }
    },
    on,
  )
  layer.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'mouse') {
        x = event.clientX
        y = event.clientY
      } else if (drag) {
        x += (event.clientX - drag.x) * 1.3
        y += (event.clientY - drag.y) * 1.3
        drag = { x: event.clientX, y: event.clientY }
      }
    },
    on,
  )
  let release = () => {
    held = false
    drag = null
  }
  window.addEventListener('pointerup', release, on)
  window.addEventListener('pointercancel', release, on)
  // The ride does the scrolling: the wheel and a finger must not.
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
      if (layer.classList.contains('is-landed')) return
      if (event.key === 'Tab') {
        event.preventDefault()
        exit.focus()
      } else if (event.key === ' ' || event.key.startsWith('Arrow')) {
        // Space on the focused Exit button still presses it.
        if (event.key === ' ' && event.target === exit) return
        event.preventDefault()
        keys.add(event.key)
      }
    },
    on,
  )
  window.addEventListener('keyup', (event) => keys.delete(event.key), on)
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) leave()
    },
    on,
  )

  exit.focus({ preventScroll: true })
  frame = requestAnimationFrame(tick)
}
