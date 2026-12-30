import json
import re
from io import BytesIO

from flask import Response, abort, redirect, render_template, request, session, url_for
from PIL import Image

from layouts import legacy_layout


NODE_TYPES = {
    # Notes
    "sticky", "paper", "card", "evidence", "text", "label",
    # Documents
    "document", "newspaper", "letter",
    # Images
    "image", "map",
    # Desk objects
    "folder", "notebook", "stack", "envelope", "lens", "pen", "clips",
    # Accessories
    "lamp", "coffee", "clock", "camera", "marker", "ruler", "tape", "pushpin", "binder", "decor",
    # Structure
    "corkboard", "frame", "shelf", "holder", "mat",
    # Case records, filled from the theory's details
    "casefile", "report", "identity", "sources", "classification",
}
CONTAINERS = {"folder", "notebook", "envelope", "stack"}
MATERIALS = {
    "wall": ("cork", "wood", "concrete", "wallpaper", "dark", "plaster"),
    "desk": ("walnut", "oak", "vintage", "black", "metal", "aged"),
    "light": ("warm", "cold", "dim"),
}
ROOM_OPTIONS = {
    # "framed", "large", "none" and "wood" are kept so older saved rooms still load and save.
    "board": ("cork", "darkcork", "vintage", "black", "fabric", "paper", "wood", "framed", "large", "none"),
    "frame": ("darkwood", "walnut", "metal", "brass", "minimal", "none", "wood"),
    "size": ("s", "m", "l", "xl"),
    "orient": ("land", "port"),
    "pin": ("red", "brass", "black", "white", "mixed"),
    "thread": ("classic", "yarn", "fine"),
}
ROOM_NUMBERS = {"brightness": (40, 140), "shadow": (0, 100), "expansion": (0, 3),
                "boardW": (800, 9000), "boardH": (600, 6000), "frameW": (0, 80), "texture": (0, 100)}
BOUNDS = {"x": (-10000, 10000), "y": (-10000, 10000),
          "w": (16, 4000), "h": (16, 4000), "rotation": (-180, 180)}
NODE_CHOICES = {
    "font": ("type", "hand", "serif", "sans", "mono"),
    "align": ("left", "center", "right", "justify"),
    "list": ("none", "bullet", "number"),
    "tone": ("warm", "cool"),
    "size": ("s", "m", "l", "xl"),
}
NODE_NUMBERS = {"lineHeight": (0.8, 3), "letterSpacing": (-2, 20), "paraSpace": (0, 80),
                "opacity": (0.1, 1), "border": (0, 40), "glow": (0, 100)}
NODE_FLAGS = {"locked", "hidden", "ratio", "lit"}
NODE_KEYS = (set(BOUNDS) | set(NODE_CHOICES) | set(NODE_NUMBERS) | NODE_FLAGS |
             {"id", "type", "text", "color", "image", "runs", "title", "titleRuns", "pages",
              "style", "group", "borderColor", "crop"})
LINK_STYLES = ("curve", "straight", "loose", "taut", "dashed", "arrow")
RUN_KEYS = {"text", "ink", "highlight", "bold", "italic", "underline", "size"}
ID = re.compile(r"[a-zA-Z0-9_-]{1,64}")
HEX = re.compile(r"#[a-fA-F0-9]{6}")
IMAGE_LIMIT = 4 * 1024 * 1024
LAYOUT_LIMIT = 1_000_000
REVISIONS_KEPT = 20


def reject(message, status=400):
    abort(Response(message, status=status, mimetype="text/plain"))


def read_image(file):
    if not file:
        reject("Missing image upload.")
    data = file.read(IMAGE_LIMIT + 1)
    if len(data) > IMAGE_LIMIT:
        reject("Choose a JPEG or PNG up to 4 MB.")
    try:
        with Image.open(BytesIO(data), formats=("JPEG", "PNG")) as image:
            if image.width * image.height > 20_000_000 or getattr(image, "is_animated", False):
                reject("Choose a still image up to 20 megapixels.")
            mime = Image.MIME[image.format]
            image.verify()
        # verify checks file structure; decode the pixels as well.
        with Image.open(BytesIO(data), formats=("JPEG", "PNG")) as image:
            image.load()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        reject("Choose a valid JPEG or PNG.")
    return data, mime


