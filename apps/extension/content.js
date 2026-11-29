// Runs on the DBI web app only. The page tells us which work session is running (with that session's token);
// we pass it on to the background service worker. Nothing else from the page is read.
window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const d = event.data;
  if (!d || d.source !== 'dbi-work') return;
  if (d.type === 'session' && typeof d.token === 'string' && typeof d.sessionId === 'string') {
    chrome.runtime.sendMessage({ type: 'dbi-session', payload: { apiBase: d.apiBase, sessionId: d.sessionId, projectId: d.projectId, token: d.token, expiresAt: d.expiresAt } });
  } else if (d.type === 'stop' && typeof d.sessionId === 'string') {
    chrome.runtime.sendMessage({ type: 'dbi-session-stop', sessionId: d.sessionId });
  }
});
