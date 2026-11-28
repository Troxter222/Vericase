"""Add click-only fade transitions to existing editable PowerPoint files."""
import re
import sys
from pathlib import Path
from zipfile import ZipFile

for value in sys.argv[1:]:
    deck = Path(value)
    temporary = deck.with_suffix(".tmp")
    with ZipFile(deck) as source, ZipFile(temporary, "w") as output:
        for entry in source.infolist():
            content = source.read(entry)
            if re.fullmatch(r"ppt/slides/slide[0-9]+\.xml", entry.filename) and b"<p:transition" not in content:
                transition = b'<p:transition spd="fast" advClick="1"><p:fade/></p:transition>'
                content = content.replace(b"</p:sld>", transition + b"</p:sld>", 1)
            output.writestr(entry, content)
    temporary.replace(deck)
