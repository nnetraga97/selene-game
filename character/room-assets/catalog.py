"""Which scanned models become which game props, and how each one comes apart."""

CLASSES = {
    # parts: 'islands' = the model's own loose shells are the structural parts; 'one' = single rigid lump
    # cells: Voronoi structural cells when the model is one shell; shards: cuts inside every part
    "wood":     dict(parts="islands", shards=3, caps=True, grain=3.0, style="long", cap_scale=3.0, cells=5),
    "solid":    dict(parts="islands", cells=7, shards=3, caps=True, style="blob", cap_scale=1.5),
    "ceramic":  dict(parts="islands", cells=6, shards=3, caps=True, style="blob", cap_scale=4.0),
    "glass":    dict(parts="islands", cells=5, shards=3, caps=False, style="blob"),
    "shell":    dict(parts="islands", cells=8, shards=1, caps=False, style="blob"),      # sheet metal that tears open
    "card":     dict(parts="islands", cells=5, shards=1, caps=False, style="blob"),
    "metal":    dict(parts="islands", shards=1, part_min=0.3),                           # rigid, comes apart at its joints
    "frame":    dict(parts="islands", shards=1, part_min=0.12),                          # racks: uprights and shelves
    "rigid":    dict(parts="one", shards=1),
    "static":   dict(parts="one", shards=1),
}

def P(src, cls, **kw):
    return dict(src=src, cls=cls, **kw)

