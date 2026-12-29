"""Ask PowerPoint how it lays out the parity decks (packages/pptx-render/tests/ppt-parity/expected.json)
and what it does to a box whose text is edited (refits.json beside it).

Windows with PowerPoint and pywin32 only. Usage (from the repo root):
  npx tsx tools/slides-parity/write-decks.mts <folder>
  python tools/slides-parity/measure_powerpoint.py <folder> [deck id ...]

With deck ids (or "refits") only those are measured and the other answers stay as they are.

Every text box becomes [[line text, left, top, height, width], ...] in points, relative to the box.
The height covers the space before and after a paragraph. The width is null where PowerPoint counts
more than the ink (a trailing space, a paragraph mark).
"""

import ctypes
import json
import os
import re
import sys
import time
import zipfile

import pythoncom
import winreg
from win32com.client import gencache

# Early binding: with late binding, TextRange2.GetLines(i, 1) silently returns wrong text.
gencache.EnsureModule("{2DF8D04C-5BFA-101B-BDE5-00AA0044DE52}", 0, 2, 8)
gencache.EnsureModule("{91493440-5A91-11CF-8700-00AA0060263B}", 0, 2, 12)

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.join(HERE, "..", "..", "packages", "pptx-render", "tests", "ppt-parity")
OUT = os.path.join(TESTS, "expected.json")
REFITS = os.path.join(TESTS, "refits.json")
WINDOW_KEY = r"Software\Microsoft\Office\16.0\PowerPoint\Options"
WINDOW_VALUES = ("Left", "Top", "Right", "Bottom", "AppMaximized")


def installed_fonts():
    names = set()
    for root in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        try:
            key = winreg.OpenKey(root, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts")
        except OSError:
            continue
        for i in range(winreg.QueryInfoKey(key)[1]):
            names.add(winreg.EnumValue(key, i)[0].lower())
    return names


def window_state():
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, WINDOW_KEY)
    except OSError:
        return {}
    out = {}
    for name in WINDOW_VALUES:
        try:
            out[name] = winreg.QueryValueEx(key, name)
        except OSError:
            pass
    return out


def restore_window(state):
    if not state:
        return
    key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, WINDOW_KEY, 0, winreg.KEY_SET_VALUE)
    for name, (value, kind) in state.items():
        winreg.SetValueEx(key, name, 0, kind, value)


def lines_of(text_range, left, top):
    rows = []
    for i in range(1, text_range.GetLines().Count + 1):
        ln = text_range.GetLines(i, 1)
        text = ln.Text
        rows.append(
            [
                text.rstrip("\r\n\x0b"),
                round(ln.BoundLeft - left, 1),
                round(ln.BoundTop - top, 1),
                round(ln.BoundHeight, 1),
                round(ln.BoundWidth, 1) if text == text.rstrip() else None,
            ]
        )
    return rows


def letters_of(shape):
    """Where every letter starts, line by line, without the spaces a line ends in: from the left
    edge of the box, from its top in vertical text."""
    text_range = shape.TextFrame2.TextRange
    level = shape.TextFrame2.Orientation == 1  # msoTextOrientationHorizontal
    rows = []
    for i in range(1, text_range.GetLines().Count + 1):
        ln = text_range.GetLines(i, 1)
        letters = [ln.GetCharacters(j, 1) for j in range(1, len(ln.Text.rstrip()) + 1)]
        rows.append([round(c.BoundLeft - shape.Left if level else c.BoundTop - shape.Top, 2) for c in letters])
    return rows


def measure(app, path, letters):
    boxes = {}
    pres = app.Presentations.Open(path, True, False, False)
    try:
        for slide in pres.Slides:
            for shape in slide.Shapes:
                if shape.HasTable:
                    table = shape.Table
                    for r in range(1, table.Rows.Count + 1):
                        for c in range(1, table.Columns.Count + 1):
                            tr = table.Cell(r, c).Shape.TextFrame2.TextRange
                            boxes[f"{shape.Name} | {r},{c}"] = {
                                "h": round(table.Rows(r).Height, 1),
                                # Cell bounds already start at the cell; the top inset is not in them
                                "lines": lines_of(tr, 0, 0),
                            }
                    continue
                if not shape.HasTextFrame:
                    continue
                frame = shape.TextFrame2
                boxes[shape.Name] = {
                    "h": round(shape.Height, 1),
                    "lines": lines_of(frame.TextRange, shape.Left, shape.Top),
                }
                if shape.Name in letters:
                    boxes[shape.Name]["letters"] = letters_of(shape)
    finally:
        pres.Close()
    return boxes


