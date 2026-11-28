"""Runtime paths, overridable by environment for containers."""

import os
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[3]


def frontend_path(override=None):
    return Path(override or os.getenv("PHOENIX_FRONTEND", PROJECT / "frontend/dist"))


def results_path():
    return Path(os.getenv("PHOENIX_RESULTS", PROJECT / "results"))


def presentation_path():
    return Path(os.getenv("PHOENIX_PRESENTATION", PROJECT / "presentation"))