def valid_text(value, limit):
    return isinstance(value, str) and len(value) <= limit and not re.search(r"[\ud800-\udfff]", value)


def number(value, low, high):
    return type(value) in (int, float) and low <= value <= high


def hex_color(value):
    return isinstance(value, str) and HEX.fullmatch(value)


def validate_formats(node, text="text", key="runs"):
    runs = node.get(key, [])
    if not isinstance(runs, list) or len(runs) > 1000:
        reject("Use at most 1000 text sections per item.")
    for run in runs:
        if (not isinstance(run, dict) or set(run) - RUN_KEYS
                or not valid_text(run.get("text"), 20000)
                or any(type(run.get(flag, False)) is not bool for flag in ("bold", "italic", "underline"))
                or type(run.get("size", 16)) is not int or not 8 <= run.get("size", 16) <= 96):
            reject("Invalid text formatting.")
        for color in ("ink", "highlight"):
            if color in run and not hex_color(run[color]):
                reject("Invalid text color.")
    if runs and "".join(run["text"] for run in runs) != node.get(text, ""):
        reject("Formatted text does not match the note.")


def validate_room(room):
    allowed = set(MATERIALS) | set(ROOM_OPTIONS) | set(ROOM_NUMBERS) | {"camera", "wallColor", "boardColor"}
    if not isinstance(room, dict) or room.keys() - allowed:
        reject("Invalid room settings.")
    for key, options in MATERIALS.items():
        if room.get(key) not in options:
            reject("Unknown material or lighting.")
    for key, options in ROOM_OPTIONS.items():
        if key in room and room[key] not in options:
            reject("Unknown board, frame, size, pin or string style.")
    if type(room.get("brightness")) is not int:
        reject("Invalid room brightness.")
    for key, (low, high) in ROOM_NUMBERS.items():
        if key in room and (type(room[key]) is not int or not low <= room[key] <= high):
            reject("Invalid room size, brightness or shadow.")
    for key in ("wallColor", "boardColor"):
        if key in room and not hex_color(room[key]):
            reject("Invalid wall or board color.")
    if "camera" in room:
        camera = room["camera"]
        if not isinstance(camera, dict) or set(camera) != {"x", "y", "scale"}:
            reject("Invalid starting camera.")
        for key, low, high in (("x", -10000, 10000), ("y", -10000, 10000), ("scale", .001, 4)):
            if not number(camera[key], low, high):
                reject("Invalid camera position or zoom.")


def validate_node(node, ids):
    if not isinstance(node, dict) or node.keys() - NODE_KEYS:
        reject("Invalid board item.")
    key = node.get("id")
    if not isinstance(key, str) or not ID.fullmatch(key) or key in ids:
        reject("Invalid or duplicate item ID.")
    ids.add(key)
    kind = node.get("type")
    if kind not in NODE_TYPES or not valid_text(node.get("text"), 20000):
        reject("Invalid item type or text.")
    if ("title" in node or "titleRuns" in node) and (
            kind != "newspaper" or not valid_text(node.get("title", ""), 120)):
        reject("Invalid newspaper title.")
    validate_formats(node, "title", "titleRuns")
    validate_formats(node)
    if not hex_color(node.get("color")):
        reject("Invalid item color.")
    for field, (low, high) in BOUNDS.items():
        if not number(node.get(field), low, high):
            reject("Invalid item position, size or rotation.")
    if "image" in node and not valid_text(node["image"], 128):
        reject("Invalid image reference.")
    if "pages" in node and (kind not in CONTAINERS or not isinstance(node["pages"], list)
                            or len(node["pages"]) > 50
                            or not all(valid_text(page, 10000) for page in node["pages"])):
        reject("Use up to 50 documents or pages of 10000 characters each.")
    if "lit" in node and kind != "lamp":
        reject("Invalid lamp setting.")
    for flag in NODE_FLAGS & node.keys():
        if type(node[flag]) is not bool:
            reject("Invalid item setting.")
    for field, options in NODE_CHOICES.items():
        if field in node and node[field] not in options:
            reject("Invalid text, size or lamp option.")
    for field, (low, high) in NODE_NUMBERS.items():
        if field in node and not number(node[field], low, high):
            reject("Invalid spacing, opacity, border or brightness.")
    if "style" in node and not (isinstance(node["style"], str) and re.fullmatch(r"[a-z0-9-]{1,24}", node["style"])):
        reject("Invalid item style.")
    if "group" in node and not (isinstance(node["group"], str) and ID.fullmatch(node["group"])):
        reject("Invalid group.")
    if "borderColor" in node and not hex_color(node["borderColor"]):
        reject("Invalid border color.")
    if "crop" in node:
        crop = node["crop"]
        if (not isinstance(crop, list) or len(crop) != 3 or not number(crop[0], 0, 100)
                or not number(crop[1], 0, 100) or not number(crop[2], 1, 5)):
            reject("Invalid image crop.")


