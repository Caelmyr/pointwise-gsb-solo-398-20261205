# Trim Dock

A cargo-trim and tide puzzle with a three-section boat. The gear case and small toolbox can be assigned to any two slots at the loading berth. Loading and waiting each take a turn. Advance one station per turn, checking the hull and load against the channel at all three occupied stations.

Start the static site from this directory with `python3 -m http.server 8000 --bind 127.0.0.1`, then open `http://127.0.0.1:8000`. Run the unit tests with `node --test --test-reporter=tap` (or `npm test`). Save and open keep a local voyage on this browser.

Low Sill has one shallow station that deepens on tide phase 3. Low Arch has a low overhead clearance and a centered gear case at the start. The inspection table gives each segment’s actual draft and cargo height. The delivery order independently checks the arrival and the unloading slot. Save and open keep a local voyage on this browser.

## Shared dock scheduler (two voyages, one unloading berth)

The bottom panel of the page is the **Shared dock scheduler**. It places the two existing voyages on one global beat clock at station 7:

- **Low Sill ship** carries the chart’s own manifest `T.G` (gear case in the bow) and sails the proven seven-advance track; its order is the **Promised cargo order** with a delivery commitment (default beat 9).
- **Low Arch ship** carries manifest `G.T` (gear case in the stern) and clears the arch in seven beats; its **Stern direct handoff** order requires the gear case in stern slot 0, which that manifest already satisfies — the current slot can unload directly.

Both real tracks are replayed through the unchanged per-beat engine in `src/voyage.mjs` (`src/dock.mjs` only adds the dock layer), so the exact sill tide and arch overhead checks are preserved and shown in each ship’s evidence table.

Rules of the dock layer:

- Receiving one order occupies the shared main dock for **two beats** (`SERVICE_TURNS = 2`); windows are placed earliest-fit and a ship waiting for the dock records its queue wait.
- The clerk enumerates every choice of route (main dock / backup point) and priority permutation, then picks the best feasible arrangement (`enumerateSchedules`, `solve`).
- An order diverted to the **backup point** gets secondary handling and a permanent row in the **transfer ledger** (`XFER-01 …`, with beats, order/ship, cargo and from→to). The backup point can be blocked.
- Every reservation is **re-verified against the actual track** (`reverifyReservation`): the track must be accepted beat by beat, the ship must really reach the berth by the window start, and a main-dock slot order must match the final load. A ship that merely called at the berth but whose reservation was not re-verified is never counted as unloaded (the “Re-verify reservations” checkbox demonstrates this gate).
- The commitment deadline is the beat by which the completed, re-verified handoff must finish. The original single-voyage `orders.mjs` still judges arrival by its own deadlines and is untouched.

### The turn-7 sample

With both departure beats at 0, both tracks reach berth 7 on global beat 7:

| Ship | Chart / manifest | Critical per-beat evidence | Arrival |
| --- | --- | --- | --- |
| Promise order | Low Sill, `T.G` | Bow at sill station 4 on beat 3: draft 2.5 ≤ depth 2.75 (tide phase 3) | beat 7 |
| Stern handoff | Low Arch, `G.T` | Bow top 2.0 ≤ arch ceiling 2.1 on beat 4; Stern top 1.75 on beat 6 | beat 7 |

The tight default commitments (promise ≤ 9, stern ≤ 10) make the all-main sequencing miss the stern deadline (second receipt finishes beat 11), so the scheduler chooses: **promise → main dock beats 7–9 (verified, delivered)** and **stern → backup point beats 7–9 with transfer record `XFER-01` (verified, delivered)**. Loosen both deadlines and the same solver instead keeps both on the main dock, with the Arch ship waiting two beats behind the promise order and no transfer record.

Run the printed Chinese report for the sample and all three recomputations:

```sh
node scripts/dock-sample.mjs   # or: npm run sample
```

### Perturbations and recomputed outcomes

The panel presets (and the number/checkbox controls) recompute the whole schedule:

1. **Change one ship’s departure beat** — set the Low Sill departure to beat 1. The global tide shifts with the shared clock: the third advance meets sill station 4 at global beat 4, tide phase 0, depth 2.25 < Bow draft 2.5, so the real engine refuses the track. The promise order is not arranged (`track-refused` at beat 4); the Arch stern order still delivers on the main dock beats 7–9. Departure beat 4 returns that check to phase 3 and the track is valid again (arrival beat 11).
2. **Block the backup point** — only main-dock sequencing remains. The promise order takes beats 7–9 and is delivered; the stern order would run beats 9–11 (two beats waiting) and finish at beat 11, past its beat-10 commitment, so it is left unarranged with a `deadline-miss` reason even though the Arch ship really berthed on beat 7 and its slot was ready.
3. **Shorten the promise** — deadline beat 8 (or 7). Arrival on beat 7 plus the mandatory two-beat receipt makes the earliest handoff beat 9, so the promise is structurally impossible (`commitment-impossible`); the scheduler serves the slot-ready stern order on the main dock beats 7–9.

Each unarranged order lists structured reasons in both English and Chinese in the “Clerk’s explanation” panel, and `test/dock.test.mjs` locks every one of these outcomes (44 tests total across the suite).

### Modules

- `src/dock.mjs` — scenario factory, real-track builder, reservation re-verification, schedule enumeration/solver, transfer ledger and bilingual reason text.
- `src/scheduler.mjs` — thin alias re-exporting the same API (`solve` / `schedule` / `arrange` / `scheduleControls`).
- `src/dock-ui.mjs` — the scheduler panel rendering (fleet evidence tables, beat timeline, arrangement table, ledger, explanations).
- `scripts/dock-sample.mjs` — command-line walkthrough of the turn-7 sample and the three perturbations.

The original single-voyage console (`src/app.mjs` and the modules it uses) keeps its exact behavior; the engine changes in `src/voyage.mjs` are optional backward-compatible parameters (`atBerth(chart, load?)`, `testPose/move/replay(..., clockShift?)`).
