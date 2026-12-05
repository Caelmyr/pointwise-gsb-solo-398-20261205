# Trim Dock

A cargo-trim and tide puzzle with a three-section boat. The gear case and small toolbox can be assigned to any two slots at the loading berth. Loading and waiting each take a turn. Advance one station per turn, checking the hull and load against the channel at all three occupied stations.

Start the static site from this directory with `python3 -m http.server 8000 --bind 127.0.0.1`, then open `http://127.0.0.1:8000`. Run the unit tests with `node --test --test-reporter=tap`.

Low Sill has one shallow station that deepens on tide phase 3. Low Arch has a low overhead clearance and a centered gear case at the start. The inspection table gives each segment’s actual draft and cargo height. The delivery order independently checks the arrival and the unloading slot. Save and open keep a local voyage on this browser.

## Low Sill tide packet and sailing tickets

The Low Sill panel models the sealed original tide packet and the one ticket the watch can actually sail on.

- The original packet is sealed. At turn 0 station 4 reads 2.25 under both possible real tide clocks, so the standard clock and the one-beat-early clock are not separable without opening it.
- Opening is a one-time human action and never advances the boat clock. A read packet keeps its actual reading (2.75 for the standard clock, 2.25 for the early clock) for re-checks and can never be handed to the next shift as an unopened original. Forecasts are refused; only an actual 2.75 or 2.25 can be recorded, and only against the packet's real source window (Low Sill station 4, departure-relative turn 3).
- **Centered handoff ticket** (the only commitment available while sealed): one in-berth reload to `.GT`, then straight advances. All three sections cross the sill at no more than 2.25 under either clock, so the packet never has to be opened; the boat is alongside on turn 8 with the gear case in the midship slot.
- **Express ticket**: keeps the original `T.G` slotting and sails straight to the berth on turn 7. It is locked until a crew member actually opens the packet and reads 2.75. If the actual reading is 2.25, the one-beat-early tide puts only 2.25 over station 4 at turn 3, where the 2.5-draft bow grounds; the boat position and clock hold and the fast ticket is refused.
- Only one ticket can be committed, only from the untouched berth. The next real move must match it, and every accepted move revalidates the permit against the real boat. A changed route, clock, deadline, handoff slot, load or sailed beat invalidates the permit instead of silently editing the promise.
- The handoff check independently re-derives the real gear-case slot and whether an unopened packet still exists. Save/open now use a version-2 shift file that replays every accepted beat, reconstructs the packet only from a valid actual reading and revalidates the ticket on reopen; the original version-1 sessions still reopen unchanged.
- The download buttons export the actual three-section track CSV (one row per hull section per accepted beat) and a reopenable shift JSON with the packet, ticket, source window and actual whole-boat state. The original two routes and their existing orders remain in use.
