def legacy_layout(row):
    """Pin the original text in reading order without adding claims."""
    nodes, links = [], []

    def pin(kind, text, x, y, w, h, color, angle, image=None):
        key = f"pin{len(nodes)}"
        node = dict(id=key, type=kind, text=text, x=x, y=y, w=w, h=h,
                    color=color, rotation=angle)
        if image:
            node["image"] = image
        if nodes:
            links.append(dict(a=nodes[-1]["id"], b=key, why="Related material"))
        nodes.append(node)

    pin("sticky", row["title"], 285, 222, 242, 170, "#efd98e", -5)
    photo = f"/image/{row['id']}" if row["mime"] else (
        f"/static/{row['photo']}.jpg" if row["photo"] else None)
    if photo:
        pin("image", "Illustration", 303, 500, 280, 224, "#f1e9d6", 4, photo)
    paragraphs = row["body"].split("\n\n", 2)
    pin("paper", paragraphs[0], 640, 241, 328, 218, "#fff1c9", 2)
    if len(paragraphs) > 1:
        pin("document", "\n\n".join(paragraphs[1:]), 679, 556, 392, 305, "#e9dec4", -2)
    if row["sources"] or row["photo"]:
        pin("evidence", row["sources"] or "Placeholder: no supporting sources supplied.",
            1024, 339, 234, 208, "#e6e6cf", 5)
        links.append(dict(a="pin0", b=nodes[-1]["id"], why="Sources for this theory"))
    return dict(version=1, nodes=nodes, links=links)
