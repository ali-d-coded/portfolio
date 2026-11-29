/** The bug drawings, shared by the one that wanders the site and the ones in the game. Heads point up. */

export const BUG = `<svg viewBox="0 0 64 64" aria-hidden="true"><g class="bug__legs bug__legs--a"><path d="M22 26 9 18M42 34 56 36M22 44 10 54"/></g><g class="bug__legs bug__legs--b"><path d="M42 26 55 18M22 34 8 36M42 44 54 54"/></g><path class="bug__feelers" d="M27 12 20 3M37 12 44 3"/><ellipse class="bug__body" cx="32" cy="37" rx="14" ry="18"/><circle class="bug__head" cx="32" cy="16" r="8"/><path class="bug__seam" d="M32 22V54"/><circle class="bug__eye" cx="28.5" cy="14" r="2"/><circle class="bug__eye" cx="35.5" cy="14" r="2"/></svg>`

/** The visitor's side: a developer in headphones and a hoodie, behind a laptop. */
export const DEV = `<svg class="gamedev__art" viewBox="0 0 64 64" aria-hidden="true">
<path class="dev__hoodie" d="M10 62c0-16 8-24 22-24s22 8 22 24Z"/>
<circle class="dev__face" cx="32" cy="24" r="14"/>
<path class="dev__hair" d="M18 23C16 6 40 3 46 15c2 3 1 6 0 8-6-1-10-4-12-8-3 5-9 8-16 8Z"/>
<path class="dev__band" d="M16 25C14 2 50 2 48 25"/>
<rect class="dev__cup" x="12" y="21" width="7" height="12" rx="3"/><rect class="dev__cup" x="45" y="21" width="7" height="12" rx="3"/>
<path class="dev__glasses" d="M22 25h8v5h-8zM34 25h8v5h-8zM30 26.5h4"/>
<path class="dev__smile" d="M28 33q4 3 8 0"/>
<rect class="dev__laptop" x="17" y="44" width="30" height="18" rx="2"/>
<path class="dev__code" d="m28 49-4 4 4 4M36 49l4 4-4 4"/>
</svg>`

/** The boss: jointed claw legs, a spiked shell, snapping mandibles, a skull on its back and burning eyes. */
export const BOSS = `<svg viewBox="0 0 100 100" aria-hidden="true">
<g class="bug__legs bug__legs--a"><path d="M32 40 14 34 6 16 2 20M68 56 88 58 96 74 99 69M32 68 16 76 14 96 9 93"/></g>
<g class="bug__legs bug__legs--b"><path d="M68 40 86 34 94 16 98 20M32 56 12 58 4 74 1 69M68 68 84 76 86 96 91 93"/></g>
<path class="boss__spikes" d="M30 42 14 44 28 52 12 62 29 64 18 80 34 76 33 94 44 84 50 99 56 84 67 94 66 76 82 80 71 64 88 62 72 52 86 44 70 42Z"/>
<ellipse class="boss__shell" cx="50" cy="60" rx="23" ry="28"/>
<path class="boss__crack" d="M50 34 46 46 53 52 47 62 52 70 50 88"/>
<path class="boss__skull" d="M38 57c0-9 24-9 24 0 0 4-2 6-5 7v5H43v-5c-3-1-5-3-5-7Z"/>
<circle class="boss__socket" cx="45" cy="57" r="3.2"/><circle class="boss__socket" cx="55" cy="57" r="3.2"/><path class="boss__socket" d="M47 69v-4M53 69v-4"/>
<path class="boss__head" d="M30 32C30 16 40 14 50 14s20 2 20 18c-6 8-34 8-40 0Z"/>
<path class="boss__horn" d="M34 22 18 2 41 15ZM66 22 82 2 59 15Z"/>
<g class="boss__jaw boss__jaw--l"><path d="M42 16C28 12 28 2 40 0c-5 5-1 8 7 10l-3 2 4 3Z"/></g>
<g class="boss__jaw boss__jaw--r"><path d="M58 16C72 12 72 2 60 0c5 5 1 8-7 10l3 2-4 3Z"/></g>
<path class="boss__eye" d="M35 23l12 4-3 6c-6 0-9-4-9-10ZM65 23l-12 4 3 6c6 0 9-4 9-10Z"/>
</svg>`
