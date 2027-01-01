"""Rebuild the NatuRust avatar from the original CC0 rig. Requires NumPy and SciPy.

git show 43d7272:web/media/athlete.glb > /tmp/rig.glb
python3 tools/build_avatar.py /tmp/rig.glb web/media/athlete.glb

Only needed to edit the mesh. The browser loads the finished GLB. The source
hash fixes the input layout and joint indices. Coordinates below are in mm.
"""

import hashlib
import json
from pathlib import Path
import struct
import sys

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree

SOURCE = "c523f9638751e12d2ea8be5a3487efab43df5f947b703d8581192c2fe0e532d2"
LOWER = 1062.5
ROWS = 65
ATTRIBUTES = {
    "position": ("<f4", 3),
    "normal": ("<f4", 3),
    "uv": ("<f4", 2),
    "joint": ("u1", 4),
    "weight": ("<f4", 4),
}


def smooth(t):
    a = np.clip(t, 0, 1)
    return a * a * (3 - 2 * a)


def upper(angle):
    # Lower the joining ring under each armpit so the arm loops remain intact.
    degrees = np.degrees(np.abs(angle))
    return (
        1310.32 - 91 * smooth((degrees - 57) / 25) + 93 * smooth((degrees - 111) / 27)
    )


def angle(xyz):
    return np.arctan2(xyz[..., 0], xyz[..., 2] + 8)


def radius(xyz):
    return np.hypot(xyz[..., 0], xyz[..., 2] + 8)


def region(xyz, faces):
    # Select only the torso within the cut. Hard normals and UV seams duplicate
    # positions, so flood through welded neighbours instead of index numbers.
    h = xyz[:, 1]
    gap = np.maximum(LOWER - h, h - upper(angle(xyz)))
    candidates = faces[(gap[faces] < 0).any(axis=1)]
    _, weld = np.unique(xyz.round(3), axis=0, return_inverse=True)
    weld = weld.ravel()
    graph = {}
    for face in candidates:
        group = weld[face[gap[face] < 0]]
        for i in group:
            graph.setdefault(i, set()).update(group)
    start = np.argmin(np.linalg.norm(xyz - [0, 1185, 143], axis=1))
    stack, visited = [weld[start]], set()
    while stack:
        i = stack.pop()
        if i not in visited:
            visited.add(i)
            stack.extend(graph[i] - visited)
    remove = np.isin(weld, list(visited)) & (gap < 0)
    return np.where(remove, gap, np.abs(gap))


def cut(xyz, weights, faces):
    # Clip crossing faces. Keep the exact intersection as a shared vertex
    # in the visible part of the character and on the new torso boundary.
    gap = region(xyz, faces)
    inside = (gap[faces] < 0).sum(axis=1)
    retained = faces[inside == 0].tolist()
    new_points, new_weights, boundary, edges = [], [], {}, {}

    def intersect(a, b):
        fraction = gap[a] / (gap[a] - gap[b])
        pos = (1 - fraction) * xyz[a] + fraction * xyz[b]
        key = tuple(pos.round(3))
        if key not in boundary:
            boundary[key] = len(xyz) + len(new_points)
            new_points.append(pos)
            new_weights.append((1 - fraction) * weights[a] + fraction * weights[b])
        return boundary[key]

    for face in faces[(inside > 0) & (inside < 3)]:
        polygon, ends = [], []
        for i, a in enumerate(face):
            b = face[(i + 1) % 3]
            if gap[a] >= 0:
                polygon.append(a)
            if (gap[a] < 0) != (gap[b] < 0):
                j = intersect(a, b)
                polygon.append(j)
                ends.append(j)
        if ends[0] != ends[1]:
            for i in [0, 1]:
                edges.setdefault(ends[i], []).append(ends[1 - i])
        for j in range(1, len(polygon) - 1):
            tri = [polygon[0], polygon[j], polygon[j + 1]]
            if len(set(tri)) == 3:
                retained.append(tri)

    xyz = np.vstack([xyz, new_points])
    weights = np.vstack([weights, new_weights])
    loops = []
    while edges:
        start = min(edges)
        p = start
        ring = []
        while p in edges:
            ring.append(p)
            neighbours = edges.pop(p)
            if len(neighbours) != 2:
                raise ValueError("The cut is not a closed ring")
            p = next((n for n in neighbours if n in edges), start)
        ring = np.array(ring)
        phase = np.unwrap(angle(xyz[ring]))
        if phase[-1] < phase[0]:
            ring = ring[::-1]
        ring = np.roll(ring, -np.argmin(abs(angle(xyz[ring]))))
        loops.append(ring)
    if len(loops) != 2:
        raise ValueError("Expected waist and shoulder rings")
    loops.sort(key=lambda v: xyz[v, 1].mean())
    return xyz, weights, retained, loops


