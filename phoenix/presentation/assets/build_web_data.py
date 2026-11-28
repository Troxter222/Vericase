"""Export the browser presentation's offline data from the editable deck."""

import json
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
COLOR_NAMES = {
    "base": "background",
    "surface": "sidebar",
    "line": "border",
    "accent": "accent",
    "ink": "heading",
    "muted": "text-secondary",
    "success": "success",
    "danger": "danger",
}
NS = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main"}


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def appendix_notes():
    with ZipFile(ROOT / "PHOENIX_TECHNICAL_APPENDIX.pptx") as deck:
        return [
            "\n".join(
                item.text
                for item in ElementTree.fromstring(
                    deck.read(f"ppt/notesSlides/notesSlide{index}.xml")
                ).findall(".//a:t", NS)
                if item.text and item.text.strip() != str(index)
            )
            for index in range(1, 16)
        ]


tokens = load(ROOT.parent / "branding/DESIGN_TOKENS.json")["color"]["light"]
chart_data = load(ROOT / "charts/slide_data.json")
deck_data = {
    "colors": {name: tokens[key] for name, key in COLOR_NAMES.items()},
    "results": [
        {"id": name, "label": chart_data["labels"][name], "loss": chart_data["means"][name]["economic_loss"]}
        for name in chart_data["ids"]
    ],
}
notes = {
    "main": load(ROOT / "assets/speaker-notes.json"),
    "tech": appendix_notes(),
}
(ROOT / "assets/web-notes.js").write_text(
    f"window.phoenixNotes = {json.dumps(notes, ensure_ascii=False)};\n"
    f"window.phoenixDeck = {json.dumps(deck_data, ensure_ascii=False)};\n",
    encoding="utf-8",
)
