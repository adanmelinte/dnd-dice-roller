# Rune Roller

A standalone, dark-themed 3D D&D dice roller for iPad and desktop. Uses Three.js
and Cannon ES for labeled dice with matching convex collision shapes. Results
come from the dice's settled orientation, not a separate random number.

## Run

Serve this directory with any static web server. For local development:

```sh
npm start
```

Open `http://localhost:8000`. No build or dependency installation is required to
run the app: the browser libraries and their licenses are included in `vendor/`.
Opening `index.html` directly as a `file://` URL will not work with JavaScript modules.

## On your iPad

Host these files on **HTTPS**, for example with GitHub Pages, and open the URL in
Safari. Tap **Share → Add to Home Screen → Add**. Wait for “Ready for offline
adventures” before disconnecting. The installed app then runs without a network
connection, including after closing and reopening it. Browser storage can be
evicted by the OS or cleared by the user; reconnect and reopen to cache it again.

The interface supports portrait and landscape, safe areas, and touch controls.
Requires WebGL 2 (a current Safari version); no accounts or external requests.

## Rolling

- Tap a die to add it; use its minus button to remove one.
- Roll any combination of d4, d6, d8, d10, d12, d20, and d100.
- Up to 12 physical dice can roll together to keep mobile performance smooth.
- A d100 uses a colored tens die (`00`–`90`) and an ivory units die (`0`–`9`).
  `00 + 0` means 100; `00 + 7` means 7.
- A d4 reads the upward vertex; its number is repeated near that vertex on the
  three adjacent faces. Other dice read the top face.
- Cocked dice are automatically nudged up to twice. Rolls that do not settle
  are rejected rather than displaying an invented result.
- The latest 50 rolls are stored locally on your device. **Clear** removes them.
  If storage is unavailable, history still works for the current session.
- Physics pauses when the app is in the background and resumes on return.

## Development

```sh
npm ci
npm test
```

Tests use Node's built-in runner and cover face geometry, collision normals,
orientation-based results, percentile combinations, and selection counts.
There is no build step. When updating the dependencies, copy the corresponding
Three.js `build/three.module.js`, `build/three.core.js`, and Cannon ES
`dist/cannon-es.js` into `vendor/`, preserve their licenses, and bump the cache
version in `sw.js` whenever any offline asset changes.
