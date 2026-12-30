import json
import os
import re
import secrets
import sqlite3
import time
from pathlib import Path

from flask import Flask, Response, abort, g, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash
from layouts import legacy_layout
import example_case
from publishing import register

app = Flask(__name__)
data = Path(os.environ.get("CONSPIRACIDIA_DATA", app.instance_path))
data.mkdir(parents=True, exist_ok=True)
key = data / "session.key"
if not key.exists():
    key.touch(mode=0o600, exist_ok=False)
    key.write_bytes(secrets.token_bytes(32))
app.config.update(SECRET_KEY=key.read_bytes(), MAX_CONTENT_LENGTH=32 * 1024 * 1024,
                  MAX_FORM_MEMORY_SIZE=2 * 1024 * 1024,
                  SESSION_COOKIE_SAMESITE="Lax")

categories = ["Games", "Aliens", "History", "Science", "Movies & Series",
              "Unsolved Mysteries", "World Events", "Community Theories", "Outer Space"]

editorial = "Grand Theories"

examples = [
    ("SignalLost", "What really happened at Area 51?", 1, "forest",
     "What if the strange lights were real, but the visitors were a cover story?\n\nImagine testing a new aircraft at dusk. A distant observer sees lights floating in formation, then disappearing as the aircraft banks. A rumor about flying saucers might be more convenient than explaining the prototype.\n\nI'd compare the dates of sightings with declassified flight logs. Sightings on nights without tests would be the most interesting ones."),
    ("Atlas_03", "The pyramids were power plants?", 2, "egypt",
     "The granite chambers at Giza have remarkable acoustics. Could their builders have used resonance deliberately?\n\nThe power plant idea needs more than an echo. We'd need to find a mechanism that converted vibrations into usable energy. Until then, ritual acoustics seem a more likely explanation."),
    ("NightOwl", "The Bermuda Triangle anomaly", 5, "ocean",
     "Maybe the mystery is in the way the map is drawn. The triangle has no agreed boundary, and people tend to draw it around famous disappearances.\n\nI'd fix the boundary first, then compare incidents per voyage with equally busy stretches of ocean. Would the triangle still stand out?"),
    ("LunaScope", "Is the Moon hollow?", 3, "moon",
     "The phrase 'rang like a bell' turns up in stories about lunar seismic experiments. It's a tempting metaphor, but not proof of a hollow Moon.\n\nCould dry, fractured rock scatter vibrations long enough to explain that sound? Comparing different moonquake recordings might tell us more."),
    ("Northbound", "The Dyatlov Pass puzzle", 5, "mountain",
     "Could a small snow slide and poor visibility explain the hikers' decisions? A slope that looks safe in daylight might feel very different in the dark.\n\nMy theory is that the group expected to return to camp quickly. A reconstruction of the wind and visibility could help test that idea."),
    ("EchoField", "Are we living in a simulation?", 3, "stars",
     "In a game, distant scenery is often rendered at lower resolution. Would a simulated universe have similar shortcuts?\n\nA convincing test would need to predict a specific observation that ordinary physics doesn't. Without that, this is a thought experiment, not evidence."),
]


def db():
    if "db" not in g:
        g.db = sqlite3.connect(data / "board.db")
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys=ON")
    return g.db


@app.teardown_appcontext
def close(_):
    if "db" in g:
        g.db.close()