def validate_link(link, ids, pairs, link_ids):
    if not isinstance(link, dict) or link.keys() - {"id", "a", "b", "why", "color", "width", "style", "tag"}:
        reject("Invalid connection.")
    a, b = link.get("a"), link.get("b")
    if not all(isinstance(key, str) and key in ids for key in (a, b)):
        reject("Unknown connection endpoint.")
    pair = frozenset((a, b))
    if a == b or pair in pairs or not valid_text(link.get("why", ""), 1000):
        reject("Invalid or duplicate connection.")
    pairs.add(pair)
    if "id" in link:
        if not isinstance(link["id"], str) or not ID.fullmatch(link["id"]) or link["id"] in link_ids:
            reject("Invalid or duplicate connection ID.")
        link_ids.add(link["id"])
    if ("color" in link and not hex_color(link["color"])
            or "width" in link and not number(link["width"], 1, 12)
            or "style" in link and link["style"] not in LINK_STYLES
            or "tag" in link and type(link["tag"]) is not bool):
        reject("Invalid connection style.")


def parse_layout(raw):
    if len(raw) > LAYOUT_LIMIT:
        reject("Board is too large.")
    try:
        layout = json.loads(raw)
    except (ValueError, RecursionError):
        reject("Invalid board JSON.")
    if (not isinstance(layout, dict) or set(layout) - {"room"} != {"version", "nodes", "links"}
            or type(layout["version"]) is not int or layout["version"] != 1):
        reject("Invalid board format.")
    if "room" in layout:
        validate_room(layout["room"])
    nodes, links = layout["nodes"], layout["links"]
    if not isinstance(nodes, list) or len(nodes) > 300 or not isinstance(links, list) or len(links) > 500:
        reject("Use up to 300 items and 500 connections.")
    ids = set()
    for node in nodes:
        validate_node(node, ids)
    if sum(node["type"] == "identity" for node in nodes) > 1:
        reject("Use one Filed by card.")
    pairs, link_ids = set(), set()
    for link in links:
        validate_link(link, ids, pairs, link_ids)
    return layout


def media_refs(text):
    return {int(found) for found in re.findall(r'"/media/(\d+)"', text or "")}


def check_media(con, item, number, layout, uploads):
    """Store new uploads and reject images from other theories."""
    allowed = {f"/media/{row['id']}" for row in con.execute("SELECT id FROM media WHERE theory=?", (number,))}
    if item and item["mime"]:
        allowed.add(f"/image/{number}")
    if item and item["photo"]:
        allowed.add(f"/static/{item['photo']}.jpg")
    for node in layout["nodes"]:
        source = node.get("image")
        if not source:
            continue
        if source in uploads:
            content, mime = uploads[source]
            result = con.execute("INSERT INTO media(theory,mime,content) VALUES(?,?,?)", (number, mime, content))
            node["image"] = f"/media/{result.lastrowid}"
        elif source not in allowed:
            reject("Image does not belong to this theory.")


def prune(con, number):
    """Keep recent revisions and the images that the theory, its autosave or revisions still use."""
    con.execute("""DELETE FROM revisions WHERE theory=? AND id NOT IN
                   (SELECT id FROM revisions WHERE theory=? ORDER BY id DESC LIMIT ?)""",
                (number, number, REVISIONS_KEPT))
    used = set()
    for row in con.execute("""SELECT layout AS text FROM theories WHERE id=?
                              UNION ALL SELECT pending FROM theories WHERE id=?
                              UNION ALL SELECT layout FROM revisions WHERE theory=?""", (number, number, number)):
        used |= media_refs(row["text"])
    stale = [(row["id"],) for row in con.execute("SELECT id FROM media WHERE theory=?", (number,))
             if row["id"] not in used]
    con.executemany("DELETE FROM media WHERE id=?", stale)


