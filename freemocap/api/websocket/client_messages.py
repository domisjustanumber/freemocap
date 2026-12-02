"""Validate client messages before they change connection state."""
from pydantic import BaseModel, Field, FiniteFloat, StrictBool


class ClientMessageError(ValueError):
    """Invalid input closes its connection, without changing application state."""


class DisplayImageSize(BaseModel):
    width: FiniteFloat
    height: FiniteFloat


class FrameAcknowledgment(BaseModel):
    frameNumber: int = Field(ge=0)
    displayImageSizes: dict[str, DisplayImageSize] | None = None


class PipelineTimingInterest(BaseModel):
    """Whether this connection wants pipeline timing messages; the client sends it again on every connect."""
    pipelineTiming: StrictBool


class FramesInterest(BaseModel):
    """Whether this connection wants frame messages (a new connection does); the client sends false again on every connect."""
    frames: StrictBool
