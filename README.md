# Trim Dock — Low Sill counterweight trial bench

A cargo-trim and tide puzzle with a three-section boat. The Low Sill route now
carries a short **counterweight rail** with three notches — Tail 尾 (distance
−1), Mid 中 (0) and Head 首 (+1) — and two delivery receipts. The original
Low Sill and Low Arch charts are both kept; Low Arch has no rail and works as
before.

## Run

```sh
python3 -m http.server 8000 --bind 127.0.0.1
# open http://127.0.0.1:8000
```

Unit tests (pure logic, no browser):

```sh
node --test --test-reporter=tap
# or: npm test
```

A runnable spec verification that prints every beat of both canonical scripts
and the rolled-back pilot:

```sh
node scripts/verify-scenarios.mjs   # or: npm run verify
```

## Mechanics

- The receipt manifest is pre-stowed at beat 0: heavy Gear case `G` (weight 3,
  rise 1.25) in the **Stern** slot, light Tool box `T` (weight 1, rise 0.5) in
  the **Bow** slot, empty Mid; counterweight at Mid. Stowing the manifest is
  preparation and is not counted as a trial beat. The Load selector still lets
  you re-stow at the loading dock (applying a load is one turn, as before).
- The counterweight mass is already inside the empty-ship basic draft, so
  moving it never changes total weight or center draft. Each notch adds
  `distance × 2` to the cargo moment: Tail −2, Mid 0, Head +2. Drafts and cargo
  tops for all three segments are recomputed from the new moment.
- A rail move is exactly **one notch** (no two-notch jumps). It can be issued
  alone (`Shift CW`, one beat at the same station) or folded into the same beat
  as Advance (`Combined`, one beat: one station forward + one notch shift).
  Combined beats are checked **atomically** against the proposed turn/tide,
  new position and new counterweight for all three segments — there is no
  commit-position-first remediation.
- Any refused proposal leaves position, the three cargo slots, counterweight
  and tide clock exactly where they were. Refused pilots are listed separately
  as `ROLLED BACK` and are never written into the voyage log or crossing
  evidence.

## The two receipts

Both require the Gear case truly in the Stern at arrival and the
counterweight back at Mid when alongside.

| Receipt | Limit | Rail | Combined allowance | Canonical script |
| --- | --- | --- | --- | --- |
| Express · 快递单 (`express`) | 7 beats | may shift one notch per action | ≤ 2 | 4 forwards; beat 5 **combo Mid→Head + advance** (Stern meets x4 at draft 2.00 vs shallow depth 2.25 at tide phase 1; without the Head counterweight the heavy stern draws 2.50 and is blocked); beat 6 **combo Head→Mid + advance**; beat 7 ashore |
| Sealed-rail · 封轨单 (`sealed`) | 9 beats | locked at Mid — zero shifts | 0 | wait twice at the berth (beats 1–2), then 7 advances (beats 3–9); the heavy Stern crosses x4 on **beat 7 at tide phase 3** (depth 2.75 vs draft 2.50); beat 9 ashore |

The exact requested pilot is built into the **Stage & try the rolled-back
pilot** button (and can be played by hand after Express beat 5): with the boat
at turn 5 / center x5 / CW Head, shift Head→Mid in place as proposed beat 6.
At tide phase 2 the sill is only 2.25 deep while the heavy Stern at x4 draws
2.50, so the beat is refused and the state holds at beat 5; the original
beat-6 combined move then clears. The 7-beat Express trajectory is
independently re-checked against the Sealed receipt (refused: two rail moves),
and the 9-beat Sealed trajectory against Express (refused: turn 9 > 7).

## What the bench shows and saves

- The channel canvas draws the tide profile, the three trims, cargo blocks and
  a `CW` marker at the current notch segment.
- The clearance table and **Beat inspector** give each beat's three-segment
  burden (draft), cargo top/ceiling, the tightest local line with margin, and
  the true cargo in each slot. The voyage log adds per-beat CW notch, tide
  phase, burden triple, binding line, true slots and sill/arch evidence.
- The receipt checklist independently verifies arrival, beat limit, stern
  cargo, final CW notch and combined count (plus the sealed rail lock), and the
  cross-receipt table re-checks the same true trajectory under both orders.
- **Undo** rebuilds the accepted history; **Save / Open** keep the voyage in
  `localStorage` (actions plus the starting manifest; v1 saves still open).
- **Download evidence (.json)** writes the walked actions, per-beat
  counterweight, three-segment actual stations/burdens/tops, crossing evidence
  (with margins and cleared flags) and any rolled-back pilots (flagged
  `crossed: false`).
- The three canonical-script buttons run the verified plans through the same
  atomic engine and surface the same refusal path for the pilot.

The original `aft` (Stern handoff, 9 turns) and `standard` (Low Arch, 9 turns)
orders remain available; the existing TRAP tests in `test/` still cover the
depth, overhead, tide and reload traps.
