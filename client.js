window.__ModuleLoader__.load({
  id: '@local/open-webui-panel',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'open-webui'
    const SURFACE_ID = 'open-webui-surface'
    const NS = 'openWebUiPanel'
    const WEBUI_URL = 'https://chat.mac.zhaochunqi.com/'
    let tr = key => key

    /*
     * The `main` slot unmounts its occupant when another panel is selected, so
     * the iframe lives in `shell.overlay` instead and stays mounted for the
     * life of the page. The `main` occupant is only a seat: it reports where
     * the panel body is, and the overlay follows that rectangle, hiding (not
     * unmounting) while another panel owns the main column.
     */
    const surface = { active: false, rect: null, ready: false }
    const surfaceListeners = new Set()
    function notifySurface() {
      for (const listener of surfaceListeners) listener()
    }
    function useSurface() {
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        const listener = () => bump(count => count + 1)
        surfaceListeners.add(listener)
        listener()
        return () => { surfaceListeners.delete(listener) }
      }, [])
      return surface
    }

    function PanelIcon({ size }) {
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
        h('path', {
          d: 'M4 5.5h16A1.5 1.5 0 0 1 21.5 7v10a1.5 1.5 0 0 1-1.5 1.5h-9L6 21.5v-3H4A1.5 1.5 0 0 1 2.5 17V7A1.5 1.5 0 0 1 4 5.5Z',
        }),
        h('path', { d: 'M7 10h10M7 13h6' }),
      )
    }

    /** The `main` panel occupant: an invisible seat the overlay tracks. */
    function WebUISeat() {
      const ref = React.useRef(null)

      React.useLayoutEffect(() => {
        const element = ref.current
        if (element === null) return undefined
        let frame = 0

        const measure = () => {
          frame = 0
          const rect = element.getBoundingClientRect()
          // Leave the 4px half of each column drag handle (8px wide, centred on
          // the border) uncovered so the resize cursor still reaches the host.
          surface.rect = {
            left: rect.left + 4,
            top: rect.top,
            width: Math.max(0, rect.width - 8),
            height: rect.height,
          }
          surface.active = true
          notifySurface()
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

        return () => {
          if (frame !== 0) cancelAnimationFrame(frame)
          observer.disconnect()
          window.removeEventListener('resize', schedule)
          window.removeEventListener('scroll', schedule, true)
          surface.active = false
          notifySurface()
        }
      }, [])

      return h('div', {
        ref,
        'data-open-webui-seat': true,
        style: {
          flex: 1,
          minHeight: 0,
          width: '100%',
          background: 'var(--dsw-alias-bg-base)',
        },
      })
    }

    /** The always-mounted surface: header, fallback link and the live iframe. */
    function WebUISurface() {
      const state = useSurface()
      const [everMounted, setEverMounted] = React.useState(false)
      const rect = state.rect
      const visible = state.active && rect !== null
      const showFrame = everMounted || rect !== null
      const darwin = typeof document !== 'undefined'
        && document.documentElement.getAttribute('data-platform') === 'darwin'

      React.useEffect(() => {
        if (rect !== null && !everMounted) setEverMounted(true)
      }, [rect, everMounted])

      return h('div', {
        'data-open-webui-surface': true,
        'aria-hidden': visible ? undefined : true,
        inert: visible ? undefined : '',
        style: {
          position: 'fixed',
          left: rect === null ? 0 : rect.left,
          top: rect === null ? 0 : rect.top,
          width: rect === null ? 0 : rect.width,
          height: rect === null ? 0 : rect.height,
          boxSizing: 'border-box',
          paddingTop: darwin ? 'var(--dsh-frame-top-clearance, 48px)' : 0,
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
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flex: '0 0 auto',
            padding: '6px 10px',
            borderBottom: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
            color: 'var(--dsw-alias-label-secondary)',
            fontSize: 12,
            pointerEvents: visible ? 'auto' : 'none',
          },
        },
          h('span', null, tr('panel')),
          state.ready ? null : h('span', null, tr('loading')),
          h('a', {
            href: WEBUI_URL,
            target: '_blank',
            rel: 'noopener noreferrer',
            title: tr('hint'),
            style: {
              marginLeft: 'auto',
              color: 'var(--dsw-alias-brand-primary)',
              textDecoration: 'none',
            },
          }, tr('openBrowser')),
        ),
        showFrame ? h('iframe', {
          src: WEBUI_URL,
          title: 'Open WebUI',
          allow: 'clipboard-read; clipboard-write; fullscreen; microphone; camera',
          onLoad: () => {
            surface.ready = true
            notifySurface()
          },
          style: {
            display: 'block',
            flex: 1,
            minHeight: 0,
            width: '100%',
            border: 0,
            background: 'var(--dsw-alias-bg-base)',
            pointerEvents: visible ? 'auto' : 'none',
          },
        }) : null,
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const disposeLocale = []
        const dictionaries = [
          ['en', {
            panel: 'Open WebUI',
            loading: 'Loading…',
            openBrowser: 'Open in browser',
            hint: 'The site runs on a separate domain; you may need to sign in again here.',
          }],
          ['zh', {
            panel: 'Open WebUI',
            loading: '加载中…',
            openBrowser: '在浏览器中打开',
            hint: '站点位于独立域名，可能需要在此重新登录。',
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

        const disposeIcon = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 30,
          label: () => tr('panel'),
          locale: NS,
        }, PanelIcon))

        const disposeSeat = ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, WebUISeat))

        const disposeSurface = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: SURFACE_ID,
          order: -10,
          label: () => tr('panel'),
          locale: NS,
        }, WebUISurface))

        return () => {
          disposeIcon()
          disposeSeat()
          disposeSurface()
          for (const dispose of disposeLocale) dispose()
        }
      },
    }
  },
})
