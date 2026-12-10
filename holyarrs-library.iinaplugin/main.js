// Per-player entry: pushes IINA playback history to the global entry so
// finished plays can be reported to HolyArrs.

const { console, core, event, global: globalAPI } = iina;

function sendHistory() {
  try {
    globalAPI.postMessage("holyarrs:history", core.getHistory());
  } catch (err) {
    console.log("Could not read IINA playback history: " + String(err));
  }
}

event.on("iina.file-loaded", sendHistory);
event.on("iina.window-will-close", sendHistory);
sendHistory();
