# 00BA — The certify relay address comes from a variable or a git-ignored file, not from the source code

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
2026-12-15 (absorbed at landing; PR: pending). It was accepted on 2026-12-15 (owner).

## Decision

This decision changes the address rule of [ADR-5XXN](5XXN-hand-in-relay-and-test-mode.md) item 6 (R5). The other
items of [ADR-5XXN](5XXN-hand-in-relay-and-test-mode.md) stay.

1. **No address in the source code.** The tracked source code of freemocap holds no relay address.
2. **Order.** The server uses the first address of this list:
   1. the environment variable `FREEMOCAP_CERTIFY_RELAY_URL`, when it is set. An empty value means that the relay
      is off.
   2. the git-ignored file `freemocap/certify_relay_url.txt`. It holds only the address. The server removes the
      whitespace. An empty or missing file gives no address.
   3. no address. The relay is off, and the hand-in offers only the issue form.
3. **One reader.** Only `freemocap/certify_values.py` reads the file. It gives the address to
   `CertifyApp.relay_url`. The shared certify folders `freemocap/certify_app/` and `freemocap-ui/src/certify-app/`
   do not change ([ADR-3EPR](3EPR-shared-certify-folders-that-skellycam-copies.md)).
4. **Who writes the file.** A developer writes the file in a dev checkout. The installer build
   (`.github/workflows/build-installers-pyinstaller.yml`) writes it from the repository variable
   `CERTIFY_RELAY_URL` before PyInstaller runs. `freemocap.spec` puts it in the bundle next to
   `freemocap/certify_values.py`, so `Path(__file__).parent` finds it in a checkout and in the bundle.
5. **No variable.** A build with no variable `CERTIFY_RELAY_URL` succeeds with the relay off. It prints one line
   that says that the relay is off in this build.

## Reason

- The address names the account subdomain of the relay. A tracked file keeps it in the git history for ever.
- The address is not a secret: each installer holds it. A repository variable is enough, and the build log can show
  it.
- A fork or a build with no variable must still build. The issue form works with no relay.

## Consequences

- An official installer files nothing through the relay when its build has no variable `CERTIFY_RELAY_URL`.
  [open-work.md](../open-work.md) lists the setting of the variable before the release.
- A dev checkout with no file has the relay off. The developer writes the file, or sets the environment variable.

## Alternatives rejected

- **A GitHub secret.** The address is in each installer, so a secret protects nothing. A secret also hides the
  address in the build log.
- **A central off switch only (option C).** The relay answers `GET /health` with `enabled: false`. The owner wants
  it as well, later. It needs the address in the app first, so it does not replace this decision.

## Open work

[open-work.md](../open-work.md)
