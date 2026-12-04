# Gravity Flip Lab — 3D asset build.
#
# Models every in-game object procedurally in Blender, bakes surface detail
# (colour + ambient occlusion, roughness, normals) for the big structural
# pieces with Cycles, and exports everything as one GLB the game loads.
#
#   blender -b -P tools/blender/build_assets.py -- [--out assets/models/lab.glb]
#                                                  [--preview preview.png] [--fast]
#
# Conventions: 1 unit = 1 level tile. X = right, Z = up, -Y = toward the
# camera (the glTF exporter turns this into three.js' Y-up, +Z-toward-camera).
# Every asset is centred on the middle of its tile.
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.abspath(arg("--out", os.path.join(ROOT, "assets", "models", "lab.glb")))
PREVIEW = arg("--preview")
FAST = "--fast" in argv
TEX = 256 if FAST else 512
BAKE_SAMPLES = 8 if FAST else 48

random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = BAKE_SAMPLES
scene.cycles.use_denoising = False
COL = bpy.data.collections.new("assets")
scene.collection.children.link(COL)


def hexcol(h, a=1.0):
    h = h.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), a)


# ---------------------------------------------------------------- materials
MATS = {}
def mat(name, color, metallic=0.0, rough=0.5, emit=None, strength=0.0, alpha=1.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = hexcol(color)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = hexcol(emit)
        b.inputs["Emission Strength"].default_value = strength
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND"
    MATS[name] = m
    return m

M = lambda: None
M.steel      = mat("steel", "#39435c", 0.9, 0.38)
M.dark       = mat("dark_metal", "#141a2b", 0.85, 0.45)
M.rubber     = mat("rubber", "#0c0f18", 0.0, 0.85)
M.cyan       = mat("glow_cyan", "#0b2a33", 0.2, 0.4, "#5cf2ff", 2.2)
M.magenta    = mat("glow_magenta", "#2a0b28", 0.2, 0.4, "#ff5cf2", 2.2)
M.red        = mat("glow_red", "#2a0b10", 0.2, 0.4, "#ff5c6b", 2.6)
M.hot        = mat("glow_hot", "#3a1010", 0.3, 0.3, "#ff6a4c", 1.5)
M.gold       = mat("glow_gold", "#3a2a08", 0.4, 0.3, "#ffd35c", 2.2)
M.green      = mat("glow_green", "#12280a", 0.2, 0.4, "#a3ff5c", 2.0)
M.gold_metal = mat("gold_metal", "#c9973a", 1.0, 0.28)
M.shell      = mat("player_shell", "#bdefff", 0.0, 0.25, "#5cf2ff", 0.22)
M.screen     = mat("player_screen", "#0e5560", 0.0, 0.15, "#35d6e6", 0.9)
M.ink        = mat("player_ink", "#06121c", 0.0, 0.3)
M.ice        = mat("ice", "#bfe9ff", 0.0, 0.06, "#7fd4ff", 0.25, alpha=0.72)
M.glass      = mat("glass", "#bff4ff", 0.0, 0.03, "#5cf2ff", 0.15, alpha=0.28)
M.chrome     = mat("chrome", "#b8c4d8", 1.0, 0.12)
M.liquid     = mat("glow_liquid", "#0a2a30", 0.0, 0.2, "#39e6c8", 1.2)


# ---------------------------------------------------------------- mesh helpers
def finish(bm, name, material=None, smooth_angle=35):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    COL.objects.link(ob)
    if material:
        me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(smooth_angle))
    return ob

def box(name, size, loc=(0, 0, 0), bevel=0.0, segs=2, material=None, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segs, profile=0.5, affect="EDGES")
    if rot:
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Euler(rot).to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return finish(bm, name, material)

def cyl(name, r, depth, loc=(0, 0, 0), axis="Z", segs=20, r2=None, material=None, bevel=0.0, cap=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segs,
                          radius1=r, radius2=r if r2 is None else r2, depth=depth)
    if bevel > 0:
        rim = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6 and len(e.link_faces) == 2]
        bmesh.ops.bevel(bm, geom=rim, offset=bevel, segments=2, profile=0.5, affect="EDGES")
    rot = {"Z": None, "X": Euler((0, math.pi / 2, 0)), "Y": Euler((-math.pi / 2, 0, 0))}[axis]
    if rot:
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=rot.to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return finish(bm, name, material, smooth_angle=50)

def torus(name, R, r, loc=(0, 0, 0), axis="Y", seg=48, rseg=10, material=None):
    bm = bmesh.new()
    verts = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        ring = []
        for j in range(rseg):
            b = 2 * math.pi * j / rseg
            x = (R + r * math.cos(b)) * math.cos(a)
            y = (R + r * math.cos(b)) * math.sin(a)
            ring.append(bm.verts.new((x, y, r * math.sin(b))))
        verts.append(ring)
    for i in range(seg):
        for j in range(rseg):
            bm.faces.new((verts[i][j], verts[(i + 1) % seg][j], verts[(i + 1) % seg][(j + 1) % rseg], verts[i][(j + 1) % rseg]))
    rot = {"Z": None, "Y": Euler((math.pi / 2, 0, 0)), "X": Euler((0, math.pi / 2, 0))}[axis]
    if rot:
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=rot.to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return finish(bm, name, material, smooth_angle=80)

