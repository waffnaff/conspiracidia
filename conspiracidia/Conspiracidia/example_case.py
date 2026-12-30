"""A complete, clearly fictional example case built in the normal board format."""
import json
import math
from pathlib import Path

TITLE = "The Hollowmere Signal"
CATEGORY = 5
TAGS = "fictional, example, blackout, radio, 1974"
BODY = (
    "On 13 July 1974 the mountain town of Hollowmere lost power at 2:13 a.m. for 47 minutes. "
    "That same night a radio amateur recorded a repeating tone pattern, a light was seen on the mast above "
    "Ashford Dam, and observatory assistant Iris Vane disappeared for three days.\n\n"
    "My theory: the dam's 'telemetry' mast was a test transmitter. The blackout hid the test, "
    "and Iris saw it from Pike Ridge.\n\n"
    "This is a fictional case, written to show what a Conspiracidia board can hold. "
    "Every person, place, document and picture in it is invented."
)
SOURCES = (
    "All material is fictional and was created for this example.\n"
    "The Hollowmere Courier, 15 and 17 July 1974 (invented)\n"
    "W. Hale, chart recording on 7.205 MHz (invented)\n"
    "Ashford Power duty log (invented)\n"
    "Illustrations drawn for this example."
)
IMAGES = ("dam", "clock", "map", "signal", "observatory")
FOLDER = Path(__file__).parent / "examples" / "hollowmere"

# Library sizes of the items used (the Medium preset), matching static/studio/model.js.
BASE = {
    ("sticky", "classic"): (220, 200, "#efd98e"), ("sticky", "yellow"): (220, 200, "#ffe45c"),
    ("paper", "warning"): (280, 200, "#ffd9c9"), ("label", "tape"): (220, 64, "#ead49c"),
    ("card", "index"): (320, 200, "#fdfbf3"), ("evidence", "note"): (260, 200, "#e6e6cf"),
    ("newspaper", "clipping"): (300, 260, "#ddd2b6"), ("letter", "plain"): (320, 240, "#f7ebce"),
    ("document", "classified"): (380, 480, "#efe6cc"), ("document", "research"): (380, 480, "#fbf8ef"),
    ("document", "blank"): (340, 440, "#fbf8f0"),
    ("image", "polaroid"): (260, 300, "#fbfaf4"), ("image", "evidence"): (300, 280, "#f1ece0"),
    ("image", "vintage"): (280, 230, "#efe2c2"), ("map", "map"): (460, 330, "#e7d8ab"),
    ("map", "diagram"): (420, 320, "#f2f3ee"),
    ("casefile", "manila"): (460, 200, "#d8ae6c"), ("classification", "stamp"): (260, 80, "#f1e2b2"),
    ("report", "typed"): (400, 440, "#fff3d2"), ("sources", "sheet"): (360, 280, "#e6e6cf"),
    ("identity", "card"): (305, 155, "#f4e7c1"),
    ("lamp", "banker"): (390, 535, "#a17c3c"), ("notebook", "leather"): (240, 320, "#573325"),
    ("lens", "brass"): (220, 285, "#433427"), ("folder", "manila"): (360, 250, "#d8ae6c"),
}
SIZES = {"s": .75, "m": 1, "l": 1.3, "xl": 1.6}
ASPECT = {"dam": 960 / 720, "clock": 1, "map": 1100 / 780, "signal": 1100 / 560, "observatory": 880 / 680}


