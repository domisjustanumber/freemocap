"""The adapter of freemocap for the suites of skellyspecs (its implementer-guide.md)."""

import json
import runpy
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def certify_templates():
    return ROOT / "certify-templates.toml"


def certify_reason_codes():
    tool = runpy.run_path(str(ROOT / "tools" / "certify_reason_codes.py"))
    return tool["reason_codes"]((ROOT / tool["SOURCE"]).read_text(encoding="utf-8"))


def certify_reports():
    """One quick run that passes and one with failed checks, with stand-ins for the child processes, Blender and the preview."""
    from freemocap import certification

    session = ("pass", None, None, None)
    passed = {"_spawn_imports": ({"failed": [], "from_bundle": None}, None), "_blender": ("not-run", "not-installed", {"found": False}),
              "_preview_payload": ("record-only", None, None), "_posthoc": session, "_realtime": session}
    failed = {**passed, "_spawn_imports": ({"failed": ["cv2"], "errors": [{"error": "ImportError"}], "from_bundle": None}, None),
              "_data_folder": certification._raised(PermissionError(13, "x"), stage="write"),
              "_posthoc": ("fail", "crashed", None, {"exit_code": -11})}
    reports = []
    for stand_ins in (passed, failed):
        with pytest.MonkeyPatch.context() as patch, tempfile.TemporaryDirectory() as folder:
            patch.setenv("FREEMOCAP_BASE_FOLDER", folder)
            for name, answer in stand_ins.items():
                patch.setattr(certification, name, lambda *args, answer=answer, **kwargs: answer)
            reports.append(certification.certify("quick"))
    return reports


def write_annotated_videos(folder: Path, run_id: int) -> None:
    import cv2
    import numpy as np
    from skellycam.core.take_recorder import sidecar

    from freemocap.core.pipeline.posthoc.annotated_take_video import AnnotatedTakeVideo, camera_sidecar_path

    for camera in json.loads((folder / "recording_manifest.json").read_text(encoding="utf-8"))["cameras"]:
        video = folder / camera["video"]
        rows = [row for row in sidecar.read_strict(camera_sidecar_path(video)).rows if row.byte_offset is not None]
        data = video.read_bytes()
        images = [cv2.imdecode(np.frombuffer(data, np.uint8, row.byte_size, row.byte_offset), cv2.IMREAD_COLOR) for row in rows]
        height, width = images[0].shape[:2]
        output = AnnotatedTakeVideo(recording_path=folder, camera_video=video, camera_sidecar=camera_sidecar_path(video),
                                    run_id=run_id, width=width, height=height)
        try:
            for image in images[:-1]:
                output.add(cv2.circle(image, (width // 2, height // 2), 5, (0, 255, 0), -1))
            output.add(None)
            output.publish()
        finally:
            output.close()
