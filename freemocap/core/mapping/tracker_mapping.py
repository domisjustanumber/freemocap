"""Four-form tracker→standard-human landmark mapping.

A ``TrackerMapping`` loads a YAML file that defines, for each standard-human
landmark, how to hydrate its position from the tracker's keypoints.
Four forms are supported::

    string    →  1:1 passthrough  ``left_elbow: "left_elbow"``
    list      →  unweighted mean  ``pelvis_origin: ["left_hip", "right_hip"]``
    dict      →  weighted sum     ``head_center: {left_ear: 0.5, right_ear: 0.5}``
    dict      →  anatomical_offset  off-surface joint center via local frame
                  (detected by ``form: anatomical_offset`` key)

Every standard-human landmark is produced this way — including computed ones
like ``head_center`` and ``pelvis_origin``, whose mapping is a list or dict,
and off-surface joint centers like the sternoclavicular and glenohumeral
joints, whose mapping is an ``anatomical_offset``.

This class reads and checks a mapping. ``PreparedTrackerMapping`` applies it::

    mapping = TrackerMapping.from_yaml(Path("rtmw_body_to_standard_human.yaml"))
    plan = PreparedTrackerMapping.prepare(mapping, tracker_names=names)
    landmarks = plan.apply(tracker_names=names, positions=positions)

anatomical_offset form
----------------------
Places a joint center that sits *off* the marked surface — the anterior
sternoclavicular joint (clavicle base), glenohumeral joint, hip joint
centers.  These are real and required; the three convex forms (string,
list, dict) cannot produce a point outside the tracker keypoints' convex hull.

The form is deterministic and subject-scaled — no runtime fitting.
It is a dict with these keys::

    form: anatomical_offset
    origin: [keypoint, ...]              # mean → frame origin
    frame:
      <axis_name>:
        from: keypoint | [keypoint, ...]
        to:   keypoint | [keypoint, ...]
        kind: exact | approximate
      <axis_name>:
        ...
    offset: { <axis_name>: ratio, ... }  # ratios of reference_length
    reference_length:                    # a span measured on the frame's own keypoints
      from: keypoint | [keypoint, ...]
      to:   keypoint | [keypoint, ...]

Exactly TWO frame axes must be defined: one ``exact`` and one
``approximate``.  The third axis is computed via right-handed cross
product.  The offset vector is assembled in the frame's basis and
scaled by ``reference_length`` (computed from the current frame's
keypoints, so it scales with the subject).
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from freemocap.core.mapping.canonical_mapping_expansion import expand_prefixed_mapping

# ---------------------------------------------------------------------------
# Mapping forms
# ---------------------------------------------------------------------------

MappingEntry = str | list[str] | dict[str, float] | dict[str, Any]


@dataclass(frozen=True, slots=True)
class TrackerMappingSnapshot:
    entries: dict[str, MappingEntry]
    prefix: str | None
    known_tracker_keypoints: tuple[str, ...] | None
    passthrough: bool

    def restore(self) -> TrackerMapping:
        return TrackerMapping(entries=deepcopy(self.entries), prefix=self.prefix,
            known_tracker_keypoints=set(self.known_tracker_keypoints) if self.known_tracker_keypoints is not None else None,
            passthrough_keypoints_as_landmarks=self.passthrough)

PASSTHROUGH_KEY = "passthrough_keypoints_as_landmarks"
"""The whole file, for an object whose markers ARE its landmarks.

