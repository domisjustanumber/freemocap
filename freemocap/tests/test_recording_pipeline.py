"""Real checkpoint persistence under failed reconstruction and strict graph bindings.

The models that a recording stores (ADR-77EQ): `detector_model_name` reads the key and the size of a node from
`export_pipeline(config, resolved=True)` of the selected pipeline. The tracker source is `keypoint_model:<key>-<size>`
(`keypoint_model:rtmw-wholebody133-l-256` for Default, `keypoint_model:rtmw-wholebody133-l-384` for High res), and
the box source is `object_detector:yolox-person-m` for both. The source definition keeps `rtmpose_pipeline` and the
run record of skellytracker. A restart from saved observations (`start_stage` `triangulation`) keeps the saved names:
the tracker source name comes from the saved 2D keypoint channels of the base run, also for an old name, and the
restart adds no box source.
"""
from freemocap.tests import test_dataflow_recording_processing as fixtures
from freemocap.core.pipeline.dataflow.recording_processing import ObservationCollection
from freemocap.core.pipeline.dataflow.recording_pipeline import build_recording_pipeline
from freemocap.core.pipeline.dataflow.video_sources import RecordingVideoSources
from freemocap.core.pipeline.dataflow.recording_executor import execute_recording_graph
from freemocap.core.pipeline.dataflow.definition import compile_graph, PortReference
from freemocap.core.tasks.calibration.shared.calibration_result import CalibrationResult
from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
from freemocap.core.reconstruction.alignment_config import MocapAlignmentConfig
from freemocap.core.recording.parquet_storage.parquet_reader import read_metadata
from freemocap.system.recording_structure.recording_structure import RecordingStructure
from freemocap.core.types.channel_kind import ChannelKind
from skellytracker.core.detectors.calibration import CharucoBoardDefinition
from skellycam.core.recorders.videos.recording_info import RecordingInfo
import unittest
from dataclasses import replace
import cv2
import numpy as np
from freemocap.core.pipeline.dataflow.camera_join import ProducerOutcome


