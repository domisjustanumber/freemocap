"""ADR-VD3P: the scalar mapping engine against the prepared engine, on each shipped mapping.

Mode `record` stores the output of the scalar engine on fixed-seed inputs with all points, absent points, NaN points
and degenerate frames, and with a name that no mapping reads. Mode `compare` maps the same inputs with the prepared
engine and prints the largest difference and each frame where the two engines differ.

    python VD3P_mapping_baseline.py record|compare <pickle file>

Run `record` with the old engine: export the package of commit e0c2dc5e with
`git archive e0c2dc5e freemocap | tar -x -C <base>`, set `PYTHONPATH=<base>`, and run from a folder
outside the checkout. Run `compare` with the current code and no `PYTHONPATH`.
"""
import pickle
import sys
from pathlib import Path

import numpy as np

from freemocap.core.mapping.composite_tracker_mapping import CompositeTrackerMapping
from freemocap.core.mapping.mapping_paths import HAND_MAPPING, MEDIAPIPE_HOLISTIC_BODY_MAPPING, RTMW_BODY_MAPPING
from freemocap.core.mapping.prepared_tracker_mapping import PreparedTrackerMapping
from freemocap.core.mapping.tracker_mapping import TrackerMapping
from freemocap.core.tasks.mocap.tracker_mappings import load_hand_only_mapping, load_standard_human_mapping

OUT = Path(sys.argv[2])
EXTRA = "extra/unused"


def mappings():
    return {
        "rtmw_body": TrackerMapping.from_yaml(RTMW_BODY_MAPPING),
        "mediapipe_body": TrackerMapping.from_yaml(MEDIAPIPE_HOLISTIC_BODY_MAPPING),
        "hand": TrackerMapping.from_yaml(HAND_MAPPING),
        "composite_rtmpose": load_standard_human_mapping("rtmpose"),
        "composite_mediapipe": load_standard_human_mapping("mediapipe"),
        "hand_only_left": load_hand_only_mapping("left"),
        "hand_only_right": load_hand_only_mapping("right"),
        "board_passthrough": TrackerMapping(entries={}, known_tracker_keypoints={f"c{i}" for i in range(12)},
                                            prefix="b:", passthrough_keypoints_as_landmarks=True),
        "zero_weights": TrackerMapping(entries={"z1": {"a": 1.0, "b": 0.0}, "z2": {"a": 0.0, "b": 0.0},
                                                "z3": {"a": 2.0, "b": -1.0}, "z4": {"a": 1.0, "b": -1.0}}),
    }


def parts(mapping):
    return mapping.mappings if isinstance(mapping, CompositeTrackerMapping) else (mapping,)


def axis(mapping):
    names = set()
    for part in parts(mapping):
        names |= part._referenced_tracker_names()
        if part.is_passthrough:
            names |= {part._prefix + n for n in part._passthrough_landmark_names}
    return tuple(sorted(names)) + (EXTRA,)


def cases(n):
    rng = np.random.default_rng(20261216)
    base = rng.normal(size=(40, n, 3)) * 100
    drop = rng.uniform(size=(40, n)) < 0.2
    out = {"full": (base.copy(), np.zeros((40, n), bool), False)}
    out["missing"] = (base.copy(), drop, False)
    out["nan"] = (base.copy(), drop, True)  # dropped points are present keys with NaN values
    degenerate = base.copy()
    degenerate[::5] = 0.0
    degenerate[1::5] = base[1::5, :1]  # all points equal: zero lengths
    out["degenerate"] = (degenerate, np.zeros((40, n), bool), False)
    scores = rng.uniform(0.01, 1.0, size=(40, n))
    return out, scores


def landmark_order(mapping):
    return tuple(name for part in parts(mapping) for name in part.landmark_names) if not any(
        p.is_passthrough for p in parts(mapping)) else None


def record():
    result = {}
    for key, mapping in mappings().items():
        names = axis(mapping)
        data, scores = cases(len(names))
        for case, (values, drop, nan) in data.items():
            frames = []
            for f in range(len(values)):
                points = {}
                for i, name in enumerate(names):
                    if drop[f, i]:
                        if nan:
                            points[name] = np.full(3, np.nan)
                        continue
                    points[name] = values[f, i]
                out = mapping.apply(points)
                quality = None
                if not nan:
                    quality = mapping.apply_with_quality(
                        tracker_positions=points,
                        tracker_quality={n: float(scores[f, names.index(n)]) for n in points}).quality
                frames.append(({k: v.copy() for k, v in out.items()}, quality))
            result[(key, case)] = frames
    OUT.write_bytes(pickle.dumps(result))
    print("recorded", len(result))


def compare():
    baseline = pickle.loads(OUT.read_bytes())
    worst = 0.0
    worst_q = 0.0
    notes = []
    for key, mapping in mappings().items():
        names = axis(mapping)
        plan = PreparedTrackerMapping.prepare(mapping, tracker_names=names)
        data, scores = cases(len(names))
        for case, (values, drop, nan) in data.items():
            points = np.where(drop[..., None], np.nan, values)
            batch = plan.apply_with_quality(tracker_names=names, positions=points, quality=scores)
            for f, (expected, quality) in enumerate(baseline[(key, case)]):
                actual = {n: batch.positions[f, i] for i, n in enumerate(batch.landmark_names) if batch.present[f, i]}
                finite_expected = {n: v for n, v in expected.items() if np.isfinite(v).all()}
                nan_kept = set(expected) - set(finite_expected)
                if nan_kept:
                    notes.append((key, case, f, "scalar NaN landmarks now absent", len(nan_kept)))
                if set(actual) != set(finite_expected):
                    notes.append((key, case, f, "PRESENCE DIFFERS", sorted(set(actual) ^ set(finite_expected))))
                for n, v in finite_expected.items():
                    if n in actual:
                        worst = max(worst, float(np.max(np.abs(actual[n] - v))))
                if quality is not None:
                    actual_q = {n: batch.quality[f, i] for i, n in enumerate(batch.landmark_names) if batch.present[f, i]}
                    if set(actual_q) != set(quality):
                        notes.append((key, case, f, "QUALITY KEYS DIFFER"))
                    for n in quality.keys() & actual_q.keys():
                        worst_q = max(worst_q, abs(float(actual_q[n]) - quality[n]))
    print("max abs position difference:", worst)
    print("max abs quality difference:", worst_q)
    summary = {}
    for note in notes:
        summary.setdefault((note[0], note[1], note[3]), 0)
        summary[(note[0], note[1], note[3])] += 1
    for k, v in sorted(summary.items()):
        print(k, "frames:", v)


if __name__ == "__main__":
    {"record": record, "compare": compare}[sys.argv[1]]()