def initialize():
    with db() as con:
        con.executescript("""
            CREATE TABLE IF NOT EXISTS users(
                name TEXT PRIMARY KEY COLLATE NOCASE, password TEXT, account TEXT,
                bio TEXT DEFAULT '', avatar BLOB, avatar_mime TEXT, avatar_version INTEGER);
            CREATE TABLE IF NOT EXISTS theories(
                id INTEGER PRIMARY KEY, author TEXT REFERENCES users(name),
                title TEXT, category INTEGER, body TEXT, sources TEXT DEFAULT '',
                tags TEXT DEFAULT '', photo TEXT, upload BLOB, mime TEXT,
                created TEXT DEFAULT CURRENT_TIMESTAMP, views INTEGER DEFAULT 0,
                published INTEGER NOT NULL DEFAULT 1, layout TEXT);
            CREATE TABLE IF NOT EXISTS media(
                id INTEGER PRIMARY KEY AUTOINCREMENT, theory INTEGER REFERENCES theories(id),
                mime TEXT NOT NULL, content BLOB NOT NULL);
            CREATE INDEX IF NOT EXISTS media_theory ON media(theory);
            CREATE TABLE IF NOT EXISTS visits(
                theory INTEGER REFERENCES theories(id), viewer TEXT NOT NULL,
                PRIMARY KEY(theory,viewer));
            CREATE TABLE IF NOT EXISTS likes(
                author TEXT REFERENCES users(name), theory INTEGER REFERENCES theories(id),
                PRIMARY KEY(author, theory));
            CREATE INDEX IF NOT EXISTS likes_theory ON likes(theory);
            CREATE TABLE IF NOT EXISTS revisions(
                id INTEGER PRIMARY KEY AUTOINCREMENT, theory INTEGER REFERENCES theories(id),
                created TEXT DEFAULT CURRENT_TIMESTAMP, published INTEGER NOT NULL,
                title TEXT, category INTEGER, body TEXT, sources TEXT, tags TEXT, layout TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS revisions_theory ON revisions(theory);
        """)
        con.execute("BEGIN IMMEDIATE")
        existing = {row["name"] for row in con.execute("PRAGMA table_info(users)")}
        for column in ("bio TEXT DEFAULT ''", "avatar BLOB", "avatar_mime TEXT", "avatar_version INTEGER", "account TEXT"):
            if column.split()[0] not in existing:
                con.execute(f"ALTER TABLE users ADD COLUMN {column}")
        con.execute("UPDATE users SET account=hex(randomblob(16)) WHERE account IS NULL")
        con.execute("CREATE UNIQUE INDEX IF NOT EXISTS account_id ON users(account)")
        columns = {r["name"] for r in con.execute("PRAGMA table_info(theories)")}
        if "layout" not in columns:
            con.execute("ALTER TABLE theories ADD COLUMN layout TEXT")
            con.execute("ALTER TABLE theories ADD COLUMN published INTEGER NOT NULL DEFAULT 1")
            con.execute("UPDATE theories SET views=0, initial_likes=0")
        if "pending" not in columns:
            con.execute("ALTER TABLE theories ADD COLUMN pending TEXT")
        con.execute("""INSERT OR IGNORE INTO users(name,account,bio)
                       VALUES(?,hex(randomblob(16)),?)""",
                    (editorial, "The original theory boards from Conspiracidia."))
        fresh = not con.execute("SELECT 1 FROM theories").fetchone()
        for days, (name, title, cat, photo, body) in enumerate(examples, 1):
            if fresh:
                con.execute("""INSERT INTO theories
                    (author,title,category,photo,body,created)
                    VALUES(?,?,?,?,?,datetime('now',?))""",
                            (editorial, title, cat, photo, body, f"-{days} days"))
            elif con.execute("SELECT 1 FROM users WHERE name=? AND password IS NULL", (name,)).fetchone():
                con.execute("UPDATE theories SET author=? WHERE author=? AND title=? AND photo=?",
                            (editorial, name, title, photo))
                con.execute("""DELETE FROM users WHERE name=? AND password IS NULL
                               AND NOT EXISTS(SELECT 1 FROM theories WHERE author=users.name)
                               AND NOT EXISTS(SELECT 1 FROM likes WHERE author=users.name)""", (name,))
        example_case.install(con, editorial)
        for row in con.execute("SELECT * FROM theories WHERE layout IS NULL"):
            con.execute("UPDATE theories SET layout=? WHERE id=?",
                        (json.dumps(legacy_layout(row)), row["id"]))


with app.app_context():
    initialize()

