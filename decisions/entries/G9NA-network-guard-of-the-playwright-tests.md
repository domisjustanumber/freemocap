# G9NA — A network guard for all Playwright tests of freemocap-ui

**Status:** absorbed into [freemocap-ui/AGENTS.md#module-rules](../../freemocap-ui/AGENTS.md#module-rules), [freemocap-ui/e2e/fixtures/network-guard.ts](../../freemocap-ui/e2e/fixtures/network-guard.ts), [tools/tests/test_e2e_network_guard.py](../../tools/tests/test_e2e_network_guard.py), 2026-12-14
(PR: pending). It was accepted on 2026-12-10 (owner).

## Decision

1. All specs of `freemocap-ui/e2e/` use one test fixture, `e2e/fixtures/network-guard.ts`. It refuses each HTTP and
   WebSocket request that goes outside the servers of the test.
2. Port 53117 is the real FreeMoCap server of the person. The guard always refuses it. `allowPort(53117)` throws, so the
   shutdown test of `server-stop.spec.ts` refuses it as its target.
3. A refused request fails its test. The message lists the requests.
4. The guard is a local proxy. Each browser, each context, the `request` fixture and each Electron window use it from
   their first request. It forwards only to a port that the test process listens on, or that the spec gives to
   `allowPort`.
5. `tools/tests/test_e2e_network_guard.py` fails when another file of `e2e/` imports Playwright.

## Reason

The UI talks to port 53117 by default. A test with a missing route sent its request to the server that the person used
at that time. A rule without a check did not prevent this.

## Consequences

- The guard does not see a request of Node code, for example `fetch` in a spec or in an Electron main process.
- The guard does not cover a program that a spec starts and that opens its own browser: `example.spec.ts` starts the
  UI observer `tools/hardware-ui.mjs` with its own server on a free port.
- The proxy sees only the host and the port of a WebSocket, not its path.

## Evidence

The first runs with the guard (Playwright 1.63.0, Electron 45.3.4, Windows 11, 2026-12-14) failed these tests. Each one
now has a route for the request:

| Spec | Refused requests |
|---|---|
| `calibration-default` (3 tests) | `GET /freemocap/recordings` on 53117 |
| `mocap-graph-settings` | `GET` of `recordings`, `blender/detect` and `onnx/model_files` on 53117 |
| `ui-refactor-surfaces` (3 pages) | `GET` of `recordings`, `ffmpeg/detect`, `blender/detect` and `microphone/detect` on 53117 |
| `ui-refactor-surfaces` (Electron) | `GET` of `recordings`, `ffmpeg/detect` and `microphone/detect`, and the WebSocket on 53117 |
| `tall-csv-export` | 5 icon and font files on 53218, where no server runs |

## Alternatives rejected

- `context.route`: it does not see a redirect or a request that a spec continues, and in Electron it starts after the
  first request.
- `webRequest` in the Electron main process, as skellycam ADR-8HHG does: each main file of a test needs its own hook.
  The proxy switches need none.
- Only a log of the refused requests: a leak stays hidden.
