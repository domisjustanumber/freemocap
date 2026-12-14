"""Application graph routing and export ownership regression checks.

`execute_recording_graph` keeps each failure error in `failure_errors`. `run_application_graph` raises its
`RuntimeError` from the `ModelFilesAbsentError` of a node, and `_run_mocap_pipeline` gives the failed stage the
message of that cause, with no prefix. Each other failure keeps its type and its full text (ADR-V7Y4).
"""
from concurrent.futures import CancelledError
from freemocap.core.pipeline.abcs.pipeline_ipc import PipelineIPC
from pathlib import Path
from types import SimpleNamespace
from tempfile import TemporaryDirectory
from freemocap.core.pipeline.dataflow.video_sources import RecordingVideoSources
from unittest import TestCase
from unittest.mock import Mock, patch
import dataclasses
import multiprocessing

from freemocap.core.pipeline.dataflow.application_pipeline import run_application_graph, skip_3d_without_calibration, validate_application_graph
from freemocap.core.pipeline.dataflow.recording_executor import RecordingExecutionResult
from freemocap.core.pipeline.posthoc.mocap_pipeline import MocapWorkerRequest, _run_mocap_pipeline, new_timing_records
from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
from skellycam.core.recorders.videos.recording_info import RecordingInfo

class ApplicationGraphTests(TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name); self.calibration=self.root/'selected.toml'; self.calibration.write_text('test calibration')
        self.config=PosthocMocapPipelineConfig(
            charuco_tracking_enabled=False, execution_provider='cpu',
            calibration_toml_path=str(self.calibration), export_to_blender=False)

    def test_saved_3d_starts_do_not_require_external_calibration(self):
        for start in ('filtering', 'scale_fit', 'reconstruction'):
            validate_application_graph(config=self.config.model_copy(update={'start_stage': start, 'calibration_toml_path': None}))

    def test_an_automatic_run_without_a_calibration_file_ends_after_2d_tracking(self):
        # The server looks at the file and decides. An explicit request is still refused (ADR-YM2H, owner Q337).
        automatic = self.config.model_copy(update={'skip_3d_without_calibration': True})
        self.assertEqual(skip_3d_without_calibration(config=automatic).stop_stage, 'reconstruction')
        for absent in (None, str(self.root / 'absent.toml')):
            config = skip_3d_without_calibration(config=automatic.model_copy(update={'calibration_toml_path': absent}))
            self.assertEqual(config.stop_stage, 'observations')
            validate_application_graph(config=config)
            explicit = skip_3d_without_calibration(config=self.config.model_copy(update={'calibration_toml_path': absent}))
            with self.assertRaisesRegex(ValueError, 'requires an existing camera calibration file'):
                validate_application_graph(config=explicit)

    def test_worker_routes_to_graph(self):
        request=Mock(spec=MocapWorkerRequest,config=self.config)
        with patch('freemocap.core.pipeline.dataflow.application_pipeline.run_application_graph') as run:
            _run_mocap_pipeline(request=request)
            run.assert_called_once_with(request=request)

    def test_graph_exports_run_once_and_reuses_unchanged_calibration(self):
        from queue import Queue
        destination=self.root/'recording'; destination.mkdir()
        request=MocapWorkerRequest(pipeline_id='test', recording=RecordingInfo(recording_name='recording', recording_directory=str(self.root)), config=self.config, ipc=Mock(spec=PipelineIPC, should_continue=True, pipeline_shutdown_flag=multiprocessing.Value('b', False)), progress_queue=Queue())
        sources=Mock(spec=RecordingVideoSources,recording_path=destination,camera_sources=[SimpleNamespace(camera_id=f'cam{index}',video_metadata=SimpleNamespace(frame_count=222)) for index in range(3)])
        with patch('freemocap.core.pipeline.dataflow.application_pipeline.RecordingVideoSources.resolve',return_value=sources), \
             patch('freemocap.core.pipeline.dataflow.application_pipeline.run_recording_pipeline',return_value=RecordingExecutionResult()) as run, \
             patch('freemocap.core.pipeline.posthoc.mocap_pipeline.complete_mocap') as complete:
            def execute(**kwargs):
                progress=kwargs['progress']
                progress('load_and_track','started',0.0)
                kwargs['tracking_progress']({'cam0':111,'cam1':110,'cam2':112})
                progress('load_and_track','tracking',0.5)
                kwargs['tracking_progress']({'cam0':222,'cam1':222,'cam2':222})
                progress('load_and_track','finished',1.0)
                progress('annotate_camera_0','started',0.0)
                progress('reconstruct_skeletons','started',0.0)
                return RecordingExecutionResult()
            run.side_effect=execute
            run_application_graph(request=request)
            messages=list(request.progress_queue.queue)
            detection=next(message for message in messages if '333' in message.detail)
            self.assertIn('3 videos x 222 frames each',detection.detail)
            self.assertIn('RTMW on requested provider: cpu',detection.detail)
            self.assertIn('percentage is for detection only',detection.detail)
            self.assertIn('annotated video 1',messages[-1].detail)
            self.assertIn('joint rotations',messages[-1].detail)
            self.assertIn('still processing',messages[-1].detail)
            operations = {operation.operation_id: operation for operation in messages[-1].operations}
            self.assertEqual(operations['load_and_track'].status, 'complete')
            self.assertEqual(operations['load_and_track'].completed, 666)
            self.assertEqual([(video.label, video.completed, video.total, video.unit) for video in operations['load_and_track'].items],
                             [('Video 1 (cam0)', 222, 222, 'frames'), ('Video 2 (cam1)', 222, 222, 'frames'), ('Video 3 (cam2)', 222, 222, 'frames')])
            self.assertEqual([(video.label, video.completed, video.total) for video in operations['annotate_camera_0'].items],
                             [('Video 1 (cam0)', 0, 222)])
            self.assertEqual(operations['annotate_camera_0'].status, 'running')
            self.assertEqual(operations['reconstruct_skeletons'].status, 'running')
            complete.assert_called_once()
            self.assertFalse(run.call_args.kwargs['config'].export_options.formats)
            self.assertFalse(run.call_args.kwargs['config'].export_to_blender)
            # Timing is off by default: no buffer, so tracking gets no timing sink.
            self.assertIsNone(run.call_args.kwargs['timing_sink'])
            self.assertEqual(Path(run.call_args.kwargs['config'].calibration_toml_path), self.calibration)
            self.assertEqual(self.calibration.read_text(), 'test calibration')
            # With a buffer, tracking timing is tagged with the task's own id, and goes to the buffer the relay reads.
            request = dataclasses.replace(request, timing_records=new_timing_records())
            run_application_graph(request=request)
            self.assertEqual(run.call_args.kwargs['timing_pipeline_id'], 'test')
            self.assertEqual(run.call_args.kwargs['timing_sink'], request.timing_records.append)
            self.assertEqual(Path(run.call_args.kwargs['config'].calibration_toml_path), self.calibration)
            self.assertFalse((destination / 'calibration_copies').exists())
            self.assertFalse((destination / 'exports' / 'calibration_copies').exists())

    def test_failed_or_cancelled_graph_never_reports_complete(self):
        from queue import Queue
        destination=self.root/'recording';destination.mkdir()
        request=MocapWorkerRequest(pipeline_id='test', recording=RecordingInfo(recording_name='recording', recording_directory=str(self.root)), config=self.config, ipc=Mock(spec=PipelineIPC, should_continue=True, pipeline_shutdown_flag=multiprocessing.Value('b', False)), progress_queue=Queue())
        for result,exception in [(RecordingExecutionResult(cancelled=True),CancelledError),
                                 (RecordingExecutionResult(failures={'science':'failed'}),RuntimeError)]:
            with patch('freemocap.core.pipeline.dataflow.application_pipeline.RecordingVideoSources.resolve',return_value=Mock(spec=RecordingVideoSources,recording_path=destination)), \
                 patch('freemocap.core.pipeline.dataflow.application_pipeline.run_recording_pipeline',return_value=result), \
                 patch('freemocap.core.pipeline.posthoc.mocap_pipeline.complete_mocap') as complete:
                with self.assertRaises(exception):run_application_graph(request=request)
                complete.assert_not_called()

    def test_absent_model_files_give_the_failed_stage_the_users_text_and_other_failures_keep_theirs(self):
        """ADR-V7Y4: the user's text, with no prefix, only for `ModelFilesAbsentError`."""
        from queue import Queue
        from freemocap.core.pipeline.posthoc.pipeline_phases import AggregatorPhase
        from freemocap.core.tracking.pipeline_runs import MODEL_FILES_ABSENT, ModelFilesAbsentError
        destination=self.root/'recording';destination.mkdir()
        absent=ModelFilesAbsentError(MODEL_FILES_ABSENT)
        cases=[(RecordingExecutionResult(failures={'load_and_track':f'ModelFilesAbsentError: {MODEL_FILES_ABSENT}'},
                                         failure_errors={'load_and_track':absent}), MODEL_FILES_ABSENT),
               (RecordingExecutionResult(failures={'science':'ValueError: failed'}, failure_errors={'science':ValueError('failed')}),
                'RuntimeError: Typed data flow graph V1 incomplete: science: ValueError: failed; blocked operations: ')]
        for result,detail in cases:
            request=MocapWorkerRequest(pipeline_id='test', recording=RecordingInfo(recording_name='recording', recording_directory=str(self.root)), config=self.config, ipc=Mock(spec=PipelineIPC, should_continue=True, pipeline_shutdown_flag=multiprocessing.Value('b', False)), progress_queue=Queue())
            with patch('freemocap.core.pipeline.dataflow.application_pipeline.RecordingVideoSources.resolve',return_value=Mock(spec=RecordingVideoSources,recording_path=destination)), \
                 patch('freemocap.core.pipeline.dataflow.application_pipeline.run_recording_pipeline',return_value=result):
                with self.assertRaises(RuntimeError) as raised:_run_mocap_pipeline(request=request)
            self.assertIs(raised.exception.__cause__, absent if detail==MODEL_FILES_ABSENT else None)
            failed=[message for message in request.progress_queue.queue if message.phase==AggregatorPhase.FAILED]
            self.assertEqual(failed[-1].detail, detail)
