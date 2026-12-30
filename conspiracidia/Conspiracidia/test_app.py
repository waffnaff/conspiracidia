import json
import os
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import example_case
import publishing

with tempfile.TemporaryDirectory() as instance, patch.dict(os.environ, CONSPIRACIDIA_DATA=instance):
    import app


class BoardTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        directory = patch.object(app, "data", Path(tmp.name))
        directory.start()
        self.addCleanup(directory.stop)
        with app.app.app_context():
            app.initialize()
        self.client = app.app.test_client()
        self.client.get("/")
        self.credentials = dict(name="MysteryTester", password="example-only")
        self.submit("/register", **self.credentials)

    def submit(self, url, **args):
        with self.client.session_transaction() as session:
            token = session["token"]
        return self.client.post(url, data=dict(token=token, **args), follow_redirects=True)

    def test_publish(self):
        self.assertEqual(self.client.get("/publish").status_code, 200)
        photo = Path("static") / "moon.jpg"
        with photo.open("rb") as image:
            response = self.submit("/publish", title="Test theory", category=0,
                                   body="Sample body", tags="secret", sources="", image=image)
        self.assertIn(b"Sample body", response.data)
        self.assertEqual(self.client.get(response.request.path.replace("theory", "image")).data,
                         photo.read_bytes())
        self.assertIn(b"Test theory", self.client.get("/profile/MysteryTester").data)
        self.assertIn(b"Test theory", self.client.get("/?q=secret&category=0").data)
        self.assertNotIn(b"Test theory", self.client.get("/?category=2").data)
        latest = self.client.get("/?sort=latest").data
        self.assertLess(latest.index(b"Test theory"), latest.index(b"Area 51"))
        self.assertLess(latest.index(b"Area 51"), latest.index(b"Dyatlov"))

    def test_edit_profile(self):
        self.assertIn(b"Edit profile", self.client.get("/").data)
        self.submit("/publish", title="Mine", category=0, body="Body", tags="", sources="")
        self.submit("/theory/1")
        photo = Path("static") / "moon.jpg"
        with photo.open("rb") as image:
            response = self.submit("/settings", name="RenamedTester", bio="I chase <b>shadows</b>",
                                   avatar=image)
        self.assertIn(b"RenamedTester", response.data)
        self.assertIn(b"I chase &lt;b&gt;shadows&lt;/b&gt;", response.data)
        self.assertEqual(self.client.get("/avatar/RenamedTester").data, photo.read_bytes())
        self.assertEqual(self.client.get("/profile/MysteryTester").status_code, 404)
        self.assertIn(b"Mine", self.client.get("/profile/RenamedTester").data)
        with app.app.app_context():
            likes = app.db().execute("SELECT count(*) FROM likes WHERE author='RenamedTester'").fetchone()[0]
        self.assertEqual(likes, 1)
        with app.app.app_context():
            with app.db() as con:
                con.execute("INSERT INTO users(name,account) VALUES('TakenName',hex(randomblob(16)))")
        self.assertIn(b"That username is taken.", self.submit("/settings", name="TakenName", bio="").data)
        self.assertIn(b"Choose a JPEG or PNG", self.submit(
            "/settings", name="RenamedTester", bio="", avatar=(BytesIO(b"not an image"), "x.png")).data)
        self.submit("/settings", name="RenamedTester", bio="", remove_avatar="1")
        self.assertEqual(self.client.get("/avatar/RenamedTester").status_code, 404)

    def test_login_and_likes(self):
        self.submit("/logout")
        self.assertEqual(self.client.get("/publish").status_code, 302)
        self.assertIn(b"MysteryTester", self.submit("/login", **self.credentials).data)
        with app.app.app_context():
            start = app.db().execute("SELECT views FROM theories WHERE id=1").fetchone()[0]
        self.client.get("/theory/1")
        like = self.submit("/theory/1").json
        unlike = self.submit("/theory/1").json
        self.assertTrue(like["liked"])
        self.assertFalse(unlike["liked"])
        self.assertEqual(like["likes"], unlike["likes"] + 1)
        with app.app.app_context():
            views = app.db().execute("SELECT views FROM theories WHERE id=1").fetchone()[0]
        self.assertEqual(views, start + 1)

    def test_unique_visits_and_real_likes(self):
        guest = app.app.test_client()
        self.assertIn(b'<b>0</b>', guest.get("/theory/1").data)
        guest.get("/theory/1")
        self.client.get("/theory/1")
        self.assertEqual(self.submit("/theory/1").json["likes"], 1)
        self.assertIn(b'<b>1</b>', guest.get("/theory/1").data)
        self.submit("/settings", name="NewName", bio="")
        self.submit("/logout")
        self.submit("/login", name="NewName", password=self.credentials["password"])
        self.client.get("/theory/1")
        with app.app.app_context():
            app.initialize()
            counts = app.db().execute("SELECT views FROM theories ORDER BY id").fetchall()
            self.assertEqual([r[0] for r in counts], [2, 0, 0, 0, 0, 0, 0])
        self.assertEqual(self.submit("/theory/1").json["likes"], 0)

    def test_each_example_has_its_original_material(self):
        with app.app.app_context():
            rows = app.db().execute("SELECT * FROM theories WHERE title!=? ORDER BY id",
                                    (example_case.TITLE,)).fetchall()
        self.assertEqual(len(rows), 6)
        self.assertEqual({r["author"] for r in rows}, {"Grand Theories"})
        for row, (_, title, category, photo, body) in zip(rows, app.examples):
            layout = json.loads(row["layout"])
            self.assertEqual((row["title"], row["category"], row["body"]), (title, category, body))
            self.assertTrue(any(n.get("image") == f"/static/{photo}.jpg" for n in layout["nodes"]))
            self.assertGreaterEqual(len(layout["links"]), len(layout["nodes"]) - 1)
            self.assertEqual(self.client.get(f"/theory/{row['id']}").status_code, 200)

    def test_private_draft_and_live_edit(self):
        node = dict(id="a", type="image", image="upload:a", x=20, y=50, w=200, h=200,
                    rotation=-9, text="Photo", color="#ffffff")
        layout = dict(version=1, nodes=[node], links=[])
        photo = Path("static/moon.jpg").read_bytes()
        draft = self.submit("/publish", title="Hidden case", action="draft", layout=json.dumps(layout),
                            **{"upload:a": (BytesIO(photo), "moon.jpg")})
        edit = draft.request.path
        self.assertTrue(edit.endswith("/edit"), draft.status_code)
        public = edit[:-5]
        with app.app.app_context():
            saved = json.loads(app.db().execute("SELECT layout FROM theories WHERE published=0").fetchone()[0])
        media = saved["nodes"][0]["image"]
        self.assertEqual(self.client.get(media).data, photo)
        self.assertIn(b"Hidden case", self.client.get("/profile/MysteryTester").data)
        owner = self.client
        self.client = app.app.test_client()
        self.client.get("/")
        self.submit("/register", name="OtherUser", password="another-test")
        for path in ("/", "/profile/MysteryTester"):
            self.assertNotIn(b"Hidden case", self.client.get(path).data)
        for path in (public, media, edit):
            self.assertIn(self.client.get(path).status_code, (403, 404))
        self.assertEqual(self.submit(public).status_code, 404)
        fields = dict(title="Visible case", category=1, body="Body", layout=json.dumps(saved))
        self.assertEqual(self.submit("/publish", **fields).status_code, 400)
        other, self.client = self.client, owner
        self.assertIn(b"Visible case", self.submit(edit, **fields).data)
        self.assertEqual(other.get(media).data, photo)
        self.assertIn(b"Visible case", other.get("/").data)
        fields["title"] = "Live update"
        self.assertEqual(owner.post(edit, data=fields).status_code, 400)
        self.submit(edit, **fields)
        self.assertIn(b"Live update", other.get(public).data)
        self.client = other
        self.assertIn(self.submit(edit, **fields).status_code, (403, 404))
        self.assertEqual(other.delete(public).status_code, 405)

    def test_invalid_board_does_not_publish(self):
        fields = dict(title="Invalid", category=0, body="Body")
        for layout in ("bad", '{"version":1,"nodes":[],"links":[{"a":"a","b":"b"}]}'):
            self.assertEqual(self.submit("/publish", layout=layout, **fields).status_code, 400)
        invalid = BytesIO(b"\xff\xd8\xffnot a photo")
        self.assertEqual(self.submit("/publish", image=(invalid, "image.jpg"), **fields).status_code, 400)
        self.assertNotIn(b"Invalid", self.client.get("/").data)

    def test_grand_theories_migration(self):
        with app.app.app_context():
            with app.db() as con:
                con.execute("INSERT INTO users(name) VALUES('SignalLost')")
                con.execute("UPDATE theories SET author='SignalLost' WHERE id=1")
            app.initialize()
            app.initialize()
        self.assertEqual(self.client.get("/profile/SignalLost").status_code, 404)
        self.assertEqual(self.client.get("/profile/Grand%20Theories").data.count(b'class="card paper"'), 7)

    def test_formatted_outer_space_board(self):
        node = dict(id="first", type="paper", x=10, y=30, w=120, h=140, rotation=0,
                    color="#eeeeee", text="A star", runs=[dict(text="A "), dict(text="star", size=24,
                    bold=True, ink="#aa0011", highlight="#ffaa66")])
        fields = dict(title="Orbit", category=app.categories.index("Outer Space"), body="Test")
        board = dict(version=1, nodes=[node], links=[])
        response = self.submit("/publish", layout=json.dumps(board), **fields)
        self.assertIn(b"#ffaa66", response.data)
        self.assertIn(b"Orbit", self.client.get(f"/?category={fields['category']}").data)
        news = dict(node, id="news", type="newspaper", title="Daily Orbit", runs=[],
                    titleRuns=[dict(text="Daily "), dict(text="Orbit", bold=True, size=30)])
        board["nodes"].append(news)
        self.assertIn(b"Daily Orbit", self.submit("/publish", layout=json.dumps(board), **fields).data)
        news["titleRuns"][0]["text"] = "Weekly "
        self.assertEqual(self.submit("/publish", layout=json.dumps(board), **fields).status_code, 400)
        del news["titleRuns"]
        news["title"] = "x" * 121
        self.assertEqual(self.submit("/publish", layout=json.dumps(board), **fields).status_code, 400)
        board["nodes"].pop()
        node["runs"][1]["ink"] = "url(bad)"
        self.assertEqual(self.submit("/publish", layout=json.dumps(board), **fields).status_code, 400)

    def test_room_round_trip_and_validation(self):
        room = dict(wall="wood", desk="metal", light="cold", brightness=85, expansion=1,
                    camera=dict(x=-300, y=3200, scale=.7))
        node = dict(id="book", type="notebook", x=-300, y=3200, w=220, h=310,
                    color="#efcf76", rotation=-12, text="Log", pages=["One", "Two"])
        lamp = dict(node, id="lamp", type="lamp", lit=False)
        del lamp["pages"]
        layout = dict(version=1, room=room, nodes=[node, lamp], links=[dict(a="book", b="lamp")])
        fields = dict(title="Desk", body="Report", category=0)
        saved = self.submit("/publish", layout=json.dumps(layout), **fields)
        self.assertEqual(saved.status_code, 200)
        with app.app.app_context():
            stored = app.db().execute("SELECT layout FROM theories WHERE title='Desk'").fetchone()
            self.assertEqual(json.loads(stored[0]), layout)
        for invalid in (dict(room, wall="unknown"), dict(room, brightness=True),
                        dict(room, camera=dict(room["camera"], scale=0))):
            self.assertEqual(self.submit("/publish", layout=json.dumps(dict(layout, room=invalid)),
                                         **fields).status_code, 400)
        for change in (dict(pages=[{}]), dict(pages=["x"] * 51), dict(lit=True)):
            invalid = dict(layout, nodes=[dict(node, **change), lamp])
            self.assertEqual(self.submit("/publish", layout=json.dumps(invalid), **fields).status_code, 400)

    def post_json(self, url, **args):
        with self.client.session_transaction() as session:
            token = session["token"]
        return self.client.post(url, data=dict(token=token, **args), headers={"Accept": "application/json"})

    def other_user(self):
        other = app.app.test_client()
        other.get("/")
        with other.session_transaction() as session:
            token = session["token"]
        other.post("/register", data=dict(token=token, name="OtherUser", password="another-test"))
        other.get("/")
        with other.session_transaction() as session:
            self.assertEqual(session.get("user"), "OtherUser")
            return other, session["token"]

    def test_studio_fields_round_trip_and_validation(self):
        room = dict(wall="plaster", desk="oak", light="warm", brightness=110, shadow=40, board="framed",
                    frame="metal", boardW=3000, boardH=2000, wallColor="#334455")
        note = dict(id="note", type="paper", style="torn", x=10, y=20, w=300, h=200, rotation=4, color="#ffeecc",
                    text="See https://example.org", locked=True, hidden=True, group="g1", font="type",
                    align="center", lineHeight=1.6, letterSpacing=2, paraSpace=10, list="bullet",
                    opacity=0.8, border=4, borderColor="#112233",
                    runs=[dict(text="See ", italic=True, underline=True), dict(text="https://example.org")])
        photo = dict(id="photo", type="image", style="polaroid", x=400, y=20, w=200, h=240, rotation=0,
                     color="#ffffff", text="", crop=[30, 60, 1.5], ratio=False)
        lamp = dict(id="lamp", type="lamp", x=0, y=1500, w=390, h=535, rotation=0, color="#a17c3c", text="",
                    lit=True, glow=80, tone="cool")
        card = dict(id="card", type="identity", x=900, y=1600, w=305, h=155, rotation=3, color="#f4e7c1", text="")
        link = dict(id="l1", a="note", b="photo", why="Same night", color="#2c6b3f", width=5, style="arrow", tag=True)
        layout = dict(version=1, room=room, nodes=[note, photo, lamp, card], links=[link])
        fields = dict(title="Studio", body="Report", category=0)
        self.assertEqual(self.submit("/publish", layout=json.dumps(layout), **fields).status_code, 200)
        with app.app.app_context():
            stored = app.db().execute("SELECT layout FROM theories WHERE title='Studio'").fetchone()[0]
        self.assertEqual(json.loads(stored), layout)
        invalid = [
            dict(layout, nodes=[dict(note, type="spaceship"), photo, lamp, card]),
            dict(layout, nodes=[note, photo, lamp, card, dict(card, id="card2")]),
            dict(layout, nodes=[note, dict(photo, crop=[30, 60, 9]), lamp, card]),
            dict(layout, nodes=[dict(note, font="comic"), photo, lamp, card]),
            dict(layout, nodes=[dict(note, runs=[dict(text="See ", italic="yes"), dict(text="https://example.org")]),
                                photo, lamp, card]),
            dict(layout, links=[dict(link, style="zigzag")]),
            dict(layout, links=[dict(link, width=13)]),
            dict(layout, room=dict(room, board="glass")),
            dict(layout, room=dict(room, boardW=50)),
        ]
        for bad in invalid:
            self.assertEqual(self.submit("/publish", layout=json.dumps(bad), **fields).status_code, 400)

    def test_example_case_is_a_complete_public_board(self):
        with app.app.app_context():
            app.initialize()
            rows = app.db().execute("SELECT * FROM theories WHERE title=?", (example_case.TITLE,)).fetchall()
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual((row["author"], row["published"], row["views"]), ("Grand Theories", 1, 0))
        with app.app.test_request_context():
            layout = publishing.parse_layout(row["layout"])
        kinds = {n["type"] for n in layout["nodes"]}
        self.assertLessEqual({"casefile", "report", "sources", "identity", "newspaper", "image", "map", "evidence",
                              "card", "letter", "lamp", "notebook", "folder", "lens"}, kinds)
        self.assertGreaterEqual(len(layout["links"]), 15)
        images = [n["image"] for n in layout["nodes"] if n.get("image")]
        self.assertEqual(len(images), len(example_case.IMAGES))
        guest = app.app.test_client()
        for image in images:
            self.assertEqual(guest.get(image).mimetype, "image/jpeg")
        self.assertIn(example_case.TITLE.encode(), guest.get("/").data)
        self.assertIn(b"fictional", guest.get(f"/theory/{row['id']}").data)

    def test_board_settings_and_object_sizes(self):
        room = dict(wall="wood", desk="walnut", light="warm", brightness=100, board="black", frame="brass",
                    size="xl", orient="port", boardW=2200, boardH=3200, frameW=40, texture=25, pin="mixed",
                    thread="yarn", boardColor="#223344")
        note = dict(id="n", type="sticky", style="classic", size="l", x=0, y=0, w=286, h=260, rotation=0,
                    color="#efd98e", text="Clue")
        layout = dict(version=1, room=room, nodes=[note], links=[])
        fields = dict(title="Board", body="Report", category=0)
        self.assertEqual(self.submit("/publish", layout=json.dumps(layout), **fields).status_code, 200)
        for bad_room in (dict(room, pin="gold"), dict(room, thread="wire"), dict(room, size="huge"),
                         dict(room, frameW=81), dict(room, texture=-1), dict(room, boardColor="red")):
            self.assertEqual(self.submit("/publish", layout=json.dumps(dict(layout, room=bad_room)), **fields).status_code, 400)
        bad_note = dict(layout, nodes=[dict(note, size="huge")])
        self.assertEqual(self.submit("/publish", layout=json.dumps(bad_note), **fields).status_code, 400)

    def test_published_autosave_stays_private(self):
        layout = json.dumps(dict(version=1, nodes=[dict(id="a", type="paper", x=0, y=0, w=200, h=200,
                                                        rotation=0, color="#ffffff", text="Clue")], links=[]))
        public = self.submit("/publish", title="Public title", category=1, body="Body", layout=layout).request.path
        number = public.rsplit("/", 1)[1]
        saved = self.post_json(f"/theory/{number}/edit", autosave="1", title="Secret rewrite", category=1,
                               body="Body", layout=layout)
        self.assertTrue(saved.json["pending"])
        guest = app.app.test_client()
        self.assertIn(b"Public title", guest.get(public).data)
        self.assertNotIn(b"Secret rewrite", guest.get(public).data)
        self.assertIn(b"Secret rewrite", self.client.get(f"/theory/{number}/edit").data)
        photo = (BytesIO(Path("static/moon.jpg").read_bytes()), "moon.jpg")
        with_upload = json.dumps(dict(version=1, nodes=[dict(id="p", type="image", image="upload:p", x=0, y=0,
                                                             w=200, h=200, rotation=0, color="#ffffff", text="")], links=[]))
        self.assertEqual(self.post_json(f"/theory/{number}/edit", autosave="1", title="T", category=1, body="Body",
                                        layout=with_upload, **{"upload:p": photo}).status_code, 400)
        self.submit(f"/theory/{number}/edit", title="Published rewrite", category=1, body="Body", layout=layout)
        self.assertIn(b"Published rewrite", guest.get(public).data)
        with app.app.app_context():
            self.assertIsNone(app.db().execute("SELECT pending FROM theories WHERE id=?", (number,)).fetchone()[0])

    def test_revisions_only_for_author(self):
        fields = dict(title="Versions", category=2, body="Body",
                      layout=json.dumps(dict(version=1, nodes=[], links=[])))
        edit = self.submit("/publish", action="draft", **fields).request.path
        number = edit.split("/")[2]
        self.post_json(edit, action="draft", **dict(fields, title="Second"))
        self.post_json(edit, action="draft", autosave="1", **dict(fields, title="Autosaved"))
        revisions = self.client.get(f"/theory/{number}/revisions").json["revisions"]
        self.assertEqual([r["title"] for r in revisions], ["Second", "Versions"])
        first = self.client.get(f"/theory/{number}/revisions/{revisions[1]['id']}").json
        self.assertEqual((first["title"], first["layout"]["nodes"]), ("Versions", []))
        other, _ = self.other_user()
        self.assertEqual(other.get(f"/theory/{number}/revisions").status_code, 403)
        self.assertEqual(other.get(f"/theory/{number}/revisions/{revisions[0]['id']}").status_code, 403)

    def test_duplicate_and_delete_draft(self):
        node = dict(id="p", type="image", image="upload:p", x=0, y=0, w=200, h=200, rotation=0,
                    color="#ffffff", text="")
        photo = Path("static/moon.jpg").read_bytes()
        public = self.submit("/publish", title="Original", category=1, body="Body",
                             layout=json.dumps(dict(version=1, nodes=[node], links=[])),
                             **{"upload:p": (BytesIO(photo), "moon.jpg")}).request.path
        number = public.rsplit("/", 1)[1]
        other, token = self.other_user()
        self.assertEqual(other.post(f"/theory/{number}/duplicate", data=dict(token=token)).status_code, 403)
        copy = self.post_json(f"/theory/{number}/duplicate").json["url"]
        copy_number = copy.split("/")[2]
        with app.app.app_context():
            original, duplicate = (json.loads(app.db().execute("SELECT layout FROM theories WHERE id=?", (n,)).fetchone()[0])
                                   for n in (number, copy_number))
        self.assertNotEqual(original["nodes"][0]["image"], duplicate["nodes"][0]["image"])
        self.assertEqual(self.client.get(duplicate["nodes"][0]["image"]).data, photo)
        self.assertEqual(self.post_json(f"/theory/{number}/delete").status_code, 400)
        self.assertEqual(other.post(f"/theory/{copy_number}/delete", data=dict(token=token)).status_code, 403)
        self.assertEqual(self.post_json(f"/theory/{copy_number}/delete").status_code, 200)
        self.assertEqual(self.client.get(copy).status_code, 404)
        self.assertEqual(self.client.get(duplicate["nodes"][0]["image"]).status_code, 404)
        self.assertEqual(self.client.get(original["nodes"][0]["image"]).data, photo)

    def test_removed_images_leave_the_public_room(self):
        node = dict(id="p", type="image", image="upload:p", x=0, y=0, w=200, h=200, rotation=0,
                    color="#ffffff", text="")
        public = self.submit("/publish", title="Photo case", category=1, body="Body",
                             layout=json.dumps(dict(version=1, nodes=[node], links=[])),
                             **{"upload:p": (BytesIO(Path("static/moon.jpg").read_bytes()), "moon.jpg")}).request.path
        number = public.rsplit("/", 1)[1]
        with app.app.app_context():
            media = json.loads(app.db().execute("SELECT layout FROM theories WHERE id=?", (number,)).fetchone()[0])["nodes"][0]["image"]
        guest = app.app.test_client()
        self.assertEqual(guest.get(media).status_code, 200)
        self.submit(f"/theory/{number}/edit", title="Photo case", category=1, body="Body",
                    layout=json.dumps(dict(version=1, nodes=[dict(id="t", type="paper", x=0, y=0, w=200, h=200,
                                                             rotation=0, color="#ffffff", text="Text")], links=[])))
        self.assertEqual(guest.get(media).status_code, 404)
        self.assertEqual(self.client.get(media).status_code, 200)

    def test_empty_board_is_draft_only(self):
        fields = dict(layout=json.dumps(dict(version=1, nodes=[], links=[])))
        draft = self.submit("/publish", action="draft", **fields)
        self.assertTrue(draft.request.path.endswith("/edit"))
        self.assertIn(b"Untitled theory", self.client.get("/profile/MysteryTester").data)
        response = self.submit(draft.request.path, title="Case", category=1, body="Body", **fields)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get(draft.request.path[:-5]).status_code, 404)