def sphere(name, r, loc=(0, 0, 0), subdiv=3, material=None, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return finish(bm, name, material, smooth_angle=180)

def prism(name, pts, depth, loc=(0, 0, 0), material=None, bevel=0.0):
    """Extrude a 2D outline (x, z) along Y, centred on y = 0."""
    bm = bmesh.new()
    front = [bm.verts.new((x, -depth / 2, z)) for x, z in pts]
    back = [bm.verts.new((x, depth / 2, z)) for x, z in pts]
    n = len(pts)
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    for i in range(n):
        bm.faces.new((front[i], back[i], back[(i + 1) % n], front[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect="EDGES")
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return finish(bm, name, material)

def join(name, parts):
    """Merge objects into one (keeping per-part materials)."""
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = parts[0]
    ob.name = name
    ob.data.name = name
    return ob

def rotated(ob, rot):
    ob.rotation_euler = Euler(rot)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(rotation=True)
    return ob


# ---------------------------------------------------------------- baking
def grunge_tree(m, base, accent, metal, rough, scale=3.0, wear=0.5, stripes=None):
    """Procedural worn-metal / wood surface used as the bake source."""
    nt = m.node_tree
    nt.nodes.clear()
    N = nt.nodes.new
    L = nt.links.new
    out = N("ShaderNodeOutputMaterial")
    geo = N("ShaderNodeNewGeometry")
    tc = N("ShaderNodeTexCoord")
    big = N("ShaderNodeTexNoise"); big.inputs["Scale"].default_value = scale; big.inputs["Detail"].default_value = 6
    fine = N("ShaderNodeTexNoise"); fine.inputs["Scale"].default_value = scale * 9; fine.inputs["Detail"].default_value = 8
    L(tc.outputs["Object"], big.inputs["Vector"]); L(tc.outputs["Object"], fine.inputs["Vector"])
    # scratches: noise stretched hard along one axis
    mp = N("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1.2, 1.2, 26)
    mp.inputs["Rotation"].default_value = (0.4, 0.3, 0.2)
    L(tc.outputs["Object"], mp.inputs["Vector"])
    scr = N("ShaderNodeTexNoise"); scr.inputs["Scale"].default_value = 22; scr.inputs["Detail"].default_value = 3
    L(mp.outputs["Vector"], scr.inputs["Vector"])
    scr_r = N("ShaderNodeValToRGB"); scr_r.color_ramp.elements[0].position = 0.70; scr_r.color_ramp.elements[1].position = 0.76
    L(scr.outputs["Fac"], scr_r.inputs["Fac"])
    # base colour: blend base <-> accent by large noise
    ramp = N("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = hexcol(base); ramp.color_ramp.elements[0].position = 0.3
    ramp.color_ramp.elements[1].color = hexcol(accent); ramp.color_ramp.elements[1].position = 0.75
    L(big.outputs["Fac"], ramp.inputs["Fac"])
    col = ramp.outputs["Color"]
    if stripes:
        # hazard / plank bands across X
        wave = N("ShaderNodeTexWave"); wave.inputs["Scale"].default_value = stripes["scale"]
        wave.wave_type = "BANDS"; wave.bands_direction = stripes.get("dir", "DIAGONAL")
        wave.inputs["Distortion"].default_value = stripes.get("distort", 0.0)
        L(tc.outputs["Object"], wave.inputs["Vector"])
        wr = N("ShaderNodeValToRGB"); wr.color_ramp.interpolation = "CONSTANT" if stripes.get("hard", True) else "LINEAR"
        wr.color_ramp.elements[0].position = 0.0; wr.color_ramp.elements[1].position = stripes.get("cut", 0.5)
        L(wave.outputs["Fac"], wr.inputs["Fac"])
        mixs = N("ShaderNodeMixRGB"); mixs.inputs["Color2"].default_value = hexcol(stripes["color"])
        mixs.inputs["Fac"].default_value = stripes.get("amount", 1.0)
        mul = N("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = stripes.get("amount", 1.0)
        L(wr.outputs["Color"], mul.inputs[0]); L(mul.outputs[0], mixs.inputs["Fac"])
        L(col, mixs.inputs["Color1"])
        col = mixs.outputs["Color"]
    # edge wear from ambient occlusion on the *outside* (convex edges catch light paint chips)
    ao = N("ShaderNodeAmbientOcclusion"); ao.samples = 16; ao.inputs["Distance"].default_value = 0.35
    ao_in = N("ShaderNodeAmbientOcclusion"); ao_in.samples = 8; ao_in.inside = True; ao_in.inputs["Distance"].default_value = 0.06
    edge = N("ShaderNodeValToRGB"); edge.color_ramp.elements[0].position = 0.80; edge.color_ramp.elements[1].position = 0.98
    edge.color_ramp.elements[0].color = (1, 1, 1, 1); edge.color_ramp.elements[1].color = (0, 0, 0, 1)
    L(ao_in.outputs["AO"], edge.inputs["Fac"])
    chip = N("ShaderNodeMath"); chip.operation = "MULTIPLY"
    L(edge.outputs["Color"], chip.inputs[0]); L(fine.outputs["Fac"], chip.inputs[1])
    worn = N("ShaderNodeMixRGB"); worn.blend_type = "ADD"
    L(col, worn.inputs["Color1"]); worn.inputs["Color2"].default_value = (0.10, 0.13, 0.18, 1)
    wf = N("ShaderNodeMath"); wf.operation = "MULTIPLY"; wf.inputs[1].default_value = wear
    L(chip.outputs[0], wf.inputs[0]); L(wf.outputs[0], worn.inputs["Fac"])
    # darken by cavity AO
    aoc = N("ShaderNodeMixRGB"); aoc.blend_type = "MULTIPLY"; aoc.inputs["Fac"].default_value = 0.85
    L(worn.outputs["Color"], aoc.inputs["Color1"]); L(ao.outputs["Color"], aoc.inputs["Color2"])
    # roughness: base +- fine noise, scratches are shinier
    rmap = N("ShaderNodeMapRange"); rmap.inputs["To Min"].default_value = max(0.05, rough - 0.18)
    rmap.inputs["To Max"].default_value = min(1.0, rough + 0.2)
    L(fine.outputs["Fac"], rmap.inputs["Value"])
    rs = N("ShaderNodeMath"); rs.operation = "SUBTRACT"; rs.use_clamp = True
    sm = N("ShaderNodeMath"); sm.operation = "MULTIPLY"; sm.inputs[1].default_value = 0.25
    L(scr_r.outputs["Color"], sm.inputs[0]); L(rmap.outputs["Result"], rs.inputs[0]); L(sm.outputs[0], rs.inputs[1])
    # bump
    bh = N("ShaderNodeMath"); bh.operation = "ADD"
    bm1 = N("ShaderNodeMath"); bm1.operation = "MULTIPLY"; bm1.inputs[1].default_value = 0.35
    L(fine.outputs["Fac"], bm1.inputs[0]); L(bm1.outputs[0], bh.inputs[0]); L(scr_r.outputs["Color"], bh.inputs[1])
    bump = N("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.16; bump.inputs["Distance"].default_value = 0.02
    L(bh.outputs[0], bump.inputs["Height"])
    bsdf = N("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metal
    L(aoc.outputs["Color"], bsdf.inputs["Base Color"]); L(rs.outputs[0], bsdf.inputs["Roughness"]); L(bump.outputs["Normal"], bsdf.inputs["Normal"])
    emc = N("ShaderNodeEmission"); L(aoc.outputs["Color"], emc.inputs["Color"])
    emr = N("ShaderNodeEmission"); L(rs.outputs[0], emr.inputs["Color"])
    L(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return {"out": out, "bsdf": bsdf, "emit_color": emc, "emit_rough": emr}


def bake_object(ob, slot, name, base, accent, metal, rough, **kw):
    """Bake a procedural surface into textures and swap in a plain PBR
    material that references them (which is what glTF can carry)."""
    src = bpy.data.materials.new(name + "_src")
    src.use_nodes = True
    tree = grunge_tree(src, base, accent, metal, rough, **kw)
    ob.data.materials[slot] = src

    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.03)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Every asset is modelled at the origin, so hide the rest while baking or
    # their geometry would leak into this one's ambient occlusion.
    hidden = [o for o in COL.objects if o is not ob and not o.hide_render]
    for o in hidden:
        o.hide_render = True

    nt = src.node_tree
    def bake(kind, suffix, colorspace):
        img = bpy.data.images.new(f"{name}_{suffix}", TEX, TEX, alpha=False)
        img.colorspace_settings.name = colorspace
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        nt.nodes.active = node
        if kind == "NORMAL":
            nt.links.new(tree["bsdf"].outputs["BSDF"], tree["out"].inputs["Surface"])
            bpy.ops.object.bake(type="NORMAL", margin=8)
        else:
            nt.links.new(tree[kind].outputs["Emission"], tree["out"].inputs["Surface"])
            bpy.ops.object.bake(type="EMIT", margin=8)
        nt.nodes.remove(node)
        return img
    col = bake("emit_color", "color", "sRGB")
    rgh = bake("emit_rough", "rough", "Non-Color")
    nrm = bake("NORMAL", "normal", "Non-Color")

    for o in hidden:
        o.hide_render = False

    # Pack occlusion / roughness / metalness the way glTF expects (R, G, B).
    orm = bpy.data.images.new(f"{name}_orm", TEX, TEX, alpha=False)
    orm.colorspace_settings.name = "Non-Color"
    px = list(rgh.pixels)
    for i in range(0, len(px), 4):
        r = px[i]
        px[i] = 1.0; px[i + 1] = r; px[i + 2] = metal; px[i + 3] = 1.0
    orm.pixels = px
    bpy.data.images.remove(rgh)
    for img in (col, orm, nrm):
        img.pack()

    final = bpy.data.materials.new(name)
    final.use_nodes = True
    fn = final.node_tree
    b = fn.nodes["Principled BSDF"]
    tcol = fn.nodes.new("ShaderNodeTexImage"); tcol.image = col
    torm = fn.nodes.new("ShaderNodeTexImage"); torm.image = orm
    tnrm = fn.nodes.new("ShaderNodeTexImage"); tnrm.image = nrm
    sep = fn.nodes.new("ShaderNodeSeparateColor")
    nm = fn.nodes.new("ShaderNodeNormalMap")
    fn.links.new(tcol.outputs["Color"], b.inputs["Base Color"])
    fn.links.new(torm.outputs["Color"], sep.inputs["Color"])
    fn.links.new(sep.outputs["Green"], b.inputs["Roughness"])
    fn.links.new(sep.outputs["Blue"], b.inputs["Metallic"])
    fn.links.new(tnrm.outputs["Color"], nm.inputs["Color"])
    fn.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    ob.data.materials[slot] = final
    bpy.data.materials.remove(src)
    return final


# ================================================================= ASSETS
D = 1.2     # depth of structural tiles (front face at y = -0.6)

def plated_block(name, vent=False, light=None):
    """Wall tile: a chamfered hull with an inset face plate, bolts and trim."""
    parts = [box(name, (1.0, D, 1.0), bevel=0.035, segs=2, material=M.steel)]
    # face plate standing proud of the hull front
    parts.append(box("p", (0.84, 0.05, 0.84), (0, -D / 2 - 0.012, 0), bevel=0.02, segs=1, material=M.steel))
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.append(cyl("b", 0.035, 0.03, (sx * 0.33, -D / 2 - 0.045, sz * 0.33), axis="Y", segs=6, material=M.steel))
    if vent:
        for i in range(4):
            parts.append(box("v", (0.46, 0.035, 0.04), (0, -D / 2 - 0.045, -0.165 + i * 0.11), bevel=0.008, segs=1,
                             rot=(math.radians(-25), 0, 0), material=M.steel))
    else:
        parts.append(box("r", (0.5, 0.025, 0.5), (0, -D / 2 - 0.045, 0), bevel=0.03, segs=1, material=M.steel))
    ob = join(name, parts)
    return ob

print("== structural tiles")
wall_a = plated_block("wall_a")
wall_b = plated_block("wall_b", vent=True)
wall_mat = bake_object(wall_a, 0, "wall_plating", "#1b2440", "#232e50", 0.55, 0.55, scale=2.2, wear=0.5)
# both wall variants share the same baked look
bpy.ops.object.select_all(action="DESELECT"); wall_b.select_set(True); bpy.context.view_layer.objects.active = wall_b
bake_object(wall_b, 0, "wall_vent", "#182039", "#202a49", 0.55, 0.55, scale=2.2, wear=0.5)

# A light strip tile used sparingly inside big wall masses.
wall_c = join("wall_c", [
    box("wall_c", (1.0, D, 1.0), bevel=0.035, segs=2, material=wall_mat),
    box("s", (0.7, 0.04, 0.09), (0, -D / 2 - 0.01, 0.0), bevel=0.02, segs=1, material=M.cyan),
    box("f", (0.84, 0.05, 0.3), (0, -D / 2 - 0.012, 0.0), bevel=0.02, segs=1, material=M.dark),
])
bpy.ops.object.select_all(action="DESELECT"); wall_c.select_set(True); bpy.context.view_layer.objects.active = wall_c
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.03); bpy.ops.object.mode_set(mode="OBJECT")

print("== background")
def bg_panel():
    parts = [box("bg_panel", (4.0, 0.2, 4.0), bevel=0.02, segs=1, material=M.steel)]
    for ix in range(2):
        for iz in range(2):
            cx, cz = -1 + ix * 2, -1 + iz * 2
            parts.append(box("p", (1.84, 0.08, 1.84), (cx, -0.12, cz), bevel=0.05, segs=2, material=M.steel))
            parts.append(box("q", (1.1, 0.05, 1.1), (cx, -0.17, cz), bevel=0.12, segs=2, material=M.steel))
            for sx in (-1, 1):
                for sz in (-1, 1):
                    parts.append(cyl("b", 0.05, 0.04, (cx + sx * 0.78, -0.17, cz + sz * 0.78), axis="Y", segs=6, material=M.steel))
    ob = join("bg_panel", parts)
    bake_object(ob, 0, "bg_plating", "#0a0f1e", "#111830", 0.5, 0.7, scale=1.1, wear=0.3)
    return ob
bg_panel()

def gyro_ring(name, R, w, teeth, glow):
    parts = [torus(name, R, w, seg=72, rseg=8, material=M.dark)]
    for i in range(teeth):
        a = 2 * math.pi * i / teeth
        t = box("t", (w * 2.6, w * 1.6, w * 3.2), (0, 0, 0), bevel=w * 0.25, segs=1, material=M.steel)
        t.rotation_euler = Euler((0, -a + math.pi / 2, 0))
        t.location = (math.cos(a) * (R + w * 0.6), 0, math.sin(a) * (R + w * 0.6))
        bpy.context.view_layer.update()
        parts.append(t)
    lights = teeth * 2
    for i in range(lights):
        a = 2 * math.pi * (i + 0.5) / lights
        g = box("g", (w * 1.5, w * 0.5, w * 0.5), (0, 0, 0), bevel=w * 0.1, segs=1, material=glow)
        g.rotation_euler = Euler((0, -a + math.pi / 2, 0))
        g.location = (math.cos(a) * R, -w * 0.95, math.sin(a) * R)
        parts.append(g)
    ob = join(name, parts)
    bpy.ops.object.transform_apply(location=True, rotation=True)
    return ob
M.bg_a = mat("bg_glow_a", "#0b2a33", 0.2, 0.4, "#5cf2ff", 0.7)
M.bg_b = mat("bg_glow_b", "#2a0b28", 0.2, 0.4, "#ff5cf2", 0.7)
gyro_ring("bg_ring_a", 7.2, 0.26, 16, M.bg_a)
gyro_ring("bg_ring_b", 5.3, 0.20, 12, M.bg_b)
gyro_ring("bg_ring_c", 3.5, 0.15, 8, M.bg_a)

join("bg_pipe", [
    cyl("bg_pipe", 0.16, 4.0, axis="X", segs=14, material=M.steel),
    cyl("f", 0.23, 0.14, (-1.9, 0, 0), axis="X", segs=14, material=M.dark, bevel=0.02),
    cyl("f", 0.23, 0.14, (1.9, 0, 0), axis="X", segs=14, material=M.dark, bevel=0.02),
    cyl("f", 0.2, 0.1, (0, 0, 0), axis="X", segs=14, material=M.dark, bevel=0.02),
])
join("bg_tank", [
    cyl("bg_tank", 0.55, 2.2, axis="Z", segs=20, material=M.glass),
    cyl("l", 0.47, 1.5, (0, 0, -0.3), axis="Z", segs=16, material=M.liquid),
    cyl("c", 0.62, 0.22, (0, 0, 1.15), axis="Z", segs=20, material=M.dark, bevel=0.04),
    cyl("c", 0.62, 0.3, (0, 0, -1.2), axis="Z", segs=20, material=M.dark, bevel=0.04),
    cyl("c", 0.2, 0.3, (0, 0, 1.4), axis="Z", segs=12, material=M.steel),
    torus("r", 0.57, 0.035, (0, 0, 0.5), axis="Z", seg=24, rseg=6, material=M.steel),
    torus("r", 0.57, 0.035, (0, 0, -0.5), axis="Z", seg=24, rseg=6, material=M.steel),
])
def girder():
    parts = [box("bg_girder", (6.0, 0.16, 0.12), (0, 0, 0.3), material=M.dark),
             box("g", (6.0, 0.16, 0.12), (0, 0, -0.3), material=M.dark)]
    for i in range(8):
        x = -2.625 + i * 0.75
        s = 1 if i % 2 == 0 else -1
        parts.append(box("d", (0.94, 0.08, 0.08), (x, 0, 0), rot=(0, s * math.atan2(0.6, 0.75), 0), material=M.steel))
    return join("bg_girder", parts)
girder()

print("== player")
S = 22 / 32
body = join("player_body", [
    box("player_body", (S, S, S), bevel=0.11, segs=4, material=M.shell),
    # recessed face screen
    box("scr", (S * 0.74, 0.03, S * 0.56), (0, -S / 2 - 0.004, S * 0.04), bevel=0.05, segs=3, material=M.screen),
    # glowing equator seam + feet so "down" always reads
    box("seam", (S + 0.012, S + 0.012, 0.035), (0, 0, -S * 0.27), bevel=0.012, segs=1, material=M.cyan),
    box("ft", (S * 0.3, S * 0.62, 0.07), (-S * 0.22, 0, -S / 2 - 0.012), bevel=0.03, segs=2, material=M.ink),
    box("ft", (S * 0.3, S * 0.62, 0.07), (S * 0.22, 0, -S / 2 - 0.012), bevel=0.03, segs=2, material=M.ink),
    # antenna
    cyl("an", 0.018, 0.12, (0, 0, S / 2 + 0.05), segs=6, material=M.ink),
])
sphere("player_antenna", 0.045, (0, 0, S / 2 + 0.13), subdiv=2, material=M.magenta)
eye_y = -S / 2 - 0.022
def eye(name, x):
    return box(name, (0.085, 0.03, 0.15), (x, eye_y, S * 0.1), bevel=0.04, segs=3, material=M.ink)
eye("player_eye_l", -0.13)
eye("player_eye_r", 0.13)
# smile: a short arc of the torus
def smile():
    bm = bmesh.new()
    R, r, n = 0.11, 0.018, 9
    rings = []
    for i in range(n):
        a = math.radians(205 + 130 * i / (n - 1))
        ring = []
        for j in range(6):
            b = 2 * math.pi * j / 6
            ring.append(bm.verts.new(((R + r * math.cos(b)) * math.cos(a), r * math.sin(b), (R + r * math.cos(b)) * math.sin(a))))
        rings.append(ring)
    for i in range(n - 1):
        for j in range(6):
            bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][(j + 1) % 6], rings[i][(j + 1) % 6]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.translate(bm, vec=Vector((0, eye_y, S * 0.02)), verts=bm.verts)
    return finish(bm, "player_mouth", M.ink, smooth_angle=60)
smile()

print("== hazards")
def spike():
    parts = [box("spike", (0.98, 0.98, 0.1), (0, 0, -0.45), bevel=0.02, segs=1, material=M.dark)]
    for ix in range(3):
        for iy in range(2):
            x = -0.32 + ix * 0.32
            y = -0.24 + iy * 0.48
            parts.append(cyl("c", 0.135, 0.42, (x, y, -0.19), segs=10, r2=0.05, material=M.chrome))
            parts.append(cyl("t", 0.05, 0.2, (x, y, 0.12), segs=10, r2=0.0, material=M.hot))
            parts.append(torus("r", 0.125, 0.018, (x, y, -0.385), axis="Z", seg=10, rseg=4, material=M.red))
    return join("spike", parts)
spike()

# Laser emitter: sits at the end of a beam, nozzle along +Z.
join("emitter", [
    cyl("emitter", 0.3, 0.12, (0, 0, 0.06), segs=8, material=M.dark, bevel=0.02),
    cyl("h", 0.2, 0.24, (0, 0, 0.2), segs=16, material=M.steel, bevel=0.02),
    cyl("n", 0.13, 0.12, (0, 0, 0.36), segs=16, r2=0.09, material=M.chrome),
    torus("g", 0.2, 0.025, (0, 0, 0.26), axis="Z", seg=20, rseg=5, material=M.red),
    cyl("l", 0.075, 0.03, (0, 0, 0.425), segs=12, material=M.red),
    box("fin", (0.62, 0.05, 0.16), (0, 0, 0.14), bevel=0.015, segs=1, material=M.dark),
    box("fin", (0.05, 0.62, 0.16), (0, 0, 0.14), bevel=0.015, segs=1, material=M.dark),
])

print("== exit portal")
def portal_frame():
    parts = [torus("exit_frame", 0.43, 0.055, seg=8, rseg=6, material=M.gold_metal)]
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        parts.append(box("n", (0.1, 0.16, 0.1), (math.cos(a) * 0.43, 0, math.sin(a) * 0.43), bevel=0.02, segs=1,
                         rot=(0, -a, 0), material=M.dark))
        parts.append(sphere("g", 0.03, (math.cos(a) * 0.43, -0.085, math.sin(a) * 0.43), subdiv=1, material=M.gold))
    return join("exit_frame", parts)
portal_frame()
join("exit_ring_a", [torus("exit_ring_a", 0.33, 0.022, seg=40, rseg=6, material=M.gold),
                     sphere("s", 0.045, (0.33, 0, 0), subdiv=2, material=M.gold)])
join("exit_ring_b", [torus("exit_ring_b", 0.23, 0.018, seg=32, rseg=6, material=M.gold),
                     sphere("s", 0.036, (0, 0, 0.23), subdiv=2, material=M.gold)])

print("== objects")
def crate():
    P = 0.92
    parts = [box("crate", (P, P, P), bevel=0.02, segs=1, material=M.steel)]
    # raised frame rails on every face
    rail = 0.1
    e = P / 2
    for axis in range(3):
        for s1 in (-1, 1):
            for s2 in (-1, 1):
                size = [rail, rail, rail]; size[axis] = P + 0.06
                loc = [0, 0, 0]
                o = [i for i in range(3) if i != axis]
                loc[o[0]] = s1 * (e - rail / 2 + 0.03); loc[o[1]] = s2 * (e - rail / 2 + 0.03)
                parts.append(box("rail", size, loc, bevel=0.015, segs=1, material=M.steel))
    # diagonal braces front & back
    for y in (-e - 0.012, e + 0.012):
        parts.append(box("x", (P * 1.2, 0.035, 0.085), (0, y, 0), rot=(0, math.radians(45), 0), bevel=0.01, segs=1, material=M.steel))
    ob = join("crate", parts)
    bake_object(ob, 0, "crate_wood", "#7a4a22", "#b9803f", 0.0, 0.7, scale=1.6, wear=0.25,
                stripes={"scale": 3.2, "dir": "Z", "color": "#4a2a12", "cut": 0.12, "amount": 0.55, "distort": 2.5, "hard": False})
    # gold corner brackets (unbaked metal)
    cs = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                cs.append(box("k", (0.2, 0.2, 0.2), (sx * (e - 0.05), sy * (e - 0.05), sz * (e - 0.05)), bevel=0.03, segs=1, material=M.gold_metal))
    k = join("crate_brackets", cs)
    return join("crate", [ob, k])
crate()

def heavy_crate():
    P = 0.96
    e = P / 2
    parts = [box("crate_heavy", (P, P, P), bevel=0.06, segs=2, material=M.steel)]
    for y in (-e - 0.01, e + 0.01):
        parts.append(box("pl", (P * 0.7, 0.04, P * 0.7), (0, y, 0), bevel=0.04, segs=1, material=M.steel))
    for x in (-e - 0.01, e + 0.01):
        parts.append(box("pl", (0.04, P * 0.7, P * 0.7), (x, 0, 0), bevel=0.04, segs=1, material=M.steel))
    for z in (-e - 0.01, e + 0.01):
        parts.append(box("pl", (P * 0.7, P * 0.7, 0.04), (0, 0, z), bevel=0.04, segs=1, material=M.steel))
    ob = join("crate_heavy", parts)
    bake_object(ob, 0, "crate_heavy_steel", "#2a2f3a", "#4a505c", 0.9, 0.42, scale=2.0, wear=0.8,
                stripes={"scale": 2.4, "dir": "DIAGONAL", "color": "#e0a81c", "cut": 0.5, "amount": 0.85})
    bolts = []
    for sx in (-1, 1):
        for sz in (-1, 1):
            for y in (-e - 0.03, e + 0.03):
                bolts.append(cyl("b", 0.05, 0.04, (sx * 0.38, y, sz * 0.38), axis="Y", segs=6, material=M.chrome))
    # weight indicator lamp
    bolts.append(box("lamp", (0.22, 0.03, 0.07), (0, -e - 0.035, 0), bevel=0.02, segs=1, material=M.gold))
    return join("crate_heavy", [ob, join("hb", bolts)])
heavy_crate()

join("sphere", [
    sphere("sphere", 0.47, subdiv=3, material=M.chrome),
    torus("band", 0.47, 0.03, axis="Y", seg=40, rseg=6, material=M.dark),
    torus("band2", 0.47, 0.03, axis="X", seg=40, rseg=6, material=M.dark),
    torus("glow", 0.455, 0.02, axis="Z", seg=40, rseg=5, material=M.magenta),
    cyl("eye", 0.11, 0.03, (0, -0.465, 0), axis="Y", segs=14, material=M.magenta),
    cyl("eyer", 0.15, 0.03, (0, -0.455, 0), axis="Y", segs=14, material=M.dark),
])

print("== mechanisms")
# Pressure plate lies on the floor of its tile.
join("plate_base", [
    box("plate_base", (0.94, 0.94, 0.07), (0, 0, -0.465), bevel=0.02, segs=1, material=M.dark),
    box("tr", (0.94, 0.05, 0.03), (0, -0.44, -0.425), bevel=0.01, segs=1, material=M.magenta),
    box("tr", (0.94, 0.05, 0.03), (0, 0.44, -0.425), bevel=0.01, segs=1, material=M.magenta),
])
join("plate_button", [
    box("plate_button", (0.74, 0.74, 0.07), (0, 0, -0.4), bevel=0.025, segs=2, material=M.steel),
    box("gl", (0.5, 0.5, 0.02), (0, 0, -0.362), bevel=0.06, segs=2, material=M.magenta),
])

def door():
    parts = [box("door", (0.62, 0.9, 1.0), bevel=0.02, segs=1, material=M.steel)]
    for z in (-0.33, 0.0, 0.33):
        parts.append(box("rib", (0.7, 0.96, 0.09), (0, 0, z), bevel=0.02, segs=1, material=M.dark))
    for z in (-0.165, 0.165):
        parts.append(box("gl", (0.64, 0.92, 0.035), (0, 0, z), bevel=0.01, segs=1, material=M.gold))
    return join("door", parts)
door()

def conveyor():
    parts = [box("conveyor", (1.0, D, 0.78), (0, 0, -0.11), bevel=0.03, segs=1, material=M.dark),
             box("belt", (1.0, D * 0.86, 0.1), (0, 0, 0.45), material=M.rubber),
             box("rail", (1.0, 0.07, 0.2), (0, -D / 2 + 0.035, 0.4), bevel=0.02, segs=1, material=M.steel),
             box("rail", (1.0, 0.07, 0.2), (0, D / 2 - 0.035, 0.4), bevel=0.02, segs=1, material=M.steel),
             box("st", (0.6, 0.03, 0.06), (0, -D / 2 - 0.012, 0.08), bevel=0.015, segs=1, material=M.gold)]
    for x in (-0.33, 0, 0.33):
        parts.append(cyl("rl", 0.085, 0.05, (x, -D / 2 - 0.02, 0.4), axis="Y", segs=12, material=M.chrome))
    return join("conveyor", parts)
conveyor()

join("bounce_base", [
    box("bounce_base", (1.0, D, 0.74), (0, 0, -0.13), bevel=0.035, segs=2, material=M.dark),
    box("st", (0.7, 0.03, 0.08), (0, -D / 2 - 0.012, -0.05), bevel=0.02, segs=1, material=M.green),
    cyl("sp", 0.2, 0.2, (0, 0, 0.3), segs=14, material=M.chrome),
    torus("c1", 0.24, 0.03, (0, 0, 0.27), axis="Z", seg=18, rseg=5, material=M.steel),
    torus("c2", 0.24, 0.03, (0, 0, 0.34), axis="Z", seg=18, rseg=5, material=M.steel),
])
join("bounce_pad", [
    box("bounce_pad", (0.94, D * 0.9, 0.09), (0, 0, 0.45), bevel=0.035, segs=2, material=M.steel),
    box("gl", (0.7, D * 0.66, 0.03), (0, 0, 0.49), bevel=0.08, segs=2, material=M.green),
])

def ice():
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((0.99, D, 0.99)), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.09, segments=1, affect="EDGES")
    bmesh.ops.bevel(bm, geom=[v for v in bm.verts], offset=0.03, segments=1, affect="VERTICES")
    return finish(bm, "ice", M.ice, smooth_angle=10)
ice()

join("glass_frame", [
    box("glass_frame", (0.2, D * 0.9, 0.06), (0, 0, 0.47), bevel=0.015, segs=1, material=M.steel),
    box("f", (0.2, D * 0.9, 0.06), (0, 0, -0.47), bevel=0.015, segs=1, material=M.steel),
])
box("glass_pane", (0.1, D * 0.86, 0.9), material=M.glass)

print("== fx meshes")
# Chevron used to show which way a gravity field pulls (points +Z).
prism("zone_arrow", [(-0.5, -0.32), (0, 0.18), (0.5, -0.32), (0.5, -0.02), (0, 0.48), (-0.5, -0.02)], 0.08, material=M.magenta)
for i, seedv in enumerate((3, 11, 23)):
    random.seed(seedv)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.5)
    for v in bm.verts:
        v.co *= random.uniform(0.55, 1.25)
    bmesh.ops.scale(bm, vec=Vector((1.0, 0.55, 0.8)), verts=bm.verts)
    finish(bm, f"shard_{'abc'[i]}", M.shell, smooth_angle=0)

# Collectible data shard: a faceted crystal inside a thin orbit ring.
M.shard_core = mat("shard_core", "#3a2a08", 0.1, 0.18, "#ffd35c", 3.0)
def data_shard():
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=6, radius1=0.2, radius2=0.0, depth=0.3)
    bmesh.ops.translate(bm, vec=Vector((0, 0, 0.15)), verts=bm.verts)
    top = bm.verts[:]
    bmesh.ops.create_cone(bm, cap_ends=False, segments=6, radius1=0.0, radius2=0.2, depth=0.3)
    bmesh.ops.translate(bm, vec=Vector((0, 0, -0.15)), verts=[v for v in bm.verts if v not in top])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.001)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=Vector((0, 0, 0)), matrix=Matrix.Rotation(math.pi / 2, 3, "X"))
    return finish(bm, "shard_gem", M.shard_core, smooth_angle=0)
data_shard()
torus("shard_ring", 0.34, 0.018, axis="Y", seg=40, rseg=6, material=M.gold_metal)

# ================================================================= EXPORT
assets = [o for o in COL.objects]
print(f"== exporting {len(assets)} objects")
for o in assets:
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    print(f"   {o.name:18s} {tris:6d} tris")
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", use_selection=True, export_apply=True,
    export_yup=True, export_image_format="WEBP", export_image_quality=88,
    export_tangents=False, export_animations=False, export_extras=False,
)
print(f"wrote {OUT} ({os.path.getsize(OUT) / 1024:.0f} KiB)")

