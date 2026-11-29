import { BUG } from './bug-art.ts'

/**
 * One stray bug that creeps out from behind something on the page, wanders about and slips away again.
 * Squashing it starts the bug game, which is only downloaded then.
 */

const SIZE = 52
const HIDING_PLACES = 'main .btn, main .panel, main .tile, main img, main h1, main h2, main h3, main p, main li, footer a'

export function initLurker(): void {
  let timer = 0
  let schedule = (seconds: number) => {
    window.clearTimeout(timer)
    timer = window.setTimeout(appear, seconds * 1000)
  }

  function appear() {
    // Not over the message form, a hidden tab or a game already running.
    if (document.hidden || document.querySelector('dialog[open], .game')) return schedule(4)
    let places = [...document.querySelectorAll(HIDING_PLACES)]
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.top > 80 && box.bottom < innerHeight - 20)
    let from = places[Math.floor(Math.random() * places.length)]
    let x = from ? from.left + Math.random() * from.width : Math.random() * innerWidth
    let y = from ? from.top + Math.random() * from.height : innerHeight * 0.6

    let bug = document.createElement('button')
    bug.type = 'button'
    bug.className = 'bug bug--small bug--stray is-new'
    bug.setAttribute('aria-label', 'A bug is loose on the page. Squash it to start the bug game.')
    bug.innerHTML = BUG
    bug.style.width = bug.style.height = `${SIZE}px`
    document.body.append(bug)

    let heading = Math.random() * Math.PI * 2
    let life = 14
    let turn = 0
    let pause = 0.7
    let last = performance.now()
    let frame = 0

    function remove(next: number) {
      cancelAnimationFrame(frame)
      bug.remove()
      schedule(next)
    }

    function crawl(now: number) {
      let dt = Math.min(0.05, (now - last) / 1000)
      last = now
      life -= dt
      turn -= dt
      pause -= dt
      if (turn <= 0) {
        turn = 0.4 + Math.random() * 0.9
        heading += (Math.random() - 0.5) * 2.2
        if (Math.random() < 0.2) pause = 0.5
      }
      if (pause <= 0) {
        x += Math.cos(heading) * 80 * dt
        y += Math.sin(heading) * 80 * dt
      }
      // Turn back at the edges rather than leaving the screen.
      if (x < 30 || x > innerWidth - 30) heading = Math.PI - heading
      if (y < 90 || y > innerHeight - 30) heading = -heading
      x = Math.min(innerWidth - 30, Math.max(30, x))
      y = Math.min(innerHeight - 30, Math.max(90, y))
      bug.style.transform = `translate(${x - SIZE / 2}px, ${y - SIZE / 2}px)`
      bug.querySelector('svg')!.style.rotate = `${(heading * 180) / Math.PI + 90}deg`
      if (life < 0.5) bug.classList.add('is-leaving')
      if (life <= 0) return remove(5)
      frame = requestAnimationFrame(crawl)
    }

    bug.addEventListener('click', () => {
      remove(30)
      import('./bugs.ts').then(
        (game) => game.startGame(() => schedule(25)),
        (error) => console.error('The game could not load', error),
      )
    })
    crawl(last)
  }

  schedule(4)
}