A charuco board has no anatomy to map onto: corner 7 is corner 7. Authoring a line per
marker would be duplication with a chance of typos, and it would have to be regenerated
every time a board size changed. The flag says "every keypoint is a landmark of the same
name" once, and is the reusable answer for any simple tracked object.
"""


# ---------------------------------------------------------------------------
# anatomical_offset internal types
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _FrameAxisDef:
    """Definition of one axis in an anatomical frame."""

    name: str  # axis name from the YAML (e.g. "up", "lateral", "anterior")
    from_keypoints: list[str]
    to_keypoints: list[str]
    kind: str  # "exact" | "approximate"


@dataclass(frozen=True)
class _AnatomicalOffsetDef:
    """Parsed anatomical_offset mapping entry."""

    landmark_name: str
    origin_keypoints: list[str]
    axes: list[_FrameAxisDef]  # exactly 2: one exact, one approximate
    offset_ratios: dict[str, float]  # axis_name → ratio
    reference_length_from: list[str]
    reference_length_to: list[str]


# ---------------------------------------------------------------------------
# TrackerMapping
# ---------------------------------------------------------------------------


class TrackerMapping:
    """Load and check a tracker→standard-human landmark mapping.

    Parameters
    ----------
    entries : dict
        Mapping from standard-human landmark name to its definition
        (string, list of strings, dict of name→weight pairs, or
        dict with ``form: anatomical_offset``).  Keys are landmark names;
        values name the tracker keypoints used to hydrate them.
    prefix : str or None
        If set, strip this prefix from tracker keypoint names before
        looking them up.
    known_tracker_keypoints : set of str or None
        The set of tracker keypoint names the tracker actually produces.
        When provided, every tracker-side name this mapping references is
        checked against it at load time and a name the tracker NEVER
        produces raises.  A keypoint missing THIS frame (occlusion) is
        still a silent skip at apply time.
    """

    def __init__(
        self,
        entries: dict[str, MappingEntry],
        prefix: str | None = None,
        known_tracker_keypoints: set[str] | None = None,
        passthrough_keypoints_as_landmarks: bool = False,
    ) -> None:
        self._entries: dict[str, MappingEntry] = {}
        self._anatomical_offsets: dict[str, _AnatomicalOffsetDef] = {}
        self._prefix = prefix or ""
        self._passthrough = passthrough_keypoints_as_landmarks

        if self._passthrough:
            if entries:
                raise ValueError(
                    "a pass-through mapping declares that every keypoint IS a landmark, so "
                    "it cannot also list entries - got "
                    f"{sorted(entries)[:8]}. Drop either the flag or the entries."
                )
            if not known_tracker_keypoints:
                raise ValueError(
                    "a pass-through mapping produces exactly the keypoints its tracker "
                    "emits, so it needs `known_tracker_keypoints` to be able to say what "
                    "it produces. Without them it could only answer at apply time, and "
                    "callers that must decide up front (which landmarks are measured, "
                    "which segments may set the model scale) would have nothing to read."
                )
            self._passthrough_landmark_names = frozenset(
                self._strip_prefix(name) for name in known_tracker_keypoints
            )

        for landmark_name, entry in entries.items():
            if isinstance(entry, str):
                self._entries[landmark_name] = entry
            elif isinstance(entry, list):
                if len(entry) == 0:
                    raise ValueError(
                        f"List mapping for '{landmark_name}' is empty"
                    )
                self._entries[landmark_name] = tuple(entry)
            elif isinstance(entry, dict):
                if entry.get("form") == "anatomical_offset":
                    self._anatomical_offsets[landmark_name] = (
                        _parse_anatomical_offset(landmark_name, entry)
                    )
                else:
                    if len(entry) == 0:
                        raise ValueError(
                            f"Dict mapping for '{landmark_name}' is empty"
                        )
                    self._entries[landmark_name] = dict(entry)
            else:
                raise TypeError(
                    f"Mapping entry for '{landmark_name}' must be str, "
                    f"list, or dict, got {type(entry).__name__}"
                )

        if known_tracker_keypoints is not None:
            offenders = sorted(
                self._referenced_tracker_names() - known_tracker_keypoints
            )
            if offenders:
                raise ValueError(
                    "mapping references tracker keypoints the tracker "
                    "never produces: " + ", ".join(offenders)
                )

        self._snapshot = TrackerMappingSnapshot(entries=deepcopy(entries), prefix=prefix,
            known_tracker_keypoints=tuple(sorted(known_tracker_keypoints)) if known_tracker_keypoints is not None else None,
            passthrough=passthrough_keypoints_as_landmarks)

    def mapping_snapshots(self) -> tuple[TrackerMappingSnapshot, ...]:
        """Validated authored inputs, independent of files and evaluation caches."""
        return (deepcopy(self._snapshot),)

    def _strip_prefix(self, name: str) -> str:
        """A tracker-side name with this mapping's prefix removed, if it carries one."""
        if self._prefix and name.startswith(self._prefix):
            return name[len(self._prefix):]
        return name

    @property
    def is_passthrough(self) -> bool:
        """Whether every tracked keypoint is a landmark of the same name."""
        return self._passthrough

    @property
    def directly_measured_landmark_names(self) -> frozenset[str]:
        """The landmarks this mapping MEASURES, as opposed to constructs.

        Every non-offset form — a passthrough, a mean of keypoints, a weighted sum — is an
        affine combination of measured keypoints with constant coefficients, so it carries
        the subject's real geometry: the distance between two of them is a distance on the
        subject.  An ``anatomical_offset`` is not.  It places a landmark at
        ``ratio x reference_length`` along an authored direction, so the distance between
        two of them is an authored ratio times a span already measured elsewhere — the
        template quoting itself back.

        The distinction matters to anything inferring the subject's SIZE from the mapped
        landmarks (SkellyForge's body-scale fit): constructed landmarks are near
        noise-free, so a consistency-weighted estimator would rank them as its best
        evidence, which is exactly backwards.  They are perfectly good POSITIONS; they are
        not independent evidence about scale.

        A pass-through mapping measures everything: its landmarks ARE its keypoints, so
        there is nothing constructed to exclude.
        """
        if self._passthrough:
            return self._passthrough_landmark_names
        return frozenset(self._entries)

    def _referenced_tracker_names(self) -> set[str]:
        """Every tracker-side name referenced by this mapping (prefix applied).

        Includes the ``reference_length`` from/to keypoints of every
        ``anatomical_offset`` — those are ordinary tracker keypoints and are
        checked against ``known_tracker_keypoints`` like any other.
        """
        names: set[str] = set()
        prefix = self._prefix
        for entry in self._entries.values():
            if isinstance(entry, str):
                names.add(prefix + entry)
            elif isinstance(entry, (tuple, dict)):
                names.update(prefix + n for n in entry)
        for offset_def in self._anatomical_offsets.values():
            names.update(
                prefix + n for n in offset_def.origin_keypoints
            )
            for axis in offset_def.axes:
                names.update(prefix + n for n in axis.from_keypoints)
                names.update(prefix + n for n in axis.to_keypoints)
            names.update(
                prefix + n for n in offset_def.reference_length_from
            )
            names.update(
                prefix + n for n in offset_def.reference_length_to
            )
        return names

    # ------------------------------------------------------------------
    # Factory
    # ------------------------------------------------------------------

    @classmethod
    def from_yaml(
        cls,
        yaml_path: Path,
        *,
        prefix: str | None = None,
        known_tracker_keypoints: set[str] | None = None,
    ) -> TrackerMapping:
        """Load a mapping from a YAML file."""
        with open(yaml_path, "r", encoding="utf-8") as fh:
            data = yaml.safe_load(fh)
        if not isinstance(data, dict):
            raise TypeError(
                f"Mapping YAML must be a dict at top level, "
                f"got {type(data).__name__}"
            )
        entries = dict(expand_prefixed_mapping(data))
        passthrough = bool(entries.pop(PASSTHROUGH_KEY, False))
        return cls(
            entries=entries,
            prefix=prefix,
            known_tracker_keypoints=known_tracker_keypoints,
            passthrough_keypoints_as_landmarks=passthrough,
        )

    # ------------------------------------------------------------------
    # Introspection
    # ------------------------------------------------------------------

    @property
    def landmark_names(self) -> list[str]:
        """The standard-human landmark names this mapping produces, in order."""
        names: list[str] = list(self._entries.keys())
        names.extend(self._anatomical_offsets.keys())
        return names

    @property
    def tracker_names(self) -> list[str]:
        """Tracker keypoint names referenced by this mapping (with prefix)."""
        names: list[str] = []
        prefix = self._prefix
        for entry in self._entries.values():
            if isinstance(entry, str):
                names.append(prefix + entry)
            elif isinstance(entry, (tuple, dict)):
                names.extend(prefix + n for n in entry)
        for offset_def in self._anatomical_offsets.values():
            names.extend(
                prefix + n for n in offset_def.origin_keypoints
            )
            for axis in offset_def.axes:
                names.extend(prefix + n for n in axis.from_keypoints)
                names.extend(prefix + n for n in axis.to_keypoints)
        return names

    def __repr__(self) -> str:
        n_entries = len(self._entries)
        n_offsets = len(self._anatomical_offsets)
        parts = [f"{n_entries} basic entries"]
        if n_offsets:
            parts.append(f"{n_offsets} anatomical_offsets")
        if self._prefix:
            parts.append(f"prefix='{self._prefix}'")
        return f"TrackerMapping({', '.join(parts)})"


