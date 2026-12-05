#!/usr/bin/env python3
"""Check grapplemap-tojson output against an independent decoder of GrappleMap.txt.

usage: check_json.py GrappleMap.txt grapplemap.json

The decoder here is written from the format description (doc/json-format.md), not from the
C++ code, so a bug in either one shows up as a mismatch. Only the standard library is used.
"""

import json
import math
import sys

BASE62 = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
DIGIT = {c: i for i, c in enumerate(BASE62)}
JOINTS = [
    "LeftToe", "RightToe", "LeftHeel", "RightHeel", "LeftAnkle", "RightAnkle",
    "LeftKnee", "RightKnee", "LeftHip", "RightHip", "LeftShoulder", "RightShoulder",
    "LeftElbow", "RightElbow", "LeftWrist", "RightWrist", "LeftHand", "RightHand",
    "LeftFingers", "RightFingers", "Core", "Neck", "Head",
]
TOLERANCE = 0.0016  # squared distance per joint (positions.hpp basicallySame)

# Hand-decoded from the first position in GrappleMap.txt ("side ctrl w/ near open elbow ..."):
# "Q2" -> 42*62+54 = 2658 -> 2.658 - 2 = 0.658, "aA" -> 26 -> 0.026, "wQ" -> 1406 -> -0.594.
# Values are integers in thousandths.
PINNED = [
    # (kind, id, frame, player, joint, [x, y, z] in thousandths)
    ("node", 0, 0, 0, "LeftToe", [658, 26, -594]),
    ("node", 0, 0, 0, "RightToe", [201, 25, -717]),  # "JFazuR"
    ("node", 0, 0, 1, "Head", [766, 110, 326]),  # last 6 chars of the record: "SMbWLG"
    ("transition", 0, 1, 0, "LeftToe", [654, 26, -594]),  # "let head go", 2nd frame: "QYaAwQ"
]


def fail(msg):
    print("FAIL: " + msg)
    sys.exit(1)


def decode_pose(text):
    """text: the concatenated (whitespace-free) 276-char position encoding."""
    if len(text) != 2 * 23 * 3 * 2:
        raise ValueError("bad position length %d" % len(text))
    vals = [DIGIT[text[i]] * 62 + DIGIT[text[i + 1]] for i in range(0, len(text), 2)]
    pose = [[None] * 23, [None] * 23]
    k = 0
    for p in range(2):
        for j in range(23):
            x, y, z = vals[k:k + 3]
            k += 3
            pose[p][j] = [x - 2000, y, z - 2000]  # thousandths
    return pose


def parse_db(path):
    """Returns (lines, records); a record is {line_nr, description, poses}."""
    with open(path, "rb") as f:
        raw = f.read().decode("utf-8")
    lines = raw.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    records = []
    i = 0
    while i < len(lines):
        start = i
        desc = []
        while i < len(lines) and not lines[i].startswith(" "):
            desc.append(lines[i])
            i += 1
        poses = []
        while i < len(lines) and lines[i].startswith(" "):
            chunk = "".join(l.strip() for l in lines[i:i + 4])
            poses.append(decode_pose(chunk))
            i += 4
        if not desc or not poses:
            fail("malformed record at line %d" % start)
        records.append({"line_nr": start, "description": desc, "poses": poses})
    return lines, records


def milli(v):
    return int(round(v * 1000))


def pose_milli(pose):
    return [[[milli(c) for c in joint] for joint in player] for player in pose]


def reorient(pose, r):
    """Apply a reorientation as documented: rotate about +y, translate, mirror, swap."""
    a = r["angle"]
    ox, oy, oz = r["offset"]
    c, s = math.cos(a), math.sin(a)
    out = []
    for player in pose:
        q = []
        for x, y, z in player:
            q.append([c * x + s * z + ox, y + oy, -s * x + c * z + oz])
        if r["mirror"]:
            q = [[-x, y, z] for x, y, z in q]
            for j in range(0, 20, 2):  # Left*/Right* pairs are adjacent, Core/Neck/Head last
                q[j], q[j + 1] = q[j + 1], q[j]
        out.append(q)
    if r["swap_players"]:
        out = [out[1], out[0]]
    return out


def max_dist2(a, b):
    return max(
        sum((u - v) ** 2 for u, v in zip(ja, jb))
        for pa, pb in zip(a, b) for ja, jb in zip(pa, pb))


def tags_in(desc, decl):
    r = set()
    for line in desc:
        if line.startswith(decl):
            r.update(line[len(decl):].split())
    return sorted(r)


