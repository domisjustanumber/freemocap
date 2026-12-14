"""The Blender hand-off of the snap and the Flatpak (ADR-VM15).

A sandboxed install cannot start the Blender of the user. FreeMoCap builds the add-on ZIP
for the Blender version that the user picks and saves it in the recording folder. The user
installs the ZIP in Blender and imports the recording with the Load Data panel of the add-on.
This module gives the values that the panel needs.
"""
import platform
import shutil
from pathlib import Path

from .expected_build import expected_build
from .package_catalog import resolve_package

# The Blender releases that the add-on publishes packages for, newest first, with their
# Python versions. Each extension package accepts only the minor release it was built for.
HAND_OFF_TARGETS = {'5.2': '3.13', '4.5': '3.11', '4.2': '3.11'}
DEFAULT_HAND_OFF_TARGET = next(iter(HAND_OFF_TARGETS))

# The labels that the Load Data panel of the add-on shows for each import route.
ROUTE_LABELS = {
    'parquet_segments': 'Parquet: saved segments',
    'legacy_npy': 'Legacy NPY recording',
}


def load_data_values(recording):
    """The values to set in the Load Data panel. Same route choice as export_to_blender('auto')."""
    recording = Path(recording).expanduser().resolve()
    parquets = sorted(recording.glob('*_data.parquet'))
    route = 'parquet_segments' if parquets else 'legacy_npy'
    run_id = None
    if route == 'parquet_segments':
        if len(parquets) != 1:
            raise ValueError('Parquet export requires exactly one *_data.parquet in the recording folder')
        from freemocap.core.recording.parquet_storage.parquet_reader import read_metadata
        run_id = read_metadata(path=parquets[0]).selected_run_id
    return dict(recording_path=str(recording), import_route=route,
                import_route_label=ROUTE_LABELS[route], run_id=run_id)


def prepare_hand_off(recording_folder_path, blender_version=DEFAULT_HAND_OFF_TARGET):
    """Save the add-on ZIP for the selected Blender in the recording folder."""
    if blender_version not in HAND_OFF_TARGETS:
        raise ValueError('Unsupported Blender version: ' + str(blender_version))
    recording = Path(recording_folder_path).expanduser().resolve()
    if not recording.is_dir():
        raise ValueError('Recording directory does not exist: ' + str(recording))
    values = load_data_values(recording)
    major, minor = map(int, blender_version.split('.'))
    runtime = dict(blender=(major, minor, 0), python=HAND_OFF_TARGETS[blender_version],
                   machine=platform.machine(), system=platform.system())
    archive, _, _ = resolve_package(runtime, expected_build()['source_sha256'])
    destination = recording / f'freemocap_blender_addon-blender{blender_version}.zip'
    pending = destination.with_suffix('.zip.partial')
    shutil.copyfile(archive, pending)
    pending.replace(destination)
    return dict(addon_path=str(destination), blender_version=blender_version, **values)
