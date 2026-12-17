# script-purpose: local-study (the time of AlignmentEvidence.collect on the system of the author)
"""ADR-VD3P: `AlignmentEvidence.collect` on one fixed input of 600 frames, with its time in 5 runs after a warm-up.

Mode `record` stores the evidence, mode `compare` compares the evidence with the stored one.

    python VD3P_alignment_baseline.py record|compare <pickle file>

Run `record` with the old engine: export the package of commit e0c2dc5e with
`git archive e0c2dc5e freemocap | tar -x -C <base>`, set `PYTHONPATH=<base>`, and run from a folder
outside the checkout. Run `compare` with the current code and no `PYTHONPATH`.
"""
import pickle
import sys
import time
from pathlib import Path

import numpy as np
from skellyforge.core.biomechanics.alignment_definition import AlignmentDefinition

from freemocap.core.reconstruction.alignment_evidence import AlignmentEvidence, AlignmentEvidenceRequest
from freemocap.core.skeletons.standard_human_skeleton import build_standard_human_bundle
from freemocap.core.tasks.mocap.tracker_mappings import tracker_keypoint_names
from freemocap.tools.generate_tracker_mapping_ratios import _TRACKER_STANDINS

OUT = Path(sys.argv[2])
FRAMES = 600


def request():
    bundle = build_standard_human_bundle(detector_type="rtmpose")
    names = tracker_keypoint_names("rtmpose")
    rest = bundle.rest_pose.landmark_positions
    rng = np.random.default_rng(4242)
    frame = []
    for name in names:
        landmark = _TRACKER_STANDINS.get(name)
        if landmark is None and "/" in name:
            short = name.split("/", 1)[1]
            side = name.split("_", 1)[0] if name.startswith(("left_", "right_")) else None
            for candidate in (short, f"{side}_{short}" if side else short):
                if candidate in rest:
                    landmark = candidate
                    break
        frame.append(rest[landmark].array * 1700.0 if landmark else rng.normal(size=3) * 50.0)
    frame = np.stack(frame)
    times = np.arange(FRAMES) / 30.0
    angles = 0.3 * np.sin(times)
    positions = np.empty((FRAMES, len(names), 3))
    for f, a in enumerate(angles):
        c, s = np.cos(a), np.sin(a)
        rotation = np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]])
        positions[f] = frame @ rotation.T + [100.0 * f / FRAMES, 0.0, 0.0]
    positions += rng.normal(size=positions.shape) * 2.0
    quality = rng.uniform(0.2, 1.0, size=(FRAMES, len(names)))
    quality[rng.uniform(size=quality.shape) < 0.1] = 0.0
    positions[quality == 0] = np.nan
    return AlignmentEvidenceRequest(
        bundle=bundle, definition=AlignmentDefinition.from_default_human(skeleton=bundle.skeleton),
        timestamps_seconds=times, keypoint_names=names, positions=positions, quality=quality, minimum_quality=0.5,
    )


def flat(evidence):
    rows = {}
    for track in evidence.body_tracks:
        for field in ("world_from_body", "origins", "quality"):
            rows[(track.segment_name, field)] = np.asarray(getattr(track, field), dtype=float)
    for track in evidence.foot_contacts:
        for field in ("positions", "quality"):
            rows[(track.landmark_name, field)] = np.asarray(getattr(track, field), dtype=float)
    return rows


def timed(req):
    AlignmentEvidence.collect(request=req)  # warm-up
    runs = []
    for _ in range(5):
        start = time.perf_counter()
        evidence = AlignmentEvidence.collect(request=req)
        runs.append(time.perf_counter() - start)
    print(f"collect over {FRAMES} frames, 5 runs: median {np.median(runs)*1e3:.1f} ms, "
          f"min {min(runs)*1e3:.1f}, max {max(runs)*1e3:.1f} ms; "
          f"{np.median(runs)/FRAMES*1e3:.3f} ms/frame")
    return evidence


if __name__ == "__main__":
    req = request()
    evidence = flat(timed(req))
    print("nonzero region quality samples:", {k[0]: int((v > 0).sum()) for k, v in evidence.items() if k[1] == "quality"})
    if sys.argv[1] == "record":
        OUT.write_bytes(pickle.dumps(evidence))
    else:
        baseline = pickle.loads(OUT.read_bytes())
        assert baseline.keys() == evidence.keys()
        worst = 0.0
        for key, value in baseline.items():
            assert np.array_equal(np.isnan(value), np.isnan(evidence[key])), key
            diff = np.nanmax(np.abs(value - evidence[key])) if np.isfinite(value).any() else 0.0
            worst = max(worst, float(diff))
        print("max abs difference against the scalar baseline:", worst)
