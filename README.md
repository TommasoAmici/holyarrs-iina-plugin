# HolyArrs Library for IINA

An IINA global plugin that shows your HolyArrs Library as a Netflix-style
browser and opens any movie or episode directly in IINA.

![HolyArrs Library in IINA](screenshot.jpg)

## What it does

- `Plugin → HolyArrs Library → My library` opens a standalone window with a
  featured backdrop, horizontally scrolling poster rows, search and filters.
- Movies come from `GET /api/v1/library/copies` (all 568 files, paginated).
- Shows are grouped into series cards: `GET /api/v1/titles` plus a scan of the
  matching folders on the local mount. Clicking a series opens a detail view
  with all its episodes grouped together; filenames supply `SxxExx` labels.
- Posters come from HolyArrs' artwork route. Because that route needs the API
  key, the plugin downloads each poster once into `holyarrs-library.iinaplugin/art/`
  (about 18 MB for 617 titles) and the webview loads those files by relative
  path. The folder is a cache — delete it to force a fresh download.
- Clicking a movie, hero Play button, series or episode opens the file in a new
  IINA player window.
- Filters: All / Movies / TV Shows, plus text search over title, genre and file.

It does not manage, download, rename or subtitle anything in HolyArrs.

## Installed on this Mac

- Source: `holyarrs-library.iinaplugin/` in this folder.
- Linked for development at
  `~/Library/Application Support/com.colliderli.iina/plugins/com.tommasoamici.iina.holyarrs-library.iinaplugin-dev`.
- After editing `global.js`, `library.html` or `preferences.html`, choose
  `Plugin → Reload All Plugins` (or restart IINA).
- Auth: a dedicated read-only HolyArrs API key labelled `iina-library`, stored
  by IINA in `~/Library/Application Support/com.colliderli.iina/plugins/.preferences/com.tommasoamici.iina.holyarrs-library.plist`.
  Revoke it in HolyArrs → Settings → API if needed.

## Settings

`IINA → Settings → HolyArrs Library → Preferences`:

| Key | Default | Meaning |
|---|---|---|
| `host` | `http://10.0.0.24:6262` | HolyArrs API base URL |
| `apiKey` | — | Read-scope API key |
| `serverRoot` | `/data` | Server-side mount path used by HolyArrs |
| `localRoot` | `/Volumes/data` | Same mount on this Mac |
| `movieRoot` | `/data/media/movies` | Movie folder on the server |
| `tvRoot` | `/data/media/tv` | Show folders on the server |
| `pluginDir` | path to `holyarrs-library.iinaplugin` | Where the `art/` poster cache lives |

The Mac must have the Synology share mounted at `/Volumes/data` for playback.

## Notes

- A plugin's global entry key is `globalEntry` in `Info.json` (not `global`).
- `iina.file.list()` returns paths relative to the folder it was given; the
  plugin rebuilds absolute paths from the folder plus each filename.
- The standalone webview cannot call IINA APIs directly; it exchanges
  `library:titles`, `library:error`, `library:status`, `library:refresh` and
  `library:open` messages with `global.js`.
