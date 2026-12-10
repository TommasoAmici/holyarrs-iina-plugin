// HolyArrs Library — global entry point.
// Reads the Library from HolyArrs, caches its posters locally, and shows a
// Netflix-style browser in a standalone window. Selecting a title opens it in
// a new IINA player.

const {
  console,
  global: globalAPI,
  http,
  file,
  menu,
  preferences,
  standaloneWindow,
} = iina;

const VIDEO_EXT = /\.(mkv|mp4|m4v|avi|mov|ts|webm|wmv|flv|mpg|mpeg)$/i;
let refreshToken = 0;
let artDir = "";

function pref(key, fallback) {
  const value = preferences.get(key);
  if (value === undefined || value === null || value === "") return fallback;
  return String(value).trim();
}

function settings() {
  return {
    host: pref("host", "http://10.0.0.24:6262").replace(/\/+$/, ""),
    apiKey: pref("apiKey", ""),
    serverRoot: pref("serverRoot", "/data").replace(/\/+$/, ""),
    localRoot: pref("localRoot", "/Volumes/data").replace(/\/+$/, ""),
    movieRoot: pref("movieRoot", "/data/media/movies").replace(/\/+$/, ""),
    tvRoot: pref("tvRoot", "/data/media/tv").replace(/\/+$/, ""),
    pluginDir: pref(
      "pluginDir",
      "/Users/tommi/Documents/holyarrs/iina-plugin/holyarrs-library.iinaplugin"
    ).replace(/\/+$/, ""),
  };
}

function toLocal(serverPath, cfg) {
  if (serverPath.indexOf(cfg.serverRoot) === 0) {
    return cfg.localRoot + serverPath.slice(cfg.serverRoot.length);
  }
  return serverPath;
}

async function getJson(path, cfg) {
  const res = await http.get(cfg.host + path, {
    headers: { "X-Api-Key": cfg.apiKey },
  });
  if (res.statusCode !== 200) {
    let detail = "";
    try {
      detail = JSON.parse(res.text).error || "";
    } catch (e) {
      detail = String(res.text || "").slice(0, 200);
    }
    throw new Error(
      "HolyArrs HTTP " + res.statusCode + (detail ? ": " + detail : "")
    );
  }
  return JSON.parse(res.text);
}

async function allCopies(cfg) {
  const rows = [];
  let offset = 0;
  while (true) {
    const page = await getJson(
      "/api/v1/library/copies?limit=100&offset=" + offset,
      cfg
    );
    const batch = page.copies || [];
    rows.push.apply(rows, batch);
    offset += batch.length;
    if (batch.length < 100 || offset >= (page.total || offset)) break;
  }
  return rows;
}

function listVideos(folder) {
  const found = [];
  const seen = {};
  function add(entries, base) {
    (entries || []).forEach(function (entry) {
      if (entry.isDir || !VIDEO_EXT.test(entry.filename)) return;
      const path = base + "/" + entry.filename;
      if (seen[path]) return;
      seen[path] = true;
      found.push({ filename: entry.filename, path: path });
    });
  }
  const top = file.list(folder, { includeSubDir: true }) || [];
  add(top, folder);
  top.forEach(function (entry) {
    if (!entry.isDir) return;
    // file.list() returns paths relative to the folder it was given.
    const child = folder + (entry.path || "/" + entry.filename);
    add(file.list(child, { includeSubDir: true }) || [], child);
  });
  return found;
}

function episodeLabel(filename) {
  const match = filename.match(/(?:^|[\s._-])s(\d{1,2})[e.](\d{1,4})/i);
  if (match) {
    return (
      "S" + ("0" + match[1]).slice(-2) + "E" + ("000" + match[2]).slice(-2)
    );
  }
  return "";
}

function episodeTitle(filename) {
  return filename.replace(VIDEO_EXT, "").replace(/^.*?\s-\s/, "");
}

async function prepareArtDir() {
  artDir = settings().pluginDir + "/art";
  if (!file.exists(artDir)) {
    const made = await utils.exec("/bin/mkdir", ["-p", artDir]);
    if (made.status !== 0) {
      throw new Error("Could not create the poster folder: " + made.stderr);
    }
  }
}

function artUrl(artPath) {
  if (!artPath) return "";
  return "art/" + String(artPath).split("/").pop();
}

async function downloadArtwork(hashes, cfg) {
  const queue = Object.keys(hashes).filter(function (hash) {
    return hash && !file.exists(artDir + "/" + hash);
  });
  const total = queue.length;
  let done = 0;

  async function worker() {
    while (queue.length) {
      const hash = queue.shift();
      try {
        await http.download(
          cfg.host + "/api/v1/artwork/" + hash,
          artDir + "/" + hash,
          { headers: { "X-Api-Key": cfg.apiKey } }
        );
      } catch (err) {
        console.log("Artwork download failed for " + hash + ": " + err);
      }
      done += 1;
      if (done % 25 === 0 || done === total) {
        standaloneWindow.postMessage(
          "library:status",
          "Loading posters " + done + " / " + total
        );
      }
    }
  }

  if (total) await Promise.all([worker(), worker(), worker(), worker()]);
}

