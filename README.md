# Trim Dock

A cargo-trim and tide puzzle with a three-section boat. The gear case and small toolbox can be assigned to any two slots at the loading berth. Loading and waiting each take a turn. Advance one station per turn, checking the hull and load against the channel at all three occupied stations.

Start the static site from this directory with `python3 -m http.server 8000 --bind 127.0.0.1`, then open `http://127.0.0.1:8000`. Run the unit tests with `node --test --test-reporter=tap`.

Low Sill has one shallow station that deepens on tide phase 3. Low Arch has a low overhead clearance and a centered gear case at the start. The inspection table gives each segment’s actual draft and cargo height. The delivery order independently checks the arrival and the unloading slot. Save and open keep a local voyage on this browser.

## Paper-book reconstruction

`src/logbooks.mjs` re-enacts a voyage from two paper books on the original channel, using the actual drafts from `measure()` rather than any guessed trim:

- the **shore gauge book** (`gaugeReadings`) only records a Stern, Midship or Bow section while its own hull occupies a gauged sill/arch station, stamped with that turn's real tide phase and depth;
- the **centre/cargo book** (`centreEntries`) logs the midship station and the actual load code on every turn, with at most one torn-out page (`buildDossier`).

`reconstruct` searches every real action sequence both books still permit. The voyage rules still apply, so the gear can only be moved at the loading dock and no cargo adjustment is invented after departure. A torn turn-1 dock page leaves two compatible prefixes (`load` then `wait`, or `wait` then `load`): the result stays `ambiguous` and `handoff` confirms only the facts every hypothesis shares. `recordNeeded` names the one real-ship record (the torn centre page) that completes the recovery, and `supplyPage` re-runs it. `auditGauge` rejects a shore entry whose tide, depth, station or draft is incompatible with the real channel — including a water record tampered into an impossible tide. An ambiguous or contradicted reconstruction is never auto-promoted: `commitReconstruction` only serializes a single, fully recovered voyage through the normal save encoding.

