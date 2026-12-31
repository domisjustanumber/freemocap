"""The conversation with the user. FreeMoCap starts this module."""
from typing import Literal

from freemocap_plugin_kit import PluginError, connect
from pydantic import BaseModel, DirectoryPath, Field, field_validator

from example_plugin.convert import convert, read_project
from example_plugin.describe import PLUGIN, model_id_for, write_files


class ChooseProject(BaseModel):
    """Choose the folder that has the file points.txt."""

    folder: DirectoryPath = Field(title="Project folder")

    @field_validator("folder")
    @classmethod
    def _has_points(cls, folder: DirectoryPath) -> DirectoryPath:
        if not (folder / "points.txt").is_file():
            raise ValueError("This folder has no file points.txt.")
        return folder


class ChooseModel(BaseModel):
    """Tell how FreeMoCap must run and show the model."""

    name: str = Field(title="Name", min_length=1, max_length=40)
    size: int = Field(256, title="Picture size", ge=64, le=1024, multiple_of=32)
    license: Literal["MIT", "Apache-2.0", "CC-BY-4.0"] = Field(
        title="License of your model"
    )


def main() -> None:
    with connect() as host:
        project = read_project(host.ask(ChooseProject).folder)
        if not project.points:
            raise PluginError("The file points.txt has no point names.")
        while True:
            choice = host.ask(ChooseModel)
            model_id = model_id_for(choice.name)
            if host.claim_name(model_id):  # before the long work
                break
            host.notice("Give the model another name.")
        host.progress(0.2, "Converting")
        onnx_name = f"{model_id}-{choice.size}x{choice.size}_b3_fp32.onnx"
        sha256 = convert(
            project, choice.size, host.work_folder / PLUGIN / model_id / onnx_name
        )
        host.progress(0.9, "Writing the pipeline")
        host.done(
            **write_files(
                host.work_folder,
                project,
                choice.name,
                choice.size,
                onnx_name,
                sha256,
                choice.license,
            )
        )


if __name__ == "__main__":
    main()
