"""Write a plugin for FreeMoCap.

    from freemocap_plugin_kit import connect

    with connect() as host:
        answer = host.ask(MyScreen)
        ...
        host.done(models=[...], pipelines=[...])

The spec is in `specs/plugins/` of FreeMoCap.
"""
from freemocap_plugin_kit.author import Host, PluginError, RefusedError, connect

INTERFACE = "2.1.0-alpha.1"
"""The FreeMoCap release that last changed the plugin interface."""

__all__ = ["INTERFACE", "Host", "PluginError", "RefusedError", "connect"]
