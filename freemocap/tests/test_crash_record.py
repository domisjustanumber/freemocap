"""freemocap's part of the crash record of a certify run: the crashed pair's failure. The tests of the crash record are in
SkellyCam (`skellycam/tests/certify/test_certify_app_crash_record.py`)."""

from freemocap.system.certify import checks


def test_a_crashed_gpu_check_is_skellytrackers_failed_quick_check_of_that_pair(monkeypatch):
    """By skellytracker's public `check_label` and `record_failed_pair`; skellytracker's own tests cover what it stores."""
    import skellytracker.certification as tracker
    from skellytracker.core.system import host as host_module
    monkeypatch.setattr(host_module, "gpu_device_keys", lambda host=None: (("gpu:10de:2484:0", None), ("gpu:10de:2204:0", None)))
    stored = []

    def record_failed_pair(execution_provider, device_key):
        if execution_provider == "gone":
            raise ValueError(execution_provider)
        stored.append((execution_provider, device_key))
    monkeypatch.setattr(tracker, "record_failed_pair", record_failed_pair)
    checks.record_provider_failure("cpu:video")  # no pair: nothing stored
    checks.record_provider_failure("posthoc-session")
    checks.record_provider_failure("fake-ep@10de-2484-0:video")
    checks.record_provider_failure("fake-ep@10de-9999-0")  # a GPU this system does not have
    checks.record_provider_failure("gone@10de-2204-0")  # skellytracker refuses it; logged, not raised
    assert stored == [("fake-ep", "gpu:10de:2484:0")]
