
# SPECIAL INSTRUCTIONS FOR THE `/development` BRANCH

Recording storage and processing work starts with the maintained
[Recording contract](RECORDING_CONTRACT.md): folder ownership, per-run settings,
retention, compatibility, and reproducible validation.

## Run the prerelease from source and send the certify reports

These steps install the 2.0.0 prerelease from source. Then you send the certify reports of your system to us.
The systems are Windows x64, macOS on Apple Silicon (arm64) and Linux x86_64.
Each step for macOS and Linux is not verified [NV]
([ADR-W3V7](decisions/entries/W3V7-other-systems-only-through-certify.md)).

### 1. Install the tools

- [git](https://git-scm.com/downloads)
- [uv](https://github.com/astral-sh/uv?tab=readme-ov-file#installation). uv installs Python 3.13.18 itself.
- [Node.js](https://nodejs.org/en/download/) 22 or later with npm. CI uses Node.js 22. Node.js 26 also works on
  Windows.

### 2. Clone the repositories

Put all repositories in one folder, next to each other. On Windows, use a folder with a short path, for example
`C:mc`: some file paths in the install are longer than 260 characters. Run these commands in that folder:

```bash
git clone -b dom/sidecars-pipelines-jpegs https://github.com/domisjustanumber/freemocap
git clone -b dom/native-jpeg https://github.com/domisjustanumber/skellycam
git clone -b dom/sidecars-pipelines-jpegs https://github.com/domisjustanumber/skellytracker
git clone -b dom/deps_bump_and_certify https://github.com/domisjustanumber/skellyforge
git clone -b dom/deps-bump https://github.com/domisjustanumber/skellysync
git clone -b dom/mkv-videos https://github.com/domisjustanumber/freemocap_blender_addon
git clone https://github.com/freemocap/skellylogs utils/skellylogs
git clone https://github.com/freemocap/skellypings utils/skellypings
```

### 3. Install

```bash
cd freemocap
uv sync --locked
cd freemocap-ui
npm ci
```

Do not use `uv lock`, `uv sync` without `--locked` or `npm install`. They can change `uv.lock` or
`package-lock.json`. A changed lock file makes the certify report not valid as evidence.
A new file of your own in the `freemocap` folder or in one of its code folders also makes the report not valid.
Put your own files in `plans/` or `research/`.

### 4. Start the server and the UI

In a terminal, in the `freemocap` folder:

```bash
uv run --no-sync freemocap
```

The server starts on `http://localhost:53117`.
In a second terminal, in the `freemocap/freemocap-ui` folder:

```bash
npm run dev
```

An Electron window opens.

### 5. The first start

On a new system, the Certification dialog opens and locks the app. Click **Run quick checks** to run the start check.

- Windows: the camera check opens each connected camera, records a 3-second test clip and then deletes it. Close
  other camera apps first.
- macOS and Linux [NV]: the quick level opens no camera.

### 6. Send the report

In the Certification dialog, click **Submit report**. To see the file before it goes, click **View report** first.
If the app offers **Save file and open issue form**, click it. Then attach the saved file to the issue form.


### Intel Mac

This version does not support Intel Macs. On a Mac, it supports Apple Silicon (arm64) only.

## Build the FreeMoCap application
(NOTE - This is not necessary for development, and does not handle the Python server yet)
1. Change directory to the `freemocap/freemocap-ui` folder
   - `npm run build`
   - The build will be in the `freemocap/freemocap-ui/releases` folder
---
---
# STANDARD README CONTINUES BELOW
___
___
___
<p align="center">
    <img src="https://github.com/freemocap/freemocap/assets/15314521/da1af7fe-f808-43dc-8f59-c579715d6593" height="240" alt="Project Logo">
</p>


<h3 align="center">The FreeMoCap Project</h3>
<h4 align="center"> A free-and-open-source, hardware-and-software-agnostic, minimal-cost, research-grade, motion capture
system and platform for decentralized scientific research, education, and training</h2>


<p align="center">

<a href="https://doi.org/10.5281/zenodo.7233713">
    <img src="https://zenodo.org/badge/DOI/10.5281/zenodo.7233713.svg" alt=DOI-via-Zenodo.org>
  </a>

<a href="https://github.com/psf/black">
    <img alt="https://img.shields.io/badge/code%20style-black-000000.svg" src="https://img.shields.io/badge/code%20style-black-000000.svg">
  </a>

<a href="https://github.com/freemocap/freemocap/releases/latest">
        <img src="https://img.shields.io/github/release/freemocap/freemocap.svg" alt="Latest Release">
    </a>

<a href="https://github.com/freemocap/freemocap/blob/main/LICENSE">
        <img src="https://img.shields.io/badge/license-AGPL-blue.svg" alt="AGPLv3">
    </a>

<a href="https://github.com/freemocap/freemocap/issues">
        <img src="https://img.shields.io/badge/contributions-welcome-ff69b4.svg" alt="Contributions Welcome">
    </a>

<a href="https://github.com/psf/black">
    <img alt="https://img.shields.io/badge/code%20style-black-000000.svg" src="https://img.shields.io/badge/code%20style-black-000000.svg">
  </a>

<a href="https://discord.gg/SgdnzbHDTG">
    <img alt="Discord Community Server" src="https://dcbadge.vercel.app/api/server/SgdnzbHDTG?style=flat">
  </a>


</p>


https://user-images.githubusercontent.com/15314521/192062522-2a8d9305-f181-4869-a4b9-1aa068e094c9.mp4





--
## QUICKSTART

#### 0. Create a a Python 3.9 through 3.11 environment (python3.11 recommended)¶
#### 1. Install software via [pip](https://pypi.org/project/freemocap/#description):

```
pip install freemocap
```

#### 2. Launch the GUI by entering the command:

```
freemocap
```

####  3. A GUI should pop up that looks like this:

   <img width="1457" alt="image" src="https://github.com/freemocap/freemocap/assets/15314521/90ef7e7b-48f3-4f46-8d4a-5b5bcc3254b3">

#### 4. Have fun! It might break!  Work in Progress lol

#### 5. [Join the Discord and let us know how it went!](https://discord.gg/nxv5dNTfKT)



___
## Install/run from source code (i.e. the code in this repo)

For the 2.0.0 prerelease, use the steps in
[Run the prerelease from source and send the certify reports](#run-the-prerelease-from-source-and-send-the-certify-reports).

This repo's dependencies (`skellytracker`, `skellycam`, etc.) are pulled from
private git repos via [`uv`](https://github.com/astral-sh/uv), so `conda` +
`pip install -e .` will not work here — use `uv` instead:

1) Install `uv`
   - https://github.com/astral-sh/uv?tab=readme-ov-file#installation

2) Clone the repository

```bash
git clone https://github.com/freemocap/freemocap
```

3) Navigate into the newly cloned/downloaded `freemocap` folder

```bash
cd freemocap
```

4) Create a virtual environment

```bash
uv venv
```

5) Install dependencies

