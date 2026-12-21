import { captureEvidence } from './capture.js'
import {
  describeClick, maxDescription, maxTitle, namespace, recovery,
  sessionLifetimeMs, type CaptureOptions, type Draft, type Evidence, type Pairing,
} from './protocol.js'

const styles = `
  :host { all: initial; color-scheme: light; font: 15px/1.45 system-ui, sans-serif; color: #172230; }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  .launcher { position: fixed; z-index: 2147483647; right: 1rem; bottom: max(1rem, env(safe-area-inset-bottom)); }
  button, input, textarea { font: inherit; }
  button { cursor: pointer; border: 1px solid #8b9aab; border-radius: .5rem; padding: .5rem .8rem; background: #fff; color: #172230; min-height: 42px; }
  button.primary { background: #143c71; border-color: #143c71; color: #fff; }
  button:disabled { opacity: .6; cursor: default; }
  :focus-visible { outline: 2px solid #2b73c6; outline-offset: 2px; }
  dialog { width: min(100% - 1.5rem, 34rem); max-height: 90dvh; border: 1px solid #abb9c7; border-radius: .75rem; padding: 1rem; color: #172230; background: #fff; }
  dialog::backdrop { background: rgb(23 34 48 / .55); }
  h2, h3, p { margin: 0; }
  h2 { font-size: 1.2rem; }
  h3 { font-size: 1rem; }
  form, fieldset { display: grid; gap: .75rem; }
  fieldset { border: 0; padding: 0; margin: 0; min-inline-size: 0; }
  header, footer { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
  header { justify-content: space-between; }
  label { display: grid; gap: .2rem; }
  input:not([type=checkbox]), textarea { padding: .45rem; width: 100%; border: 1px solid #8b9aab; border-radius: .35rem; }
  textarea { min-height: 3.5rem; resize: vertical; }
  ol { margin: .4rem 0 0; padding-inline-start: 1.4rem; }
  li { margin-bottom: .4rem; overflow-wrap: anywhere; }
  li button { margin-inline-start: .4rem; }
  .approve { display: flex; gap: .4rem; align-items: flex-start; }
  [role=status]:empty { display: none; }
  .message { position: fixed; z-index: 2147483647; bottom: 1rem; right: 1rem; max-width: min(25rem, 90vw); border-radius: .5rem; background: white; color: #172230; padding: .75rem; box-shadow: 0 2px 16px #0003; }
`

function mount() {
  const host = document.createElement('div')
  const shadow = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = styles
  shadow.append(style)
  document.body.append(host)
  return { host, shadow }
}

export function showSessionMessage(message: string) {
  const { shadow } = mount()
  const element = document.createElement('p')
  element.className = 'message'
  element.setAttribute('role', 'status')
  element.textContent = message
  shadow.append(element)
}

