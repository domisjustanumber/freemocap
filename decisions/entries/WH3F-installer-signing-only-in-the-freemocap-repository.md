# WH3F — Installer signing only in the FreeMoCap repository

**Status:** accepted, 2026-12-14 (owner). The rules are in the workflow
`.github/workflows/build-installers-pyinstaller.yml`. No absorb document states them.

## Decision

1. **Signed builds.** The installer workflow signs the Windows and macOS builds only when the repository is
   `freemocap/freemocap`. These steps run only there: the check of the signing secrets of each system, the install of
   the macOS certificate, the signature of the server bundle, the signature of the Windows installer and the
   notarization of the macOS app.
2. **Unsigned builds.** In each other repository, for example a fork, the workflow builds each system without a
   signature. On macOS, `CSC_IDENTITY_AUTO_DISCOVERY` is `false`, and electron-builder does not sign or notarize the
   app.
3. **Signing action.** The workflow keeps `azure/trusted-signing-action` at its pinned commit. A fork that runs the
   workflow allows this action in its Actions settings, because GitHub checks each action of a workflow file before a
   job starts.
4. **Missing secrets.** In `freemocap/freemocap`, a missing signing secret still stops the build.

## Reason

- The owner's fork makes only unsigned builds. It has none of the signing secrets.
- Before this entry, a Windows or macOS build in a fork stopped at the check of the signing secrets.
- Item 3: an action that the allowed-actions list does not hold stops the whole run with `startup_failure`, also
  when the step does not run. The owner chose to allow the action in the fork, not to replace it. The pinned action
  keeps the release signing as it is.
- Item 4: an unsigned release of FreeMoCap must not go out because of a secret that is not set.

## Evidence

- Run `49358620993` of `agent/installer-build` at `3af38df` on 2026-12-14 ended with `startup_failure`. The fork did
  not allow `azure/trusted-signing-action`. **[RUN]**
- electron-builder 26.8.1 calls `notarizeIfProvided` only after it signs the app (`macPackager.js`). **[READ]**

## Alternatives rejected

- **Replace the action with script steps that call the signing module.** The fork could not test the signed path.
  The first signed run of FreeMoCap would be the test.
- **Unsigned builds in each repository when a secret is missing.** A release of FreeMoCap could go out unsigned.

## Open work

See [open-work.md](../open-work.md), "Installers".