```bash
uv sync
```

This installs `skellytracker` with the CPU ONNX Runtime on every system; GPU
execution providers come from skellytracker's EP packs at runtime.
The dependencies are declared in `pyproject.toml` and locked in `uv.lock`.
Auto uses skellytracker's recommendation for this computer; an explicit choice
is passed to skellytracker as is. An EP saved by an earlier FreeMoCap version is
replaced by the key skellytracker suggests, or by Auto, with a notice.
See [GPU & ONNX Setup](freemocap-docs/docs/guides/gpu-setup.mdx).

The **Realtime processing** toolbar button starts and stops processing. During
startup it shows the current stage and a spinner; click it to cancel startup.
The button turns green when processing is ready and offers retry after a failure.
Errors appear in the application's error banner. Startup updates use the existing
WebSocket progress subscription, with no recurring HTTP status polling.
Camera images stream as soon as capture produces them. The same stream adds
matched processing results when available; a processing delay or failure returns
to raw preview, clearing old overlays without restarting capture.

6) Launch the Python server

```bash
uv run python freemocap/__main__.py
```

The server starts on `http://localhost:8005`.

7) In a separate terminal, launch the React/Electron GUI (requires
   [Node.js](https://nodejs.org/en/download/)):

```bash
cd freemocap-ui
npm install
npm run dev
```

An Electron window should pop up with the FreeMoCap GUI!

___

## Documentation

Our documentation is hosted at: https://docs.freemocap.org/

The public Docusaurus site lives in https://github.com/freemocap/freemocap.github.io.
Core architecture documentation lives in `freemocap-docs/docs/` in this repository.
The integrated server contract is documented in `freemocap-docs/docs/architecture/api-boundary.mdx`.

___



### Contribution Guidelines

Please read our contribution doc: [CONTRIBUTING.md](CONTRIBUTING.md)


## Related

[//]: # (* [project-name]&#40;#&#41; - Project description)

## Maintainers

* [Jon Matthis](https://github.com/jonmatthis)
* [Endurance Idehen](https://github.com/endurance)

## License

This project is licensed under the APGL License - see the [LICENSE](LICENSE) file for details.

If the AGPL does not work for your needs, we are happy to discuss terms to license this software to you with a different
agreement at a price point that increases exponentially as you
move [spiritually](https://www.gnu.org/philosophy/open-source-misses-the-point.en.html) away from the `AGPL`
