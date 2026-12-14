# 4NB7 — Ping contents: install kind, CPU and GPU models, detected cameras and an environment opt-out

**Status:** accepted, 2026-12-14 (owner; the grilling of the review of the pings, Q1 to Q12).

## Decision

1. **Start ping.** `app_opened` keeps its fields and adds `install_kind`, `cpu_name` and `gpus`
   (Q1, Q3, Q4, Q5). `cpu_name` and `gpus` come from `probe_host()` of skellytracker.
2. **GPU fields.** Each GPU sends `vendor`, `name`, `vram_total_gb` (rounded to 0.1 GB, `null` on a
   GPU with unified memory) and `is_integrated`. A software adapter is not sent. No UUID, PCI bus or
   subsystem id, LUID or driver version is sent (Q5).
3. **Install kind.** Electron sets `FREEMOCAP_INSTALL_KIND` when it starts the server: `windows-exe`,
   `windows-zip`, `macos`, `linux-appimage`, `linux-deb`, `linux-snap`, `linux-flatpak` or
   `source`. With no value from Electron, the server sends `server-zip` when
   `freemocap_install_kind.txt` is next to its executable, `server-only` when it is frozen with no
   such file, and `source` when it is not frozen. A value not in this list is sent as `unknown`
   (Q1, Q11).
4. **Server zip marker.** The release workflow writes `server-zip` into
   `freemocap_install_kind.txt` in each server folder before it makes the server zip. The installers
   do not get the file (Q11).
5. **No offline flag.** The ping does not tell an offline build apart (Q2).
6. **Cameras.** freemocap sends one `cameras_detected` event in each launch, after the first camera
   detection or camera group apply that finds a camera. A USB camera sends `vendor_id`,
   `product_id`, `name`, `usb_link`, `backend` and `virtual`. A camera with no USB ids sends
   `backend` and `virtual` only. No path, serial or camera id is sent (Q9, Q10).
7. **skellycam.** skellycam's own ping does not change (Q6).
8. **Timestamp.** The client sends `timestamp` only; `timestamp_iso8601` is removed in skellypings
   (Q8).
9. **Opt-out without the UI.** `FREEMOCAP_TELEMETRY=0` turns the pings off. When the pings are on,
   the server logs one line at startup that says so and how to turn them off (Q12).
10. **Privacy page.** The privacy page of freemocap.github.io lists each new field, the environment
    opt-out and the startup line, from the first release that sends them (Q7).

## Reason

The owner wants to count install types (the server zips included), the CPU and GPU models in use and
the popular camera models. The Electron app knows its own package type, and a build-time stamp
cannot, because one folder makes all the Linux packages. A server that runs alone gets no opt-out
checkbox, so it needs a variable and a visible notice. The camera list waits for a detection, because
the start ping goes out before any detection and a camera read can be slow.

## Alternatives rejected

- A build-time stamp for the install kind: the AppImage, deb, snap and Flatpak come from one folder.
- Cameras in the start ping: no detection has run at that time.
- A camera name for a camera with no USB ids: a phone camera name can hold its owner's name.
- An offline-build flag: the owner does not need it (Q2).
