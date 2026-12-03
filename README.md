# Voxel Road

An endless voxel hopper: a little white cube chicken crossing grass, traffic,
rail lines and rivers, forever. Every object in the world is a cube or a
rectangular prism.

## Playing

| Action | Keyboard | Touch |
| --- | --- | --- |
| Hop forward | `Up` / `W` / `Space` | Tap, or swipe up |
| Hop back | `Down` / `S` | Swipe down |
| Hop left | `Left` / `A` | Swipe left |
| Hop right | `Right` / `D` | Swipe right |
| Start / retry | `Enter` / `Space` | Tap the card |
| Retry after a crash | `R` | Tap the card |

Score is the furthest row reached. The best score is kept in local storage.

## How it is built

Plain HTML, CSS and ES modules served exactly as they are. There is no build
step, no package manager and no dependency to install — the whole game is the
files in this repository.

- `index.html` — the import map, the page shell, the canvas mount points.
- `src/main.js` — renderer, camera and frame loop.
- `src/scene.js` — the scene lifecycle and the manager that runs one at a time.
- `src/scenes/GameScene.js` — the world generator, the rules and the camera.
- `src/voxel.js` — the instanced box renderer; every cube in the game goes
  through it as one draw call.
- `src/hud.js`, `src/icons.js`, `styles/main.css` — the DOM interface over the
  canvas.
- `vendor/` — Three.js, committed so nothing is fetched at runtime.

## Running it locally

Because the game is ES modules, opening `index.html` from the filesystem will
not load it in most browsers. Serve the folder over HTTP instead:

```
python3 -m http.server 8000
```

then open <http://localhost:8000>.

## Deploying to Vercel

The repository is already a static site, so Vercel needs no configuration
beyond what is committed here.

1. Push the repository to GitHub.
2. In Vercel, choose **Add New → Project** and import the repository.
3. Leave Framework Preset as **Other**, the build command empty, and the output
   directory as the repository root.
4. Deploy.

`vercel.json` pins the framework off so Vercel never tries to add a build step.
Alternatively, with the Vercel CLI installed:

```
vercel --prod
```
