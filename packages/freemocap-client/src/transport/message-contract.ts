// transport/message-contract.ts
//
// The message-model contract: one Zod discriminated union over the five message
// kinds of the self-describing CBOR wire. Single source of truth for the wire's
// message shapes — the backend encodes to it (cbor2, message_model.py) and the
// frontend validates against it (cbor-x + Zod).
//
// The frame is a fully self-describing document: it carries the coordinate
// convention, the calibrated cameras, the model definitions (segments +
// landmarks), the per-frame model instances, the tracker observations, and the
// image — all in ONE message. A single frame decodes AND renders with zero
// prior state (there is no decode-vs-render split and no held descriptor).
//
// Envelope (every message): kind, version, timestamp, sequence — full names,
// never abbreviated. 'kind' is the discriminator. An unknown kind or an
// unsupported version is skipped + logged (fail soft — inbound data); a malformed
// payload for a KNOWN kind at a SUPPORTED version is a defect and throws.

import { z } from "zod";
import { WireLogRecordSchema } from "./log-record.js";

// ── Envelope ────────────────────────────────────────────────────────────
export const ENVELOPE = {
  version: z.number().int().nonnegative(),
  timestamp: z.number().finite(),
  sequence: z.number().int().nonnegative(),
} as const;

// ── Frame payload primitives ────────────────────────────────────────────

/** A segment's primary axis: the axis from its origin to its distal point
 *  (where the child connects, or the tip for a leaf). A signed basis axis name,
 *  or a normalized 3-vector. */
export const PrimaryAxisSchema = z.union([
  z.enum(["x", "y", "z", "-x", "-y", "-z"]),
  z.tuple([z.number(), z.number(), z.number()]),
]);
export type PrimaryAxis = z.infer<typeof PrimaryAxisSchema>;

export const CoordinateConventionSchema = z.object({
  units: z.string(),
  handedness: z.string(),
  up_axis: z.string(),
  forward_axis: z.string(),
  rotation_frame: z.string(),
  rotation_form: z.string(),
});

export const CameraIntrinsicsSchema = z.object({
  fx: z.number(),
  fy: z.number(),
  cx: z.number(),
  cy: z.number(),
  k1: z.number(),
  k2: z.number(),
  p1: z.number(),
  p2: z.number(),
});

export const CameraExtrinsicsSchema = z.object({
  quaternion_wxyz: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  translation: z.tuple([z.number(), z.number(), z.number()]),
});

/** How a live camera was matched to the loaded calibration. `unmatched` is a normal
 *  state, not an error - cameras get replugged and the calibration on hand often does not
 *  describe them. Such a camera still streams images and 2D overlays (its `image_size` is
 *  live and correct); it just carries no intrinsics/extrinsics and cannot be triangulated. */
export const CameraCalibrationMatchSchema = z.enum(["exact", "index", "geometry", "unmatched"]);
export type CameraCalibrationMatch = z.infer<typeof CameraCalibrationMatchSchema>;

/** The frame's `cameras` array describes EVERY live camera, not just the calibrated ones,
 *  so a consumer can tell "no calibration for this camera" apart from "not streaming".
 *  `intrinsics`/`extrinsics` are null exactly when `match_kind` is "unmatched". */
export const CalibratedCameraSchema = z.object({
  id: z.string(),
  index: z.number().int(),
  rotation: z.enum(["none", "clockwise_90", "rotate_180", "counterclockwise_90"]),
  image_size: z.tuple([z.number().int(), z.number().int()]),
  intrinsics: CameraIntrinsicsSchema.nullable(),
  extrinsics: CameraExtrinsicsSchema.nullable(),
  world_position: z.tuple([z.number(), z.number(), z.number()]),
  world_orientation: z.array(z.tuple([z.number(), z.number(), z.number()])),
  match_kind: CameraCalibrationMatchSchema,
  /** The calibration camera this one was bound to. Differs from `id` only when matched by
   *  index, which means the intrinsics may belong to a different physical camera. */
  calibration_camera_id: z.string().nullable(),
});

/** One segment of the DIMENSIONLESS model. `length_proportion` is the segment's length as
 *  a fraction of whatever the model's `scale_reference_name` names, so the same model
 *  describes any subject; multiply by the instance's `fitted_scale_mm` for millimetres, or
 *  prefer the per-frame SEGMENT_LENGTHS channel, which carries every segment's fitted
 *  length. */
export const RestSegmentSchema = z.object({
  name: z.string(),
  parent: z.string().nullable(),
  primary_axis: PrimaryAxisSchema,
  rest_orientation: z.tuple([z.number(), z.number(), z.number(), z.number()]), // wxyz
  length_proportion: z.number(),
  is_fully_specified: z.boolean(),
});
export type RestSegment = z.infer<typeof RestSegmentSchema>;

