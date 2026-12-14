"""The Blender hand-off of the snap and the Flatpak (ADR-VM15); no Blender installation required."""
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from freemocap.api.http.blender.blender_router import blender_router
from freemocap.core.blender import hand_off
from freemocap.core.recording.recording_access import RecordingAccess


def fake_package(tmp_path, seen):
    archive = tmp_path / 'built.zip'
    archive.write_bytes(b'package')

    def resolve(runtime, source_hash):
        seen.append(runtime)
        return archive, 'extension', 'checksum'
    return resolve


def test_hand_off_saves_the_package_of_the_picked_blender_in_the_recording(tmp_path):
    recording = tmp_path / 'session'; recording.mkdir()
    seen = []
    with patch.object(hand_off, 'resolve_package', fake_package(tmp_path, seen)), \
         patch.object(hand_off, 'expected_build', return_value={'source_sha256': 'a' * 64}):
        result = hand_off.prepare_hand_off(recording, '4.5')
    assert seen[0]['blender'] == (4, 5, 0) and seen[0]['python'] == '3.11'
    assert result['addon_path'] == str(recording / 'freemocap_blender_addon-blender4.5.zip')
    assert (recording / 'freemocap_blender_addon-blender4.5.zip').read_bytes() == b'package'
    assert result['import_route'] == 'legacy_npy' and result['run_id'] is None
    assert result['recording_path'] == str(recording.resolve())


def test_parquet_recordings_name_the_selected_run(tmp_path):
    (tmp_path / 'session_data.parquet').touch()
    with patch('freemocap.core.recording.parquet_storage.parquet_reader.read_metadata',
               return_value=SimpleNamespace(selected_run_id=3)):
        values = hand_off.load_data_values(tmp_path)
    assert values['import_route'] == 'parquet_segments' and values['run_id'] == 3
    assert values['import_route_label'] == 'Parquet: saved segments'


def test_the_newest_target_is_the_default_and_others_are_refused(tmp_path):
    assert hand_off.DEFAULT_HAND_OFF_TARGET == '5.2'
    with pytest.raises(ValueError, match='Unsupported Blender version'):
        hand_off.prepare_hand_off(tmp_path, '4.4')


def test_hand_off_endpoints(tmp_path):
    app = FastAPI(); app.include_router(blender_router); app.state.recording_access = RecordingAccess()
    client = TestClient(app)
    assert client.get('/blender/hand-off/targets').json() == {'versions': ['5.2', '4.5', '4.2'], 'default_version': '5.2'}
    with patch.object(hand_off, 'resolve_package', fake_package(tmp_path, [])), \
         patch.object(hand_off, 'expected_build', return_value={'source_sha256': 'a' * 64}):
        response = client.post('/blender/hand-off', json={'recordingFolderPath': str(tmp_path)})
    assert response.status_code == 200
    assert response.json()['addon_path'].endswith('freemocap_blender_addon-blender5.2.zip')
    assert client.post('/blender/hand-off', json={'recordingFolderPath': str(tmp_path / 'missing')}).status_code == 400
