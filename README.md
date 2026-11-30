# 868.no Configurator

A web app that sets up Meshtastic nodes for the Norwegian 868.no mesh. Connect
a node over USB or Bluetooth, answer a few questions, and the app writes the
matching settings to it. The node's keys are never changed, and its name and
position only if you enter new ones. A factory reset first is optional, and
keeps all three.

Runs at <https://config.868.no/>. It needs a browser with Web Serial or Web
Bluetooth: Chrome, Edge or Opera on a computer, or Chrome on Android.

- [`CONFIGURATION.md`](CONFIGURATION.md): the questions, and what each answer sets.
- [`DECISIONS.md`](DECISIONS.md): what was decided along the way, and why.
- [`RESEARCH.md`](RESEARCH.md): how a client talks to a Meshtastic node.

## Working on it

Docker is the only requirement; Node runs in a pinned image.

```sh
scripts/node.sh npm ci
NODE_PORTS=127.0.0.1:5173:5173 scripts/node.sh npm run dev   # http://localhost:5173/
scripts/check.sh                                             # everything CI checks
scripts/check.sh quick                                       # without the end-to-end tests
```

Open the app with `?demo` to get a "Use a simulated node" button. The simulated
node (`src/mesh/demo.ts`) answers reads and takes writes the way the firmware
does, and the tests run against it.

## Layout

- `src/mesh/`: the link to a node. Transports (`serial.ts`, `bluetooth.ts`),
  reading its state (`readNode.ts`), turning settings into admin messages
  (`plan.ts`) and sending them (`write.ts`), and what belongs to one node and
  is never part of the answers: its names (`names.ts`) and where it is
  mounted (`place.ts`).
- `src/patches/`: the questions and what each answer sets (`patches.ts`), how
  settings are worded and compared with a node (`describe.ts`), and the
  remembered answers (`remember.ts`).
- `src/ui/`: the interface. `src/theme.ts` and `public/theme-boot.js`: the
  light and dark themes.
- `tests/`: unit tests (Vitest). `e2e/`: end-to-end tests (Playwright).

## Deployment

A push to `main` runs the checks and, if they pass, deploys `dist/` to GitHub
Pages (`.github/workflows/pages.yml`). The domain comes from `public/CNAME`.
In the repository settings, Pages must have "GitHub Actions" as its source,
and DNS needs a `CNAME` record from `config.868.no` to `<owner>.github.io`.

## Licence

GPL-3.0-only. See [`LICENSE`](LICENSE).