def measure_refits(app, path):
    """Edits every box without changing its text. PowerPoint fits text only in a deck that has a window."""
    saved = path[: -len(".pptx")] + "-edited.pptx"
    if os.path.exists(saved):
        os.remove(saved)
    pres = app.Presentations.Open(path, False, False, True)
    boxes = {}
    try:
        pres.Windows(1).WindowState = 2  # minimized
        shapes = [slide.Shapes(1) for slide in pres.Slides]
        for shape in shapes:
            text = shape.TextFrame.TextRange
            first = next(p for p in range(1, text.Paragraphs().Count + 1) if text.Paragraphs(p).Text.strip())
            # Typed over with itself: a letter put in and taken out again would leave its width behind
            letter = text.Paragraphs(first).Characters(1, 1)
            letter.Text = letter.Text
        pres.SaveCopyAs(saved)
        with zipfile.ZipFile(saved) as z:
            for i, shape in enumerate(shapes):
                xml = z.read(f"ppt/slides/slide{i + 1}.xml").decode("utf-8")
                fit = re.search(r"<a:normAutofit[^>]*>", xml)
                if fit:
                    ratio = [re.search(rf'{a}="(\d+)"', fit.group(0)) for a in ("fontScale", "lnSpcReduction")]
                    boxes[shape.Name] = [
                        int(ratio[0].group(1)) / 1000 if ratio[0] else 100,
                        int(ratio[1].group(1)) / 1000 if ratio[1] else 0,
                    ]
                else:
                    boxes[shape.Name] = [round(v, 2) for v in (shape.Left, shape.Top, shape.Width, shape.Height)]
    finally:
        pres.Saved = True
        pres.Close()
    return boxes


def main():
    folder = os.path.abspath(sys.argv[1])
    only = set(sys.argv[2:])
    manifest = json.load(open(os.path.join(folder, "manifest.json"), encoding="utf-8"))
    have = installed_fonts()
    added = []
    window = window_state()
    for family, files in manifest["fonts"].items():
        if any(n.startswith(family.lower()) for n in have):
            continue
        for f in files:  # this Windows session only; removed below
            if ctypes.windll.gdi32.AddFontResourceW(f):
                added.append(f)
    pythoncom.CoInitialize()
    app = None
    out = {}
    try:
        app = gencache.EnsureDispatch("PowerPoint.Application")
        if app.Presentations.Count:
            sys.exit("PowerPoint already has a presentation open. Close it and run again.")
        app.DisplayAlerts = 1  # ppAlertsNone
        version = f"{app.Version}.{app.Build}"
        t0 = time.time()
        for deck in manifest["decks"]:
            if only and deck["id"] not in only:
                continue
            boxes = measure(app, os.path.join(folder, deck["id"] + ".pptx"), set(deck["letters"]))
            out[deck["id"]] = {"fingerprint": deck["fingerprint"], "boxes": boxes}
            print(f"{deck['id']}: {len(boxes)} boxes, {time.time() - t0:.0f}s", flush=True)
        refits = None
        if not only or "refits" in only:
            refits = measure_refits(app, os.path.join(folder, manifest["refits"]["id"] + ".pptx"))
            print(f"refits: {len(refits)} boxes, {time.time() - t0:.0f}s", flush=True)
    finally:
        if app is not None and app.Presentations.Count == 0:
            app.Quit()
        for f in added:
            ctypes.windll.gdi32.RemoveFontResourceW(f)
        time.sleep(1)
        restore_window(window)
    if only:
        kept = json.load(open(OUT, encoding="utf-8"))["decks"]
        ids = [d["id"] for d in manifest["decks"]]
        out = {i: out.get(i) or kept[i] for i in ids if i in out or i in kept}
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        fh.write('{\n "powerpoint": %s,\n "decks": {\n' % json.dumps(version))
        decks = []
        for name, d in out.items():
            rows = ",\n".join(
                f"   {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}"
                for k, v in d["boxes"].items()
            )
            decks.append(
                f'  {json.dumps(name)}: {{\n   "fingerprint": {json.dumps(d["fingerprint"])},\n   "boxes": {{\n{rows}\n   }}\n  }}'
            )
        fh.write(",\n".join(decks))
        fh.write("\n }\n}\n")
    print("wrote", os.path.normpath(OUT))
    if refits is None:
        return
    with open(REFITS, "w", encoding="utf-8", newline="\n") as fh:
        rows = ",\n".join(f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v)}" for k, v in refits.items())
        fh.write(
            '{\n "powerpoint": %s,\n "fingerprint": %s,\n "boxes": {\n%s\n }\n}\n'
            % (json.dumps(version), json.dumps(manifest["refits"]["fingerprint"]), rows)
        )
    print("wrote", os.path.normpath(REFITS))


if __name__ == "__main__":
    main()
