"""Optional development-only icon regeneration; runtime has no dependency."""
from pathlib import Path
import cairosvg
root=Path(__file__).resolve().parents[1]/"public"
for size,name in ((180,"apple-touch-icon.png"),(192,"icon-192.png"),(512,"icon-512.png")):
    cairosvg.svg2png(url=str(root/"icon.svg"),write_to=str(root/name),output_width=size,output_height=size)
