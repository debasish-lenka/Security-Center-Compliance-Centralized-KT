// DBI Work Recorder, background service worker.
// - The web app hands over the running session (id + a token for that session only), stored in session storage.
// - Clicking the icon on a tab starts recording THAT tab only. Clicking again stops it.
// - The tab is recorded only while it stays on the same address (the tool). If it moves elsewhere, recording stops.
// - Pictures are sent to the DBI server with the token. The server keeps only pictures that show the tool.

const KEY = 'dbiSession';
let recording = null; // { tabId, origin, apiBase, sessionId, token }

const storeSession = (s) => chrome.storage.session.set({ [KEY]: s });
const currentSession = async () => (await chrome.storage.session.get(KEY))[KEY] ?? null;
const expired = (s) => !s || !s.expiresAt || new Date(s.expiresAt).getTime() <= Date.now();

async function postEvent(text) {
  if (!recording) return;
  try {
    await fetch(`${recording.apiBase}/api/v1/work-ext/${recording.sessionId}/event`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-work-token': recording.token },
      body: JSON.stringify({ text: text.slice(0, 200) }),
    });
  } catch { /* the server is unreachable: the event is lost, recording continues */ }
}

async function ensureOffscreen() {
  try {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA'],
      justification: 'Read the frames of the tool tab that the person chose to record',
    });
  } catch { /* already open */ }
}

async function stopRecording(reportEvent, text) {
  if (!recording) return;
  if (reportEvent) await postEvent(text ?? 'Stopped recording the tool tab'); // while the token is still known
  recording = null;
  chrome.runtime.sendMessage({ type: 'offscreen-stop' }).catch(() => undefined);
  await chrome.offscreen.closeDocument().catch(() => undefined);
}

async function startRecording(tab) {
  const s = await currentSession();
  if (!tab || !tab.url || !/^https?:/.test(tab.url)) return;
  if (expired(s)) {
    console.warn('DBI Work Recorder: no running work session with a valid token. Start work in the project first.');
    return;
  }
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
  await ensureOffscreen();
  recording = { tabId: tab.id, origin: new URL(tab.url).origin, apiBase: s.apiBase, sessionId: s.sessionId, token: s.token };
  chrome.runtime.sendMessage({ type: 'offscreen-start', streamId }).catch(() => undefined);
  await postEvent(`Started recording the tool tab (${recording.origin})`);
}

chrome.action.onClicked.addListener(async (tab) => {
  if (recording) {
    await stopRecording(true, 'Stopped recording the tool tab');
  } else {
    await startRecording(tab);
  }
});

// The tool tab moved to another address, or was closed: stop, and say so in the work log
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!recording || tabId !== recording.tabId || !info.url) return;
  if (new URL(info.url).origin !== recording.origin) await stopRecording(true, 'The tool tab moved to another address: recording stopped');
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  if (recording && tabId === recording.tabId) await stopRecording(true, 'The tool tab was closed: recording stopped');
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  switch (msg?.type) {
    case 'dbi-session':
      storeSession({ apiBase: msg.payload.apiBase, sessionId: msg.payload.sessionId, projectId: msg.payload.projectId, token: msg.payload.token, expiresAt: msg.payload.expiresAt });
      break;
    case 'dbi-session-stop':
      chrome.storage.session.remove(KEY);
      if (recording && recording.sessionId === msg.sessionId) void stopRecording(false);
      break;
    case 'shot': // from the offscreen page: a picture of the tool tab
      if (recording) {
        fetch(`${recording.apiBase}/api/v1/work-ext/${recording.sessionId}/shot`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-work-token': recording.token },
          body: JSON.stringify({ image: msg.image, reason: msg.reason }),
        }).then(async (r) => {
          if (r.status === 401 || r.status === 404 || r.status === 409) await stopRecording(true, 'The work session ended or its token expired: recording stopped');
        }).catch(() => undefined);
      }
      break;
    case 'capture-ended': // the browser stopped the capture (the tab was closed, or sharing was stopped)
      void stopRecording(true, 'The recording of the tool tab stopped');
      break;
    default:
      break;
  }
  reply?.({ ok: true });
  return false;
});