# ================================================================= PREVIEW
if PREVIEW:
    print("== rendering preview sheet")
    cols = 7
    i = 0
    for o in sorted(assets, key=lambda o: o.name):
        if o.name.startswith("bg_"):
            o.hide_render = True
            continue
        o.location = ((i % cols) * 1.5, 0, -(i // cols) * 1.5)
        i += 1
    cam_d = bpy.data.cameras.new("cam"); cam_d.lens = 60
    cam = bpy.data.objects.new("cam", cam_d); scene.collection.objects.link(cam)
    rows_n = (len([o for o in assets if not o.hide_render]) + cols - 1) // cols
    mid = Vector(((cols - 1) * 0.75, 0, -(rows_n - 1) * 0.75))
    cam.location = mid + Vector((3.5, -19, 5.0)); scene.camera = cam
    cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
    for loc, energy, color in (((0, -8, 8), 2500, (1, 0.95, 0.9)), ((12, -6, 2), 1200, (0.4, 0.9, 1)), ((-4, -5, -6), 800, (1, 0.4, 0.9))):
        ld = bpy.data.lights.new("l", "AREA"); ld.energy = energy; ld.size = 6; ld.color = color
        lo = bpy.data.objects.new("l", ld); scene.collection.objects.link(lo); lo.location = loc
        lo.rotation_euler = (Vector((4.5, 0, -2.5)) - lo.location).to_track_quat("-Z", "Y").to_euler()
    world = bpy.data.worlds.new("w"); world.use_nodes = True; scene.world = world
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.01, 0.014, 0.03, 1)
    scene.cycles.samples = 24 if FAST else 96
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1000
    scene.render.filepath = os.path.abspath(PREVIEW)
    bpy.ops.render.render(write_still=True)
    print("wrote", PREVIEW)
