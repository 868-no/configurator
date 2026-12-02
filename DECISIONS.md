# Decisions

What has been decided about the 868.no Configurator, and why. Each entry says
who decided: **Jim** (stated in conversation or in `CONFIGURATION.md`) or
**Claude** (a choice made while building, open to being overruled). Related
documents: `CONFIGURATION.md` is the source of truth for what gets set on a
node; `RESEARCH.md` holds the protocol research.

Last updated 2026-11-30.

## Purpose and scope

- **Jim:** A web app that configures Meshtastic nodes for the Norwegian 868.no
  mesh. The user connects a node, the app reads it, asks a few questions, and
  sets the node up accordingly.
- **Jim:** Connect over USB (Web Serial) and Bluetooth (Web Bluetooth) only.
  The node's HTTP API was dropped as a transport.
- **Jim:** Read the node's short name, long name and keypair first, so they
  are never overwritten by accident.
- **Jim:** The user may enter a different short and long name. Otherwise the
  node keeps its own.
- **Jim:** Deploy on GitHub Pages under `config.868.no`.
- **Jim:** Meshtastic behaviour is to be verified against source (the firmware
  in `~/Projects/mt-firmware`, and meshtastic/web), not only documentation.
- **Jim:** wiki.868.no is the source of truth for recommended Norwegian
  settings. Other copies can be stale: the SF8 / 869.618 MHz setup found in
  wilhel1812/meshtastic-node-configurator is what the wiki now calls the old
  custom setup, and 869.618 MHz is used by MeshCore.

## Configuration model

- **Jim:** Config patches instead of full templates: more distinct
  configurations from fewer questions, with less to maintain. A question has
  single-choice answers; each answer is a small patch; the configuration is
  the always-applied settings plus the chosen patches merged.
- **Jim:** `CONFIGURATION.md` defines the questions, the answers and what each
  sets. The code follows it, and tests pin the values to it.
- **Claude:** Two patches that can be chosen together never set the same
  field (enforced by a test). This is what makes any combination valid and
  the merge order irrelevant.
- **Claude:** Patches cannot express the owner (names) or the security
  section (keys), by type. The owner record is sent for a new name or a
  change in whether the node takes direct messages; the security section only
  to put back a keypair after a factory reset (see Writing to a node).
- **Claude:** A setting that follows from two answers together cannot belong
  to either patch, so it is worked out when the answers are merged
  (`together` in `patches.ts`): a router's status reports, and map reporting.
- **Claude:** Answers can depend on earlier answers in two ways: a whole
  question is asked only after a given answer (`Group.when`), or a single
  answer is offered only after a given answer (`Patch.when`). An answer can
  also imply the answer to a question that is not asked (`Patch.implies`).

### What is set (as of the current `CONFIGURATION.md`)

- **Always:** region EU_N_868 with preset Narrow Fast; "OK to MQTT" on;
  "Ignore MQTT" off; transmit power and the duty cycle override at their
  defaults; Norway's time zone; primary channel with an empty name and the
  default key; secondary channels Nord-Norge, Trøndelag, Vestlandet,
  Østlandet, Sørlandet with the default key.
- **Firmware 2.7:** no narrow region or preset there, so manual modem settings
  (bandwidth 62, spread factor 7, coding rate 6, frequency override
  869.44165 MHz) and the primary channel named "NarrowFast".
- **Does it move?** Yes: GPS and smart position (at most every 15 minutes),
  node info every 6 hours, position every 3 hours. No: fixed position, GPS
  and smart position off, node info and position every 12 hours, and a
  prompt for the coordinates.
- **Where is it located?** On me (moving only): Client, takes direct
  messages. On a vehicle (moving only) and in or on a building or other
  structure (fixed only): Client Base, unmessagable, with a note about
  favourites. On a mountain top (fixed only): Router, unmessagable, status
  reports every 12 hours, with a note about favourites. Every node has hop
  limit 3.
- **Share its approximate position?** Yes: shared on the primary channel to
  within 5.8 km, 2.9 km, 1.5 km (where the slider starts) or 700 m. No: not
  shared. Either way not shared on the secondary channels.
- **How is it powered?** Battery or constant supply: all telemetry off.
  Solar: voltage reporting every 3 hours, all other telemetry off.