# ═══════════════════════════════════════════════════════════════════════
# anatomical_offset: parsing
# ═══════════════════════════════════════════════════════════════════════


def _parse_anatomical_offset(
    landmark_name: str, entry: dict[str, Any]
) -> _AnatomicalOffsetDef:
    """Parse and validate an ``anatomical_offset`` mapping entry."""
    _err = lambda msg: _mapping_error(landmark_name, msg)

    origin = entry.get("origin")
    if not isinstance(origin, list) or len(origin) == 0:
        raise _err("'origin' must be a non-empty list of keypoint names")

    frame = entry.get("frame")
    if not isinstance(frame, dict):
        raise _err("'frame' must be a dict of axis definitions")

    axes: list[_FrameAxisDef] = []
    for axis_name, axis_def in frame.items():
        if not isinstance(axis_def, dict):
            raise _err(f"frame axis '{axis_name}' must be a dict")
        kind = axis_def.get("kind")
        if kind not in ("exact", "approximate"):
            raise _err(
                f"axis '{axis_name}' kind must be 'exact' or "
                f"'approximate', got {kind!r}"
            )
        from_kps = _normalize_keypoint_list(axis_def.get("from"))
        to_kps = _normalize_keypoint_list(axis_def.get("to"))
        if not from_kps or not to_kps:
            raise _err(
                f"axis '{axis_name}' must have non-empty 'from' and 'to'"
            )
        axes.append(
            _FrameAxisDef(
                name=axis_name,
                from_keypoints=from_kps,
                to_keypoints=to_kps,
                kind=kind,
            )
        )

    if len(axes) != 2:
        raise _err(f"exactly 2 frame axes required, got {len(axes)}")
    kinds = {ax.kind for ax in axes}
    if kinds != {"exact", "approximate"}:
        raise _err(
            f"must have one 'exact' and one 'approximate' axis, "
            f"got {sorted(kinds)}"
        )

    offset = entry.get("offset")
    if not isinstance(offset, dict) or len(offset) == 0:
        raise _err(
            "'offset' must be a non-empty dict of axis_name -> ratio"
        )
    offset_ratios: dict[str, float] = {}
    for axis_name, ratio in offset.items():
        if not isinstance(ratio, (int, float)):
            raise _err(
                f"offset ratio '{axis_name}' must be a number, "
                f"got {type(ratio).__name__}"
            )
        offset_ratios[axis_name] = float(ratio)
    # A frame has three axes: the two declared ones and one implicit third axis.
    undeclared = sorted(set(offset_ratios) - {axis.name for axis in axes})
    if len(undeclared) > 1:
        raise _err(
            f"offset names {undeclared} beyond the declared frame axes; "
            "at most one offset component may name the implicit third axis"
        )

    ref_len = entry.get("reference_length")
    if not isinstance(ref_len, dict):
        raise _err(
            "'reference_length' must be a mapping with 'from' and 'to' keypoint "
            f"lists (the span it scales by), got {type(ref_len).__name__}"
        )
    ref_from = _normalize_keypoint_list(ref_len.get("from"))
    ref_to = _normalize_keypoint_list(ref_len.get("to"))
    if not ref_from or not ref_to:
        raise _err(
            "'reference_length' must have non-empty 'from' and 'to' keypoint lists"
        )

    return _AnatomicalOffsetDef(
        landmark_name=landmark_name,
        origin_keypoints=origin,
        axes=axes,
        offset_ratios=offset_ratios,
        reference_length_from=ref_from,
        reference_length_to=ref_to,
    )


def _mapping_error(landmark_name: str, detail: str) -> ValueError:
    return ValueError(
        f"anatomical_offset '{landmark_name}': {detail}"
    )


def _normalize_keypoint_list(value: Any) -> list[str]:
    """Normalize a keypoint or list of keypoints to a list."""
    if value is None:
        return []
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [str(v) for v in value]
    return [str(value)]
