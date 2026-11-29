/**
 * An OK / cancel question in a native modal dialog, so focus is held inside it and Escape means cancel.
 * `onYes` runs inside the click itself, for things a browser only allows from one (such as starting sound).
 */
export function confirmDialog(options: { title: string; text: string; yes: string; no: string; onYes?: () => void }): Promise<boolean> {
  let dialog = document.createElement('dialog')
  dialog.className = 'panel confirm'
  dialog.setAttribute('data-lenis-prevent', '')
  dialog.setAttribute('aria-labelledby', 'confirm-title')
  dialog.innerHTML = `<h2 id="confirm-title"></h2><p></p><div class="btns"><button type="button" class="btn btn--primary" value="yes"></button><button type="button" class="btn btn--ghost" value="no"></button></div>`
  dialog.querySelector('h2')!.textContent = options.title
  dialog.querySelector('p')!.textContent = options.text
  let [yes, no] = dialog.querySelectorAll('button')
  yes!.textContent = options.yes
  no!.textContent = options.no
  document.body.append(dialog)

  return new Promise((resolve) => {
    yes!.addEventListener('click', () => {
      options.onYes?.()
      dialog.close('yes')
    })
    no!.addEventListener('click', () => dialog.close('no'))
    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(dialog.returnValue === 'yes')
    })
    dialog.showModal()
    yes!.focus()
  })
}
