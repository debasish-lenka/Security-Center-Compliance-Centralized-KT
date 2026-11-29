// Reads the frames of the recorded tab. A picture is sent when the screen changed (2% of it, at least 5 s after the last one),
// and once every 10 minutes as a sign of life. The same rules as the web app's work log.
const LOOK_EVERY_MS = 3000;
const MIN_GAP_MS = 5000;
const SIGN_OF_LIFE_MS = 10 * 60_000;
const CHANGED_PIXELS = 0.02;

const video = document.getElementById('v');
let stream = null;
let timer = null;
let prev = null;
let lastShot = 0;

const small = document.createElement('canvas');
small.width = 64;
small.height = 36;
const smallCtx = small.getContext('2d', { willReadFrequently: true });

function frame(reason) {
  const w = Math.min(1280, video.videoWidth);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = Math.round((video.videoHeight / video.videoWidth) * w);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  const image = c.toDataURL('image/jpeg', 0.6).replace(/^data:image\/jpeg;base64,/, '');
  lastShot = Date.now();
  chrome.runtime.sendMessage({ type: 'shot', image, reason }).catch(() => undefined);
}

function look() {
  if (!video.videoWidth) return;
  smallCtx.drawImage(video, 0, 0, 64, 36);
  const px = smallCtx.getImageData(0, 0, 64, 36).data;
  const before = prev;
  prev = px;
  const sinceLast = Date.now() - lastShot;
  if (!before) { frame('CHANGE'); return; }
  let changed = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (Math.abs(px[i] - before[i]) + Math.abs(px[i + 1] - before[i + 1]) + Math.abs(px[i + 2] - before[i + 2]) > 60) changed++;
  }
  if (changed / (px.length / 4) > CHANGED_PIXELS && sinceLast >= MIN_GAP_MS) frame('CHANGE');
  else if (sinceLast >= SIGN_OF_LIFE_MS) frame('HEARTBEAT');
}

function stopCapture() {
  if (timer) clearInterval(timer);
  timer = null;
  if (stream) stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  stream = null;
  video.srcObject = null;
  prev = null;
}

async function startCapture(streamId) {
  stopCapture();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId, maxFrameRate: 2 } },
    });
  } catch (e) {
    chrome.runtime.sendMessage({ type: 'capture-ended', reason: String(e && e.name) }).catch(() => undefined);
    return;
  }
  stream.getVideoTracks()[0].onended = () => chrome.runtime.sendMessage({ type: 'capture-ended' }).catch(() => undefined);
  video.srcObject = stream;
  await video.play();
  lastShot = 0;
  timer = setInterval(look, LOOK_EVERY_MS);
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'offscreen-start') startCapture(msg.streamId);
  if (msg?.type === 'offscreen-stop') stopCapture();
});
