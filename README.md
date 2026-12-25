# Rubik's Solver

Solve any standard 3x3 Rubik's Cube from two photos, right in the browser.

**[Open the solver](https://lareiter.github.io/Rubik-s-Solver/)**

Take one photo of a corner of the cube and one of the opposite corner. Together they show all six sides. The app reads the colors, shows your cube in 3D and guides you through the solution one quarter turn at a time.

## How to use it

1. **Add two photos.** Photograph the cube corner-on, so three sides are visible. Then turn it over and photograph the opposite corner.
2. **Adjust if needed.** If the app cannot find the cube in a photo, drag the dots onto its corners.
3. **Check the colors.** Drag the 3D cube to look around it. Tap a sticker, then a color, to correct it. Stickers marked **?** were hard to read, and stickers marked **!** belong to pieces that cannot exist on a real cube.
4. **Follow the arrows.** Hold your cube like the one on screen and step through the moves with the arrow buttons or the left and right arrow keys.

Even, bright light without glare gives the best color reading.

## Good to know

- **Your photos stay on your device.** All processing happens in the browser, and nothing is uploaded. A cropped copy is kept in the browser tab's session storage so that a page reload does not lose your progress. The page does load its fonts from Google Fonts.
- **Solutions are short, but not always the shortest possible.** They take at most 22 face turns. Half turns are shown as two quarter turns, so expect around 30 steps on screen.
- **Impossible cubes are caught.** If the colors do not form a cube that can be solved, the app says so and, where it can, marks the stickers to check.
- **Photo formats:** JPEG and PNG work everywhere. Other formats, such as HEIC, depend on the browser.

## Run it locally

The app is plain HTML and JavaScript with no build step and nothing to install. Serve the folder with any static web server, for example:

```
python -m http.server
```

Then open <http://localhost:8000>.

## How it works

1. **Finding the cube.** The app looks for four-sided patches of even color and fits a camera position that explains them as stickers on a cube.
2. **Reading the colors.** It estimates the lighting in each photo, then picks the most likely coloring among cubes that can actually be solved. This lets clear stickers help settle unclear ones.
3. **Solving.** The moves come from [cubejs](https://github.com/ldez/cubejs), which uses Kociemba's two-phase algorithm. The app solves the cube in two ways and keeps the solution with fewer quarter turns.

| File | Purpose |
| --- | --- |
| `index.html` | Page layout and styling |
| `app.js` | The steps, controls and animation |
| `vision.js` | Finds the cube in a photo and reads its colors |
| `model.js` | The cube as 54 stickers, and the check that it can be solved |
| `scene.js` | The 3D cube and the arrows |
| `worker.js` | Runs photo reading and solving in the background |
| `cubejs.js`, `cubejs-solve.js` | Solver library |
| `three.min.js` | 3D graphics library |

## Credits

- [cubejs](https://github.com/ldez/cubejs) 1.3.2 by Petri Lehtinen and Ludovic Fernandez, MIT License
- [three.js](https://threejs.org) r128 by the Three.js Authors, MIT License
