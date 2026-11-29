function mount() {
  const host = document.createElement('div')
  const shadow = host.attachShadow({ mode: 'open' })
  const styles = document.createElement('style')
  styles.textContent = `
    :host { all: initial; font: 15px/1.45 system-ui, sans-serif; }
    .launcher, .message {
      position: fixed;
      z-index: 2147483647;
      right: 1rem;
      bottom: max(1rem, env(safe-area-inset-bottom));
      padding: .5rem .8rem;
      border-radius: .5rem;
    }
    .launcher {
      min-height: 42px;
      background: #143c71;
      border: 1px solid #143c71;
      color: #fff;
      font: inherit;
    }
    .message {
      max-width: min(25rem, 90vw);
      background: white;
      color: #172230;
      box-shadow: 0 2px 16px #0003;
      margin: 0;
    }
  `
  shadow.append(styles)
  document.body.append(host)
  return { host, shadow }
}

export function showPairingIndicator() {
  const { host, shadow } = mount()
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'launcher'
  button.textContent = 'Report'
  button.disabled = true
  button.title = 'PocketRepro session active'
  shadow.append(button)
  return () => host.remove()
}

export function showSessionMessage(message: string) {
  const { shadow } = mount()
  const element = document.createElement('p')
  element.className = 'message'
  element.setAttribute('role', 'status')
  element.textContent = message
  shadow.append(element)
}
