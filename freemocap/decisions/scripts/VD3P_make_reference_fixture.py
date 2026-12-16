"""ADR-VD3P: write the output of the scalar engine on the shipped YAML mappings to the JSON fixture
`freemocap/tests/mapping/authored_mapping_reference.json`. The inputs come from a formula that the test repeats.

    python VD3P_make_reference_fixture.py <json file>

Run it with the old engine: export the package of commit e0c2dc5e with
`git archive e0c2dc5e freemocap | tar -x -C <base>`, set `PYTHONPATH=<base>`, and run from a folder outside the
checkout."""
import json
import sys
from pathlib import Path

import numpy as np

from freemocap.core.mapping.mapping_paths import HAND_MAPPING, MEDIAPIPE_HOLISTIC_BODY_MAPPING, RTMW_BODY_MAPPING
from freemocap.core.mapping.tracker_mapping import TrackerMapping


def inputs(count, frame):
    index = np.arange(count)[:, None]
    points = 100.0 * np.sin(1.3 * index + 0.7 * np.arange(3)[None, :] + 2.1 * frame)
    scores = 0.05 + 0.45 * (1.0 + np.sin(2.9 * index[:, 0] + 1.1 * frame))
    if frame == 2:
        points[:] = 0.0
    present = np.ones(count, bool) if frame != 1 else np.arange(count) % 5 != 0
    return points, scores, present


result = {}
for path in (RTMW_BODY_MAPPING, MEDIAPIPE_HOLISTIC_BODY_MAPPING, HAND_MAPPING):
    mapping = TrackerMapping.from_yaml(path)
    names = sorted(mapping._referenced_tracker_names())
    frames = []
    for frame in range(3):
        points, scores, present = inputs(len(names), frame)
        evidence = mapping.apply_with_quality(
            tracker_positions={n: points[i] for i, n in enumerate(names) if present[i]},
            tracker_quality={n: float(scores[i]) for i, n in enumerate(names) if present[i]},
        )
        frames.append({
            "landmarks": {n: [float(v) for v in p] for n, p in evidence.positions.items()},
            "quality": {n: float(q) for n, q in evidence.quality.items()},
        })
    result[path.stem] = frames
Path(sys.argv[1]).write_text(json.dumps(result, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
print({k: [len(f["landmarks"]) for f in v] for k, v in result.items()})