def periodic(phase, values, target):
    # Piecewise linear circular resampling, including the back seam.
    if values.ndim > 1:
        return np.stack([periodic(phase, v, target) for v in values.T], axis=-1)
    return np.interp(target, phase, values, period=2 * np.pi)


def connect(bottom, top, xyz, faces):
    # Triangulate strips with different vertex counts in angular order.
    p, q = [np.unwrap(angle(xyz[ring])) for ring in [bottom, top]]
    a = b = 0
    while a < len(p) or b < len(q):
        i, j = bottom[a % len(p)], top[b % len(q)]
        pa = p[a + 1] if a + 1 < len(p) else p[0] + 2 * np.pi
        pb = q[b + 1] if b + 1 < len(q) else q[0] + 2 * np.pi
        if b == len(q) or (a < len(p) and pa < pb):
            a += 1
            faces.append([i, bottom[a % len(p)], j])
        else:
            b += 1
            faces.append([i, top[b % len(q)], j])


def profile(phase, y):
    # Mirrored cross sections for the back, flanks and abdominal transition.
    # The browser fits the front to each condition's 19 standing landmarks.
    levels = [
        (1062, [128, 131, 132, 110, 80, 57, 47]),
        (1100, [131, 138, 137, 119, 93, 70, 60]),
        (1140, [130, 140, 143, 132, 106, 85, 73]),
        (1180, [134, 154, 150, 140, 119, 97, 85]),
        (1220, [134, 151, 154, 146, 131, 108, 92]),
        (1260, [110, 136, 157, 155, 145, 117, 94]),
        (1315, [61, 71, 122, 160, 155, 115, 92]),
    ]
    # Sample a smooth angular profile without any fabric edges.
    r = np.arange(0, 181, 30)
    a = np.degrees(np.abs(phase))
    radial = np.stack([np.interp(a, r, row) for _, row in levels])
    out = np.stack(
        [
            np.interp(y[:, i], [h for h, _ in levels], values)
            for i, values in enumerate(radial.T)
        ],
        axis=1,
    )
    for _ in range(18):
        out = 0.25 * (np.roll(out, 1, axis=1) + 2 * out + np.roll(out, -1, axis=1))
    return out