- **Does it have Internet access?** Asked only for a fixed node whose
  hardware has Wi-Fi or Ethernet; a moving node, or one without either,
  counts as "No". Yes: MQTT to `mqtt.868.no` (meshdev / large4cats) without
  TLS, with encryption and without the client proxy, root topic
  `msh/EU_868/NO/<region>`, uplink only on the primary channel, uplink and
  downlink on the secondaries, and a follow-up question for the region. No:
  MQTT off, all uplinks and downlinks off.
- **Map reporting:** on for a node that is online and shares its position, at
  the precision it shares with, once an hour, with consent. Off otherwise.
- **Optional:** a factory reset first, off unless ticked.

### Gaps in the document that Claude filled

Each of these is a choice Jim has not confirmed.

- **Region on firmware 2.7:** EU_868 (the document names none; this is the
  wiki's value). The 2.7 settings apply to any firmware older than 2.8.
- **Frequency on 2.8+:** frequency override cleared and frequency slot set to
  0 (the region's own choice, which is slot 1, 869.442 MHz). Not in the
  document, but without it a node coming from the old custom setup stays on
  its old frequency.
- **Channel list:** read as the whole list. Any other secondary channel on the
  node is removed.
- **"Disable all telemetry":** device, environment, air quality, power and
  health reports off.
- **"Voltage reporting":** the device report (battery voltage and uptime).
- **Unknown firmware version:** the node is not written to.
- **Favourites:** the notes are shown as text; the app sets no favourites.

### Decisions behind those settings

- **Jim:** Every answer to a question sets what the opposite answer sets, so
  a node does not keep what an earlier answer gave it: a fixed node gets GPS
  and sending on movement turned off, a solar node gets all telemetry but
  voltage turned off, and an online node gets downlink on the primary channel
  turned off. An online node also gets MQTT without TLS, with encryption, and
  without the client proxy. **Claude:** a test holds every question to this;
  follow-up settings that only mean something under one answer (the server's
  address and login, the telemetry interval) are the exceptions. GPS is set
  to "disabled", not "not present". `CONFIGURATION.md` was updated to match.
- **Jim:** Portable nodes announce name and hardware every 6 hours, not more
  rarely (the wiki says 12 to 24). Smart position sends at most every 15
  minutes. Solar nodes stay at 3 hours.
- **Jim:** Hop limit 1 for routers, 3 for everyone else. **Claude:** carried
  by the answers about where the node is, next to the role.
- **Jim:** Hop limit 3 for routers too, up from 1.
- **Jim:** Transmit power and the duty cycle override are set to their
  defaults for every node, and the time zone to Norway's. **Claude:** power 0
  asks for the most the region allows, and the firmware writes the figure
  back (27 dBm in the 868 MHz regions), so a node at 27 counts as set.
- **Jim:** A router reports its status however it is powered, like a solar
  node. **Claude:** every 12 hours, not 3: the firmware raises a router's
  telemetry interval to at least 12 hours when it starts, so a shorter one
  does not stick (found on real hardware). A solar router gets 12 hours too.
  **Jim:** that minimum is decided upstream by the Meshtastic developers.
- **Jim:** A fixed node is asked for its coordinates, with the question about
  sharing its position. **Claude:** as decimal degrees; empty keeps the
  position the node has. They
  are sent with `set_fixed_position`, never stored in the browser, and never
  part of a patch.
- **Jim:** Not set, but pointed out: an online node without a network
  connection of its own (Wi-Fi is set up in the app), transmit switched off,
  Bluetooth with a fixed PIN, and firmware 2.7 (update if possible).
  **Claude:** the firmware note is shown on every step, the others in the
  summary. The PIN itself is never shown.
- **Jim:** A node that ends up with any role but Client is marked as
  unmessagable (it does not take direct messages). **Claude:** a Client has
  the mark cleared, because the firmware sets it on a router and never
  removes it when the role changes (seen on real hardware). The mark is part
  of the owner record, so that record is now also sent when the mark changes,
  with the names as they are. It is worked out from the role when the
  messages are planned, not carried by a patch.
- **Claude:** The rebroadcast mode follows the role, for the same reason as
  the unmessagable mark: the firmware leaves a router passing on core
  messages only and never undoes that when the role changes. A router keeps
  that mode; every other role is set to pass on everything. Not confirmed by
  Jim.
- **Jim:** Left alone: Client Mute (the user can choose it later), range
  test (no longer in the firmware by default), neighbour info, and favourites
  (a node not in the node database cannot be made a favourite).
- **Jim:** A question about sharing the node's approximate position, after
  the one about where it is: Yes with a slider of Meshtastic's own precision
  steps, set on the primary channel; No with an explanation of what sharing is
  good for. An online node that shares also reports to the map, with consent,
  at the same precision, once an hour (`CONFIGURATION.md`).
- **Claude:** The slider has four of Meshtastic's steps, not all ten: 5.8 km,
  2.9 km, 1.5 km and 700 m (12 to 15 bits). Checked in the firmware source:
  on a channel with the default key, firmware 2.8 lowers anything finer than
  15 bits to 15, and the map report replaces anything outside 12 to 15 bits
  with 14. A finer step would not stick, and a coarser one would be shown
  more precisely on the map than chosen.
- **Jim:** The slider starts at 1.5 km.
- **Claude:** The explanation is shown under the question, so it is read
  before answering, not only after choosing No.
- **Claude:** Both answers turn position sharing off on the secondary
  channels, so that "on the primary channel" and "No" hold on a node that
  shared on another channel before.
- **Claude:** The map settings follow from two answers (online, and sharing),
  so they are worked out when the answers are merged (`together` in
  `patches.ts`), not carried by a patch. Every other combination turns map
  reporting off: not sharing must keep a node off the map, and an offline
  node would otherwise keep an old map setting that comes back to life if its
  gateway is switched on by hand later (seen on real hardware).

## Writing to a node

Verified in the firmware source (`src/modules/AdminModule.cpp`, v2.8.2).

- **Claude:** Settings are sent as admin messages inside an edit transaction
  (begin, changes, commit). Nothing is saved until the commit, which saves
  everything and restarts the node. Each message does take effect in the
  node's memory as it arrives, and the firmware saves an abandoned
  transaction itself the next time it is sent anything more than a minute
  later. So when a write stops halfway, the user is told to restart the node
  before connecting it again.
- **Claude:** Every section is sent as the node reported it, with only our
  fields changed, because each message replaces a whole section. If the node
  did not report a section, the app refuses to write rather than guess.
- **Claude:** The app waits for the node to confirm each message, and stops
  with the node's reason if one is refused or unanswered.
- **Claude:** The radio settings are sent twice when the region changes,
  because the firmware turns "Ignore MQTT" back on when it sees a new region.
  MQTT settings go last, because the region change also resets the MQTT topic
  and older firmware turns Bluetooth off when MQTT settings arrive.
- **Claude:** `set_owner` sends the node's own record with only the names
  replaced, and the unmessagable mark when the role is being set, because the
  firmware applies other fields from the same message.
- **Claude:** A node in managed mode is not written to: the firmware silently
  ignores local admin messages there.
- **Jim:** A node whose hardware has neither Wi-Fi nor Ethernet (the node
  says so in its metadata) is not asked about Internet access: the answer is
  "No". **Claude:** such a node could use MQTT through a connected phone
  (client proxy), but the tool sets the client proxy off, and the firmware
  refuses MQTT without it on hardware with no network. Answers remembered
  from another node are kept for the next one; they just do not count for
  this one, and the summary says the question was skipped.
- **Jim:** No portable MQTT gateways: a node that could only be online
  through a phone is not set up as a gateway.
- **Claude:** A node cannot be disconnected or renamed while it is being
  written to.
- **Claude:** Messages are addressed to the number the node has at that
  moment. A brand-new node has no region and no keypair; given its first
  region it makes its keypair and takes the number that follows from it, in
  the middle of the write. The step that does this is sent again to the new
  number once the node has said what it is (found on real hardware: the
  deployed tool could not set up a brand-new node at all).
- **Claude:** Checking the result is done by connecting the node again: the
  summary marks each setting as already set or about to change, so after a
  successful write nothing is left to change.
- **Jim:** A factory reset before writing is offered as a toggle, off by
  default, so that a node of unknown history starts from defaults instead of
  every possible leftover being chased. The node's short and long names and
  its keypair are kept and written back.
- **Claude:** The reset is the firmware's "reset config" (`factory_reset_config`),
  which keeps the private key and Bluetooth pairings and wipes the rest. It
  restarts the node, so it is two steps for the user: reset, then connect
  again and write. The names, the position and the keypair are held in memory
  (never stored) and belong to that node, recognised by its hardware id where
  it reports one, since firmware 2.8 derives the node number from the public
  key, and several nodes can be held at once; on the next connection the
  names and position are filled in, and the keypair is written back only if
  the node came back with another one. That is the one case where the
  security section is sent.
- **Claude:** The toggle spells out what is lost and cannot be put back: known
  nodes and favourites, Wi-Fi and Bluetooth settings (the PIN returns to the
  default), remote admin keys, messages and hand-set hardware settings. It is
  not offered when the node did not hand over its private key. It is off
  again for every node connected.
- **Claude:** Tried on real hardware (ThinkNode M9, firmware 2.8.2): the
  reset kept the keypair and the node number, and the name, position and
  settings went back on the next connection. The node came back with
  Bluetooth switched off, which is the firmware's default for nodes with a
  touchscreen, so the toggle says to use USB or turn Bluetooth on again on
  the screen.

## Interface

- **Jim:** Use the look of the 868.no Map, not the quiz site.
- **Jim:** Roomy rather than compact, with a background pattern.
- **Jim:** The background is animated and its nodes drift a little.
- **Jim:** The background must not load the GPU (it used 100% of a laptop
  GPU). **Claude:** it redraws 12 times a second at one pixel per CSS pixel,
  and the panels no longer blur what is behind them.
- **Jim:** The questions are a wizard: one at a time, with progress shown as a
  graphic above the question, and answered steps clickable.
- **Claude:** Picking an answer moves to the next question, except where the
  step has more to fill in (the precision slider, and the coordinates of a
  fixed node): there Next moves on. The new question is given the focus. The summary is the
  last step and is reachable only when every question is answered. There is
  no per-question "leave as it is"; "Start over" clears all answers.
- **Jim:** Each answer has a description and a tiny graphic.
- **Jim:** Answers are remembered in local storage so several nodes can be
  configured the same way in quick succession. Names and keys are always read
  from the connected node and never stored. **Claude:** only answer ids are
  stored; ids that no longer exist or fit are dropped on load.
- **Jim:** A theme switch, with the choice kept in local storage only: no
  cookies. **Claude:** Auto, Light and Dark as in the map's Settings, in the
  header. Auto follows the browser and is stored as nothing. A script of its
  own (`public/theme-boot.js`) sets the theme before the first paint, as on
  the map. The choice is not shared with the map or 868.no: each site has its
  own storage.
- **Claude:** The private key is read but hidden until the user asks to see
  it. Name limits are 24 bytes (long) and 4 bytes (short) of UTF-8.
- **Claude:** A simulated node is available with `?demo`, for development and
  for tests. It accepts writes the way the firmware does.

## Engineering

- **Jim:** Industry-standard linting and code quality checks, as on the quiz
  site, the map and Fileporter.
- **Claude:** TypeScript (strict), ESLint with typescript-eslint's
  type-checked rules and React hooks rules, Stylelint (standard config), knip
  for unused code, Vitest for unit tests, Playwright for end-to-end tests,
  `npm audit`, and actionlint for the workflow.
- **Claude:** TypeScript is pinned to 6.0.3, not 7, because typescript-eslint
  does not support 7 yet.
- **Claude:** `eslint-plugin-jsx-a11y` is left out because it does not support
  ESLint 10. Accessibility is checked with axe in the end-to-end tests.
- **Claude:** All tooling runs in Docker (`scripts/node.sh`), so the host
  needs only Docker and CI runs the same commands. Same convention as the map.
- **Claude:** Stack: Vite, React, TypeScript, `@meshtastic/protobufs` with
  `@bufbuild/protobuf`. Dependency versions are pinned exactly. Licence
  GPL-3.0-only.

## Open

- Real hardware, 2026-11-30: reading, writing and reading back were run
  against a ThinkNode M9 on firmware 2.8.2 over USB serial, with the app's
  own read, plan and write code driven from Node (several configurations,
  each confirmed message by message and still in place after the node
  restarted, coordinates included; a factory reset followed by a write, which
  also changed the region; a brand-new node with no region or keypair; keys
  and name as expected each time). Not yet
  tried on real hardware: the browser's Web Serial and Web Bluetooth layers,
  and firmware 2.7.
- A node changed from fixed to moving keeps its old coordinates until its GPS
  has a fix.
- No Wi-Fi setup for nodes that should be online: the user is told to do it
  in the app.
- The names, position and keypair held across a factory reset live in the
  page's memory: closing the tab before connecting again loses them (the
  firmware keeps the keypair itself; the name and position would have to be
  entered again).