async function loadLibrary() {
  const token = ++refreshToken;
  const cfg = settings();

  if (!cfg.apiKey) {
    standaloneWindow.postMessage(
      "library:error",
      "No API key set. Open IINA → Settings → HolyArrs Library → Preferences, paste a HolyArrs API key, then press Refresh."
    );
    return;
  }

  standaloneWindow.postMessage("library:status", "Loading your library…");
  try {
    await prepareArtDir();
    const copies = await allCopies(cfg);
    const titles = await getJson("/api/v1/titles", cfg);
    const byId = {};
    (titles.titles || []).forEach(function (title) {
      byId[title.id] = title;
    });

    const hashes = {};
    function remember(title) {
      if (title && title.artwork && title.artwork.length) {
        hashes[String(title.artwork[0]).split("/").pop()] = true;
      }
    }

    const movies = copies.map(function (copy) {
      const title = byId[copy.title_id] || {};
      remember(title);
      const details = [];
      if (copy.year) details.push(String(copy.year));
      if (copy.codec) details.push(String(copy.codec).toUpperCase());
      if (copy.container) details.push(String(copy.container).toUpperCase());
      return {
        id: "movie-" + copy.file_id,
        kind: "movie",
        title: copy.title || title.name || "Untitled",
        subtitle: details.join(" · "),
        path: toLocal(cfg.movieRoot + "/" + copy.relative_path, cfg),
        poster: artUrl(title.artwork && title.artwork[0]),
        backdrop: title.backdrop || "",
        year: copy.year || title.year || null,
        genres: title.genres || [],
      };
    });

    const shows = [];
    (titles.titles || []).forEach(function (title) {
      if (title.kind !== "show" || !(title.size_bytes || 0)) return;
      const fallback =
        cfg.tvRoot +
        "/" +
        title.name +
        (title.year ? " (" + title.year + ")" : "");
      const folder = toLocal(title.folder_path || fallback, cfg);
      if (!file.exists(folder)) return;
      const episodes = listVideos(folder).map(function (video) {
        return {
          id: "episode-" + video.path,
          kind: "show",
          title: title.name,
          subtitle: episodeLabel(video.filename),
          label: episodeTitle(video.filename),
          path: video.path,
        };
      });
      if (!episodes.length) return;
      episodes.sort(function (a, b) {
        return a.subtitle.localeCompare(b.subtitle);
      });
      remember(title);
      shows.push({
        id: "show-" + title.id,
        kind: "show",
        title: title.name,
        subtitle: episodes.length + " episodes",
        count: episodes.length,
        year: title.year || null,
        genres: title.genres || [],
        poster: artUrl(title.artwork && title.artwork[0]),
        backdrop: title.backdrop || "",
        episodes: episodes,
      });
    });

    movies.sort(function (a, b) {
      return a.title.localeCompare(b.title);
    });
    shows.sort(function (a, b) {
      return a.title.localeCompare(b.title);
    });

    await downloadArtwork(hashes, cfg);
    if (token !== refreshToken) return;

    const featured = movies.filter(function (movie) {
      return movie.backdrop;
    })[0] || movies[0] || shows[0];

    standaloneWindow.postMessage("library:titles", {
      movies: movies,
      shows: shows,
      featured: featured || null,
    });
  } catch (err) {
    const message =
      err && err.message ? err.message : JSON.stringify(err || String(err));
    console.log("HolyArrs library load failed: " + message);
    standaloneWindow.postMessage("library:error", message);
  }
}

try {
  standaloneWindow.setProperty({ title: "HolyArrs Library", resizable: true });
  standaloneWindow.setFrame(1100, 720);
  standaloneWindow.loadFile("library.html");

  standaloneWindow.onMessage("library:refresh", function () {
    loadLibrary();
  });

  standaloneWindow.onMessage("library:open", function (data) {
    const path = data && data.path;
    if (!path) return;
    if (!file.exists(path)) {
      standaloneWindow.postMessage("library:error", "File not found: " + path);
      return;
    }
    globalAPI.createPlayerInstance({ url: path, label: "HolyArrs Library" });
  });

  menu.addItem(
    menu.item("My library", function () {
      standaloneWindow.open();
      loadLibrary();
    })
  );

  console.log("HolyArrs Library plugin loaded");
} catch (err) {
  console.log("HolyArrs Library plugin failed to load: " + String(err));
}