export const RestLandmarkSchema = z.object({
  name: z.string(),
  rest_position: z.tuple([z.number(), z.number(), z.number()]).optional(),
});
export type RestLandmark = z.infer<typeof RestLandmarkSchema>;

/** A named set of landmarks, with its colour already resolved from the model's tags.
 *  Colour resolution happens backend-side, so no client needs the palette and swapping
 *  the palette recolours every client at once. */
export const ModelLandmarkGroupSchema = z.object({
  name: z.string(),
  landmark_names: z.array(z.string()),
  color: z.string(),
});
export type ModelLandmarkGroup = z.infer<typeof ModelLandmarkGroupSchema>;

/** A named set of landmark EDGES a client should draw. Distinct from `connections`,
 *  which joins segment origins along the joint tree — these join landmarks, which is the
 *  only kind of edge a one-segment model (a charuco board) has. */
export const ModelConnectionGroupSchema = z.object({
  name: z.string(),
  pairs: z.array(z.tuple([z.string(), z.string()])),
  color: z.string(),
});
export type ModelConnectionGroup = z.infer<typeof ModelConnectionGroupSchema>;

const PresentationMaterialSchema = z.object({color: z.string().regex(/^#[0-9a-fA-F]{6}$/), opacity: z.number().finite().min(0).max(1)});
const AttachedSurfaceSchema = z.object({
  positions: z.array(z.number().finite()).min(9).max(30000).refine(v => v.length % 3 === 0),
  indices: z.array(z.number().int().nonnegative()).min(3).max(60000).refine(v => v.length % 3 === 0),
  material: PresentationMaterialSchema, double_sided: z.boolean(),
}).refine(surface => surface.indices.every(i => i < surface.positions.length / 3), 'Surface index out of bounds');
export const ModelDefinitionSchema = z.object({
  /** Original mesh frame survives object normalization; matrices are row-major 4x4. */
  object_geometry: z.object({
    feature_names: z.array(z.string()), segment_name: z.string(),
    source_mesh_units: z.string(), mesh_sha256: z.string().nullable(),
    reference_unit_mm: z.number().finite().positive(),
    object_to_segment_reference: z.array(z.number().finite()).length(16),
    source_mesh_to_segment_reference: z.array(z.number().finite()).length(16),
    segment_reference_to_source_mesh: z.array(z.number().finite()).length(16),
  }).optional(),
  tracker_connections: z.array(z.tuple([z.string(), z.string()])).optional(),
  model_id: z.string(),
  segments: z.array(RestSegmentSchema),
  landmarks: z.array(RestLandmarkSchema),
  connections: z.array(z.tuple([z.string(), z.string()])),
  landmark_groups: z.array(ModelLandmarkGroupSchema).default([]),
  landmark_connections: z.array(ModelConnectionGroupSchema).default([]),
  /** Static segment-local geometry. Absence explicitly preserves legacy presentation. */
  presentation: z.object({
    attached_lines: z.array(z.object({
      segment: z.string(), authored_length: z.number().finite().positive(),
      positions: z.array(z.number().finite()).min(6).max(7680).refine(values => values.length % 6 === 0),
      material: PresentationMaterialSchema.optional(),
      surfaces: z.array(AttachedSurfaceSchema).max(8).optional(),
    })),
    excluded_origin_edges: z.array(z.tuple([z.string(), z.string()])),
    excluded_bones: z.array(z.string()),
    connection_materials: z.array(z.object({group: z.string(), material: PresentationMaterialSchema})).optional(),
  }).optional(),
  /** What this model's `1.0` means: "body_height", "square_length". Lets a client label
   *  the fitted number without hardcoding which model it is looking at. */
  scale_reference_name: z.string().default("body_height"),
});
export type ModelDefinition = z.infer<typeof ModelDefinitionSchema>;

/** One index-keyed column block: kind + columns + data (packed float32
 *  little-endian bytes, columns by names, row-major). Segment/landmark channels
 *  are index-keyed against the model's ordered symbol tables (names omitted);
 *  tracker-keypoint + derived channels carry their names inline. camera_id is
 *  present only on per-camera overlay channels. */
export const ChannelBlockSchema = z.object({
  kind: z.string(),
  columns: z.array(z.string()),
  data: z.instanceof(Uint8Array),
  sample_status: z.instanceof(Uint8Array).optional(),
  status_labels: z.array(z.string()).optional(),
  camera_id: z.string().optional(),
  names: z.array(z.string()).optional(),
  // Full-resolution (rotated) image size of this channel's coordinate space,
  // present on per-camera overlay channels (independent of calibration).
  image_size: z.tuple([z.number().int(), z.number().int()]).optional(),
});
export type ChannelBlock = z.infer<typeof ChannelBlockSchema>;

/** One per-frame OCCURRENCE of a model. Two people are two instances of one model; a
 *  person and a charuco board are two models. The model is dimensionless, so the instance
 *  is where a size lives: `fitted_scale_mm` is this occurrence's fitted size in the unit
 *  its model names. Absent while nothing has measured it — which means "no size", not
 *  "assume a default". */
export const ModelInstanceSchema = z.object({
  instance_id: z.number().int(),
  model_id: z.string(),
  channels: z.array(ChannelBlockSchema),
  fitted_scale_mm: z.number().nullish(),
});
export type ModelInstance = z.infer<typeof ModelInstanceSchema>;

export const TrackerObservationSchema = z.object({
  tracker_id: z.string(),
  handedness: z.enum(["left", "right"]).optional(),
  detector_type: z.string(),
  model_id: z.string().nullable(),
  connection_groups: z.array(ModelConnectionGroupSchema).optional(),
  channels: z.array(ChannelBlockSchema),
});
export type TrackerObservation = z.infer<typeof TrackerObservationSchema>;

// ── Frame kind ──────────────────────────────────────────────────────────

export const PipelineDiagnosticsSchema = z.object({
  length_units: z.enum(['millimeters', 'pixels']),
  reprojection: z.array(z.object({
    source_ids: z.array(z.string()), point_names: z.array(z.string()),
    units: z.enum(['pixels', 'normalized']), columns: z.tuple([z.literal('error'), z.literal('observed'), z.literal('reconstructed'), z.literal('weight')]),
    dtype: z.literal('float32_le'), data: z.instanceof(Uint8Array),
  }).superRefine((block, context) => {
    if (block.data.byteLength !== block.source_ids.length * block.point_names.length * 4 * 4) {
      context.addIssue({code: z.ZodIssueCode.custom, message: 'Diagnostic byte length does not match its axes'});
    }
  })),
  rigid_body: z.record(z.string(), z.record(z.string(), z.object({
    measured_length: z.number().finite().nonnegative().optional(),
    reference_length: z.number().finite().nonnegative().optional(),
    residual: z.number().finite().optional(), reference_kind: z.string(),
  }))),
});
export type PipelineDiagnostics = z.infer<typeof PipelineDiagnosticsSchema>;

export const FrameMessageSchema = z.object({
  kind: z.literal("frame"),
  ...ENVELOPE,
  frame_number: z.number().int(),
  model_sequence: z.number().int(),
  convention: CoordinateConventionSchema,
  cameras: z.array(CalibratedCameraSchema),
  models: z.array(ModelDefinitionSchema),
  instances: z.array(ModelInstanceSchema),
  trackers: z.array(TrackerObservationSchema),
  // Opaque multi-camera JPEG blob (the SkellyCam frontend payload). Absent on
  // an image-less frame.
  image: z.instanceof(Uint8Array).optional(),
  diagnostics: PipelineDiagnosticsSchema.optional(),
});
export type FrameMessage = z.infer<typeof FrameMessageSchema>;

// ── Append / telemetry kinds ────────────────────────────────────────────

export const LogMessageSchema = z.object({
  kind: z.literal("log"),
  ...ENVELOPE,
  record: WireLogRecordSchema,
});

export const DetailedFramerateSchema = z.object({
  mean_frame_duration_ms: z.number(),
  mean_frames_per_second: z.number(),
  frame_duration_max: z.number(),
  frame_duration_min: z.number(),
  frame_duration_mean: z.number(),
  frame_duration_stddev: z.number(),
  frame_duration_median: z.number(),
  frame_duration_coefficient_of_variation: z.number(),
  calculation_window_size: z.number(),
  framerate_source: z.string(),
});

export const FramerateMessageSchema = z.object({
  kind: z.literal("framerate"),
  ...ENVELOPE,
  camera_group_id: z.string(),
  backend_framerate: DetailedFramerateSchema,
  frontend_framerate: DetailedFramerateSchema,
});

// EP certification state (F15). A null value is left out of the CBOR map, so nullable fields are optional here.
// `kind`, `state`, `result` and the codes are open strings: the server adds values without a client change.
const StartCheckResultSchema = z.object({
  package: z.string().optional(),
  result: z.string(),
  reason: z.string().optional(),
  reported_only: z.array(z.string()).optional(),
  camera_outcome: z.string().optional(),
  // `label`: the certify label of a camera that the check left wedged.
  cameras: z.array(z.object({name: z.string(), reason: z.string().optional(), label: z.string().optional()})).optional(),
});

const CertificationPairSchema = z.object({
  execution_provider: z.string(),
  device_key: z.string().optional(),
});

// One row of a full benchmark's progress; `state` is waiting, running, partly-done or done.
const CertificationRunRowSchema = z.object({
  name: z.string(),
  package: z.string(),
  execution_provider: z.string().optional(),
  device_key: z.string().optional(),
  state: z.string(),
  result: z.string().optional(),
  reason: z.string().optional(),
});

export const CertificationSchema = z.object({
  host: z.object({ name: z.string(), os: z.string() }),
  run: z.object({
    level: z.string(),
    items: z.array(CertificationPairSchema),
    state: z.string(),
    done: z.number().int(),
    total: z.number().int().optional(),
    seconds_estimate: z.number().optional(),
    package: z.string().optional(), // the package whose checks run now; a start check has no items
    // Level full only: one row per EP and GPU (skellytracker's check label), or per other package.
    rows: z.array(CertificationRunRowSchema).optional(),
    // Counts up every 30 s while the check's process is alive: a "still running" signal (ADR-X57J).
    heartbeat: z.number().int().optional(),
    // Only the camera part runs ("Check now" of the pop-up of an unchecked camera model).
    cameras_only: z.boolean().optional(),
  }).optional(),
  last_result: CertificationPairSchema.extend({
    result: z.string(),
    reason: z.string().optional(),
  }).optional(),
  items: z.array(z.object({
    execution_provider: z.string(),
    label: z.string(),
    device_key: z.string(),
    device_name: z.string().optional(),
    certified: z.boolean(),
    local_result: z.string().optional(),
    local_cause: z.string().optional(),
    usable: z.boolean(),
    reason_code: z.string().optional(),
    reason: z.string().optional(),
  })),
  auto: z.object({
    execution_provider: z.string(),
    device_key: z.string().optional(),
    needs_check: z.array(CertificationPairSchema),
  }).optional(),
  // The start check (F15 step 4): needed now, and how each package's part of the last one ended.
  start_required: z.boolean().optional(),
  // `camera_outcome` (pass, warning or fail) and `cameras`: how the dialog shows skellycam's cameras, with each camera
  // that is not usable and its reason code; `result` stays the report's.
  start_results: z.array(StartCheckResultSchema).optional(),
  // How each package's part of the last full benchmark ended, with the shape of `start_results`; `reported_only` names
  // the failed checks that do not change the result (JPEG checks and timings).
  full_results: z.array(StartCheckResultSchema).optional(),
  // The last full benchmark's rows as it ended (each done), until the next one starts.
  full_rows: z.array(CertificationRunRowSchema).optional(),
  // Each detected camera model with no certify row on this system (skellycam's `unchecked_models()`); `not_now`: the
  // person answered "Not now" for it in this server session.
  unchecked_cameras: z.array(z.object({
    device: z.string(),
    product: z.string().optional(),
    name: z.string(),
    label: z.string(),
    camera_ids: z.array(z.string()),
    not_now: z.boolean(),
  })).optional(),
  // How the last camera-only check ("Check now") of this server session ended.
  camera_results: z.array(StartCheckResultSchema).optional(),
  // The reporting switch: false (or absent) hides the full benchmark and each hand-in and issue form option.
  reporting_enabled: z.boolean().optional(),
  gpu_held_by: z.array(z.object({ kind: z.string(), id: z.string() })),
  pending_reports: z.array(z.object({ report_id: z.string(), has_failure: z.boolean() })),
  // A Windows ML EP install or remove (F15 step 5): `fraction` is Windows ML's 0 to 1, absent before its first value.
  pack_run: z.object({
    action: z.string(),
    execution_provider: z.string(),
    phase: z.string().optional(),
    fraction: z.number().optional(),
  }).optional(),
  last_pack_result: z.object({
    action: z.string(),
    execution_provider: z.string(),
    result: z.string(),
    reason: z.string().optional(),
    message: z.string().optional(),
  }).optional(),
});

// skellycam's camera group state, which freemocap passes through: the fields that @skellycam/cameras reads have the
// types of skellycam's server contract (its `CameraConfig` and `CameraStatusReport`); the other fields pass through.

/** One warning of a camera status (skellycam's `GroupWarning`): `text` is the server's English sentence. */
export const CameraWarningSchema = z.looseObject({
  kind: z.enum(["add_light", "auto_control", "camera_hung", "camera_not_retried", "cameras_left_out",
    "control_change_failed", "control_value_clamped", "exposure_clamped", "exposure_search_failed", "gain_search_failed",
    "mixed_rate", "no_manual_exposure", "rate_fallback", "ring_not_closed", "start_failure"]),
  camera_ids: z.array(z.string()),
  control: z.string().optional(),
  text: z.string(),
});
export type CameraWarning = z.infer<typeof CameraWarningSchema>;

const ControlReportSchema = z.looseObject({
  present: z.boolean(),
  auto: z.boolean().nullable(),
  value: z.number().nullable(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  step: z.number().nullable(),
  default: z.number().nullable(),
  settable: z.boolean().optional(),
  auto_supported: z.boolean().nullish(),
});

/** skellycam's live status of one camera: `state` is for example ready, failed or dead; `failure` is set for failed or dead. */
export const CameraStatusSchema = z.looseObject({
  state: z.enum(["starting", "waiting", "failed", "checking", "too_slow", "ready", "recording", "dead", "adjusting"]).nullable(),
  failure: z.looseObject({
    camera_id: z.string().optional(), stage: z.string(), reason: z.string(), code: z.string().nullish(),
    declared_fps: z.number().optional(), measured_fps: z.number().optional(),
  }).nullable(),
  mode: z.looseObject({width: z.number(), height: z.number(), fps_num: z.number(), fps_den: z.number(), format: z.string()}).nullable(),
  measured_fps: z.number().nullable(),
  warnings: z.array(CameraWarningSchema),
  exposure_search: z.looseObject({
    state: z.enum(["running", "done", "failed"]), chosen: z.number().nullable(), add_light: z.boolean(),
    reason: z.string().nullable(), trials: z.array(z.unknown()), skipped: z.array(z.unknown()), gain: z.number().nullish(),
    gain_trials: z.array(z.unknown()).optional(), gain_reason: z.string().nullish(), count: z.number().optional(),
  }).nullable(),
  controls: z.record(z.string(), ControlReportSchema).nullable(),
});
export type CameraStatus = z.infer<typeof CameraStatusSchema>;

/** The applied config of one camera of a group (skellycam's `CameraConfig`). */
export const CameraConfigSchema = z.looseObject({
  camera_id: z.string(),
  camera_index: z.number(),
  camera_name: z.string(),
  use_this_camera: z.boolean(),
  resolution: z.looseObject({height: z.number(), width: z.number()}),
  color_channels: z.number(),
  pixel_format: z.string(),
  exposure_mode: z.string(),
  exposure: z.number(),
  exposure_found_at_fps: z.number().nullable(),
  focus: z.union([z.number(), z.literal("auto")]).nullable(),
  gain: z.number().nullable(),
  framerate: z.number(),
  rotation: z.number(),
  capture_fourcc: z.string(),
  writer_fourcc: z.string(),
  bgr_ring: z.boolean(),
  input_range: z.enum(["auto", "limited", "full"]),
});
export type CameraGroupConfig = z.infer<typeof CameraConfigSchema>;

export const ModelDownloadSchema = z.object({
  rtmpose_pipeline: z.string(),
  state: z.string(),
  bytes_done: z.number().int(),
  total_bytes: z.number().int().optional(),
  current_file: z.string().optional(),
  error: z.string().optional(),
  // skellytracker's code of a failed download: offline, http-error, hash-mismatch, disk-full; absent for other causes.
  error_code: z.string().optional(),
  downloaded: z.array(z.string()),
});

export const CpuFallbackSchema = z.object({
  pipeline_id: z.string(),
  /** realtime or posthoc. */
  mode: z.string(),
  /** skellytracker's key and label of the GPU EP that Auto chose and that did not start. */
  execution_provider: z.string(),
  label: z.string(),
});

export const AppStateMessageSchema = z.object({
  kind: z.literal("app_state"),
  ...ENVELOPE,
  server_pid: z.number().int(),
  mediapipe_unavailable_reason: z.string().nullable().optional(),
  state: z.object({
    camera_groups: z.record(
      z.string(),
      z.object({
        id: z.string(),
        configs: z.record(z.string(), CameraConfigSchema),
        // skellycam's state of each camera; its other fields pass through unchanged.
        cameras: z.record(z.string(), z.looseObject({status: CameraStatusSchema})),
        alive: z.boolean(),
        recording_in_progress: z.boolean(),
      }),
    ),
    realtime_pipelines: z.array(
      z.object({
        id: z.string(),
        camera_group_id: z.string(),
        camera_ids: z.array(z.string()),
        alive: z.boolean(),
        /** Why a stopped pipeline stopped, while the server still holds it. */
        error: z.string().nullish(),
        /** `cameras_changed` when a camera change stopped it: an observed end, not a failure. */
        stop_cause: z.string().nullish(),
        /** Each EP that its loaded models use, in model order, with skellytracker's key, label and short name; empty until the
         *  models load. */
        execution_providers: z.array(z.object({execution_provider: z.string(), label: z.string(), short_name: z.string()})).optional(),
      }),
    ),
    /** The user cleared the live calibration: the server uses none until a calibration is selected or made. */
    calibration_cleared: z.boolean().optional(),
    /** Absent until the backend has read skellytracker's status once. */
    certification: CertificationSchema.optional(),
    /** The model file download of the RTMPose pipeline choice: the running one, or how the last one ended; absent before
     * the first one of the server session. `state` is running, cancelling, done, failed or cancelled. */
    model_download: ModelDownloadSchema.optional(),
    /** Each run that uses the CPU because the GPU EP that Auto chose did not start; it stays while the run runs. */
    cpu_fallbacks: z.array(CpuFallbackSchema).optional(),
    /** skellycam's count of camera device notifications, and that count at the start of the last detection (null
     * before the first): the camera list detects again when they differ. */
    device_changes: z.number().int().nullish(),
    detected_changes: z.number().int().nullish(),
  }),
});

const GraphContractSchema = z.object({kind:z.string(), data_granularity:z.enum(['recording','camera_frame','group_frame']), namespace:z.string().nullable(), reference_frame:z.string().nullable(), units:z.string().nullable()});
const GraphPortSchema = z.object({name:z.string(),contract:GraphContractSchema});
export const ProcessingPlanSchema = z.object({
  plan_id:z.string(), recording_path:z.string(), configuration:z.record(z.string(),z.unknown()),
  read_paths:z.record(z.string(),z.array(z.string())), topological_order:z.array(z.string()),
  graph:z.object({
    nodes:z.array(z.object({id:z.string(),operation:z.string(),execution_resource:z.string(),stage:z.string().nullable(),
      effects:z.array(z.enum(['read_record','read_live','write_disk','display'])),inputs:z.array(GraphPortSchema),outputs:z.array(GraphPortSchema)})),
    edges:z.array(z.object({source:z.object({node:z.string(),port:z.string()}),target:z.object({node:z.string(),port:z.string()}),
      binding:z.enum(['same_key','broadcast','all_cameras','collect'])})),
  }),
});
export type ProcessingPlan = z.infer<typeof ProcessingPlanSchema>;

export const TaskOperationItemSchema = z.object({
  label: z.string().min(1), completed: z.number().int().nonnegative(), total: z.number().int().nonnegative(), unit: z.string().min(1),
}).refine(item => item.completed <= item.total, {message: 'Completed work cannot exceed total work'});
export type TaskOperationItem = z.infer<typeof TaskOperationItemSchema>;

export const TaskOperationSchema = z.object({
  operation_id: z.string().min(1), label: z.string().min(1),
  stage:z.string().nullable().optional(), effects:z.array(z.enum(["read_record","read_live","write_disk","display"])).optional(),
  dependencies:z.array(z.string()).optional(), waiting_for:z.array(z.string()).optional(),
  files_read:z.array(z.string()).optional(), files_written:z.array(z.string()).optional(),
  status: z.enum(['waiting', 'running', 'complete', 'failed', 'cancelled']),
  progress_fraction: z.number().min(0).max(1).nullable(), detail: z.string(),
  completed: z.number().int().nonnegative().nullable(), total: z.number().int().nonnegative().nullable(),
  unit: z.string().nullable(),
  items: z.array(TaskOperationItemSchema),
  elapsed_seconds: z.number().nonnegative().nullable().default(null),
  seconds_per_motion_frame: z.number().nonnegative().nullable().default(null),
});
export type TaskOperation = z.infer<typeof TaskOperationSchema>;

const TaskProgressSchema = z.object({
  phase: z.string().min(1), progress_fraction: z.number().min(0).max(1).nullable(), detail: z.string(),
});
export const TaskTimingSchema = z.object({
  elapsed_seconds: z.number().nonnegative(),
  motion_frame_count: z.number().int().nonnegative().nullable(),
  seconds_per_motion_frame: z.number().nonnegative().nullable(),
});
export type TaskTiming = z.infer<typeof TaskTimingSchema>;

export const TaskRegistrySnapshotSchema = z.object({
  server_instance_id: z.string().uuid(), revision: z.number().int().nonnegative(),
  recording_owners: z.array(z.object({task_id: z.string(), recording: z.object({
    base_directory: z.string(), recording_name: z.string(), full_path: z.string(),
  })})),
  tasks: z.array(z.object({
    task_id: z.string().min(1), revision: z.number().int().positive(),
    task_type: z.enum(['calibration', 'mocap', 'export', 'sync', 'realtime_startup']),
    recording: z.object({base_directory: z.string(), recording_name: z.string(), full_path: z.string()}).nullable(),
    status: z.enum(['queued', 'running', 'complete', 'failed', 'cancelled']), progress: TaskProgressSchema,
    source_run_id: z.number().int().nullable().optional(), source_revision: z.string().nullable().optional(),
    cancellation_requested: z.boolean().optional(), error: z.string().nullable().optional(),
    result: z.record(z.string(), z.unknown()).nullable().optional(),
    operations: z.array(TaskOperationSchema).default([]),
    plan:ProcessingPlanSchema.nullable().optional(),
    timing: TaskTimingSchema.nullable().default(null),
    cameras: z.array(z.object({node_id: z.string(), camera_id: z.string(), progress: TaskProgressSchema})),
    created_at: z.string().datetime({offset: true}), updated_at: z.string().datetime({offset: true}),
  })),
});
export type TaskRegistrySnapshot = z.infer<typeof TaskRegistrySnapshotSchema>;
export const ProgressMessageSchema = z.object({kind: z.literal('progress'), ...ENVELOPE, snapshot: TaskRegistrySnapshotSchema});

// shortcut: perf_counter nanoseconds arrive as CBOR uint64, a bigint from cbor-x once past 2^32, and are read
// as numbers, exact below 2^53 ns (about 104 days of server uptime); keep them bigint if longer uptimes matter.
const NanosecondsSchema = z.union([z.number().int().nonnegative(), z.bigint().nonnegative()]).transform(Number);
const StageSamplesSchema = z.record(z.string(), z.record(z.string(), z.array(z.number())));
/** One measured span of one pipeline task. The server leaves out null fields. */
export const PipelineTimingEventSchema = z.object({
  task_id: z.string(), parent_task_ids: z.array(z.string()), stage: z.string(), node_kind: z.string(),
  camera_id: z.string().nullable().default(null), frame_number: z.number().int().nullable().default(null),
  start_time_ns: NanosecondsSchema, end_time_ns: NanosecondsSchema, duration_ms: z.number().finite(),
  batch_index: z.number().int().nullable().default(null), batch_size: z.number().int().nullable().default(null),
});
const Ratio = z.number().min(0).max(1).nullable().default(null);
// Byte counts over 4 GiB arrive as CBOR 64-bit integers, which cbor-x decodes to bigint.
const Bytes = z.union([z.number().int().nonnegative(), z.bigint().nonnegative()]).transform(Number);
const OptionalBytes = Bytes.nullable().default(null);
/** One NVIDIA GPU of a live-load sample, by skellytracker device key; VRAM used is null under Windows WDDM. */
export const LiveGpuLoadSchema = z.object({
  device_key: z.string().nullable().default(null), name: z.string().nullable().default(null), utilization: Ratio,
  vram_used_bytes: OptionalBytes, vram_free_bytes: OptionalBytes, process_vram_used_bytes: OptionalBytes,
});
/** The host and backend-process load (the inference service runs in the backend); CPU values are null on the first sample. */
export const LiveLoadSchema = z.object({
  sample_perf_counter_ns: NanosecondsSchema, interval_s: z.number().positive(),
  memory_used_bytes: Bytes, memory_available_bytes: Bytes,
  cpu_utilization: Ratio, process_cpu_utilization: Ratio, process_rss_bytes: OptionalBytes, process_vram_used_bytes: OptionalBytes,
  gpus: z.array(LiveGpuLoadSchema), sample_errors: z.array(z.string()),
});
/** One capture step entry of skellycam's newest window of about 1 s; the values are null when `n` is 0. */
export const CaptureStepSchema = z.object({
  kind: z.string(), cadence: z.string(), where: z.string(), n: z.number().int().nonnegative(),
  p50_ms: z.number().nullable(), p95_ms: z.number().nullable(), max_ms: z.number().nullable(),
});
/** The `n`, p50, p95 and max in ms of one delay over its last window; the values are null when `n` is 0. */
export const DelayStatsSchema = z.object({
  n: z.number().int().nonnegative(), p50_ms: z.number().nullable(), p95_ms: z.number().nullable(), max_ms: z.number().nullable(),
});
/** One delay entry of skellycam's newest window of about 1 s (`arrival_to_published`); never added to a step. */
export const CaptureDelaySchema = DelayStatsSchema.extend({where: z.string()});
/** One pipeline's timing, usable on its own; sent only to a connection that asked for it. */
export const PipelineTimingMessageSchema = z.object({
  kind: z.literal('pipeline_timing'), ...ENVELOPE,
  mode: z.enum(['realtime', 'posthoc']), pipeline_id: z.string(),
  /** Null for a posthoc run, which has no camera group. */
  camera_group_id: z.string().nullable().default(null),
  /** The recording a posthoc run processes. */
  recording_name: z.string().nullable().default(null),
  realtime_pipeline_active: z.boolean(), log_pipeline_times_enabled: z.boolean(),
  configured_camera_fps_hz: z.number().positive().nullable().default(null),
  /** Stage samples the nodes reported since the previous message was built. */
  per_node: StageSamplesSchema, per_camera: StageSamplesSchema,
  /** The task events of the newest complete frames. */
  events: z.array(PipelineTimingEventSchema),
  clock_domain: z.string().min(1), relay_perf_counter_ns: NanosecondsSchema,
  /** Events the nodes dropped since the previous message was built; not a running total. */
  dropped_timing_events: z.number().int().nonnegative(),
  node_lag: z.record(z.string(), z.number().int().nonnegative()),
  incomplete_frames: z.array(z.number().int()), stale_nodes: z.array(z.string()),
  /** The newest live load, the same in every pipeline's message; null before the first sample. */
  live_load: LiveLoadSchema.nullable().default(null),
  /** Camera id to skellycam step id to step entry; each step that skellycam measured, with no fixed list. Empty for a posthoc run. */
  capture_steps: z.record(z.string(), z.record(z.string(), CaptureStepSchema)).nullable().default(null).transform(steps => steps ?? {}),
  /** Camera id to skellycam delay id to delay entry, of the same summaries. Empty for a posthoc run. */
  capture_delays: z.record(z.string(), z.record(z.string(), CaptureDelaySchema)).nullable().default(null).transform(delays => delays ?? {}),
  /** Connection id to the camera arrival of a frame to the page's acknowledgment of it, over the last second, on the
   *  server's clock; only a connection that acknowledged a frame in that second. Empty for a posthoc run. */
  camera_to_page: z.record(z.string(), DelayStatsSchema).nullable().default(null).transform(pages => pages ?? {}),
});
export type PipelineTimingEvent = z.infer<typeof PipelineTimingEventSchema>;
export type LiveLoad = z.infer<typeof LiveLoadSchema>;
export type LiveGpuLoad = z.infer<typeof LiveGpuLoadSchema>;
export type CaptureStep = z.infer<typeof CaptureStepSchema>;
export type CaptureDelay = z.infer<typeof CaptureDelaySchema>;
export type DelayStats = z.infer<typeof DelayStatsSchema>;
export type PipelineTimingMessage = z.infer<typeof PipelineTimingMessageSchema>;

export type CoordinateConvention = z.infer<typeof CoordinateConventionSchema>;
export type CameraIntrinsics = z.infer<typeof CameraIntrinsicsSchema>;
export type CameraExtrinsics = z.infer<typeof CameraExtrinsicsSchema>;
export type CalibratedCamera = z.infer<typeof CalibratedCameraSchema>;
export type LogMessage = z.infer<typeof LogMessageSchema>;
export type DetailedFramerate = z.infer<typeof DetailedFramerateSchema>;
export type FramerateMessage = z.infer<typeof FramerateMessageSchema>;
export type AppStateMessage = z.infer<typeof AppStateMessageSchema>;
export type Certification = z.infer<typeof CertificationSchema>;
export type ModelDownload = z.infer<typeof ModelDownloadSchema>;
export type CpuFallback = z.infer<typeof CpuFallbackSchema>;
export type ProgressMessage = z.infer<typeof ProgressMessageSchema>;

// ── The union ───────────────────────────────────────────────────────────

export const MessageSchema = z.discriminatedUnion("kind", [
  FrameMessageSchema,
  LogMessageSchema,
  FramerateMessageSchema,
  AppStateMessageSchema,
  ProgressMessageSchema,
  PipelineTimingMessageSchema,
]);
export type Message = z.infer<typeof MessageSchema>;
export type MessageKind = Message["kind"];

// Derived from the union itself — the literals live exactly once, in the schemas.
export const KNOWN_KINDS = MessageSchema.options.map(
  (option) => option.shape.kind.value,
) as readonly MessageKind[];

export const CURRENT_VERSION = 0;

/**
 * Validate a decoded CBOR value against the union.
 * Returns null for an unknown kind or an unsupported version (fail soft — the
 * caller logs once and skips). Throws for a KNOWN kind at the current version
 * with a malformed body (fail loud — that is a defect, never silently dropped).
 */
export function parseMessage(raw: unknown): Message | null {
  if (raw === null || typeof raw !== "object") return null;
  const { kind, version } = raw as { kind?: unknown; version?: unknown };
  if (typeof kind !== "string") return null;
  if (!(KNOWN_KINDS as readonly string[]).includes(kind)) return null;
  if (typeof version !== "number" || version !== CURRENT_VERSION) return null;
  return MessageSchema.parse(raw);
}