def main():
    db_path, json_path = sys.argv[1], sys.argv[2]
    lines, records = parse_db(db_path)
    with open(json_path, encoding="utf-8") as f:
        gm = json.load(f)

    file_nodes = [r for r in records if len(r["poses"]) == 1]
    file_trans = [r for r in records if len(r["poses"]) > 1]
    nodes, trans = gm["nodes"], gm["transitions"]

    if gm["format"] != "grapplemap" or gm["format_version"] != 1:
        fail("unexpected format header")
    if gm["joints"] != JOINTS:
        fail("joint names/order differ")

    named = [n for n in nodes if n["name"] is not None]
    if nodes[:len(named)] != named:
        fail("unnamed nodes are not all after the named ones")
    if len(named) != len(file_nodes):
        fail("named nodes: json %d, file %d" % (len(named), len(file_nodes)))
    if len(trans) != len(file_trans):
        fail("transitions: json %d, file %d" % (len(trans), len(file_trans)))

    for idx, n in enumerate(nodes):
        if n["id"] != idx:
            fail("node %d has id %d" % (idx, n["id"]))
    for idx, t in enumerate(trans):
        if t["id"] != idx:
            fail("transition %d has id %d" % (idx, t["id"]))

    poses_checked = 0

    def check_entity(kind, j, f):
        nonlocal poses_checked
        if j["description"] != f["description"]:
            fail("%s %d: description differs" % (kind, j["id"]))
        if j["name"] != f["description"][0]:
            fail("%s %d: name differs" % (kind, j["id"]))
        # line_nr is the 0-based index of the first pose line (see doc/json-format.md).
        first_pose_line = f["line_nr"] + len(f["description"])
        if j["line_nr"] != first_pose_line or lines[j["line_nr"] - 1] != j["description"][-1]:
            fail("%s %d: line_nr %s, expected %d" % (kind, j["id"], j["line_nr"], first_pose_line))
        if j["tags"] != tags_in(f["description"], "tags:"):
            fail("%s %d: tags differ" % (kind, j["id"]))
        if j["properties"] != tags_in(f["description"], "properties:"):
            fail("%s %d: properties differ" % (kind, j["id"]))
        frames = [j["pose"]] if kind == "node" else j["frames"]
        if len(frames) != len(f["poses"]):
            fail("%s %d: frame count differs" % (kind, j["id"]))
        for k, (pj, pf) in enumerate(zip(frames, f["poses"])):
            if pose_milli(pj) != pf:
                fail("%s %d frame %d: pose differs" % (kind, j["id"], k))
            poses_checked += 1

    for j, f in zip(named, file_nodes):
        check_entity("node", j, f)
    for j, f in zip(trans, file_trans):
        check_entity("transition", j, f)
        props = set(j["properties"])
        if j["detailed"] != ("detailed" in props) or j["bidirectional"] != ("bidirectional" in props):
            fail("transition %d: detailed/bidirectional flags differ from properties" % j["id"])

    for n in nodes[len(named):]:
        if n["description"] or n["line_nr"] is not None or n["tags"] or n["properties"]:
            fail("unnamed node %d has metadata" % n["id"])

    all_tags = set()
    for e in nodes + trans:
        all_tags.update(e["tags"])
    if gm["tags"] != sorted(all_tags):
        fail("top-level tags are not the union of node and transition tags")

    for kind, ident, frame, player, joint, expected in PINNED:
        e = nodes[ident] if kind == "node" else trans[ident]
        pose = e["pose"] if kind == "node" else e["frames"][frame]
        got = [milli(c) for c in pose[player][JOINTS.index(joint)]]
        if got != expected:
            fail("pinned %s %d frame %d player %d %s: got %s, expected %s"
                 % (kind, ident, frame, player, joint, got, expected))

    # Endpoints: reorienting the node's pose gives the transition's first/last frame.
    worst = 0.0
    for t in trans:
        for end, frame in (("from", t["frames"][0]), ("to", t["frames"][-1])):
            ep = t[end]
            node = nodes[ep["node"]]
            d = max_dist2(reorient(node["pose"], ep["reorientation"]), frame)
            worst = max(worst, d)
            if d > TOLERANCE + 1e-9:
                fail("transition %d %s: reoriented node %d is %.4f m^2 off"
                     % (t["id"], end, ep["node"], d))

    # incoming/outgoing follow from from/to/bidirectional.
    expect_in = {n["id"]: [] for n in nodes}
    expect_out = {n["id"]: [] for n in nodes}
    for t in trans:
        f, to = t["from"]["node"], t["to"]["node"]
        expect_out[f].append({"transition": t["id"], "reverse": False})
        expect_in[to].append({"transition": t["id"], "reverse": False})
        if t["bidirectional"]:
            expect_in[f].append({"transition": t["id"], "reverse": True})
            expect_out[to].append({"transition": t["id"], "reverse": True})
    for n in nodes:
        key = lambda s: (s["transition"], s["reverse"])
        if sorted(n["incoming"], key=key) != sorted(expect_in[n["id"]], key=key):
            fail("node %d: incoming differs" % n["id"])
        if sorted(n["outgoing"], key=key) != sorted(expect_out[n["id"]], key=key):
            fail("node %d: outgoing differs" % n["id"])

    print("OK: %d nodes (%d named, %d unnamed), %d transitions, %d tags, %d poses compared,"
          % (len(nodes), len(named), len(nodes) - len(named), len(trans), len(gm["tags"]), poses_checked))
    print("    %d pinned joints match, worst endpoint mismatch %.6f m^2 (tolerance %.4f)"
          % (len(PINNED), worst, TOLERANCE))


if __name__ == "__main__":
    main()
