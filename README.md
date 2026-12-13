# Cubelab

A smart-cube trainer that runs in your browser. Connect a Bluetooth smart cube and practise algorithms, time solves, and race opponents. Every turn you make on the real cube shows up live.

No build step, no dependencies: plain HTML, CSS and JavaScript.

## What's in it

- **Path**: a step-by-step route from the beginner method to full CFOP. Each step unlocks the next.
- **Alg trainer**: PLL, OLL and your own algorithms, in Learn mode (alg shown) or Recall mode (alg hidden).
- **Speed solve**: scrambles, inspection, automatic start and stop, splits for cross, F2L, OLL and PLL, and a predicted time.
- **Sequences**: full solves that target the cases you need to practise, plus OLL/PLL recognition drills.
- **Versus**: race opponents and build up a rating.
- **Keyboard shortcuts** for almost everything. Each button shows its key, and `?` lists them all. You can also turn the cube from the keyboard (I/K = R/R′, J/F = U/U′, H/G = F/F′, D/E = L/L′, S/L = D/D′, W/O = B/B′).
- Light and dark mode. Progress is saved in the browser, and you can download or restore a backup.

## Supported cubes

- **GoCube** and **Rubik's Connected**
- **GAN** cubes that use GAN's Gen2 protocol. Gen4 support is written but switched off for now (`GAN_GEN4_ON` in `app.js`).

## Running it

Web Bluetooth only works on `https://` pages or on `localhost`, and only in Chromium-based browsers (Chrome, Edge, Vivaldi, Brave, Opera). Firefox and Safari don't support it.

To run it locally:

```bash
./start.sh
```

This serves the folder at http://localhost:8765 and opens it in your browser. Any static file server works too, for example:

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

`cubelab-open.sh` opens Cubelab in a new browser window, starting the server first if it isn't running.

You can also host the folder on any static https host, such as GitHub Pages.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page layout and all the styles |
| `app.js` | The app: views, training logic, Bluetooth connection, keyboard shortcuts |
| `cube.js` | Cube model: stickers, turns, notation |
| `solver.js` | Solver used for scrambles and for re-syncing with the cube |
| `algs.js` | The PLL and OLL algorithm sets |
| `gan.js` | GAN cube protocol: encryption and message decoding |
| `icon.svg` | App icon |

## Credits

The GAN protocol details (message layouts and encryption keys) come from public reverse-engineering work by the smart-cube community, in particular the MIT-licensed [gan-web-bluetooth](https://github.com/afedotov/gan-web-bluetooth) project. `gan.js` is an independent implementation.

## Licence

MIT. See [LICENSE](LICENSE).
