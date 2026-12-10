# HolyArrs Library for IINA

An IINA global plugin that shows your HolyArrs Library as a Netflix-style
browser and opens any movie or episode directly in IINA.

![HolyArrs Library in IINA](screenshot.jpg)

## What it does

- `Plugin → HolyArrs Library → My library` opens a standalone window with a
  featured backdrop, horizontally scrolling poster rows, search and filters.
- Movies come from `GET /api/v1/library/copies` (paginated).
- Shows are grouped into series cards: `GET /api/v1/titles` plus a scan of the
  matching folders on the local mount. Clicking a series opens a detail view
  with episodes listed in numeric order under season headings; filenames
  supply `SxxExx` labels. If a season poster (`season01-poster.jpg`, etc.)
  sits beside the show folder, it is copied into the poster cache and shown
  next to that season's heading.
- Posters come from HolyArrs' artwork route. Because that route needs the API
  key, the plugin downloads each poster once into
  `holyarrs-library.iinaplugin/art/` and the webview loads those files by
  relative path. The folder is a cache — delete it to force a fresh download.
- Clicking a movie, hero Play button, series or episode opens the file in a new
  IINA player window.
- Filters: All / Movies / TV Shows, plus text search over title, genre and file.

It does not manage, download, rename or subtitle anything in HolyArrs.

## Install

Install this plugin in IINA from the repository, or link the plugin folder into
IINA's plugin directory with a `.iinaplugin-dev` suffix for development. After
editing `global.js`, `library.html` or `preferences.html`, choose
`Plugin → Reload All Plugins` (or restart IINA).

## Setup

Create a read-scope API key in HolyArrs under Settings → API and paste it into
the plugin's Preferences. IINA stores it in its own plugin preferences; revoke
the key in HolyArrs at any time.

The machine running IINA must have the media share mounted locally, with paths
that correspond to the server-side paths HolyArrs reports.

`IINA → Settings → HolyArrs Library → Preferences`:

| Key | Meaning |
|---|---|
| `host` | HolyArrs API base URL |
| `apiKey` | Read-scope API key |
| `serverRoot` | Server-side root used in HolyArrs file paths |
| `localRoot` | The same root mounted on the machine running IINA |
| `movieRoot` | Movie folder as HolyArrs sees it |
| `tvRoot` | Show folders as HolyArrs sees it |
| `pluginDir` | Folder that holds this plugin's `art/` poster cache |

The values shipped in `Info.json` are examples; replace them with your own in
Preferences.

## Watch history sync

`holyarrs-iina-watch/` is a companion HolyArrs plugin (Go) that serves the
official `watch_history` hook of a media server. The IINA plugin sends finished
plays (`progress >= 95%` of duration) to `<playsDir>/plays.json`, using the
IMDb/TMDB/TVDB ids from the library. The HolyArrs plugin reads that file from
the folder granted to it and reports the plays as account `iina`.

To use it: build the Go plugin for Linux (`GOOS=linux GOARCH=arm64
CGO_ENABLED=0 go build`), install it as a developer plugin, grant it the folder
that holds `plays.json`, add a media server of kind Plugin pointing at
`plugin://holyarrs-iina-watch`, and turn on **Read watch history** in HolyArrs.
Play counts appear in HolyArrs on its next 30-minute history read.

As of HolyArrs 1.3.32 this hook is in `main` but not in a released build, so
the companion plugin can only be used after upgrading to a build that supports
plugin media servers (`kind: plugin`).

## Notes

- A plugin's global entry key is `globalEntry` in `Info.json` (not `global`).
- `iina.file.list()` returns paths relative to the folder it was given; the
  plugin rebuilds absolute paths from the folder plus each filename.
- The standalone webview cannot call IINA APIs directly; it exchanges
  `library:titles`, `library:error`, `library:status`, `library:refresh` and
  `library:open` messages with `global.js`.
