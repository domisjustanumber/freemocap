"""freemocap with SkellyCam's certify folder `skellycam/certify_app`: the folder takes freemocap's values, in this process
and in a spawn child, and its state has the names of freemocap's message model. The tests of the folder with the values
of a second app are in SkellyCam (`skellycam/tests/certify/test_certify_app_second_app.py`)."""
import multiprocessing
from typing import get_type_hints

from skellycam.certify_app import app as app_module
from skellycam.certify_app.state import CertifyState, PipelineHold, to_plain


def values_name() -> str:  # module-level: the spawn child imports it
    app_module.configure(None)
    return app_module.current().name


def test_the_folder_takes_freemocaps_values_in_this_process_and_in_a_spawn_child(monkeypatch):
    """`freemocap/__init__.py` names `freemocap.certify_values` in `SKELLYCAM_CERTIFY_VALUES`; a spawn child inherits it."""
    monkeypatch.setattr(app_module, "_app", None)
    assert app_module.current().name == "freemocap"
    with multiprocessing.get_context("spawn").Pool(1) as pool:
        assert pool.apply(values_name) == "freemocap"


def test_the_shared_state_has_the_field_names_and_types_of_freemocaps_certification_object():
    """C11: the folder's state is part of freemocap's `certification` object, with the same names and the same
    encoding, so the wire shape does not change."""
    from freemocap.core.streaming.message_model import CertificationSnapshot
    snapshot, shared = get_type_hints(CertificationSnapshot), get_type_hints(CertifyState)
    assert {name: snapshot.get(name) for name in shared} == shared
    state = CertifyState(gpu_held_by=(PipelineHold("cameras", "c1"),), start_required=True)
    assert to_plain(state)["gpu_held_by"] == [{"kind": "cameras", "id": "c1"}]
    whole = CertificationSnapshot(**{name: getattr(state, name) for name in shared})
    assert {name: value for name, value in to_plain(whole).items() if name in shared} == to_plain(state)