register(app, db, categories)


@app.before_request
def protect_forms():
    if session.get("user"):
        account = db().execute("SELECT name FROM users WHERE account=? AND password IS NOT NULL",
                               (session.get("account"),)).fetchone()
        if account:
            session["user"] = account["name"]
        else:
            session.clear()
    if request.method == "POST" and (
        not session.get("token") or request.form.get("token") != session["token"]
    ):
        abort(400, "Session expired. Reload the page and try again.")


@app.context_processor
def context():
    user = session.get("user")
    row = db().execute("SELECT avatar_version FROM users WHERE name=?", (user,)).fetchone() if user else None
    if user and not row:
        session.pop("user")
        user = None
    return dict(categories=categories, user=user, has_avatar=row["avatar_version"] if row else None,
                token=session.setdefault("token", secrets.token_urlsafe()))


def image_type(blob):
    if blob.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if blob.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"


selection = """SELECT id, author, title, category, body, sources, tags, photo, mime,
    (SELECT id FROM media WHERE theory=t.id AND instr(t.layout, '"/media/' || id || '"')
     ORDER BY id LIMIT 1) AS cover,
    date(created) AS day, views,
    (SELECT count(*) FROM likes WHERE theory=t.id) AS hearts,
    EXISTS(SELECT 1 FROM likes WHERE theory=t.id AND author=?) AS liked
    FROM theories t """


@app.get("/")
@app.get("/profile/<name>")
def board(name=None):
    profile = None
    if name:
        profile = db().execute("SELECT name, bio, avatar_version FROM users WHERE name=?", (name,)).fetchone()
        if not profile:
            abort(404)
        name = profile["name"]
    query = request.args.get("q", "").strip()
    cat = request.args.get("category", type=int)
    latest = request.args.get("sort") == "latest"
    sql = selection + """WHERE published=1 AND (? IS NULL OR author=?) AND (? IS NULL OR category=?)
        AND instr(lower(title||' '||body||' '||author||' '||tags),lower(?))"""
    sql += " ORDER BY created DESC, id DESC" if latest else " ORDER BY hearts DESC, id DESC"
    posts = db().execute(sql, (session.get("user"), name, name, cat, cat, query)).fetchall()
    drafts = []
    if name and name == session.get("user"):
        drafts = db().execute("SELECT id,title FROM theories WHERE published=0 AND author=? ORDER BY id DESC",
                              (name,)).fetchall()
    return render_template("board.html", name=name, profile=profile, query=query, cat=cat, drafts=drafts,
                           latest=latest, posts=posts)


@app.route("/<any(login,register):mode>", methods=["GET", "POST"])
def auth(mode):
    error = None
    post = request.values.get("post", type=int)
    if request.method == "POST":
        name = request.form["name"].strip()
        password = request.form["password"]
        if not re.fullmatch(r"[a-zA-Z0-9_]{3,24}", name) or not 8 <= len(password) <= 128:
            error = "Use 3-24 letters, numbers or underscores and an 8-128 character password."
        elif mode == "register":
            try:
                with db() as con:
                    con.execute("INSERT INTO users(name,password,account) VALUES(?,?,hex(randomblob(16)))",
                                (name, generate_password_hash(password)))
            except sqlite3.IntegrityError:
                error = "That username is taken."
        else:
            row = db().execute("SELECT * FROM users WHERE name=?", (name,)).fetchone()
            if not row or not row["password"] or not check_password_hash(row["password"], password):
                error = "Incorrect username or password."
            else:
                name = row["name"]
        if not error:
            session.clear()
            session["user"] = name
            session["account"] = db().execute("SELECT account FROM users WHERE name=?", (name,)).fetchone()[0]
            if post:
                return redirect(url_for("theory", number=post))
            return redirect("/publish" if request.values.get("publish") else "/")
    return render_template("form.html", mode=mode, error=error, post=post)


@app.post("/logout")
def logout():
    session.clear()
    return redirect("/")