def save(con, item, categories):
    form = request.form
    autosave = form.get("autosave") == "1"
    action = form.get("action", "publish")
    if action not in ("draft", "publish") or (action == "draft" and item and item["published"] and not autosave):
        reject("Invalid publishing action.")
    title, body, sources, tags = (form.get(k, "").strip() for k in ("title", "body", "sources", "tags"))
    category = form.get("category", type=int)
    pending = autosave and item and item["published"]
    published = action == "publish" and not autosave
    if (len(title) > 100 or len(body) > 20000 or (published and (not title or not body))
            or ((published or form.get("category")) and category not in range(len(categories)))):
        reject("Enter a title, category and description within the limits.")
    if len(sources) > 10000 or len(tags) > 500:
        reject("Keep sources within 10000 characters and tags within 500.")

    layout = parse_layout(form["layout"]) if "layout" in form else None
    if item and layout is None:
        reject("Include the board when editing a theory.")
    nodes = layout["nodes"] if layout else []
    if published and layout is not None and not any(
            n["text"].strip() or n.get("image") or n["type"] in ("casefile", "report")
            or any(page.strip() for page in n.get("pages", [])) for n in nodes):
        reject("Add text or an image to the board before publishing.")
    cover = request.files.get("image")
    blob, mime = read_image(cover) if cover else (None, None)
    uploads = {}
    for node in nodes:
        source = node.get("image", "")
        if source.startswith("upload:"):
            if source != "upload:" + node["id"]:
                reject("Invalid upload reference.")
            uploads[source] = read_image(request.files.get(source))
    if autosave and (not item or uploads or blob):
        reject("Save manually to create a theory or store new images.")

    if pending:
        # Published theories autosave privately; visitors keep seeing the published version.
        check_media(con, item, item["id"], layout, {})
        draft = dict(title=title, category=category, body=body, sources=sources, tags=tags, layout=layout)
        with con:
            con.execute("UPDATE theories SET pending=? WHERE id=? AND author=?",
                        (json.dumps(draft, ensure_ascii=False, separators=(",", ":")), item["id"], session["user"]))
        return {"url": f"/theory/{item['id']}/edit", "layout": layout, "pending": True}

    values = (title, category, body, sources, tags, blob, mime, published)
    with con:
        if item:
            number = item["id"]
            result = con.execute("""UPDATE theories SET title=?,category=?,body=?,sources=?,tags=?,
                upload=coalesce(?,upload),mime=coalesce(?,mime),published=?,pending=NULL,
                created=CASE WHEN published=0 THEN CURRENT_TIMESTAMP ELSE created END
                WHERE id=? AND author=? AND published=?""",
                (*values, number, session["user"], item["published"]))
            if not result.rowcount:
                reject("Theory changed. Reload and try again.")
        else:
            result = con.execute("""INSERT INTO theories
                (title,category,body,sources,tags,upload,mime,published,author)
                VALUES(?,?,?,?,?,?,?,?,?)""", (*values, session["user"]))
            number = result.lastrowid
        if layout is None:
            row = con.execute("SELECT * FROM theories WHERE id=?", (number,)).fetchone()
            layout = legacy_layout(row)
        else:
            current = con.execute("SELECT * FROM theories WHERE id=?", (number,)).fetchone()
            check_media(con, current, number, layout, uploads)
        text = json.dumps(layout, ensure_ascii=False, separators=(",", ":"))
        con.execute("UPDATE theories SET layout=? WHERE id=?", (text, number))
        if not autosave:
            con.execute("""INSERT INTO revisions(theory,published,title,category,body,sources,tags,layout)
                           VALUES(?,?,?,?,?,?,?,?)""", (number, published, title, category, body, sources, tags, text))
        prune(con, number)
    target = f"/theory/{number}" if published else f"/theory/{number}/edit"
    if request.headers.get("Accept") == "application/json":
        return {"url": target, "layout": layout}
    return redirect(target)


