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
  utils,
} = iina;

const VIDEO_EXT = /\.(mkv|mp4|m4v|avi|mov|ts|webm|wmv|flv|mpg|mpeg)$/i;
let refreshToken = 0;
let artDir = "";
let currentIndex = {};
let historyBuffer = {};
let historyTimer = null;
let latestHistory = [];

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
    playsDir: pref("playsDir", "/Volumes/data/.holyarrs-iina").replace(/\/+$/, ""),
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

function episodeParts(filename) {
  const match = filename.match(/(?:^|[\s._-])s(\d{1,2})[e.](\d{1,4})/i);
  if (!match) return { season: 0, episode: 0, label: "" };
  return {
    season: parseInt(match[1], 10),
    episode: parseInt(match[2], 10),
    label:
      "S" + ("0" + match[1]).slice(-2) + "E" + ("000" + match[2]).slice(-2),
  };
}

async function seasonPoster(folder, season, showId) {
  const entries = file.list(folder, { includeSubDir: false }) || [];
  const posters = entries.filter(function (entry) {
    return (
      !entry.isDir &&
      /^season.*poster\.(jpe?g|png|tbn)$/i.test(entry.filename)
    );
  });
  let source = null;
  if (season === 0) {
    source = posters.filter(function (entry) {
      return /^season[- _]?specials[- _]?poster\./i.test(entry.filename);
    })[0];
  } else {
    source = posters.filter(function (entry) {
      return new RegExp(
        "^season[- _]?0*" + season + "[- _]?poster\\.",
        "i"
      ).test(entry.filename);
    })[0];
  }
  if (!source) return "";
  const name = "season-" + showId + "-" + season + ".jpg";
  const dest = artDir + "/" + name;
  if (!file.exists(dest)) {
    const copied = await utils.exec("/bin/cp", [
      folder + "/" + source.filename,
      dest,
    ]);
    if (copied.status !== 0) return "";
  }
  return "art/" + name;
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

function normalizeUrl(url) {
  let path = String(url || "");
  if (path.indexOf("file://") === 0) path = path.slice(7);
  try {
    path = decodeURIComponent(path);
  } catch (e) {
    // leave an encoded path as it is
  }
  return path;
}

function isoDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return isNaN(date.getTime()) ? "" : date.toISOString();
}

async function writePlays(list, index) {
  const cfg = settings();
  if (!file.exists(cfg.playsDir)) {
    const made = await utils.exec("/bin/mkdir", ["-p", cfg.playsDir]);
    if (made.status !== 0) return;
  }

  const plays = {};
  (list || []).forEach(function (entry) {
    const path = normalizeUrl(entry && entry.url);
    const meta = index[path];
    const duration = entry && entry.duration;
    const position = entry && entry.progress;
    if (!meta || !duration || position === null || position === undefined) return;
    if (position < duration * 0.95) return;

    const ids = [];
    ["imdb", "tmdb", "tvdb"].forEach(function (kind) {
      const value = meta.ids && meta.ids[kind];
      if (value) ids.push(kind + ":" + value);
    });
    if (!ids.length) return;

    const key =
      meta.kind + "|" + ids.join(",") + "|" + (meta.season || 0) + "|" + (meta.episode || 0);
    const at = isoDate(entry.date);
    if (!plays[key]) {
      plays[key] = {
        account: "iina",
        account_name: "IINA",
        kind: meta.kind,
        ids: ids,
        season: meta.season || 0,
        episode: meta.episode || 0,
        plays: 0,
        last_played: at,
      };
    }
    plays[key].plays += 1;
    if (at && at > plays[key].last_played) plays[key].last_played = at;
  });

  file.write(
    cfg.playsDir + "/plays.json",
    JSON.stringify({ plays: Object.keys(plays).map(function (key) { return plays[key]; }) })
  );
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
        ids: title.ids || {},
        poster: artUrl(title.artwork && title.artwork[0]),
        backdrop: title.backdrop || "",
        year: copy.year || title.year || null,
        genres: title.genres || [],
      };
    });

    const shows = [];
    for (const title of titles.titles || []) {
      if (title.kind !== "show" || !(title.size_bytes || 0)) continue;
      const fallback =
        cfg.tvRoot +
        "/" +
        title.name +
        (title.year ? " (" + title.year + ")" : "");
      const folder = toLocal(title.folder_path || fallback, cfg);
      if (!file.exists(folder)) continue;
      const episodes = listVideos(folder).map(function (video) {
        const parts = episodeParts(video.filename);
        return {
          id: "episode-" + video.path,
          kind: "show",
          title: title.name,
          season: parts.season,
          episode: parts.episode,
          subtitle: parts.label,
          label: episodeTitle(video.filename),
          path: video.path,
        };
      });
      if (!episodes.length) continue;
      episodes.sort(function (a, b) {
        return (
          a.season - b.season ||
          a.episode - b.episode ||
          a.label.localeCompare(b.label)
        );
      });

      const bySeason = {};
      episodes.forEach(function (episode) {
        if (!bySeason[episode.season]) bySeason[episode.season] = [];
        bySeason[episode.season].push(episode);
      });
      const seasons = [];
      for (const key of Object.keys(bySeason)) {
        const number = parseInt(key, 10);
        seasons.push({
          number: number,
          label: number === 0 ? "Specials" : "Season " + number,
          poster: await seasonPoster(folder, number, title.id),
          episodes: bySeason[key],
        });
      }
      seasons.sort(function (a, b) {
        return a.number - b.number;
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
        ids: title.ids || {},
        poster: artUrl(title.artwork && title.artwork[0]),
        backdrop: title.backdrop || "",
        seasons: seasons,
        episodes: episodes,
      });
    }

    movies.sort(function (a, b) {
      return a.title.localeCompare(b.title);
    });
    shows.sort(function (a, b) {
      return a.title.localeCompare(b.title);
    });

    const index = {};
    movies.forEach(function (movie) {
      index[movie.path] = { kind: "movie", ids: movie.ids };
    });
    shows.forEach(function (show) {
      show.episodes.forEach(function (episode) {
        index[episode.path] = {
          kind: "episode",
          ids: show.ids,
          season: episode.season,
          episode: episode.episode,
        };
      });
    });
    currentIndex = index;
    if (latestHistory.length) writePlays(latestHistory, index);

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

  globalAPI.onMessage("holyarrs:history", function (list) {
    (list || []).forEach(function (entry) {
      if (entry && entry.url) historyBuffer[entry.url] = entry;
    });
    latestHistory = Object.keys(historyBuffer).map(function (key) {
      return historyBuffer[key];
    });
    if (historyTimer) clearTimeout(historyTimer);
    historyTimer = setTimeout(function () {
      if (Object.keys(currentIndex).length) writePlays(latestHistory, currentIndex);
    }, 800);
  });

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