def torso(xyz, weights, faces, loops):
    # Denser across the front where the measured surface moves. A continuous
    # ring wraps around the back. There are no edges from the original top.
    front = np.linspace(0, 1.32, 73, endpoint=False)
    half = np.r_[front, np.linspace(1.32, np.pi, 35, endpoint=False)]
    phase = np.r_[half, np.pi, -half[:0:-1]]
    bottom, top = loops
    lower_y = np.full(len(phase), LOWER)
    upper_y = periodic(angle(xyz[top]), xyz[top, 1], phase)
    t = np.linspace(0, 1, ROWS + 2)[1:-1, None]
    y = (1 - t) * lower_y + t * upper_y
    r = profile(phase, y)
    bones = np.zeros((*r.shape, weights.shape[1]))
    # Spine02 and Spine01 are the two thoracic joints of this CC0 source.
    bones[:, :, 10] = smooth((y - 1075) / 135)
    bones[:, :, 9] = 1 - bones[:, :, 10]
    for ring, fade in [
        (bottom, 1 - smooth((y - lower_y) / 54)),
        (top, 1 - smooth((upper_y - y) / 58)),
    ]:
        angles = angle(xyz[ring])
        edge = periodic(angles, radius(xyz[ring]), phase)
        r = r * (1 - fade) + edge * fade
        w = periodic(angles, weights[ring], phase)
        bones = bones * (1 - fade[:, :, None]) + w * fade[:, :, None]
    grid = np.stack([r * np.sin(phase), y, r * np.cos(phase) - 8], axis=-1)
    indices = np.arange(r.size).reshape(r.shape) + len(xyz)
    xyz = np.vstack([xyz, grid.reshape(-1, 3)])
    weights = np.vstack([weights, bones.reshape(-1, weights.shape[1])])
    connect(bottom, indices[0], xyz, faces)
    for low, high in zip(indices[:-1], indices[1:]):
        for i in range(len(phase)):
            j = (i + 1) % len(phase)
            faces.extend([[low[i], low[j], high[i]], [low[j], high[j], high[i]]])
    connect(indices[-1], top, xyz, faces)
    return xyz, weights, np.asarray(faces)