def build(media):
    """Return the layout; `media` maps image names to their /media/<id> URLs."""
    nodes, links = [], []

    def item(key, kind, style, x, y, rotation=0, size="m", text="", image=None, **extra):
        w, h, color = BASE[(kind, style)]
        k = SIZES[size]
        if image:
            aspect = ASPECT[image]
            w = math.sqrt(w * h * k * k * aspect)
            h = w / aspect
        else:
            w, h = w * k, h * k
        node = dict(id=key, type=kind, style=style, x=x, y=y, w=round(w), h=round(h), rotation=rotation,
                    color=color, text=text, **extra)
        if size != "m":
            node["size"] = size
        if image:
            node["image"] = media[image]
        nodes.append(node)

    def tie(a, b, why="", **extra):
        links.append(dict(id=f"l{len(links) + 1}", a=a, b=b, why=why, **extra))

    # Case heading
    item("case", "casefile", "manila", 600, -350, -1, "l")
    item("category", "classification", "stamp", 1010, -420, 4)
    item("fiction", "paper", "warning", -440, -370, -3, "s",
         "Fictional case. Every person, place and record here is invented.")
    # The blackout
    item("tag-blackout", "label", "tape", -380, -215, -2, "l", "THE BLACKOUT")
    item("courier", "newspaper", "clipping", -390, 20, -2, "l",
         "TOWN GOES DARK FOR 47 MINUTES\nEvery light in Hollowmere failed at 2:13 a.m. Saturday. "
         "Ashford Power blamed a lightning strike at the dam substation. Residents say the night was clear "
         "and full of stars.", title="THE HOLLOWMERE COURIER")
    item("clock", "image", "polaroid", -10, -30, 4, "m", "Mill Road kitchen clock, stopped at 2:13", "clock")
    item("exhibit", "evidence", "note", -470, 400, -3, "m",
         "Exhibit A\nEvery electric clock in town read 2:13 the next morning.")
    item("sky", "sticky", "classic", -150, 360, 5, "m", "Lightning, under a clear sky?")
    # The report and the map
    item("report", "report", "typed", 600, 40, -1)
    item("map", "map", "map", 290, 520, 2, "m", "Survey sheet 14, marked up", "map")
    # The signal
    item("tag-signal", "label", "tape", 1460, -430, 2, "l", "THE SIGNAL")
    item("chart", "map", "diagram", 1490, -170, 1, "l", "Chart recording, 7.205 MHz", "signal")
    item("notes", "document", "research", 1085, 160, -2, "s",
         "Five tone bursts: 2-1-3-7-4.\nRead as a time and date: 2:13, July '74.\n"
         "7.205 MHz is not an Ashford Power channel.\nCounty records list the dam mast as 'telemetry', "
         "installed spring 1974.")
    item("dam", "image", "evidence", 1560, 230, -3, "l", "Ashford Dam mast, 2:20 a.m.", "dam")
    item("mast", "sticky", "yellow", 1700, 810, -4, "m", "Who paid for the 'telemetry' mast?")
    # The witness
    item("letter", "letter", "plain", 880, 560, -2, "m",
         "W.\nI only walked down to look at the dam light. When I got home the milk on the step was "
         "three days old. I lost an hour. They say I lost three days.\nI.V.")
    item("found", "newspaper", "clipping", 880, 830, 3, "s",
         "ASSISTANT FOUND SAFE\nIris Vane, 26, was found on Pike Road on Tuesday. She told deputies she had "
         "been gone 'about an hour'.", title="THE HOLLOWMERE COURIER")
    item("observatory", "image", "vintage", 1560, 560, 3, "m", "Pike Ridge Observatory", "observatory")
    item("file", "document", "classified", 1235, 660, 2, "s",
         "PERSONNEL FILE\nVANE, Iris\nNight assistant, Pike Ridge\nAbsent 13 to 16 July 1974\n"
         "Reason: ██████████\nFile transferred to: ██████")
    # Analysis
    item("alternatives", "card", "index", -120, 640, -2, "m",
         "Alternative explanations\n• Ordinary substation fault\n• Electric clocks stop in any power cut\n"
         "• Hale heard a distant station\n• Iris was lost on the ridge")
    item("conclusion", "document", "blank", -470, 790, 1, "m",
         "CONCLUSION\nThe stopped clocks are not strange: mains clocks stop when the power fails.\n"
         "Still unexplained: a 'lightning' fault under clear skies, a signal that began and ended with the "
         "blackout, and three missing days.\nNext step: find who paid for the mast.", font="type")
    # Timeline
    item("tag-time", "label", "tape", -440, 1060, -2, "l", "TIMELINE")
    events = [("01:50", "Hale starts listening on 7.205 MHz"), ("02:13", "All power fails. Clocks stop."),
              ("02:13", "Tones begin: 2-1-3-7-4"), ("02:20", "Light seen on the dam mast"),
              ("03:00", "Power back. Signal stops."), ("16 July", "Iris Vane walks back into town")]
    for i, (when, what) in enumerate(events):
        item(f"t{i}", "card", "index", -100 + i * 300, 1060, (-2, 2, -1, 3, -2, 1)[i], "s", f"{when}\n{what}")
    item("sources", "sources", "sheet", 1700, 1060, 2, "s")
    # Desk
    item("lamp", "lamp", "banker", -620, 1560, 0, lit=True, glow=75, tone="warm")
    item("log", "notebook", "leather", 120, 1640, -6, text="Hale's log", pages=[
        "W. HALE: LISTENING LOG\n13 July 1974\n01:50 Quiet band. Static only.\n02:13 Lights out. Radio on battery.\n"
        "02:13 Tone bursts start on 7.205. Five groups.",
        "Counted the groups: 2, 1, 3, 7, 4. Again every two minutes.\n02:20 White light up on the dam mast. "
        "No lightning. Stars out.",
        "03:00 Power back. Signal gone mid-pattern.\nTold the Courier. They printed the lightning story anyway."])
    item("statements", "folder", "manila", 860, 1560, 4, text="Witness statements", pages=[
        "Statement: M. Ordway, Mill Road\nWoke when the fridge stopped. Every clock in the house said 2:13. "
        "No thunder. I sat on the porch and could see the Milky Way.",
        "Statement: Ashford Power duty engineer (name withheld)\nSubstation tripped at 02:13. The log says "
        "'lightning, suspected'. I did not see a strike. The mast is not ours to maintain.",
        "Statement: I. Vane\nI was at the dome until about two. I walked down to look at the dam light. "
        "I was back within the hour. Everyone tells me it was Tuesday."])
    item("lens", "lens", "brass", 1560, 1650, -18)
    item("filed", "identity", "card", 1240, 1500, 3)

    tie("case", "report", "The case")
    tie("case", "courier", "The blackout")
    tie("case", "chart", "The signal")
    tie("courier", "clock", "2:13", tag=True)
    tie("courier", "sky")
    tie("clock", "exhibit")
    tie("exhibit", "alternatives", "A power cut stops every electric clock", style="dashed", color="#2f4f7a")
    tie("sky", "conclusion")
    tie("alternatives", "conclusion")
    tie("chart", "notes", "Reading the bursts")
    tie("chart", "dam", "Same night", tag=True)
    tie("notes", "mast")
    tie("dam", "map")
    tie("map", "observatory", "Line of sight", tag=True)
    tie("observatory", "letter")
    tie("letter", "found")
    tie("letter", "file")
    for i in range(len(events) - 1):
        tie(f"t{i}", f"t{i + 1}", style="taut")
    room = dict(board="cork", frame="darkwood", pin="red", thread="classic", wall="wood", desk="walnut",
                light="warm", brightness=100, shadow=60, size="l", orient="land", texture=60,
                boardW=2500, boardH=1700)
    return dict(version=1, room=room, nodes=nodes, links=links)


def install(con, author):
    """Add the example once, with its pictures stored like any uploaded image."""
    if con.execute("SELECT 1 FROM theories WHERE author=? AND title=?", (author, TITLE)).fetchone():
        return
    number = con.execute("""INSERT INTO theories(author,title,category,body,sources,tags,published,layout)
                            VALUES(?,?,?,?,?,?,1,'{}')""",
                         (author, TITLE, CATEGORY, BODY, SOURCES, TAGS)).lastrowid
    media = {}
    for name in IMAGES:
        row = con.execute("INSERT INTO media(theory,mime,content) VALUES(?,?,?)",
                          (number, "image/jpeg", (FOLDER / f"{name}.jpg").read_bytes()))
        media[name] = f"/media/{row.lastrowid}"
    con.execute("UPDATE theories SET layout=? WHERE id=?",
                (json.dumps(build(media), ensure_ascii=False, separators=(",", ":")), number))