def serve_image(row):
    if not row or not row["mime"]:
        reject("Image not found.", 404)
    return Response(row["content"], mimetype=row["mime"],
                    headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache"})


def register(app, db, categories):
    def owned(number):
        user = session.get("user")
        if not user:
            reject("Sign in to edit theories.", 403)
        item = db().execute("SELECT * FROM theories WHERE id=?", (number,)).fetchone()
        if not item:
            reject("Theory not found.", 404)
        if item["author"] != user:
            reject("Only the author can edit this theory.", 403)
        return item

    def done(target):
        if request.headers.get("Accept") == "application/json":
            return {"url": target}
        return redirect(target)

    @app.route("/publish", methods=["GET", "POST"])
    @app.route("/theory/<int:number>/edit", methods=["GET", "POST"])
    def publish(number=None):
        if not session.get("user") and request.method == "GET" and number is None:
            return redirect("/login?publish=1")
        item = owned(number) if number is not None else None
        if not session.get("user"):
            reject("Sign in to edit theories.", 403)
        if request.method == "POST":
            return save(db(), item, categories)
        layout = {"version": 1, "nodes": [], "links": []}
        if item:
            layout = json.loads(item["layout"]) if item["layout"] else legacy_layout(item)
        pending = json.loads(item["pending"]) if item and item["pending"] else None
        return render_template("editor.html", item=item, layout=layout, pending=pending, editing=True)

    @app.get("/theory/<int:number>/revisions")
    def revisions(number):
        owned(number)
        rows = db().execute("""SELECT id, created, published, title FROM revisions
                               WHERE theory=? ORDER BY id DESC""", (number,)).fetchall()
        return {"revisions": [dict(row) for row in rows]}

    @app.get("/theory/<int:number>/revisions/<int:revision>")
    def revision(number, revision):
        owned(number)
        row = db().execute("SELECT * FROM revisions WHERE id=? AND theory=?", (revision, number)).fetchone()
        if not row:
            reject("Version not found.", 404)
        return {key: row[key] for key in ("title", "category", "body", "sources", "tags")} | {
            "layout": json.loads(row["layout"])}

    @app.post("/theory/<int:number>/pending/discard")
    def discard_pending(number):
        owned(number)
        with db() as con:
            con.execute("UPDATE theories SET pending=NULL WHERE id=?", (number,))
            prune(con, number)
        return done(f"/theory/{number}/edit")

    @app.post("/theory/<int:number>/duplicate")
    def duplicate(number):
        item = owned(number)
        con = db()
        with con:
            title = ("Copy of " + (item["title"] or "Untitled theory"))[:100]
            copy = con.execute("""INSERT INTO theories
                (author,title,category,body,sources,tags,photo,upload,mime,published,layout)
                VALUES(?,?,?,?,?,?,?,?,?,0,?)""",
                (item["author"], title, item["category"], item["body"], item["sources"], item["tags"],
                 item["photo"], item["upload"], item["mime"], item["layout"])).lastrowid
            text = item["layout"] or json.dumps(legacy_layout(item))
            for old in sorted(media_refs(text)):
                row = con.execute("SELECT mime, content FROM media WHERE id=? AND theory=?", (old, number)).fetchone()
                if row:
                    new = con.execute("INSERT INTO media(theory,mime,content) VALUES(?,?,?)",
                                      (copy, row["mime"], row["content"])).lastrowid
                    text = text.replace(f'"/media/{old}"', f'"/media/{new}"')
            text = text.replace(f'"/image/{number}"', f'"/image/{copy}"')
            con.execute("UPDATE theories SET layout=? WHERE id=?", (text, copy))
        return done(f"/theory/{copy}/edit")

    @app.post("/theory/<int:number>/delete")
    def delete(number):
        item = owned(number)
        if item["published"]:
            reject("Only drafts can be deleted.")
        with db() as con:
            for table in ("media", "revisions", "visits", "likes"):
                con.execute(f"DELETE FROM {table} WHERE theory=?", (number,))
            con.execute("DELETE FROM theories WHERE id=? AND published=0", (number,))
        return done(url_for("board", name=item["author"]))

    @app.get("/image/<int:number>")
    def image(number):
        return serve_image(db().execute("""SELECT upload AS content,mime FROM theories
            WHERE id=? AND (published=1 OR author=?)""", (str(number), session.get("user"))).fetchone())

    @app.get("/media/<int:number>")
    def media(number):
        # Visitors only receive images used by the published room.
        return serve_image(db().execute("""SELECT m.content,m.mime FROM media m JOIN theories t ON t.id=m.theory
            WHERE m.id=? AND (t.author=? OR (t.published=1 AND instr(t.layout, '"/media/' || m.id || '"')))""",
            (str(number), session.get("user"))).fetchone())