export function openReportPanel(options: CaptureOptions, pairing: Pairing) {
  const { host, shadow } = mount()
  const component = document.createElement('div')
  component.innerHTML = `
    <button type="button" class="launcher primary">Report</button>
    <dialog aria-labelledby="pocketrepro-title">
      <form>
        <header><h2 id="pocketrepro-title">Report an issue</h2><button type="button" class="close">Close</button></header>
        <fieldset>
          <p class="environment"></p>
          <label>Title <input name="title" maxlength="${maxTitle}" required></label>
          <label>What happened? <textarea name="observed" maxlength="${maxDescription}" required></textarea></label>
          <label>What did you expect? <textarea name="expected" maxlength="${maxDescription}" required></textarea></label>
          <section aria-label="Evidence review">
            <h3>Evidence</h3>
            <ol></ol>
            <p class="no-exception">The browser did not report an exception.</p>
          </section>
        </fieldset>
        <p role="status"></p>
        <footer>
          <button type="button" class="pause">Pause</button>
          <button type="button" class="discard">Discard</button>
          <button type="submit" class="primary send">Send to PC</button>
        </footer>
      </form>
    </dialog>
  `
  shadow.append(component)
  const find = <T extends Element>(selector: string) => component.querySelector<T>(selector)!
  const launcher = find<HTMLButtonElement>('.launcher')
  const dialog = find<HTMLDialogElement>('dialog')
  const form = find<HTMLFormElement>('form')
  const fields = find<HTMLFieldSetElement>('fieldset')
  const status = find<HTMLElement>('[role="status"]')
  const pause = find<HTMLButtonElement>('.pause')
  const discard = find<HTMLButtonElement>('.discard')
  const close = find<HTMLButtonElement>('.close')
  const send = find<HTMLButtonElement>('.send')
  const list = find<HTMLOListElement>('ol')
  const capture = captureEvidence(host, options)
  let snapshot: ReturnType<typeof capture.snapshot> | undefined
  let pending: Draft | undefined
  let sending = false
  let finished = false
  let expired = false
  const approvedMessages = new WeakSet<Evidence>()
  // Clock differences between the phone and PC cannot extend the server session.
  const expiration = window.setTimeout(expire, sessionLifetimeMs)

  function expire() {
    if (finished) return
    expired = true
    capture.stop()
    window.clearTimeout(expiration)
    status.textContent = 'Your pairing session has expired. ' + recovery
    send.disabled = true
    pause.hidden = true
  }

  function showEvidence() {
    if (!snapshot) return
    const { viewport, route, browser, events } = snapshot
    const family = browser.family + (browser.major ? ' ' + browser.major : '')
    find('.environment').textContent = [route ?? 'Unclassified route', family,
      `${viewport.width} × ${viewport.height} CSS px, DPR ${viewport.dpr}`].join(' · ')
    find<HTMLElement>('.no-exception').hidden = events.some(({ kind }) => kind === 'error')
    list.replaceChildren()
    events.forEach((event, index) => {
      const item = document.createElement('li')
      if (event.kind === 'click') {
        const description = describeClick(event)
        item.textContent = description
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.textContent = 'Remove'
        remove.setAttribute('aria-label', 'Remove step: ' + description)
        remove.addEventListener('click', () => {
          snapshot!.events.splice(index, 1)
          showEvidence()
          const next = list.querySelectorAll('button')[index] ??
            list.querySelector('button') ?? find<HTMLInputElement>('[name=title]')
          next.focus()
        })
        item.append(remove)
      } else {
        item.textContent = `+${event.tMs} ms · ${event.errorType}` +
          (event.location ? ` · ${event.location.file}:${event.location.line}` : '')
        if (event.message) {
          const label = document.createElement('label')
          label.className = 'approve'
          const input = document.createElement('input')
          input.type = 'checkbox'
          input.checked = approvedMessages.has(event)
          input.addEventListener('change', () => {
            if (input.checked) approvedMessages.add(event)
            else approvedMessages.delete(event)
          })
          label.append(input, 'Include error message: ' + event.message)
          item.append(label)
        }
      }
      list.append(item)
    })
  }

  function newDraft() {
    snapshot = capture.snapshot()
    showEvidence()
  }

  launcher.addEventListener('click', () => {
    if (!snapshot) newDraft()
    dialog.showModal()
  })
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('cancel', (event) => {
    if (sending) event.preventDefault()
  })
  pause.addEventListener('click', () => {
    pause.textContent = capture.togglePause() ? 'Resume' : 'Pause'
  })
  discard.addEventListener('click', () => {
    capture.reset()
    snapshot = undefined
    form.reset()
    pause.textContent = 'Pause'
    if (!expired) status.textContent = ''
    dialog.close()
  })

  function prepare(): Draft | undefined {
    if (!snapshot) return
    const data = new FormData(form)
    const title = String(data.get('title') ?? '').trim()
    const observed = String(data.get('observed') ?? '').trim()
    const expected = String(data.get('expected') ?? '').trim()
    if (!title || !observed || !expected) {
      status.textContent = 'Enter a title, what happened, and what you expected.'
      return
    }
    const events = snapshot.events.map((event): Evidence => {
      if (event.kind === 'click' || approvedMessages.has(event)) return event
      const { message: _message, ...exception } = event
      return exception
    })
    return { schemaVersion: 1, captureId: pairing.captureId, ...snapshot, title, observed, expected, events }
  }

  async function submit() {
    if (sending || finished || expired) return
    pending ??= prepare()
    if (!pending) return
    sending = true
    fields.disabled = true
    close.disabled = send.disabled = true
    pause.hidden = discard.hidden = true
    capture.stop()
    status.textContent = 'Sending to the PC…'
    try {
      const response = await fetch(namespace + '/report', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + pairing.token },
        body: JSON.stringify(pending),
      })
      if (response.status === 401) {
        expire()
        return
      }
      const result = await response.json()
      if (response.status === 409) {
        finished = true
        status.textContent = 'A different report already exists for this session. ' + recovery
        return
      }
      if (response.status === 429) {
        if (!expired) {
          status.textContent = typeof result?.message === 'string' && result.message
            ? result.message
            : 'Too many requests. Wait and try again.'
        }
        return
      }
      if (!response.ok) throw new Error('The PC could not save the report.')
      finished = true
      window.clearTimeout(expiration)
      status.textContent = 'Report saved. ID: ' + result.reportId
      launcher.textContent = 'Report saved'
      send.hidden = true
    } catch {
      if (!expired) status.textContent = 'The report could not be confirmed. Check the connection or the Vite terminal and retry.'
    } finally {
      sending = false
      close.disabled = false
      send.disabled = finished || expired
      send.textContent = 'Retry'
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void submit()
  })
}
