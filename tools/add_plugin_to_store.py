"""Write the entry of one plugin release to a plugin list of FreeMoCap, then review the change and commit it.

    uv run python tools/add_plugin_to_store.py experimental https://.../example-0.1.0.zip --author FreeMoCap --download-bytes 350000000 --installed-bytes 1400000000

It downloads the zip from the address that the users get, so the hashes are those of the published file.
`prod` is the list of the published plugins. To publish an experimental plugin, add it to `prod` and delete its entry in the other list.
An entry that exists keeps its author and its sizes, unless you give new ones.
"""
import argparse
import hashlib
import io
import json
import tempfile
import zipfile
from datetime import UTC, datetime
from pathlib import Path

from freemocap_plugin_kit import INTERFACE
from freemocap_plugin_kit.description import read_description, why_not

from freemocap.core.plugins.plugin_folder import hashes_of
from freemocap.core.plugins.plugin_store import RELEASE_LISTS

MEASURED = ("author", "download_bytes", "installed_bytes")


def add(address: str, archive: bytes, store: Path, **measured) -> dict:
    """Add the plugin of `archive` to the list, or replace its entry. Return the entry."""
    if not address.startswith("https://"):
        raise SystemExit("The address must start with https://.")
    with tempfile.TemporaryDirectory() as place:
        with zipfile.ZipFile(io.BytesIO(archive)) as opened:
            opened.extractall(place)
        about, files = read_description(Path(place)), hashes_of(Path(place))
    if problem := why_not(about, INTERFACE, about.systems[0]):
        raise SystemExit(problem)
    data = json.loads(store.read_text(encoding="utf-8"))
    others = [entry for entry in data["plugins"] if entry["name"] != about.name]
    old = next((entry for entry in data["plugins"] if entry["name"] == about.name), {})
    measured = {key: measured.get(key) or old.get(key) for key in MEASURED}
    if absent := [key for key, value in measured.items() if not value]:
        raise SystemExit(f"A new plugin needs: {', '.join(absent)}.")
    entry = {
        "name": about.name,
        "title": about.title,
        "type": about.type,
        "summary": about.summary,
        "version": about.version,
        "interface": about.interface,
        "systems": list(about.systems),
        **measured,
        "archive": address,
        "sha256": hashlib.sha256(archive).hexdigest(),
        "files": dict(sorted(files.items())),
    }
    data["plugins"] = sorted([*others, entry], key=lambda plugin: plugin["name"])
    data["updated"] = datetime.now(UTC).isoformat(timespec="seconds")
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    store.write_text(text, encoding="utf-8", newline="\n")
    return entry


def main() -> None:
    from skellytracker.core.library import https_opener

    parser = argparse.ArgumentParser(description=__doc__.partition("\n")[0])
    parser.add_argument("list", choices=RELEASE_LISTS)
    parser.add_argument(
        "address", help="the https address of the zip, for example of a GitHub release"
    )
    parser.add_argument("--author")
    parser.add_argument(
        "--download-bytes",
        type=int,
        help="all that an install downloads, of the largest system",
    )
    parser.add_argument(
        "--installed-bytes",
        type=int,
        help="the space of an install, of the largest system",
    )
    choice = vars(parser.parse_args())
    with https_opener().open(choice["address"], timeout=60) as response:
        archive = response.read()
    store = RELEASE_LISTS[choice.pop("list")]
    entry = add(choice.pop("address"), archive, store, **choice)
    print(
        f"{entry['title']} {entry['version']} is in {store}. Review the change, then commit it."
    )


if __name__ == "__main__":
    main()
