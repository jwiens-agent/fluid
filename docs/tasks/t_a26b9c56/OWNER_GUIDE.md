# Owner guide: Preferences dialog (P3.2-T3)

Kanban card: t_a26b9c56

## What changed and why
A gear button at the right end of the toolbar (or Ctrl+, / Cmd+,) opens a Preferences dialog with Display, Editing and Units groups. Every control saves immediately to the preferences store from P3.2-T1. A "Show results" button now sits next to Calculate in the toolbar, and it and the dialog checkbox share one setting so they always agree; the theme switch in the dialog is the same control as the toolbar one. While the dialog is open the canvas shortcuts (Delete, undo, etc.) are blocked. Preferences never touch the drawing, its undo history or saved files.

Some settings (result text size, grid, units, nudge step...) save but don't visibly do anything yet; later cards (T4-T8) apply them.

## Try it on the Mac
```
cd ui && npm ci && npm run dev
```
Open the printed URL, then:
1. Click the gear: dialog opens. Expected: focus in the first control. Esc closes it and focus returns to the gear. Reopen it, click the 'Preferences' heading, then press Esc: it still closes and focus returns to the gear.
2. Press Cmd+, : opens. Click the dark area outside: closes.
3. Click toolbar "Show results", then open the dialog: the checkbox is unchecked. Tick it: the toolbar button turns back to pressed.
4. Change Theme in the dialog: the toolbar switch and the whole page change.
5. Change a few options, reload the page, reopen: values are kept. "Reset to defaults" puts everything back and sets theme to System. Click **Close**.
6. Draw a component, change settings: the JSON tab does not change and Undo still undoes your drawing edit.

## Files to read, in order
1. `ui/src/prefs/PrefsButton.tsx` - gear, open state, Ctrl/Cmd+, listener, focus return.
2. `ui/src/prefs/PreferencesDialog.tsx` - the dialog, focus trap, Esc, backdrop click, all controls.
3. `ui/src/prefs/LayoutPicker.tsx` - connector layout controls (uses `nextLayout`).
4. `ui/src/prefs/ResultsToggle.tsx` - toolbar Show results button.
5. `ui/src/prefs/prefs.css`, `ui/src/App.css` - styling and toolbar spacing.
6. `ui/src/App.tsx` - mounts the two buttons and binds the CSS font variables.
7. `ui/src/canvas/gestures.ts` - `isEditableTarget` now also true inside a modal dialog.
8. `ui/src/model/layout.ts` - only `export` added to `nextLayout`.
9. `ui/src/prefs/dialog.test.tsx`, `resultsToggle.test.tsx` - the new tests.

## Known limits
- Real-browser checks (both themes, 1280 px toolbar, screenshots) are left to the tester; jsdom tests only here.
- Settings other than theme have no visible effect until T4–T8. The toolbar Show results button and the dialog checkbox already agree and are saved, but result text on the canvas is hidden only from T5.
- Preferences are not synced between open tabs.
