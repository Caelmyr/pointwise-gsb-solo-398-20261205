# Trim Dock

A cargo-trim and tide puzzle with a three-section boat. The gear case and small toolbox can be assigned to any two slots at the loading berth. Loading and waiting each take a turn. Advance one station per turn, checking the hull and load against the channel at all three occupied stations.

Start the static site from this directory with `python3 -m http.server 8000 --bind 127.0.0.1`, then open `http://127.0.0.1:8000`. Run the unit tests with `node --test --test-reporter=tap`.

Low Sill has one shallow station that deepens on tide phase 3. Low Arch has a low overhead clearance and a centered gear case at the start. The inspection table gives each segment’s actual draft and cargo height. The delivery order independently checks the arrival and the unloading slot. Save and open keep a local voyage on this browser.