@app.route("/theory/<int:number>", methods=["GET", "POST"])
def theory(number):
    user = session.get("user")
    with db() as con:
        row = con.execute("SELECT layout FROM theories WHERE id=? AND published=1", (number,)).fetchone()
        if not row:
            abort(404)
        if request.method == "GET":
            if user:
                viewer = "account:" + session["account"]
            else:
                visitor = request.cookies.get("visitor", "")
                if not re.fullmatch(r"[0-9a-f]{32}", visitor):
                    visitor = secrets.token_hex(16)
                viewer = "guest:" + visitor
            if con.execute("INSERT OR IGNORE INTO visits VALUES(?,?)", (number, viewer)).rowcount:
                con.execute("UPDATE theories SET views=views+1 WHERE id=?", (number,))
        elif request.method == "POST":
            if not user:
                return redirect(url_for("auth", mode="login", post=number))
            if not con.execute("DELETE FROM likes WHERE author=? AND theory=?", (user, number)).rowcount:
                con.execute("INSERT INTO likes VALUES(?,?)", (user, number))
        item = con.execute(selection + "WHERE id=?", (user, number)).fetchone()
    if not item:
        abort(404)
    if request.method == "POST":
        return {"liked": bool(item["liked"]), "likes": item["hearts"]}
    response = app.make_response(render_template("theory.html", item=item, editing=False,
                                                 layout=json.loads(row["layout"])))
    if not user and request.method == "GET":
        response.set_cookie("visitor", visitor, max_age=400 * 86400, httponly=True,
                            secure=request.is_secure, samesite="Lax")
    return response


@app.get("/avatar/<name>")
def avatar(name):
    row = db().execute("SELECT avatar,avatar_mime FROM users WHERE name=?", (name,)).fetchone()
    if not row or not row["avatar_mime"]:
        abort(404)
    response = Response(row["avatar"], mimetype=row["avatar_mime"], headers={"X-Content-Type-Options": "nosniff"})
    response.cache_control.no_cache = True
    response.add_etag()
    return response.make_conditional(request)


@app.route("/settings", methods=["GET", "POST"])
def settings():
    user = session.get("user")
    if not user:
        return redirect("/login")
    me = db().execute("SELECT name, bio, avatar_version FROM users WHERE name=?", (user,)).fetchone()
    if not me:
        session.clear()
        return redirect("/login")
    error = None
    if request.method == "POST":
        name = request.form["name"].strip()
        bio = request.form["bio"].strip()
        image = request.files.get("avatar")
        blob = image.read() if image else b""
        mime = image_type(blob) if blob else None
        if not re.fullmatch(r"[a-zA-Z0-9_]{3,24}", name):
            error = "Use 3-24 letters, numbers or underscores for the username."
        elif len(bio) > 500:
            error = "Keep the bio within 500 characters."
        elif blob and (not mime or len(blob) > 2 * 1024 * 1024):
            error = "Choose a JPEG or PNG up to 2 MB."
        else:
            try:
                with db() as con:
                    con.execute("PRAGMA defer_foreign_keys=ON")
                    con.execute("UPDATE users SET name=?, bio=? WHERE name=?", (name, bio, user))
                    con.execute("UPDATE theories SET author=? WHERE author=?", (name, user))
                    con.execute("UPDATE likes SET author=? WHERE author=?", (name, user))
                    if blob:
                        con.execute("UPDATE users SET avatar=?, avatar_mime=?, avatar_version=? WHERE name=?",
                                    (blob, mime, int(time.time()), name))
                    elif request.form.get("remove_avatar"):
                        con.execute("""UPDATE users SET avatar=NULL, avatar_mime=NULL, avatar_version=NULL
                                       WHERE name=?""", (name,))
            except sqlite3.IntegrityError:
                error = "That username is taken."
            else:
                session["user"] = name
                return redirect(url_for("board", name=name))
    return render_template("form.html", mode="settings", error=error, me=me)


if __name__ == "__main__":
    app.run()
