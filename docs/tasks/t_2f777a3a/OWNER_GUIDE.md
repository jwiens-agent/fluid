# Owner guide: P3.1-T1 Result text: constant 10 pt on screen

## What changed and why
Result cards (under components and junctions) and pipe labels used to be 10 px in the drawing, so they shrank to 5 px when you zoomed out and grew to 20 px when you zoomed in. Now they stay 10 pt (about 13.3 px) on screen at every zoom. The canvas keeps one value, `--result-scale` = 1 / zoom, updated straight from React Flow's zoom (no React re-render), and the CSS scales the text by it. Positions are unchanged, so text still follows the drawing. Pipe labels are now placed by their near edge, 9 drawing px from the pipe, so larger text at low zoom does not touch the pipe or its arrow. Arrows and crossing rules are untouched. The Show results toggle is the next card (P3.1-T2).

## How to run it
```
cd ui
npm ci
npm run dev
```
Open the printed address.

## Manual checks
1. Open `schema/examples/v2/connectors/valid/ac5-layouts.json` (Open file…) and press Calculate. Cards and labels appear.
2. Wheel out to the minimum zoom: the drawing shrinks, the result text stays the same readable size.
3. Wheel in to the maximum zoom: the text still stays the same size (the drawing grows, the text does not).
4. Pan with the middle button: cards stay centred under their items, labels stay beside their pipes.
5. Switch theme: same behaviour in light and dark.
6. Look for blurry card text at the three zooms. If it is blurry, tell the tester; the pre-approved fix is ready.

## Files worth reading, in order
1. `ui/src/canvas/resultText.ts`: constants, `resultScale`, `bindResultScale`, `labelPlacement`.
2. `ui/src/canvas/Canvas.tsx`: binds the scale variable to the canvas element.
3. `ui/src/canvas/canvas.css`: `.node-result` and `.pipe-label` rules.
4. `ui/src/canvas/PipeLayer.tsx`: the label takes its position from `labelPlacement`.
5. `ui/src/canvas/resultText.test.tsx`: the new tests.

## Known limits
- On-screen size is verified by the tester in real Chromium, not by unit tests (jsdom has no layout).
- At zoom 0.5 the constant-size text covers more of the drawing; accepted in the plan (Q-P3.1-1).
- Text sharpness under the nested scale is untested until the tester looks.
