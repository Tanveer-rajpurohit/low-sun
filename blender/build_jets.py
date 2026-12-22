"""Builds the four aircraft of Low Sun and exports one GLB each.

Run:  blender -b --factory-startup -P blender/build_jets.py -- <repo_root> [--preview]
Axes: Blender nose +Y, right +X, up +Z  ->  three.js nose -Z, right +X, up +Y.
Vertex colour: rgb is display colour written raw, alpha is baked occlusion.
Moving parts are separate objects whose origin is the hinge.
"""
import math
import random
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index("--") + 1:]
ROOT = Path(args[0])
PREVIEW = "--preview" in args
OUT = ROOT / "public" / "models"


def rgb(h):
    return ((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255)


def make(name, verts, faces, colour, pivot=(0, 0, 0), angle=32):
    """colour: rgb tuple, or function(face centre, normal) -> rgb."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([Vector(v) - Vector(pivot) for v in verts], [], faces)
    mesh.validate()
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = pivot
    bpy.context.scene.collection.objects.link(obj)
    attr = mesh.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for poly in mesh.polygons:
        poly.use_smooth = True
        c = colour(poly.center + Vector(pivot), poly.normal) if callable(colour) else colour
        for li in poly.loop_indices:
            attr.data[li].color = (*c, 1)
    mesh.set_sharp_from_angle(angle=math.radians(angle))
    return obj


def ring(y, w, h, z=0.0, x=0.0, power=2.4, n=20, flat=0.0):
    """Superellipse cross-section. `flat` squashes the underside."""
    pts = []
    for i in range(n):
        a = i / n * math.tau
        c, s = math.cos(a), math.sin(a)
        px = math.copysign(abs(c) ** (2 / power), c) * w
        pz = math.copysign(abs(s) ** (2 / power), s) * h
        if pz < 0:
            pz *= 1 - flat
        pts.append((x + px, y, z + pz))
    return pts


def loft(name, rings, colour, pivot=(0, 0, 0), angle=32):
    n = len(rings[0])
    verts = [p for r in rings for p in r]
    faces = []
    for k in range(len(rings) - 1):
        for i in range(n):
            j = (i + 1) % n
            faces.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i))
    faces.append(tuple(range(n))[::-1])
    faces.append(tuple((len(rings) - 1) * n + i for i in range(n)))
    return make(name, verts, faces, colour, pivot, angle)


def surface(name, root, tip, thick, colour, pivot, spans=10, chords=8, bow=0.0):
    """Thin aerofoil. root and tip are (leading edge point, chord length)."""
    (r0, rc), (t0, tc) = root, tip
    r0, t0 = Vector(r0), Vector(t0)
    side = (t0 - r0)
    side.y = 0
    normal = Vector((0, 1, 0)).cross(side).normalized()
    verts, faces = [], []
    for s in range(spans + 1):
        f = s / spans
        lead = r0.lerp(t0, f) + Vector((0, bow * math.sin(f * math.pi), 0))
        chord = rc + (tc - rc) * f
        t = thick * (1 - 0.72 * f)
        loop = []
        for c in range(chords + 1):
            u = c / chords
            loop.append((u, t * 2.4 * math.sqrt(max(u, 0)) * (1 - u) ** 0.9 + 0.008))
        for u, d in loop:
            verts.append(lead + Vector((0, -chord * u, 0)) + normal * d)
        for u, d in reversed(loop):
            verts.append(lead + Vector((0, -chord * u, 0)) - normal * d)
    n = 2 * (chords + 1)
    for s in range(spans):
        for i in range(n):
            j = (i + 1) % n
            faces.append((s * n + i, s * n + j, (s + 1) * n + j, (s + 1) * n + i))
    faces.append(tuple(range(n))[::-1])
    faces.append(tuple(spans * n + i for i in range(n)))
    return make(name, verts, faces, colour, pivot, 40)


def camo(base, patch, belly, seed, scale=0.55, cover=0.12):
    """Hard-edged painted patches with a pale underside."""
    rnd = random.Random(seed)
    waves = [(rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(0, 6.3)) for _ in range(5)]

    def colour(p, n):
        v = sum(math.sin((p.x * a + p.y * b) * scale * 2.2 + c) for a, b, c in waves) / 5
        if n.z < -0.45:
            return belly
        return patch if v > cover else base
    return colour


def banded(inner, start, tip, axis="x"):
    def colour(p, n):
        v = abs(p.x) if axis == "x" else p.z
        return tip if v > start else inner(p, n)
    return colour


def mirror(fn):
    fn(1, "R")
    fn(-1, "L")


def nozzle(x, y, z, r, tag):
    metal, dark = rgb(0x4B4658), rgb(0x1D1824)
    rings = [ring(y + 1.1, r * 1.02, r * 1.02, z, x, 2, 16), ring(y + 0.35, r, r, z, x, 2, 16),
             ring(y - 0.75, r * 0.78, r * 0.78, z, x, 2, 16), ring(y - 0.72, r * 0.66, r * 0.66, z, x, 2, 16),
             ring(y + 0.2, r * 0.6, r * 0.6, z, x, 2, 16)]
    loft(f"nozzle_{tag}", rings, lambda p, n: dark if p.y > y and math.hypot(p.x - x, p.z - z) < r * 0.62 else metal)


def missile(x, y, z, tag):
    white, red = rgb(0xE9E4EA), rgb(0xD23A2E)
    loft(f"store_{tag}", [ring(y + 1.6, 0.01, 0.01, z, x, 2, 8), ring(y + 1.25, 0.11, 0.11, z, x, 2, 8),
                          ring(y - 1.4, 0.11, 0.11, z, x, 2, 8)], lambda p, n: red if p.y > y + 0.9 else white)
    surface(f"storefin_{tag}", ((x, y - 0.8, z), 0.5), ((x + math.copysign(0.36, x), y - 1.1, z), 0.25), 0.03, white, (0, 0, 0), 1, 2)


def heron():
    """Player jet: long neck, twin engines, broad cranked wings, canted tails."""
    base, patch, belly = rgb(0x8389A4), rgb(0xE6E3EC), rgb(0xF1EDF2)
    red, ink, glass = rgb(0xD8352C), rgb(0x2E2942), rgb(0x2B2540)
    paint = camo(base, patch, belly, 4)

    def nose(p, n):
        if p.y > 9.0:
            return ink
        if 6.2 < p.y < 6.6:
            return red
        if n.z > 0.75 and 5.3 < p.y <= 6.2:
            return ink
        return paint(p, n)
    loft("fuselage", [
        ring(10.4, .03, .03, -.12), ring(9.8, .22, .2, -.1), ring(8.8, .46, .42, -.06), ring(7.4, .68, .64, 0),
        ring(6.4, .78, .8, .04), ring(5.2, .84, .98, .1), ring(4.0, .9, 1.05, .14), ring(2.6, 1.0, 1.0, .16, flat=.1),
        ring(1.0, 1.25, .86, .16, flat=.2), ring(-1.5, 1.5, .7, .12, flat=.3), ring(-4.0, 1.35, .5, .1, flat=.3),
        ring(-6.4, .9, .28, .08), ring(-8.0, .55, .1, .06)], nose)
    loft("canopy", [ring(6.3, .05, .04, .72, n=14), ring(5.8, .34, .36, .8, n=14), ring(5.0, .5, .64, .88, n=14),
                    ring(4.0, .52, .72, .94, n=14), ring(3.0, .44, .55, .96, n=14), ring(1.9, .1, .12, .98, n=14)],
         lambda p, n: ink if 4.35 < p.y < 4.6 else glass, angle=60)
    loft("spine", [ring(2.2, .36, .3, 1.0, n=12), ring(0, .42, .26, .84, n=12), ring(-3, .3, .18, .62, n=12), ring(-6, .08, .05, .4, n=12)], paint)

    def half(s, tag):
        loft(f"nacelle_{tag}", [
            ring(3.1, .52, .66, -.28, 1.42 * s, 5), ring(3.0, .6, .74, -.28, 1.42 * s, 5), ring(1.5, .68, .76, -.26, 1.48 * s, 4),
            ring(-1.5, .76, .74, -.2, 1.5 * s, 3), ring(-4.5, .78, .74, -.12, 1.42 * s, 2.3), ring(-7.2, .7, .7, -.06, 1.36 * s, 2)],
            lambda p, n: ink if n.y > .8 else paint(p, n))
        nozzle(1.36 * s, -7.9, -.06, .7, tag)
        # Fixed glove, then the outer wing on its own pivot so it can sweep.
        surface(f"glove_{tag}", ((.9 * s, 5.0, .12), 8.6), ((3.0 * s, .9, .06), 4.6), .13, paint, (0, 0, 0), 6, 8, -.35)
        surface(f"wing_{tag}", ((2.7 * s, 1.1, .06), 4.5), ((8.7 * s, -2.7, -.16), 1.5), .12,
                banded(paint, 7.4, red), (2.8 * s, -.6, .06), 14, 8)
        surface(f"tail_{tag}", ((1.75 * s, -5.6, 0), 3.1), ((4.7 * s, -8.2, -.08), 1.35), .09,
                banded(paint, 4.15, ink), (1.8 * s, -7.2, 0), 6, 6)
        surface(f"fin_{tag}", ((1.5 * s, -3.9, .45), 3.4), ((2.45 * s, -6.6, 3.5), 1.35), .1,
                banded(paint, 2.65, red, "z"), (1.6 * s, -5.6, .5), 8, 6)
        missile(3.6 * s, -.6, -.5, f"{tag}1")
        missile(5.2 * s, -1.6, -.52, f"{tag}2")
    mirror(half)


def moth():
    """Light interceptor: stubby dart with a drooping delta."""
    base, patch = rgb(0x3E3557), rgb(0x5B4A74)
    pale, glow = rgb(0xE8C24A), rgb(0xFFE9A0)
    paint = camo(base, patch, rgb(0x2C2542), 9, .8)
    loft("fuselage", [ring(6.2, .04, .04), ring(5.2, .34, .3), ring(3.4, .66, .62), ring(1.0, .9, .8), ring(-2.5, .95, .74), ring(-4.8, .74, .66)],
         lambda p, n: pale if 4.0 < p.y < 4.5 else paint(p, n))
    loft("eye", [ring(4.0, .06, .05, .5, n=12), ring(3.0, .4, .42, .56, n=12), ring(1.6, .3, .34, .68, n=12), ring(.6, .06, .06, .7, n=12)], glow)
    nozzle(0, -5.2, 0, .68, "C")

    def half(s, tag):
        surface(f"wing_{tag}", ((.6 * s, 3.4, 0), 7.4), ((5.6 * s, -3.0, -.7), 1.2), .1, banded(paint, 4.6, pale), (.7 * s, 0, 0), 10, 7)
        surface(f"fin_{tag}", ((2.6 * s, -2.0, -.2), 2.2), ((3.3 * s, -4.0, 1.7), .8), .09, banded(paint, 1.0, pale, "z"), (2.6 * s, -3, -.2), 5, 5)
    mirror(half)


def drum():
    """Heavy: a fat flying wing with four engines and a turret."""
    base, patch, dark = rgb(0x6E3A48), rgb(0x8C5054), rgb(0x2B2036)
    cream = rgb(0xEBCFA6)
    paint = camo(base, patch, rgb(0x4A2A3E), 21, .35)
    loft("fuselage", [ring(8.5, .3, .3), ring(7.6, 1.2, 1.0), ring(4.5, 2.2, 1.7), ring(0, 2.7, 1.9), ring(-4.5, 2.2, 1.4), ring(-8, .6, .4)],
         lambda p, n: dark if p.y > 6.8 and n.z > .2 else cream if 5.2 < p.y < 5.7 else paint(p, n))
    loft("turret", [ring(1.0, .5, .3, 2.0, n=12), ring(0, 1.0, .8, 2.1, n=12), ring(-1.0, .5, .3, 2.0, n=12)], dark)

    def half(s, tag):
        surface(f"wing_{tag}", ((1.8 * s, 4.0, 0), 8.2), ((15.5 * s, -4.4, 1.0), 2.4), .3, banded(paint, 13.4, cream), (2 * s, 0, 0), 16, 8)
        surface(f"fin_{tag}", ((14.9 * s, -4.6, 1.0), 2.4), ((15.6 * s, -6.6, 3.9), 1.1), .1, cream, (15 * s, -5, 1), 4, 4)
        for i, x in enumerate((4.8, 8.6)):
            loft(f"pod_{tag}{i}", [ring(2.0 - i * 1.6, .7, .7, -.5, x * s, 2), ring(1.2 - i * 1.6, .95, .95, -.5, x * s, 2), ring(-4 - i * 1.6, .7, .7, -.35, x * s, 2)],
                 lambda p, n: dark if n.y > .8 else paint(p, n))
            nozzle(x * s, -4.6 - i * 1.6, -.35, .66, f"{tag}{i}")
    mirror(half)


def ace():
    """The rival: black and gold, forward-swept wings and canards."""
    base, patch = rgb(0x1E1A2C), rgb(0x2E2842)
    gold, red = rgb(0xF2B53A), rgb(0xC92B34)
    paint = camo(base, patch, rgb(0x15121F), 33, .6, .3)
    loft("fuselage", [ring(10.6, .03, .03, -.1), ring(9.0, .36, .34, -.05), ring(6.6, .7, .7), ring(4.2, .9, 1.0, .1), ring(1.5, 1.5, .9, .1, flat=.2),
                      ring(-3, 1.7, .74, .08, flat=.3), ring(-6.6, 1.5, .6, .05)], lambda p, n: gold if 7.6 < p.y < 8.1 else paint(p, n))
    loft("canopy", [ring(6.4, .05, .04, .6, n=14), ring(5.2, .46, .6, .8, n=14), ring(3.6, .46, .6, .92, n=14), ring(2.0, .08, .1, .96, n=14)], gold, angle=60)

    def half(s, tag):
        nozzle(.8 * s, -7.3, .05, .7, tag)
        surface(f"canard_{tag}", ((.8 * s, 5.0, .3), 1.8), ((3.2 * s, 3.4, .34), .8), .08, banded(paint, 2.5, gold), (.9 * s, 4.3, .3), 5, 5)
        surface(f"wing_{tag}", ((1.2 * s, -1.4, .1), 4.4), ((7.6 * s, 2.6, -.05), 1.4), .12, banded(paint, 6.3, red), (1.3 * s, -3, .1), 12, 8)
        surface(f"fin_{tag}", ((1.3 * s, -4.0, .5), 3.2), ((2.7 * s, -6.8, 3.3), 1.2), .1, banded(paint, 2.4, gold, "z"), (1.4 * s, -5.6, .5), 7, 6)
    mirror(half)


def bake_occlusion():
    """Darkens creases: one ray fan per face corner against the whole aircraft."""
    dg = bpy.context.evaluated_depsgraph_get()
    verts, polys = [], []
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in objs:
        base = len(verts)
        verts += [o.matrix_world @ v.co for v in o.data.vertices]
        polys += [tuple(base + i for i in p.vertices) for p in o.data.polygons]
    tree = BVHTree.FromPolygons(verts, polys)
    rnd = random.Random(5)
    fan = []
    while len(fan) < 28:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if .1 < v.length < 1:
            fan.append(v.normalized())
    for o in objs:
        attr = o.data.color_attributes["Color"]
        for poly in o.data.polygons:
            for li in poly.loop_indices:
                p = o.matrix_world @ o.data.vertices[o.data.loops[li].vertex_index].co
                p = p.lerp(o.matrix_world @ poly.center, .12) + poly.normal * .03
                rays = [v if v.dot(poly.normal) > 0 else -v for v in fan]
                hit = sum(1 for v in rays if tree.ray_cast(p, v, 2.6)[0])
                c = attr.data[li].color
                attr.data[li].color = (c[0], c[1], c[2], 1 - hit / len(rays))
    return sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)


def preview(name):
    scene = bpy.context.scene
    mat = bpy.data.materials.new("preview")
    mat.use_nodes = True
    nodes = mat.node_tree
    col = nodes.nodes.new("ShaderNodeVertexColor")
    col.layer_name = "Color"
    nodes.links.new(col.outputs[0], nodes.nodes["Principled BSDF"].inputs["Base Color"])
    for o in scene.objects:
        if o.type == "MESH":
            o.data.materials.append(mat)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    d = 1.5 if name == "drum" else 1
    cam.location = Vector((-14, -20, 13)) * d
    cam.rotation_euler = (-cam.location).to_track_quat("-Z", "Y").to_euler()
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4
    sun.rotation_euler = (.7, -.5, .2)
    scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new("w")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.45, .45, .55, 1)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 640, 420
    scene.render.filepath = str(ROOT / "test-results" / f"model_{name}.png")
    bpy.ops.render.render(write_still=True)


for build in (heron, moth, drum, ace):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build()
    bpy.context.view_layer.update()
    tris = bake_occlusion()
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{build.__name__}.glb"
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_yup=True, export_apply=False,
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_materials="NONE",
                              export_animations=False)
    print(f"BUILT {build.__name__}: {tris} triangles, {path.stat().st_size // 1024} KB")
    if PREVIEW:
        preview(build.__name__)