class RecordingPipelineTests(unittest.TestCase):
    def setUp(self):
        self.fixture = fixtures.RecordingProcessingTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        source = self.fixture
        self.calibration = source.root / "calibration.toml"
        CalibrationResult(cameras=list(source.cameras), board=CharucoBoardDefinition.create_letter_size_5x3(),
            reprojection_error_px=0., initial_cost=0., final_cost=0., n_iterations=1,
            time_seconds=0., n_observations_used=360, n_observations_rejected=0).save_toml(self.calibration)

    def graph(self, *, observation_override=None, stop_stage='reconstruction', alignment=None, run_save_mode='overwrite', base_run_id=0, start_stage='observations', charuco_tracking_enabled=False, **options):
        source = self.fixture
        observations = ObservationCollection(sources=source.sources, execution_id="run")
        for event in source.events + source.outcomes:
            observations.accept(event)
        config = PosthocMocapPipelineConfig(charuco_tracking_enabled=charuco_tracking_enabled, export_to_blender=False, stop_stage=stop_stage, start_stage=start_stage, run_save_mode=run_save_mode, base_run_id=base_run_id,
            calibration_toml_path=str(self.calibration), body_alignment=alignment or MocapAlignmentConfig(mode="calibration"))
        return build_recording_pipeline(sources=source.sources,
            recording=RecordingInfo(recording_name=source.root.name, recording_directory=str(source.root.parent)),
            config=config, observation_loader=lambda: observation_override or observations, **options)

    def test_unresolved_auto_board_does_not_block_body_processing(self):
        graph, handlers = self.graph(charuco_tracking_enabled=True)
        result = execute_recording_graph(graph=graph, handlers=handlers)
        self.assertTrue(result.complete, result.failures)
        request = result.outputs['observation_request']['result']
        self.assertTrue(request.tracker.configuration['charuco_tracking_enabled'])
        self.assertEqual(request.tracker.configuration['board_mode'], 'auto')
        self.assertEqual(len(request.models), 1)

    def test_early_spatial_finishes_include_alignment_before_saving(self):
        from freemocap.core.reconstruction.reference_transform import ReferenceTransform
        matrix = np.eye(4)
        matrix[:3, 3] = [100., 200., 300.]
        alignment = MocapAlignmentConfig(mode='calibration',
            additional_transform=ReferenceTransform(matrix=tuple(matrix.ravel())))
        for stop in ('observations', 'triangulation', 'filtering'):
            with self.subTest(stop=stop):
                graph, handlers = self.graph(stop_stage=stop, alignment=alignment)
                self.assertEqual('align_reference' in handlers, stop != 'observations')
                self.assertNotIn('fit_model_dimensions', handlers)
                self.assertNotIn('reconstruct_skeletons', handlers)
                self.assertEqual('filter_trajectories' in handlers, stop != 'observations')
                self.assertEqual('match_and_triangulate' in handlers, stop != 'observations')
                result = execute_recording_graph(graph=graph, handlers=handlers)
                self.assertTrue(result.complete, result.failures)
                structure = RecordingStructure(base_directory=self.fixture.root.parent, recording_name=self.fixture.root.name)
                run = read_metadata(path=structure.data_parquet_path).runs[0]
                kinds = {channel.kind for channel in run.channels}
                self.assertEqual(ChannelKind.RAW_KEYPOINTS_3D in kinds, stop != 'observations')
                self.assertEqual(ChannelKind.KEYPOINTS_3D in kinds, stop == 'filtering')
                if stop != 'observations':
                    self.assertEqual(run.reference_frames['calibrated_world']['additional_transform'],
                        alignment.additional_transform.model_dump(mode='json'))
                    from freemocap.core.recording.result_processing.saved_reconstruction import read_saved_channel
                    channel = next(c for c in run.channels if c.kind == ChannelKind.RAW_KEYPOINTS_3D)
                    points = read_saved_channel(structure=structure, metadata=read_metadata(path=structure.data_parquet_path),
                        run_id=0, channel=channel)
                    np.testing.assert_allclose(points.values,
                        result.outputs['match_and_triangulate']['result'].triangulation.reconstruction.points_3d
                        + np.array([100., 200., 300.]), equal_nan=True)

    def test_failed_alignment_prevents_spatial_save_but_keeps_tracking(self):
        for stop in ('triangulation', 'filtering'):
            with self.subTest(stop=stop):
                graph, handlers = self.graph(stop_stage=stop)
                def fail(_):
                    raise ValueError('Alignment failed')
                handlers['align_reference'] = fail
                result = execute_recording_graph(graph=graph, handlers=handlers)
                self.assertIn('align_reference', result.failures)
                self.assertIn('save_stage_result', result.blocked)
                self.assertIn('save_observations', result.outputs)
                structure = RecordingStructure(base_directory=self.fixture.root.parent, recording_name=self.fixture.root.name)
                run = read_metadata(path=structure.data_parquet_path).runs[0]
                self.assertFalse(any(c.kind in (ChannelKind.RAW_KEYPOINTS_3D, ChannelKind.KEYPOINTS_3D)
                    for c in run.channels))

    def test_failed_reconstruction_preserves_completed_checkpoints_and_annotations(self):
        graph, handlers = self.graph(annotate=True)
        original_science = handlers["match_and_triangulate"]
        def continued_warning(inputs):
            from freemocap.core.tasks.calibration.camera_matching.matching_models import CameraMatchingStatus
            output = original_science(inputs)
            science = output["result"]
            return {"result": replace(science, matching_result=replace(science.matching_result, status=CameraMatchingStatus.POOR))}
        handlers["match_and_triangulate"] = continued_warning
        def fail(_):
            raise ValueError("Injected reconstruction failure")
        handlers["reconstruct_skeletons"] = fail
        for index in range(3):
            handlers[f"annotate_camera_{index}"] = lambda inputs: {"result": "independent annotation completed"}
        result = execute_recording_graph(graph=graph, handlers=handlers)
        self.assertIn("reconstruct_skeletons", result.failures)
        self.assertIn("save_recording", result.blocked)
        self.assertIn("save_observations", result.outputs)
        self.assertIn("save_spatial", result.outputs, result.failures)
        for index in range(3):
            self.assertIn(f"annotate_camera_{index}", result.outputs)
        source = self.fixture
        metadata = read_metadata(path=RecordingStructure(base_directory=source.root.parent, recording_name=source.root.name).data_parquet_path)
        kinds = {channel.kind for channel in metadata.runs[0].channels}
        self.assertIn(ChannelKind.RAW_KEYPOINTS_3D, kinds)
        self.assertNotIn(ChannelKind.LANDMARKS_3D, kinds)
        assignment = metadata.runs[0].processing[source.sources.sensor_group]["camera_assignment"]
        self.assertIn("fitness", assignment)
        self.assertIn("source_to_calibration", assignment)
        self.assertEqual(assignment["status"], "poor")
        self.assertEqual(assignment["error_units"], "pixels_at_1000_pixel_image_diagonal")
        self.assertEqual(len(assignment["fitness"]["cameras"]), 3)
        from freemocap.core.recording.result_processing.observation_publication import publish_posthoc_observations
        from unittest.mock import patch
        # Reusing saved 2D data must not regenerate discarded observation batches.
        with patch("freemocap.core.recording.result_processing.observation_publication.observation_batches",
                   side_effect=AssertionError("Rebuilt reused observations")):
            publish_posthoc_observations(result.outputs["spatial_request"]["result"])
        saved_again = read_metadata(path=RecordingStructure(base_directory=source.root.parent, recording_name=source.root.name).data_parquet_path)
        self.assertEqual(assignment, saved_again.runs[0].processing[source.sources.sensor_group]["camera_assignment"])

    def test_a_fresh_tracking_run_saves_the_skellytracker_block_in_the_tracker_source(self):
        from unittest.mock import patch
        record = {"pipeline": {"pipeline_id": "some-pipeline", "nodes": []}, "running_mode": "video",
                  "execution": {"selected": None, "selected_device": None, "requested": "some-ep", "options": None, "device": None},
                  "models": {"wholebody": {"key": "some-model", "execution_provider": "some-ep", "device": None}}}
        events = self.fixture.events + self.fixture.outcomes
        adapters = []

        class Adapter:
            def __init__(self, **kwargs):
                adapters.append(kwargs)
                self.run_record = None

            def track_recording(self, *, execution_id, **kwargs):
                for event in events:  # the fixture's events, under the execution of this tracking
                    yield (replace(event, execution_id=execution_id) if hasattr(event, 'execution_id')
                           else replace(event, frame_key=replace(event.frame_key, execution=execution_id)))
                self.run_record = record

        with patch('freemocap.core.pipeline.dataflow.recording_pipeline.SkellyTrackerAdapter', Adapter):
            source = self.fixture
            config = PosthocMocapPipelineConfig(export_to_blender=False, stop_stage='triangulation', charuco_tracking_enabled=False,
                calibration_toml_path=str(self.calibration), body_alignment=MocapAlignmentConfig(mode="calibration"),
                rtmpose_pipeline='high_res')
            graph, handlers = build_recording_pipeline(sources=source.sources,
                recording=RecordingInfo(recording_name=source.root.name, recording_directory=str(source.root.parent)),
                config=config, execution_provider=None)
            result = execute_recording_graph(graph=graph, handlers=handlers)
        self.assertTrue(result.complete, result.failures)
        definition = result.outputs['observation_request']['result'].tracker.configuration
        self.assertEqual(definition['skellytracker'], record)
        self.assertEqual(definition['execution']['requested_provider'], 'some-ep')
        metadata = read_metadata(path=RecordingStructure(base_directory=source.root.parent, recording_name=source.root.name).data_parquet_path)
        saved = next(item for name, item in metadata.runs[0].sources.items() if name.startswith('keypoint_model:'))
        self.assertEqual(saved.definition['skellytracker'], record)
        # A recording made now names the models of the chosen skellytracker pipeline, as its pipeline file sets them.
        self.assertEqual({name for name in metadata.runs[0].sources if name.startswith(('keypoint_model:', 'object_detector:'))},
                         {'keypoint_model:rtmw-wholebody133-l-384', 'object_detector:yolox-person-m'})
        self.assertEqual(adapters[0]['rtmpose_pipeline'], 'high_res')
        self.assertEqual(definition['rtmpose_pipeline'], 'high_res')
        from freemocap.core.recording.data_descriptors.stage_provenance import stage_provenance
        from freemocap.core.pipeline.posthoc.processing_request import ProcessingStage
        observations = stage_provenance(metadata.runs[0].processing, source.sources.sensor_group).stages[ProcessingStage.OBSERVATIONS]
        self.assertEqual(observations.effective_settings['skellytracker'], record)
        self.assertEqual(observations.limitations, ())

    def test_saved_tracking_restarts_triangulation_without_video_or_detector_access(self):
        from freemocap.core.pipeline.dataflow.saved_observation_source import load_saved_observation_source
        from unittest.mock import patch
        # The saved observations name an old model: a restart keeps the saved names and adds no new model source.
        with patch('freemocap.core.pipeline.dataflow.recording_pipeline.detector_model_name', lambda detector, node, pipeline: f'old-{node}'):
            graph, handlers = self.graph(stop_stage='triangulation')
        original = execute_recording_graph(graph=graph, handlers=handlers)
        self.assertTrue(original.complete, original.failures)
        expected = original.outputs['match_and_triangulate']['result'].triangulation.reconstruction.points_3d.copy()
        # This recording has no skellytracker block, as every recording saved before it: it must still restart.
        metadata = read_metadata(path=RecordingStructure(base_directory=self.fixture.root.parent,
            recording_name=self.fixture.root.name).data_parquet_path)
        self.assertFalse(any('skellytracker' in source.definition for source in metadata.runs[0].sources.values()))
        video_folder = self.fixture.root / 'synchronized_videos'
        video_folder.mkdir()
        for camera in self.fixture.sources.camera_sources:
            # Deliberately not decodable: source restoration must only locate it.
            (video_folder / camera.video_metadata.file_path.name).touch()
        config = PosthocMocapPipelineConfig(start_stage='triangulation', stop_stage='triangulation',
            calibration_toml_path=str(self.calibration), export_to_blender=False,
            body_alignment=MocapAlignmentConfig(mode='calibration'))
        with patch.object(RecordingVideoSources, 'resolve', side_effect=AssertionError('Opened videos')):
            sources, saved, effective = load_saved_observation_source(path=str(self.fixture.root), config=config)
            self.assertTrue(all(s.video_metadata.file_path.parent == video_folder for s in sources.camera_sources))
            restarted, handlers = build_recording_pipeline(sources=sources,
                recording=RecordingInfo(recording_name=self.fixture.root.name, recording_directory=str(self.fixture.root.parent)),
                config=effective, observation_loader=lambda: saved, execution_provider="auto")
            self.assertNotIn('load_and_track', handlers)
            result = execute_recording_graph(graph=restarted, handlers=handlers)
        self.assertTrue(result.complete, result.failures)
        np.testing.assert_array_equal(expected,
            result.outputs['match_and_triangulate']['result'].triangulation.reconstruction.points_3d)
        restarted_sources = read_metadata(path=RecordingStructure(base_directory=self.fixture.root.parent,
            recording_name=self.fixture.root.name).data_parquet_path).runs[0].sources
        self.assertEqual({name for name in restarted_sources if name.startswith(('keypoint_model:', 'object_detector:'))},
                         {'keypoint_model:old-wholebody', 'object_detector:old-person'})
        self.assertEqual({channel.source for channel in read_metadata(path=RecordingStructure(base_directory=self.fixture.root.parent,
            recording_name=self.fixture.root.name).data_parquet_path).runs[0].channels if channel.kind == ChannelKind.RAW_KEYPOINTS_3D},
            {'keypoint_model:old-wholebody'})

    def test_wrong_producer_cannot_redefine_consumer_contract(self):
        graph, _ = self.graph()
        edges = tuple(edge.model_copy(update={"source": PortReference(node="filter_trajectories", port="result")})
                      if edge.target.node == "observation_request" else edge for edge in graph.definition.edges)
        with self.assertRaisesRegex(ValueError, "Incompatible data semantics"):
            compile_graph(graph.definition.model_copy(update={"edges": edges}))

    def test_failed_camera_keeps_other_camera_annotation_outputs(self):
        source = self.fixture
        collection = ObservationCollection(sources=source.sources, execution_id="run")
        collection.accept(replace(source.outcomes[0], outcome=ProducerOutcome.FAILED, loaded_frames=0))
        for event in source.events:
            if event.frame_key.camera != "camera0":
                collection.accept(event)
        for outcome in source.outcomes[1:]:
            collection.accept(outcome)
        for camera in source.sources.camera_sources[1:]:
            writer = cv2.VideoWriter(str(camera.video_metadata.file_path), cv2.VideoWriter_fourcc(*"mp4v"), 30., (1280, 720))
            self.assertTrue(writer.isOpened())
            try:
                for _ in range(12):
                    writer.write(np.zeros((720, 1280, 3), dtype=np.uint8))
            finally:
                writer.release()
        graph, handlers = self.graph(observation_override=collection, annotate=True)
        result = execute_recording_graph(graph=graph, handlers=handlers)
        self.assertIn("match_and_triangulate", result.failures)
        self.assertIn("annotate_camera_0", result.failures)
        for index in (1, 2):
            self.assertIn(f"annotate_camera_{index}", result.outputs, result.failures)
            self.assertTrue(result.outputs[f"annotate_camera_{index}"]["result"].is_file())
        self.assertNotIn("save_recording", result.outputs)
