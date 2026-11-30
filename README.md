# DSH Open WebUI panel

A [DeepSeek Harness](https://github.com/deepseek-ai/dsh) bundle that adds an
**Open WebUI** entry to the left sidebar and embeds an Open WebUI deployment in
the main panel.

The iframe is kept mounted while you switch to other left-sidebar panels, so
coming back shows the same page instead of reloading it.

## Requirements

- DSH `0.2.3-alpha.2` or a compatible `0.2.x` release.
- An Open WebUI instance reachable from the DSH host (default:
  `https://chat.mac.zhaochunqi.com/`).

## Install

1. Open **Plugins** in DSH.
2. Choose **Add plugin** → **Install third-party plugin** → local directory.
3. Select this repository's directory, then enable the bundle.

The bundle is linked from its source directory, so keep the directory in place
after installation.

## Use

Select **Open WebUI** in the left sidebar. The site keeps its own sign-in state,
cookies and permissions; nothing is proxied through DSH.

A compact bar above the page shows a loading hint and an **Open in browser**
link. Use that link when the page cannot render inside the panel.

### Switching panels

The `main` pane only carries an invisible seat that reports where the panel
body is. The iframe itself lives in DSH's frame-wide overlay and is hidden, not
destroyed, when another panel owns the main column. Switching back therefore
keeps the current route, scroll position and unsent draft.

Sign-in state and conversation history still belong to Open WebUI's own origin.
Refreshing DSH, reloading the plugin, or restarting the app resets the embedded
page.

## Configuration

The deployment URL is the `WEBUI_URL` constant at the top of `client.js`.
Change it and re-enable the plugin row so the Client bundle reloads.

## Limitations

- The page runs in a cross-origin iframe. Browser third-party storage rules may
  require signing in once inside the panel even if the same site is already
  signed in in a normal tab.
- The header sits below the window controls on macOS, but the panel is not a
  full browser: downloads, popups and some permissions follow the embedded
  site's own behavior.
- The keep-alive surface follows the main column's rectangle. Very small
  windows or unusual host layouts can leave a few pixels of padding.

## Source layout

- `cordis.patch.yml` inserts one plugin row.
- `index.js` is the empty Host half.
- `client.js` registers the sidebar entry, the `main` seat and the keep-alive
  `shell.overlay` surface.
- `locale/` holds the Plugin Manager metadata in English and Chinese.
- `icon.svg` is the plugin icon.

## Development

No build step; the Client half is a plain lazy module.

```sh
node --check client.js
node --check index.js
```

## License

MIT. See [LICENSE](LICENSE).
