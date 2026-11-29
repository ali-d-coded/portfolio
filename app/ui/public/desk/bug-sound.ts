/**
 * The game's sound effects and background music, synthesised with Web Audio so there is nothing to download.
 * `unlockSound` must run inside a click or tap, or phones keep the page silent.
 */

const MUTE_KEY = 'bugs-muted'

let context: AudioContext | null = null
let master: GainNode
let loop = 0
let beat = 0
let nextAt = 0
let boss = false
let lastMunch = 0
let lastZap = 0
let lastOuch = 0
let muted = false
try {
  muted = localStorage.getItem(MUTE_KEY) === '1'
} catch {}

export function unlockSound(): void {
  if (!context) {
    if (!('AudioContext' in window)) return
    context = new AudioContext()
    master = context.createGain()
    master.gain.value = muted ? 0 : 1
    master.connect(context.destination)
  }
  void context.resume()
}

export function isMuted(): boolean {
  return muted
}

export function setMuted(next: boolean): void {
  muted = next
  if (context) master.gain.value = muted ? 0 : 1
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
  } catch {}
}

function envelope(at: number, length: number, volume: number): GainNode {
  let gain = context!.createGain()
  gain.gain.setValueAtTime(volume, at)
  gain.gain.exponentialRampToValueAtTime(0.001, at + length)
  gain.connect(master)
  return gain
}

function tone(from: number, to: number, length: number, volume: number, type: OscillatorType = 'square', delay = 0, at?: number) {
  if (!context) return
  let start = (at ?? context.currentTime) + delay
  let wave = context.createOscillator()
  wave.type = type
  wave.frequency.setValueAtTime(from, start)
  wave.frequency.exponentialRampToValueAtTime(to, start + length)
  wave.connect(envelope(start, length, volume))
  wave.start(start)
  wave.stop(start + length)
}

function noise(length: number, volume: number, cutoff: number, at?: number) {
  if (!context) return
  let start = at ?? context.currentTime
  let buffer = context.createBuffer(1, Math.ceil(context.sampleRate * length), context.sampleRate)
  let samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  let source = context.createBufferSource()
  source.buffer = buffer
  let filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = cutoff
  source.connect(filter).connect(envelope(start, length, volume))
  source.start(start)
}

export const sfx = {
  squish() {
    noise(0.16, 0.5, 1800)
    tone(420, 70, 0.14, 0.2, 'sawtooth')
  },
  /** The developer attacking. It fires many times a second, so it is kept short and sparse. */
  zap() {
    let now = performance.now()
    if (now - lastZap < 140) return
    lastZap = now
    tone(1500, 380, 0.07, 0.08)
  },
  /** The developer being bitten. */
  ouch() {
    let now = performance.now()
    if (now - lastOuch < 350) return
    lastOuch = now
    tone(190, 90, 0.12, 0.24)
    noise(0.07, 0.25, 900)
  },
  pickup() {
    for (let [i, note] of [660, 990, 1320].entries()) tone(note, note, 0.09, 0.18, 'triangle', i * 0.06)
  },
  /** Many bugs chew at once, so the munching is kept sparse. */
  munch() {
    let now = performance.now()
    if (now - lastMunch < 120) return
    lastMunch = now
    noise(0.035, 0.12, 3200)
  },
  roar() {
    tone(110, 38, 1.1, 0.45, 'sawtooth')
    tone(117, 41, 1.1, 0.35, 'sawtooth')
    noise(0.9, 0.3, 500)
  },
  teleport() {
    tone(120, 1400, 0.45, 0.2, 'sawtooth')
    tone(180, 1900, 0.45, 0.12, 'square', 0.06)
  },
  wave() {
    for (let [i, note] of [330, 440, 660].entries()) tone(note, note, 0.12, 0.16, 'square', i * 0.09)
  },
  win() {
    for (let [i, note] of [523, 659, 784, 1047].entries()) tone(note, note, 0.28, 0.2, 'triangle', i * 0.14)
  },
  lose() {
    for (let [i, note] of [392, 330, 262, 175].entries()) tone(note, note * 0.94, 0.35, 0.2, 'sawtooth', i * 0.18)
  },
}

// A bar of bass and a bar of melody in A minor, one entry per eighth note; 0 is a rest.
const BASS = [110, 110, 0, 110, 131, 0, 98, 0, 87, 87, 0, 87, 98, 0, 104, 0]
const LEAD = [440, 0, 523, 659, 0, 523, 0, 494, 349, 0, 440, 523, 0, 494, 440, 415]

/** Books the notes due in the next fifth of a second, so a busy frame never makes the beat stumble. */
function schedule() {
  if (!context) return
  // After a pause the old timetable is in the past.
  if (nextAt < context.currentTime) nextAt = context.currentTime + 0.05
  while (nextAt < context.currentTime + 0.2) {
    let step = beat % BASS.length
    let pitch = boss ? 0.75 : 1
    if (BASS[step]) tone(BASS[step]! * pitch, BASS[step]! * pitch, 0.16, 0.14, 'triangle', 0, nextAt)
    if (LEAD[step]) tone(LEAD[step]! * pitch, LEAD[step]! * pitch, 0.1, boss ? 0.07 : 0.045, boss ? 'sawtooth' : 'square', 0, nextAt)
    if (step % 4 === 0) tone(150, 45, 0.12, 0.25, 'sine', 0, nextAt)
    if (step % 2 === 1) noise(0.03, boss ? 0.14 : 0.07, 7000, nextAt)
    beat++
    nextAt += boss ? 0.15 : 0.2
  }
}

export const music = {
  start() {
    music.stop()
    beat = 0
    boss = false
    nextAt = 0
    loop = window.setInterval(schedule, 60)
  },
  stop() {
    window.clearInterval(loop)
  },
  /** Faster, lower and harsher while a boss is alive. */
  boss(on: boolean) {
    boss = on
  },
  pause() {
    void context?.suspend()
  },
  resume() {
    void context?.resume()
  },
}
