# DBI Work Recorder (Chrome and Brave)

Records the screen of **one browser tab**, the tool tab of a running work session. Other tabs and windows are never captured.

## How it works
1. In a project, press **Start work** (the tool opens in its own small window). The web app tells the extension which session is running, with a token for that session only (12 hours).
2. Go to the tool tab (in that small window) and **click the extension icon**. Recording of that tab starts. Click the icon again to stop.
3. Pictures are sent to the DBI server. The server keeps only pictures that show the tool (its name or address). The rest are held for 48 hours for a lead to review, then deleted.
4. If the tab moves to another address, or is closed, recording stops and the work log says so.

## Before you install (once, by the admin)
- Replace the server address in `manifest.json` (`dbi-server.example.local:8443`) with your real DBI address, in **both** `host_permissions` and `content_scripts.matches`. The extension only talks to that address.

## Install for a pilot (developer mode)
1. Chrome: open `chrome://extensions` (Brave: `brave://extensions`).
2. Turn on **Developer mode**, press **Load unpacked**, choose this `apps/extension` folder.
3. Open the DBI web app and sign in. Start work on a project.

## Build the company package (for remote push)
```
node tools/pack.mjs --server https://<DBI address>:8443 --base https://<where the files are hosted>/extension --out C:/DBI-Release
```
This makes, in the `--out` folder:
- `dbi-work-recorder.crx`: the extension, signed with your key (the key is created once at `C:/DBI-Keys/dbi-work-recorder.pem`, keep a backup of it; never commit it)
- `update.xml`: tells Chrome and Brave where the newer versions are
- `policy-chrome.reg`, `policy-edge.reg` and `policy-brave.reg`: the policy that makes each browser install the extension by itself (the same extension and ID work in all three, because all three are Chromium browsers)
- `README-DEPLOY.txt`: the steps

Host `dbi-work-recorder.crx` and `update.xml` on an HTTPS address that the technicians' machines can reach and trust (company certificate). Then push the policy with Group Policy, Intune, or your remote tool. Restart the browser after it applies.

To release a new version: change `version` in `manifest.json`, run `pack.mjs` again with the same key, and host the new `.crx` and `update.xml`. The extension ID does not change while the key is the same.

## Install for technicians (company-wide)
Use your device management (Windows Group Policy or Intune) to force-install the extension by its ID, with the folder packed as a `.crx` or from the store, once the company decides which version to deploy. The server address must already be set in the manifest.

## What it does not do
- It does not record audio, and it does not read other tabs.
- It cannot stop a person from using their phone or another screen. The recording covers what the tool tab shows, while recording is on.

## Limits to know
- Brave and Chrome must support the `offscreen` and `tabCapture` APIs (current versions do).
- The first version was checked for syntax only. It has not yet been tested in a real Chrome or Brave session. Please try one session end to end before rolling it out.
