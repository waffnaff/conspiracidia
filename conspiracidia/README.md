# Conspiracidia

Use a full Python installation with `hashlib.scrypt` (for example Python 3.12+ with OpenSSL). The Apple system interpreter may lack this function. From the repository root:

```sh
cd Conspiracidia
python3 -c 'from hashlib import scrypt'
python3 -m venv .venv-full
.venv-full/bin/python -m pip install -r requirements.txt
.venv-full/bin/python -m unittest -v
.venv-full/bin/python -m flask --app app run
```

Open http://127.0.0.1:5000/. No external credentials are required. The Flask server is for local development. For shared use, serve the same app through a production WSGI server with HTTPS and persistent storage.

## Data and upgrades

Stop the old server and back up `Conspiracidia/instance/board.db` before starting the updated app. Startup migrates the existing SQLite database in place. It converts legacy theories into boards, retains accounts and individual likes, and clears synthetic totals and undeduplicated views once. A fresh database starts with the six original examples. Tests use temporary databases.

The server generates a private `session.key` instead of trusting the old repository key. Sign in again after upgrading. Keep the database and key private and backed up. For deployment set `CONSPIRACIDIA_DATA` to a writable persistent directory outside the checkout; copy the backed-up database there first to retain existing data. Do not commit runtime data, including changes to already tracked instance files.

## Investigation boards

Open a theory file to stand in front of its investigation board. The board fills the screen, with the desk just below it. **Menu** brings back the site navigation; **Case details** shows the complete case, author, and sources even if a physical document was moved or removed. The back arrow returns to the files.

- The bottom bar: **Board** (`1`) frames the board (the opening view), **Desk** (`2`) looks at the desk, **Fit board** (`0`) fits the whole board on screen, and **Reset** (`Home`) returns to the opening view. **Index** lists every item and string. On narrow screens the board fills most of the height; pan sideways or use **Fit board**.
- Drag to pan. Use a mouse wheel, trackpad, pinch, or the `+`/`-` and arrow keys. Select a document or photograph to read or inspect it, browse folder and notebook pages, follow red strings, toggle lamps, or use the magnifying glass. Visitor changes are temporary.
- **The Hollowmere Signal** (Grand Theories) is a complete, clearly fictional example board. Its illustrations are in `Conspiracidia/examples/hollowmere/`; startup adds it once to any database that does not have it.

## Editing a board

**Publish Theory** asks for the case details, then a board style (classic cork, dark cork, vintage, black) and a starting layout (empty, evidence, timeline, mystery analysis), and opens the editor with a private draft. The **Library** on the left is split into **Board items** (notes, documents, photos and maps, case information, pins and strings) and **Desk accessories**. With nothing selected, the **Properties** panel shows the board first: style presets, material, colour, texture, size (Small to Extra large), orientation, frame and thickness, pin style and string style; then the desk material, and wall and lighting under a fold. **Preview** shows the visitor view; **File** holds case details, version history, duplicate, and delete draft.

- Evidence stays on the board and accessories stay on the desk; dropping or dragging something onto the wrong surface keeps it on its own surface and says why. The Filed-by card always rests on the desk.
- Objects come in fixed sizes (Small, Medium, Large, and Extra large for documents, clippings, photographs and maps) so they keep their proportions; photographs keep the picture's own shape. Long text fades at the edge and is shown in full in the reading view. Drag to move (smart guides; hold Alt to disable snapping), use the round handle to rotate (Shift snaps to 15°), and Shift-drag on empty space to select several items.
- Shortcuts: `Ctrl/⌘` + `Z`/`Shift+Z`/`Y` undo/redo, `S` save draft, `C`/`X`/`V` copy/cut/paste, `D` duplicate, `A` select all, `G`/`Shift+G` group/ungroup, `L` lock, `]`/`[` bring to front/send to back. Without a modifier: `]`/`[` move one layer, Delete removes, `F` focuses the selection, `\` hides the panels, Esc clears.
- Strings tie pin to pin and follow items as they move. Select a string to change its colour, thickness, shape (curved, tight, loose, straight, dotted, arrow) and label, or drag an end onto another item.
- Drafts autosave 2.5 seconds after a change. Autosaves of a published theory are stored privately; visitors keep the published version until you choose **Save live changes** (**Update** on small screens). When an unpublished autosave exists, the editor offers to restore or discard it. Image additions and replacements need a manual save. Every manual save becomes a version (the last 20 are kept) that can be loaded from **File → Version history**. A local browser backup covers failed saves.

Board data is stored in `theories.layout` JSON, private autosaves in `theories.pending`, versions in the `revisions` table, and images in `media`. Startup adds the new column and table automatically. Visitors only receive images used by the published board; unreferenced images are deleted. Layouts allow up to 300 objects, 500 strings, 50 pages per container, one Filed-by card, and 1,000,000 JSON characters. Older rooms and boards open on the nearest board size with every item moved onto its surface; the change is stored the next time the author saves.

## Accounts and uploads

- The six original examples and the Hollowmere example belong to the shared **Grand Theories** profile. **Outer Space** is available for new theories and as a category filter.
- Resume drafts under **My theories**. Drafts and their images are private.
- JPEG and PNG uploads are stored in SQLite. Each file is limited to 4 MB; each save request is limited to 32 MB including form data. Save in batches for larger boards.
- Likes toggle once per signed-in account. A public theory counts one visit per account or anonymous browser identifier, not per refresh. Guests who clear or lose cookies receive a new identifier. Signed-in views are separate from anonymous visits.