import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import app


class BoardTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(app, "data", Path(tmp.name)))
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
        self.assertIn(b"That username is taken.", self.submit("/settings", name="NightOwl", bio="").data)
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
