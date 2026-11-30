window.__ModuleLoader__.load({
  id: '@local/dsh-web-panel',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'dshWebPanel'
    const SIDEBAR_PREFIX = 'web-panel:'
    const SURFACE_PREFIX = 'web-panel-surface:'
    const STORAGE_KEY = 'dsh-web-panel:pages:v1'
    const MIGRATION_KEY = 'dsh-web-panel:migrated-google'
    const DEFAULT_PAGES = [
      {
        id: 'google',
        title: 'Google',
        url: 'https://www.google.com/search?igu=1',
        toolbar: false,
      },
    ]
    let tr = key => key

    function normalizeUrl(input) {
      const raw = String(input === undefined || input === null ? '' : input).trim()
      if (raw === '') return null
      const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(raw)
      if (scheme !== null && !/^https?$/i.test(scheme[1])) {
        // A bare host:port such as localhost:3000 is not a scheme.
        const rest = raw.slice(scheme[0].length)
        if (!/^\d+(?:[/?#]|$)/.test(rest)) return null
      }
      const value = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
      try {
        const parsed = new URL(value)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
        return parsed.href
      } catch {
        return null
      }
    }

    function slugify(text) {
      return String(text)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
    }

    function textOf(value) {
      return String(value === undefined || value === null ? '' : value).trim()
    }

    function uniqueId(base, taken) {
      if (!taken.includes(base)) return base
      let index = 2
      while (taken.includes(`${base}-${index}`)) index += 1
      return `${base}-${index}`
    }

    function normalizePages(input) {
      const seen = new Set()
      const result = []
      for (const item of Array.isArray(input) ? input : []) {
        if (item === null || typeof item !== 'object') continue
        const id = typeof item.id === 'string' ? item.id.trim() : ''
        if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || seen.has(id)) continue
        const url = normalizeUrl(item.url)
        if (url === null) continue
        const title = String(item.title === undefined || item.title === null ? '' : item.title).trim()
          || new URL(url).hostname
        seen.add(id)
        result.push({ id, title, url, toolbar: item.toolbar === true })
      }
      return result
    }

    function clonePages(pages) {
      return pages.map(page => ({ ...page }))
    }

    function loadPages() {
      try {
        const migrated = localStorage.getItem(MIGRATION_KEY) === '1'
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw === null) {
          if (!migrated) {
            try {
              localStorage.setItem(MIGRATION_KEY, '1')
            } catch {
              /* Storage can be unavailable. */
            }
          }
          return clonePages(DEFAULT_PAGES)
        }
        const pages = normalizePages(JSON.parse(raw))
        if (pages.length === 0) return clonePages(DEFAULT_PAGES)
        if (!migrated) {
          try {
            localStorage.setItem(MIGRATION_KEY, '1')
          } catch {
            /* Storage can be unavailable. */
          }
          if (pages.length === 1 && pages[0].id === 'open-webui') {
            const next = [...clonePages(DEFAULT_PAGES), ...pages]
            savePages(next)
            return next
          }
        }
        return pages
      } catch {
        return clonePages(DEFAULT_PAGES)
      }
    }

    function savePages(pages) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(pages))
        return true
      } catch {
        /* Storage can be unavailable; the session still works. */
        return false
      }
    }

    const surfaces = new Map()
    const surfaceListeners = new Map()

    function notifySurface(id) {
      const listeners = surfaceListeners.get(id)
      if (listeners !== undefined) for (const listener of listeners) listener()
    }

    function useSurface(id) {
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        let listeners = surfaceListeners.get(id)
        if (listeners === undefined) {
          listeners = new Set()
          surfaceListeners.set(id, listeners)
        }
        const listener = () => bump(count => count + 1)
        listeners.add(listener)
        listener()
        return () => {
          listeners.delete(listener)
          if (listeners.size === 0) surfaceListeners.delete(id)
        }
      }, [id])
      return surfaces.get(id)
    }

    const pageVersions = new Map()
    const pageVersionListeners = new Map()

    function notifyPage(id) {
      const listeners = pageVersionListeners.get(id)
      if (listeners !== undefined) for (const listener of listeners) listener()
    }

    function usePageVersion(id) {
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        let listeners = pageVersionListeners.get(id)
        if (listeners === undefined) {
          listeners = new Set()
          pageVersionListeners.set(id, listeners)
        }
        const listener = () => bump(count => count + 1)
        listeners.add(listener)
        listener()
        return () => {
          listeners.delete(listener)
          if (listeners.size === 0) pageVersionListeners.delete(id)
        }
      }, [id])
      return pageVersions.get(id) ?? { version: 0, urlVersion: 0 }
    }

    const controller = {
      ctx: null,
      pages: [],
      disposers: new Map(),
      listeners: new Set(),
      storageFailed: false,

      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      },

      notify() {
        for (const listener of this.listeners) listener()
      },

      disposeAll() {
        for (const entry of this.disposers.values()) {
          entry.sidebar()
          entry.seat()
          entry.surface()
        }
        this.disposers.clear()
        this.listeners.clear()
      },

      registerSidebar(page, index) {
        return this.ctx.slots.inject('sidebar.panellist', () => this.ctx.slots.register({
          name: 'sidebar.panellist',
          id: SIDEBAR_PREFIX + page.id,
          order: 30 + index * 10,
          label: () => page.title,
          locale: NS,
          inject: () => ({ page }),
        }, PageIcon))
      },

      register(page, index) {
        if (!surfaces.has(page.id)) surfaces.set(page.id, { active: false, rect: null })
        if (!pageVersions.has(page.id)) pageVersions.set(page.id, { version: 0, urlVersion: 0 })
        const key = SIDEBAR_PREFIX + page.id
        const sidebar = this.registerSidebar(page, index)
        const seat = this.ctx.slots.inject('main', () => this.ctx.slots.register({
          name: 'main',
          key,
          locale: NS,
          inject: () => ({ page }),
        }, PageSeat))
        const surface = this.ctx.slots.inject('shell.overlay', () => this.ctx.slots.register({
          name: 'shell.overlay',
          id: SURFACE_PREFIX + page.id,
          order: -10,
          label: () => page.title,
          locale: NS,
          inject: () => ({ page }),
        }, PageSurface))
        this.disposers.set(page.id, { sidebar, seat, surface })
      },

      unregister(id) {
        const entry = this.disposers.get(id)
        if (entry !== undefined) {
          entry.sidebar()
          entry.seat()
          entry.surface()
        }
        this.disposers.delete(id)
        surfaces.delete(id)
        pageVersions.delete(id)
      },

      refreshSidebar(page) {
        const entry = this.disposers.get(page.id)
        if (entry === undefined) return
        entry.sidebar()
        const index = this.pages.findIndex(item => item.id === page.id)
        entry.sidebar = this.registerSidebar(page, index === -1 ? 0 : index)
      },

      activeKey(id) {
        return SIDEBAR_PREFIX + id
      },

      wasActive(id) {
        try {
          return this.ctx.layout.panelInfo.getSnapshot().activePanelId === this.activeKey(id)
        } catch {
          return false
        }
      },

      bumpPage(id, urlChanged) {
        const version = pageVersions.get(id) ?? { version: 0, urlVersion: 0 }
        version.version += 1
        if (urlChanged) version.urlVersion += 1
        pageVersions.set(id, version)
        notifyPage(id)
      },

      add(input) {
        const url = normalizeUrl(input && input.url)
        if (url === null) return { ok: false, error: 'invalidUrl' }
        const title = textOf(input && input.title) || new URL(url).hostname
        const base = slugify(title) || slugify(new URL(url).hostname) || 'page'
        const id = uniqueId(base, this.pages.map(page => page.id))
        const page = { id, title, url, toolbar: input && input.toolbar === true }
        this.pages.push(page)
        this.storageFailed = !savePages(this.pages)
        this.register(page, this.pages.length - 1)
        this.notify()
        return { ok: true, page }
      },

      update(id, input) {
        const index = this.pages.findIndex(item => item.id === id)
        if (index === -1) return { ok: false, error: 'missing' }
        const url = normalizeUrl(input && input.url)
        if (url === null) return { ok: false, error: 'invalidUrl' }
        const title = textOf(input && input.title) || new URL(url).hostname
        const page = this.pages[index]
        const titleChanged = page.title !== title
        const urlChanged = page.url !== url
        page.title = title
        page.url = url
        page.toolbar = input && input.toolbar === true
        this.storageFailed = !savePages(this.pages)
        if (titleChanged) this.refreshSidebar(page)
        this.bumpPage(id, urlChanged)
        this.notify()
        return { ok: true, page }
      },

      remove(id) {
        const index = this.pages.findIndex(item => item.id === id)
        if (index === -1) return { ok: false, error: 'missing' }
        if (this.pages.length <= 1) return { ok: false, error: 'lastPage' }
        if (this.wasActive(id)) this.ctx.layout.selectPanel('conversation')
        this.unregister(id)
        this.pages.splice(index, 1)
        this.storageFailed = !savePages(this.pages)
        this.notify()
        return { ok: true }
      },
    }

    const buttonStyle = {
      padding: '0 8px',
    }

    const smallButtonStyle = {
      padding: '0 10px',
    }

    const inputStyle = {
      width: '100%',
      height: 26,
      padding: '0 8px',
      boxSizing: 'border-box',
      borderRadius: 6,
      color: 'var(--dsw-alias-label-primary)',
      fontSize: 12,
      fontFamily: 'inherit',
    }

    const noticeStyle = {
      flex: '0 0 auto',
      padding: '4px 8px',
      borderBottom: '1px solid var(--dsw-alias-border-l1)',
      background: 'var(--dsw-alias-bg-layer-1)',
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: 11,
      lineHeight: 1.4,
      pointerEvents: 'none',
    }

    const errorStyle = {
      color: 'var(--dsw-alias-state-error-primary)',
      fontSize: 11,
    }

    const checkStyle = {
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: 12,
    }

    const CSS = `
.dwp-icon-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
}
.dwp-icon-button:hover {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
}
.dwp-settings-fab {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
  cursor: pointer;
  pointer-events: auto;
}
.dwp-settings-fab:hover {
  background: var(--dsw-alias-bg-layer-2);
}
.dwp-button {
  height: 26px;
  padding: 0 8px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
}
.dwp-button:hover {
  background: var(--dsw-alias-bg-layer-2);
}
.dwp-input {
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
}
.dwp-input:focus {
  border-color: var(--dsw-alias-brand-primary);
}
.dwp-icon-link {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 26px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  text-decoration: none;
}
.dwp-icon-link:hover {
  background: var(--dsw-alias-bg-layer-2);
}
.dwp-button:focus-visible,
.dwp-icon-button:focus-visible,
.dwp-icon-link:focus-visible,
.dwp-settings-fab:focus-visible,
.dwp-input:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
}
.dwp-sheet-header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  padding: 14px 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dwp-sheet-header-inner {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  max-width: 760px;
  margin: 0 auto;
}
.dwp-sheet-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 16px 24px;
  display: flex;
  flex-direction: column;
  gap: 0;
}
.dwp-sheet-content {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  max-width: 760px;
  margin: 0 auto;
}
.dwp-section-label {
  margin-top: 2px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-weight: 600;
}
.dwp-title-input {
  border-color: transparent;
  background: transparent;
}
.dwp-title-input:hover {
  border-color: var(--dsw-alias-border-l1);
}
.dwp-title-input:focus {
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-layer-1);
}
.dwp-warning {
  padding: 6px 8px;
  border: 1px solid var(--dsw-alias-state-warn-primary);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-state-warn-primary);
  font-size: 11px;
  line-height: 1.4;
}
.dwp-page-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dwp-page-card,
.dwp-add-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
}
.dwp-add-card {
  border-style: dashed;
  background: transparent;
}
.dwp-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.dwp-card-head .dwp-page-name {
  flex: 1;
  min-width: 0;
  font-weight: 600;
}
.dwp-card-foot {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dwp-card-foot .dwp-check {
  flex: 1;
  min-width: 0;
}
.dwp-card-foot .dwp-button {
  margin-left: auto;
}
.dwp-page-error {
  margin: 0;
}
`

    function GearIcon({ size }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { display: 'block' },
      },
        h('circle', { cx: 12, cy: 12, r: 3 }),
        h('path', {
          d: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
        }),
      )
    }

    function PageIcon({ page, size, active }) {
      const letter = Array.from(page.title)[0]
      return h('div', {
        'aria-hidden': true,
        style: {
          width: size,
          height: size,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxSizing: 'border-box',
          border: `1px solid ${active ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)'}`,
          borderRadius: Math.max(4, Math.round(size * 0.24)),
          background: 'var(--dsw-alias-bg-layer-2)',
          color: active ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-label-secondary)',
          fontSize: Math.round(size * 0.44),
          fontWeight: 600,
          lineHeight: 1,
          fontFamily: 'inherit',
        },
      }, letter === undefined ? '?' : letter.toUpperCase())
    }

    /** Invisible seat in `main`; reports where this entry's surface belongs. */
    function PageSeat({ page }) {
      const ref = React.useRef(null)

      React.useLayoutEffect(() => {
        const element = ref.current
        const state = surfaces.get(page.id)
        if (element === null || state === undefined) return undefined
        let frame = 0

        const measure = () => {
          frame = 0
          const rect = element.getBoundingClientRect()
          // Leave the 4px half of each 8px column drag handle uncovered.
          state.rect = {
            left: rect.left + 4,
            top: rect.top,
            width: Math.max(0, rect.width - 8),
            height: rect.height,
          }
          state.active = true
          notifySurface(page.id)
        }
        const schedule = () => {
          if (frame !== 0) return
          frame = requestAnimationFrame(measure)
        }

        measure()
        const observer = new ResizeObserver(schedule)
        observer.observe(element)
        window.addEventListener('resize', schedule)
        window.addEventListener('scroll', schedule, true)
        document.addEventListener('visibilitychange', schedule)

        return () => {
          if (frame !== 0) cancelAnimationFrame(frame)
          observer.disconnect()
          window.removeEventListener('resize', schedule)
          window.removeEventListener('scroll', schedule, true)
          document.removeEventListener('visibilitychange', schedule)
          state.active = false
          notifySurface(page.id)
        }
      }, [page.id])

      return h('div', {
        ref,
        'data-web-panel-seat': page.id,
        style: {
          flex: 1,
          minHeight: 0,
          width: '100%',
          background: 'var(--dsw-alias-bg-base)',
        },
      })
    }

    /** Always-mounted surface for one page: optional toolbar, iframe, settings. */
    function PageSurface({ page }) {
      const state = useSurface(page.id)
      const version = usePageVersion(page.id)
      const [draft, setDraft] = React.useState(page.url)
      const [url, setUrl] = React.useState(page.url)
      const [ready, setReady] = React.useState(false)
      const [invalid, setInvalid] = React.useState(false)
      const [slow, setSlow] = React.useState(false)
      const [reloadNonce, setReloadNonce] = React.useState(0)
      const [everMounted, setEverMounted] = React.useState(false)
      const [settingsOpen, setSettingsOpen] = React.useState(false)
      const settingsButtonRef = React.useRef(null)
      const rect = state === undefined ? null : state.rect
      const visible = state !== undefined && state.active && rect !== null
      const showFrame = everMounted || rect !== null
      const showToolbar = page.toolbar === true

      React.useEffect(() => {
        setUrl(page.url)
        setDraft(page.url)
        setReady(false)
      }, [version.urlVersion])

      React.useEffect(() => {
        if (rect !== null && !everMounted) setEverMounted(true)
      }, [rect, everMounted])

      React.useEffect(() => {
        setReady(false)
        setSlow(false)
      }, [url, reloadNonce])

      React.useEffect(() => {
        setSlow(false)
        if (!visible) return undefined
        const timer = setTimeout(() => setSlow(true), 8000)
        return () => clearTimeout(timer)
      }, [visible, url, reloadNonce])

      React.useEffect(() => {
        if (!visible && settingsOpen) setSettingsOpen(false)
      }, [visible, settingsOpen])

      const submit = event => {
        event.preventDefault()
        const next = normalizeUrl(draft)
        if (next === null) {
          setInvalid(true)
          return
        }
        setInvalid(false)
        setDraft(next)
        if (next === url) {
          setReady(false)
          setReloadNonce(value => value + 1)
        } else {
          setUrl(next)
        }
      }

      const reload = () => {
        setReady(false)
        setReloadNonce(value => value + 1)
      }

      const closeSettings = () => {
        setSettingsOpen(false)
        requestAnimationFrame(() => {
          if (settingsButtonRef.current !== null) settingsButtonRef.current.focus()
        })
      }

      const draftUrl = normalizeUrl(draft)
      const externalUrl = draftUrl === null ? url : draftUrl

      const toolbar = showToolbar ? h('form', {
        onSubmit: submit,
        inert: settingsOpen ? '' : undefined,
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          flex: '0 0 auto',
          padding: '4px 8px',
          borderBottom: '1px solid var(--dsw-alias-border-l1)',
          background: 'var(--dsw-alias-bg-layer-1)',
          pointerEvents: visible ? 'auto' : 'none',
        },
      },
        h('input', {
          type: 'text',
          value: draft,
          onChange: event => {
            setDraft(event.target.value)
            if (invalid) setInvalid(false)
          },
          placeholder: tr('address'),
          'aria-label': tr('address'),
          spellCheck: false,
          autoCapitalize: 'off',
          autoCorrect: 'off',
          className: 'dwp-input',
          style: {
            ...inputStyle,
            flex: 1,
            minWidth: 0,
            borderColor: invalid ? 'var(--dsw-alias-state-error-primary)' : undefined,
          },
        }),
        h('button', {
          type: 'submit',
          title: tr('go'),
          className: 'dwp-button',
          style: buttonStyle,
        }, tr('go')),
        h('button', {
          type: 'button',
          onClick: reload,
          title: tr('reload'),
          'aria-label': tr('reload'),
          className: 'dwp-button',
          style: buttonStyle,
        }, '↻'),
        h('a', {
          href: externalUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: tr('openBrowser'),
          'aria-label': tr('openBrowser'),
          className: 'dwp-icon-link',
        }, '↗'),
      ) : null

      return h('div', {
        'data-web-panel-surface': page.id,
        'aria-hidden': visible ? undefined : true,
        inert: visible ? undefined : '',
        style: {
          position: 'fixed',
          left: rect === null ? 0 : rect.left,
          top: rect === null ? 0 : rect.top,
          width: rect === null ? 0 : rect.width,
          height: rect === null ? 0 : rect.height,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          visibility: visible ? 'visible' : 'hidden',
          pointerEvents: 'none',
          background: 'var(--dsw-alias-bg-base)',
        },
      },
        h('div', {
          style: {
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            minHeight: 0,
            overflow: 'hidden',
          },
        },
          toolbar,
          invalid
            ? h('div', { style: noticeStyle }, tr('invalidUrl'))
            : slow && !ready
              ? h('div', { style: noticeStyle }, tr('slowHint'))
              : null,
          showFrame ? h('iframe', {
            key: reloadNonce,
            src: url,
            title: page.title,
            allow: 'clipboard-read; clipboard-write; fullscreen; microphone; camera',
            inert: settingsOpen ? '' : undefined,
            onLoad: () => {
              setReady(true)
              setSlow(false)
            },
            style: {
              display: 'block',
              flex: 1,
              minHeight: 0,
              width: '100%',
              border: 0,
              background: 'var(--dsw-alias-bg-base)',
              pointerEvents: visible && !settingsOpen ? 'auto' : 'none',
            },
          }) : null,
          visible && !settingsOpen ? h('button', {
            ref: settingsButtonRef,
            type: 'button',
            className: 'dwp-settings-fab',
            title: tr('settings'),
            'aria-label': tr('settings'),
            onClick: () => setSettingsOpen(true),
          }, h(GearIcon, { size: 16 })) : null,
          settingsOpen ? h(PageSettings, { onClose: closeSettings }) : null,
        ),
      )
    }

    function PageSettings({ onClose }) {
      const [, bump] = React.useState(0)
      const closeRef = React.useRef(null)
      const sheetRef = React.useRef(null)
      React.useEffect(() => controller.subscribe(() => bump(count => count + 1)), [])
      React.useEffect(() => {
        if (closeRef.current !== null) closeRef.current.focus()
      }, [])
      const pages = controller.pages
      const pagesLabel = tr('settings') === '页面设置' ? '页面' : 'Pages'

      return h('div', {
        ref: sheetRef,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': tr('settings'),
        onKeyDown: event => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
            return
          }
          if (event.key !== 'Tab') return
          const root = sheetRef.current
          if (root === null) return
          const focusables = Array.from(root.querySelectorAll(
            'button, input, a[href], select, textarea, [tabindex]:not([tabindex="-1"])',
          )).filter(element => !element.disabled)
          if (focusables.length === 0) return
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        },
        style: {
          position: 'absolute',
          inset: 0,
          zIndex: 3,
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--dsw-alias-bg-base)',
          color: 'var(--dsw-alias-label-primary)',
          pointerEvents: 'auto',
        },
      },
        h('div', { className: 'dwp-sheet-header' },
          h('div', { className: 'dwp-sheet-header-inner' },
            h('div', {
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                minWidth: 0,
                flex: 1,
              },
            },
              h('strong', {
                style: {
                  fontSize: 15,
                  fontWeight: 600,
                  lineHeight: 1.2,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              }, tr('settings')),
              h('span', {
                style: {
                  color: 'var(--dsw-alias-label-secondary)',
                  fontSize: 11,
                  lineHeight: 1.3,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              }, tr('settingsHint')),
            ),
            h('button', {
              ref: closeRef,
              type: 'button',
              onClick: onClose,
              title: tr('close'),
              'aria-label': tr('close'),
              className: 'dwp-icon-button',
            }, '×'),
          ),
        ),
        h('div', {
          className: 'dwp-sheet-body',
          style: { flex: 1, minHeight: 0, overflowY: 'auto' },
        },
          h('div', { className: 'dwp-sheet-content' },
            controller.storageFailed ? h('div', { className: 'dwp-warning' }, tr('storageFailed')) : null,
            h('div', { className: 'dwp-section-label' }, pagesLabel),
            h('div', { className: 'dwp-page-list' },
              pages.map(page => h(PageRow, {
                key: page.id,
                page,
                canRemove: pages.length > 1,
              })),
              h(AddPage),
            ),
          ),
        ),
      )
    }

    function PageRow({ page, canRemove }) {
      const [title, setTitle] = React.useState(page.title)
      const [url, setUrl] = React.useState(page.url)
      const [toolbar, setToolbar] = React.useState(page.toolbar === true)
      const [error, setError] = React.useState(null)

      const save = () => {
        const result = controller.update(page.id, { title, url, toolbar })
        setError(result.ok ? null : result.error)
      }

      const remove = () => {
        const result = controller.remove(page.id)
        if (!result.ok) setError(result.error)
      }

      return h('div', { className: 'dwp-page-card' },
        h('div', { className: 'dwp-card-head' },
          h(PageIcon, { page, size: 24, active: false }),
          h('input', {
            value: title,
            onChange: event => setTitle(event.target.value),
            placeholder: tr('name'),
            'aria-label': tr('name'),
            className: 'dwp-input dwp-page-name dwp-title-input',
            style: { ...inputStyle, flex: 1, minWidth: 0, fontWeight: 600 },
          }),
          h('button', {
            type: 'button',
            onClick: remove,
            disabled: !canRemove,
            title: canRemove ? tr('remove') : tr('lastPage'),
            'aria-label': tr('remove'),
            className: 'dwp-icon-button',
            style: {
              flex: '0 0 auto',
              color: canRemove ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)',
              opacity: canRemove ? 1 : 0.45,
              cursor: canRemove ? 'pointer' : 'not-allowed',
            },
          }, '×'),
        ),
        h('input', {
          value: url,
          onChange: event => setUrl(event.target.value),
          placeholder: 'https://…',
          'aria-label': tr('url'),
          spellCheck: false,
          autoCapitalize: 'off',
          autoCorrect: 'off',
          className: 'dwp-input dwp-page-url',
          style: { ...inputStyle, width: '100%' },
        }),
        h('div', { className: 'dwp-card-foot' },
          h('label', { className: 'dwp-check', style: { ...checkStyle, flex: 1 } },
            h('input', {
              type: 'checkbox',
              checked: toolbar,
              onChange: event => setToolbar(event.target.checked),
              style: { accentColor: 'var(--dsw-alias-brand-primary)' },
            }),
            tr('toolbar'),
          ),
          h('button', {
            type: 'button',
            onClick: save,
            className: 'dwp-button',
            style: smallButtonStyle,
          }, tr('save')),
        ),
        error ? h('div', { className: 'dwp-page-error', style: errorStyle }, tr(error)) : null,
      )
    }

    function AddPage() {
      const [title, setTitle] = React.useState('')
      const [url, setUrl] = React.useState('')
      const [toolbar, setToolbar] = React.useState(false)
      const [error, setError] = React.useState(null)

      const submit = event => {
        event.preventDefault()
        const result = controller.add({ title, url, toolbar })
        if (!result.ok) {
          setError(result.error)
          return
        }
        setTitle('')
        setUrl('')
        setToolbar(false)
        setError(null)
      }

      return h('form', {
        onSubmit: submit,
        'aria-label': tr('newPage'),
        className: 'dwp-add-card',
      },
        h('div', { className: 'dwp-card-head' },
          h('div', {
            'aria-hidden': true,
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 24,
              height: 24,
              flex: '0 0 auto',
              boxSizing: 'border-box',
              border: '1px dashed var(--dsw-alias-border-l2)',
              borderRadius: 6,
              color: 'var(--dsw-alias-label-secondary)',
              fontSize: 14,
              lineHeight: 1,
            },
          }, '＋'),
          h('input', {
            value: title,
            onChange: event => setTitle(event.target.value),
            placeholder: tr('name'),
            'aria-label': tr('name'),
            className: 'dwp-input dwp-page-name dwp-title-input',
            style: { ...inputStyle, flex: 1, minWidth: 0 },
          }),
        ),
        h('input', {
          value: url,
          onChange: event => setUrl(event.target.value),
          placeholder: 'https://…',
          'aria-label': tr('url'),
          spellCheck: false,
          autoCapitalize: 'off',
          autoCorrect: 'off',
          className: 'dwp-input dwp-page-url',
          style: { ...inputStyle, width: '100%' },
        }),
        h('div', { className: 'dwp-card-foot' },
          h('label', { className: 'dwp-check', style: { ...checkStyle, flex: 1 } },
            h('input', {
              type: 'checkbox',
              checked: toolbar,
              onChange: event => setToolbar(event.target.checked),
              style: { accentColor: 'var(--dsw-alias-brand-primary)' },
            }),
            tr('toolbar'),
          ),
          h('button', {
            type: 'submit',
            className: 'dwp-button',
            style: smallButtonStyle,
          }, tr('add')),
        ),
        error ? h('div', { className: 'dwp-page-error', style: errorStyle }, tr(error)) : null,
      )
    }

    function StyleHost() {
      return h('style', null, CSS)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        controller.ctx = ctx
        const disposeStyleHost = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'web-panel-styles',
          order: -20,
        }, StyleHost))
        const disposeLocale = []
        const dictionaries = [
          ['en', {
            address: 'Address',
            go: 'Go',
            reload: 'Reload',
            openBrowser: 'Open in browser',
            invalidUrl: 'Enter an http(s) URL.',
            slowHint: 'If this stays blank, the site may refuse to be embedded; use the arrow to open it in your browser.',
            settings: 'Page settings',
            settingsHint: 'Stored on this machine',
            name: 'Name',
            url: 'URL',
            toolbar: 'Address bar',
            add: 'Add',
            save: 'Save',
            remove: 'Remove',
            newPage: 'New page',
            lastPage: 'Keep at least one page.',
            storageFailed: 'Changes apply for this session but could not be saved on this machine.',
            close: 'Close',
          }],
          ['zh', {
            address: '地址',
            go: '打开',
            reload: '刷新',
            openBrowser: '在浏览器中打开',
            invalidUrl: '请输入 http(s) 地址。',
            slowHint: '如果一直空白，该站点可能不允许被嵌入，请用箭头在浏览器中打开。',
            settings: '页面设置',
            settingsHint: '保存在本机',
            name: '名称',
            url: 'URL',
            toolbar: '地址栏',
            add: '添加',
            save: '保存',
            remove: '删除',
            newPage: '新增页面',
            lastPage: '至少保留一个页面。',
            storageFailed: '更改在当前会话有效，但无法保存到本机。',
            close: '关闭',
          }],
        ]
        for (const [locale, dict] of dictionaries) {
          try {
            disposeLocale.push(ctx.locale.register(NS, locale, dict))
          } catch {
            /* A previous Client run may already own this namespace. */
          }
        }
        tr = ctx.locale.bind(NS)

        controller.disposeAll()
        surfaces.clear()
        surfaceListeners.clear()
        pageVersions.clear()
        pageVersionListeners.clear()
        controller.storageFailed = false
        controller.pages = loadPages()
        controller.pages.forEach((page, index) => controller.register(page, index))

        return () => {
          controller.disposeAll()
          surfaces.clear()
          surfaceListeners.clear()
          pageVersions.clear()
          pageVersionListeners.clear()
          for (const dispose of disposeLocale) dispose()
          disposeStyleHost()
        }
      },
    }
  },
})