def fair_seams(p, w, f, generated):
    # Suppress the old garment piping on the shoulders and smooth the two
    # joins on a welded neighbourhood. Preserve the UVs of the head and limbs.
    h = p[:, 1]
    zone = np.maximum(
        smooth((h - 1230) / 55) * (1 - smooth((h - 1395) / 45)),
        smooth((h - 970) / 45) * (1 - smooth((h - 1080) / 34)),
    )
    zone *= 1 - smooth((abs(p[:, 0]) - 155) / 56)
    _, idx, weld = np.unique(p.round(3), axis=0, return_index=True, return_inverse=True)
    weld = weld.ravel()
    faces = weld[f[(zone[f] > 0).any(axis=1)]]
    edge = np.vstack([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    edge = np.unique(np.vstack([edge, edge[:, ::-1]]), axis=0)
    x = p[idx].copy()
    keep = np.unique(edge[:, 0])
    a, b = edge.T
    dist = np.linalg.norm(x[a] - x[b], axis=1)
    wt = 1.0 / np.maximum(dist, 2.0)
    wt /= np.bincount(a, wt)[a]
    for _ in range(12):
        mean = np.zeros_like(x)
        np.add.at(mean, a, x[b] * wt[:, None])
        x[keep] += 0.57 * zone[idx[keep], None] * (mean[keep] - x[keep])
    delta = x - p[idx]
    p += (
        delta
        * np.minimum(1, 5 / np.maximum(0.001, np.linalg.norm(delta, axis=1)))[:, None]
    )[weld]
    # The old straps have very narrow triangle strips alongside much wider
    # shoulder faces. Work in physical space to remove that residual ridge.
    # Project only the normal component, preserving tangential spacing.
    shoulder = np.flatnonzero((h > 1250) & (h < 1435) & (abs(p[:, 0]) < 209))
    tree = cKDTree(p[shoulder])
    near = tree.sparse_distance_matrix(tree, 26, output_type="coo_matrix")
    influence = np.exp(-((near.data / 13) ** 2))
    a, b = near.row, near.col
    blend = smooth((h - 1260) / 52) * smooth((1432 - h) / 31)
    blend *= smooth((204 - abs(p[:, 0])) / 46)
    for _ in range(2):
        normal = np.zeros_like(p)
        va, vb, vc = p[f].transpose(1, 0, 2)
        cross = np.cross(vb - va, vc - va)
        for face in f.T:
            np.add.at(normal, face, cross)
        area = np.linalg.norm(normal[shoulder], axis=1)
        u = normal[shoulder] / np.maximum(area[:, None], 1e-5)
        strength = influence * area[b]
        strength *= smooth(np.sum(u[a] * u[b], axis=1))
        local = p[shoulder]
        shift = np.sum((local[b] - local[a]) * u[a], axis=1)
        amount = np.bincount(a, shift * strength) / np.maximum(
            1e-5, np.bincount(a, strength)
        )
        p[shoulder] += u * (blend[shoulder] * amount.clip(-2.5, 2.5))[:, None]
    # Keep the armpit crease on the trunk. The surrounding deltoid and
    # shoulder retain their rig weights, with a smooth transition.
    gain = (1 - smooth((h - 1200) / 72)) * np.where(
        generated, 1, 1 - smooth((abs(p[:, 0]) - 142) / 31)
    )
    arm = [13, 14, 15, 21, 22, 23]
    transfer = w[:, arm] * gain[:, None]
    w[:, arm] -= transfer
    w[:, 10] += transfer.sum(axis=1)


def blend_joints(p, w, f):
    # Irregular triangle sizes change the width of a one-ring filter by
    # an order of magnitude across a shoulder. Average in physical units
    # on the bind mesh, before any arm is in contact with the torso.
    x, h, _ = p.T
    a = np.abs(x)
    arms = smooth((a - 124) / 62) * smooth((h - 892) / 101)
    neck = smooth((h - 1238) / 95) * smooth((1444 - h) / 39)
    blend = np.maximum(arms, neck) * smooth((1460 - h) / 50)
    knee = smooth((h - 374) / 70) * smooth((575 - h) / 70)
    blend = np.maximum(blend, knee)
    selected = np.flatnonzero(
        ((h > 844) & (h < 1508) & ((a > 85) | (h > 1186)))
        | ((h > 326) & (h < 623) & (a < 221))
    )
    u, v, z = p[f].transpose(1, 0, 2)
    area = np.linalg.norm(np.cross(v - u, z - u), axis=1)
    ring = sum(np.bincount(k, area, minlength=len(p)) for k in f.T)
    kernel = cKDTree(p[selected])
    near = kernel.sparse_distance_matrix(kernel, 48, output_type="coo_matrix")
    i, j = near.row, near.col
    width = 15 + 9 * smooth((a[selected] - 130) / 83)
    width = np.where(h[selected] < 623, 26.0, width)
    weight = np.exp(-((near.data / width[i]) ** 2)) * ring[selected[j]]
    # Keep the arm and trunk distinct across the gap at the armpit.
    arm = w[:, [13, 14, 15, 21, 22, 23]].sum(axis=1)[selected]
    weight *= 1 - smooth((np.abs(arm[i] - arm[j]) - 0.38) / 0.45)
    weight /= np.maximum(1e-9, np.bincount(i, weight)[i])
    op = csr_matrix((weight, (i, j)), shape=(len(selected), len(selected)))
    for _ in range(2):
        local = w[selected]
        w[selected] += blend[selected, None] * (op @ local - local)


def anchor_clavicles(p, w):
    """Blend the paired shoulder girdle into a stable upper sternum.

    The scan assigns some vertices at the midline to both clavicles.
    Protraction then compresses the neck while the sternum stays still.
    Keep one ipsilateral influence, returning its complement to the
    thoracic spine. Leave the socket and upper-arm weights intact.
    """
    for side, joint in ((1, 12), (-1, 20)):
        lateral = side * p[:, 0]
        mobile = smooth((lateral - 8) / 164)
        transfer = w[:, joint] * (1 - mobile)
        w[:, joint] -= transfer
        w[:, 10] += transfer


def silhouette(p, w):
    """Shape one adult character in the bind pose for every animation.

    Each profile is in millimetres. Use local section centres to preserve
    the stance and the joint locations. Ease out before the hands and feet
    to retain the exact palm and toe contacts. The chest fitting patch
    and the face are independent of these character design choices.
    """
    x, h, z = p.T.copy()
    u = np.abs(x)

    def section(heights, *profiles):
        levels = np.clip(h, heights[0], heights[-1])
        return PchipInterpolator(heights, profiles, axis=1)(levels)

    # Thighs, calves and waist. The two sections meet at the pelvis.
    centre, depth, narrow = section(
        [100, 160, 235, 335, 415, 490, 555, 635, 700, 770, 860, 953, 1035, 1105],
        [138, 138, 133, 125, 119, 109, 96, 67, 26, 0, 0, 0, 0, 0],
        [-34, -40, -45, -51, -42, -17, -11, 0, 6, 5, -12, 10, 21, 15],
        [
            0,
            0.09,
            0.15,
            0.219,
            0.18,
            0.142,
            0.159,
            0.181,
            0.179,
            0.163,
            0.136,
            0.108,
            0.075,
            0,
        ],
    )
    lower = narrow * (1 - smooth((u - 212) / 30))
    p[:, 0] -= np.sign(x) * lower * (u - centre * smooth(u / 20))
    p[:, 2] -= lower * (z - depth) * 0.87

    # Taper the upper arms and forearms about their own oblique axes.
    # Fade into the soft cap of the deltoid and along the clavicle.
    centre, depth, narrow = section(
        [922, 976, 1040, 1104, 1180, 1250, 1312, 1360, 1395],
        [383, 338, 292, 255, 211, 186, 173, 170, 163],
        [27, 9, -15, -32, -34, -33, -29, -24, -25],
        [0, 0.106, 0.16, 0.106, 0.082, 0.085, 0.105, 0.093, 0],
    )
    arm = w[:, [13, 14, 15, 21, 22, 23]].sum(axis=1)
    blend = np.maximum(
        smooth((arm - 0.04) / 0.52), smooth((u - 142) / 54) * smooth((h - 1120) / 119)
    )
    width = blend * narrow
    shoulder = (
        smooth((u - 103) / 71) * smooth((h - 1125) / 169) * smooth((1409 - h) / 70)
    )
    p[:, 0] -= np.sign(x) * (width * (u - centre) + shoulder * 6.0)
    p[:, 2] -= width * (z - depth) * 0.89
    p[:, 1] -= shoulder * smooth((h - 1287) / 78) * 2.1


def portrait_normals(p, normal):
    # The scan splits the face, neck and arms into many disjoint UV charts.
    # Average the area normals in a short physical neighbourhood on each
    # surface. This leaves the silhouette and all skin weights unchanged.
    chosen = np.flatnonzero((p[:, 1] > 1380) | (abs(p[:, 0]) > 195))
    tree = cKDTree(p[chosen])
    near = tree.sparse_distance_matrix(tree, 12, output_type="coo_matrix")
    a, b = near.row, near.col
    source = normal[chosen]
    lengths = np.linalg.norm(source, axis=1, keepdims=True)
    orient = source / np.maximum(1e-9, lengths)
    width = np.where(p[chosen, 1] > 1430, 5.7, 8.4)
    weight = np.exp(-((near.data / width[a]) ** 2))
    weight *= smooth(np.sum(orient[a] * orient[b], axis=1) + 0.12)
    blurred = np.zeros_like(source)
    np.add.at(blurred, a, weight[:, None] * source[b])
    normal[chosen] = blurred


def rebuild(source, output):
    binary = Path(source).read_bytes()
    if hashlib.sha256(binary).hexdigest() != SOURCE:
        raise ValueError(
            "Use the pre-registration Grab3D asset from the revision above"
        )
    length = struct.unpack_from("<I", binary, 12)[0]
    doc = json.loads(binary[20 : 20 + length])
    blob = binary[28 + length :]
    acc, views = doc["accessors"], doc["bufferViews"]
    ix, vb = views[5], views[6]
    dtype = np.dtype([(k, t, n) for k, (t, n) in ATTRIBUTES.items()])
    src = np.frombuffer(
        blob, dtype=dtype, count=acc[150]["count"], offset=vb["byteOffset"]
    )
    triangles = np.frombuffer(
        blob, dtype="<u2", count=acc[149]["count"], offset=ix["byteOffset"]
    ).reshape(-1, 3)
    p = src["position"].astype(float) * 1000
    w = np.zeros((len(p), len(doc["skins"][0]["joints"])))
    np.add.at(w, (np.arange(len(p))[:, None], src["joint"]), src["weight"])
    p, w, f = torso(*cut(p, w, triangles))
    used, remap = np.unique(f, return_inverse=True)
    f = remap.reshape(-1, 3)
    p, w = p[used], w[used]
    fair_seams(p, w, f, used >= len(src))
    blend_joints(p, w, f)
    silhouette(p, w)
    anchor_clavicles(p, w)
    v = np.zeros(len(p), dtype=dtype)
    v["position"] = p / 1000
    keep = used < len(src)
    v["uv"][keep] = src["uv"][used[keep]]
    v["joint"] = np.argsort(-w, axis=1, kind="stable")[:, :4]
    active = np.take_along_axis(w, v["joint"], axis=1)
    v["weight"] = active / active.sum(axis=1, keepdims=True)
    normal = np.zeros_like(p)
    a, b, c = p[f].transpose(1, 0, 2)
    face = np.cross(b - a, c - a)
    for ix2 in f.T:
        np.add.at(normal, ix2, face)
    portrait_normals(p, normal)
    length = np.linalg.norm(normal, axis=1, keepdims=True)
    normal[length[:, 0] < 1.0e-8] = [0, 0, 1]
    v["normal"] = normal / np.linalg.norm(normal, axis=1, keepdims=True)
    if len(p) >= 65535:
        raise ValueError("Switch to 32-bit indices")
    ib = f.astype("<u2").tobytes()
    data = v.tobytes()
    offset = ix["byteOffset"]
    packed = blob[:offset] + ib + bytes(-len(ib) % 4)
    end = vb["byteOffset"] + vb["byteLength"]
    ix["byteLength"] = len(ib)
    vb.update(byteOffset=len(packed), byteLength=len(data))
    packed += data
    # NatuRust computes normals, relief and roughness on the posed surface.
    # Keep the CC0 colour atlas for the hair and study material. Discard
    # the unused static normal and metallic maps from this browser asset.
    colour = views[1]
    start = colour["byteOffset"]
    assert start >= end
    colour["byteOffset"] = len(packed)
    packed += blob[start : start + colour["byteLength"]]
    packed += bytes(-len(packed) % 4)
    doc["bufferViews"] = [colour, *views[3:]]
    for item in acc:
        assert item["bufferView"] >= 3
        item["bufferView"] -= 2
    doc["images"] = [dict(doc["images"][1], bufferView=0)]
    doc["textures"] = [dict(doc["textures"][0], source=0)]
    material = doc["materials"][0]
    del material["normalTexture"]
    del material["pbrMetallicRoughness"]["metallicRoughnessTexture"]
    material["pbrMetallicRoughness"]["metallicFactor"] = 0
    acc[149]["count"] = f.size
    for item in acc[150:155]:
        item["count"] = len(p)
    acc[150].update(
        min=v["position"].min(0).tolist(), max=v["position"].max(0).tolist()
    )
    doc["asset"]["generator"] = "NatuRust landmark torso on Grab3D rig"
    doc["buffers"][0]["byteLength"] = len(packed)
    payload = json.dumps(doc, separators=(",", ":")).encode()
    payload += b" " * (-len(payload) % 4)
    header = struct.pack(
        "<4sIII4s", b"glTF", 2, 28 + len(payload) + len(packed), len(payload), b"JSON"
    )
    Path(output).write_bytes(
        header + payload + struct.pack("<I4s", len(packed), b"BIN\0") + packed
    )
    print(f"{len(src)} to {len(v)} vertices, {len(f)} triangles, {ROWS} torso rings")


if __name__ == "__main__":
    rebuild(*sys.argv[1:])