PROPS = {
    # ---- wood ---------------------------------------------------------------------------
    "crate_a":      P("wooden_crate_02", "wood", tris=5200),
    "crate_b":      P("wooden_crate_01", "wood", tris=6000),
    "crate_mil":    P("wooden_military_crate", "wood", tris=7000),
    "wine_barrel":  P("wine_barrel_01", "wood", tris=7000, shards=2, part_min=0.3, collider="cyl"),
    "bucket":       P("wooden_bucket_01", "wood", tris=3000, shards=2, tex=512),
    "bench":        P("WoodenTable_01", "wood", cells=6, shards=3),
    "table":        P("wooden_table_02", "wood", shards=4),
    "desk":         P("WoodenTable_03", "wood", tris=2400),
    "ptable":       P("painted_wooden_table", "wood", tris=5000),
    "chair":        P("painted_wooden_chair_01", "wood", tris=4500, shards=2),
    "pstool":       P("painted_wooden_stool", "wood", tris=3000, shards=2, tex=512),
    "stool":        P("wooden_stool_01", "wood", tris=3500, shards=2, tex=512),
    "bookshelf":    P("wooden_bookshelf_worn", "wood", tris=6000),
    # ---- metal --------------------------------------------------------------------------
    "drum_red":     P("Barrel_01", "shell", role="explosive", collider="cyl"),
    "drum_rust":    P("Barrel_02", "shell", collider="cyl", role="dent"),
    "drum_blue":    P("barrel_03", "shell", collider="cyl", role="dent"),
    "propane":      P("propane_tank", "shell", role="explosive", collider="cyl", tris=3600, tex=512),
    "lpg":          P("small_lpg_tank", "shell", role="explosive", collider="cyl", tris=4000),
    "jerrycan":     P("metal_jerrycan", "shell", role="explosive", tris=3000, tex=512, cells=5),
    "extinguisher": P("korean_fire_extinguisher_01", "rigid", role="extinguisher", tris=3500, tex=512),
    "toolbox":      P("metal_toolbox", "metal", tris=4000, tex=512),
    "mstool":       P("metal_stool_01", "rigid", tris=3000, tex=512),
    "can":          P("can_rusted", "rigid", tris=900, tex=256),
    "oiltin":       P("oil_tin", "rigid", tris=1000, tex=256),
    "handtruck":    P("hand_truck", "rigid", tris=5000),
    "toolcart":     P("tool_cart", "rigid", tris=7000),
    "mdesk":        P("metal_office_desk", "metal", tris=6000, part_min=0.2),
    "ladder":       P("ladder_sectioned_01", "rigid", tris=6000),
    "sledge":       P("sledgehammer_01", "rigid", tris=1500, tex=512),
    "wetsign":      P("WetFloorSign_01", "rigid", tex=512),
    "ammo":         P("ammo_box", "rigid", tris=3000, tex=512),
    "rack":         P("worn_metal_rack", "frame", tris=6400),
    "shelves":      P("steel_frame_shelves_02", "frame", tris=4400),
    "shelves_wide": P("steel_frame_shelves_03", "frame", tris=8400),
    "schoolchair":  P("SchoolChair_01", "rigid", tris=3500, tex=512),
    # ---- brittle ------------------------------------------------------------------------
    "vase_a":       P("ceramic_vase_01", "ceramic", tris=2600, tex=512),
    "vase_b":       P("ceramic_vase_02", "ceramic", tris=2600, tex=512),
    "vase_c":       P("ceramic_vase_03", "ceramic", tris=2200, tex=512),
    "jug":          P("jug_01", "ceramic", tris=2400, tex=512),
    "pot":          P("planter_pot_clay", "ceramic", tris=2000, tex=512),
    "bottle_a":     P("wine_bottles_01", "glass", objs=["wine_bottles_01_bordeaux"], tris=1200, tex=512),
    "bottle_b":     P("wine_bottles_01", "glass", objs=["wine_bottles_01_burgundy"], tris=1200, tex=512),
    "bottle_c":     P("wine_bottles_01", "glass", objs=["wine_bottles_01_champagne"], tris=1200, tex=512),
    "barrier":      P("concrete_road_barrier", "solid", tris=7000, cells=9),
    # ---- soft / misc --------------------------------------------------------------------
    "carton":       P("cardboard_box_01", "card", tris=3200, tex=512),
    "pcrate_a":     P("plastic_crate_01", "card", tris=4500, tex=512, cells=4),
    "pcrate_b":     P("plastic_crate_02", "card", tris=4000, tex=512, cells=4),
    "cement":       P("cement_bag", "card", role="dust", tex=512, cells=3),
    "tyre":         P("old_tyre", "rigid", tex=512, tilt=90, collider="cyl"),
    "spray":        P("spray_paint_bottles", "rigid", objs=["spray_paint_bottles"], tris=900, tex=256),
    # ---- fixtures (static dressing; some hang) ------------------------------------------
    "shutter":      P("rollershutter_door", "static", objs=["rollershutter_door"], tex=1024),
    "pendant":      P("hanging_industrial_lamp", "rigid", anchor="top", tris=5000, role="lamp"),
    "cagelight":    P("caged_hanging_light", "static", anchor="top", tris=6000, tex=512),
    "walllamp":     P("industrial_wall_lamp", "static", anchor="back", tris=3000, tex=512),
    "utilbox_a":    P("utility_box_01", "static", anchor="back", tris=3000, tex=512),
    "utilbox_b":    P("utility_box_02", "static", anchor="back", tris=4000, tex=512),
    "powerbox":     P("power_box_01", "static", anchor="back", tris=5000, tex=512),
    "firealarm":    P("fire_alarm", "static", anchor="back", tris=1500, tex=256),
    "fan":          P("ceiling_fan", "static", anchor="top", objs=["ceiling_fan"], skip=["blades"], tris=5000, tex=512),
    "fan_blades":   P("ceiling_fan", "static", anchor="keep", objs=["ceiling_fan_blades"], tris=3000, tex=512),
    "duct":         P("modular_airduct_rectangular_01", "static", anchor="centre", objs=["modular_airduct_rectangular_01_tripple_01"], texkey="duct"),
    "duct_bend":    P("modular_airduct_rectangular_01", "static", anchor="centre", objs=["modular_airduct_rectangular_01_bend_01"], texkey="duct"),
    "duct_vent":    P("modular_airduct_rectangular_01", "static", anchor="centre", objs=["modular_airduct_rectangular_01_vent_01"], texkey="duct"),
    "pipe":         P("modular_industrial_pipes_01", "static", anchor="centre", objs=["modular_industrial_pipes_01_pipe02"], texkey="pipe"),
    "pipe_elbow":   P("modular_industrial_pipes_01", "static", anchor="centre", objs=["modular_industrial_pipes_01_pipe03"], texkey="pipe"),
    "pipe_valve":   P("modular_industrial_pipes_01", "static", anchor="centre", objs=["modular_industrial_pipes_01_pipe07"], texkey="pipe"),
    "tube":         P("mounted_fluorescent_lights", "static", anchor="top", objs=["mounted_fluorescent_lights_d"], tex=256),
}
