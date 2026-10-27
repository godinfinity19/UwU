"""The cut of CHANNELS: picture edit list and sound cue sheet, from one timeline.

Cuts follow George's VO (each list item cuts 0.12 s before its first word). Every front (the light
arriving) is timed so the destination lights on the word that names it.
Usage: python cut.py <work_dir>   ->  <work_dir>/edit.json, <work_dir>/cues.json
The paid audio is read from ./audio; renders, screens, type and the mix from the work folder.
"""
import json
import sys
from pathlib import Path

FPS = 24
HERE = Path(__file__).resolve().parent
P = Path(sys.argv[1] if len(sys.argv) > 1 else HERE / "work").resolve()
R, UI, TYPE, MIX = P / "renders", P / "ui", P / "type", P / "mix"
VO, SFX = HERE / "audio" / "vo", HERE / "audio" / "sfx"
SONIC, SCORE = SFX / "sonic_logo.mp3", HERE / "audio" / "music" / "score_s11.mp3"
_star = next(c for c in json.load(open(HERE.parents[1] / "eco-factory" / "logo_outline.json"))["contours"] if c["kind"] == "hole")["points"]
LAKE = [sum(x for x, _ in _star) / len(_star) * 0.60, (sum(y for _, y in _star) / len(_star) - 0.486) * 0.60]

# shot id, first frame, last frame (exclusive)
CUTS = [("s01", 0, 119), ("s02", 119, 190), ("s03", 190, 268), ("s04", 268, 315), ("s05", 315, 359),
        ("s06", 359, 411), ("s07", 411, 464), ("s08", 464, 526), ("s09", 526, 617), ("s10", 617, 703),
        ("s11", 703, 806), ("s12", 806, 905), ("s13", 905, 1128)]
TOTAL = 1128

FLOW = {  # front in path metres (the flow attribute = arrival + 0.01), eased over the given frames
    "s01": dict(soft=0.016, edge=0.1, glow=0.22, front={"from": 0.0, "to": 0.066, "start": 6, "end": 118}, move={"from": {"scale": 1.0}, "to": {"scale": 1.055, "cx": 0.515}}),
    "s02": dict(front={"from": 0.06, "to": 0.30, "start": 0, "end": 70}, move={"from": {"scale": 1.0, "cx": 0.49}, "to": {"scale": 1.04, "cx": 0.51}}),
    "s03": dict(front={"from": 0.02, "to": 0.22, "start": 0, "end": 77}, move={"from": {"scale": 1.0}, "to": {"scale": 1.05}}),
    "s04": dict(front={"from": 0.11, "to": 0.166, "start": 0, "end": 40}, move={"from": {"scale": 1.0}, "to": {"scale": 1.045}}),
    "s05": dict(soft=0.012, edge=0.06, glow=0.22, front={"from": 0.3420, "to": 0.3690, "start": 2, "end": 28}, flicker={"amount": 0.06, "from": 0.3395},
                move={"from": {"scale": 1.02}, "to": {"scale": 1.06, "cy": 0.49}}),   # the fire climbs on "Bread, before dawn"
    "s06": dict(front={"from": 0.14, "to": 0.188, "start": 0, "end": 44}, move={"from": {"scale": 1.0, "cx": 0.51}, "to": {"scale": 1.05, "cx": 0.5}}),
    "s07": dict(front={"from": 0.25, "to": 0.43, "start": 0, "end": 50}, move={"from": {"scale": 1.0, "cx": 0.51}, "to": {"scale": 1.045, "cx": 0.48}}),
    "s08": dict(front={"from": 0.235, "to": 0.305, "start": 0, "end": 58}, move={"from": {"scale": 1.0}, "to": {"scale": 1.05}}),
}


def picture():
    shots = []
    for sid, a, b in CUTS:
        n = b - a
        shot = {"id": sid, "frames": n}
        if sid in FLOW:
            f = FLOW[sid]
            shot["source"] = {"type": "flow", "lit": str(R / f"{sid}_lit.png"), "unlit": str(R / f"{sid}_unlit.png"),
                              "flow": str(R / f"{sid}_flow.exr"), "front": f["front"], "move": f["move"], "soft": f.get("soft", 0.005),
                              **{k: f[k] for k in ("edge", "glow", "flicker") if k in f}}
        elif sid == "s09":
            shot["source"] = {"type": "still", "file": str(R / "s09_lit.png"), "move": {"from": {"scale": 1.0, "cx": 0.5}, "to": {"scale": 1.07, "cx": 0.47}}}
        elif sid == "s10":
            shot["source"] = {"type": "carve", "before": str(R / "s10_before.png"), "after_unlit": str(R / "s10_after_unlit.png"),
                              "after_lit": str(R / "s10_after_lit.png"), "flow": str(R / "s10_flow.exr"),
                              "carve": {"from": 0.108, "to": 0.29, "start": 8, "end": 40}, "water": {"from": 0.108, "to": 0.292, "start": 19, "end": 54},
                              "move": {"from": {"scale": 1.0}, "to": {"scale": 1.04}}}
        elif sid == "s11":
            shot["transition_in"] = {"type": "dissolve", "frames": 8}
            shot["source"] = {"type": "glass", "bg": str(R / "s03_lit.png"), "ui": str(UI / "workflow-en.png"),
                              "crop": [672, 192, 2208, 1240], "width": 0.46, "cx": 0.5, "cy": 0.5, "glint_at": [34]}
        elif sid == "s12":
            shot["transition_in"] = {"type": "dissolve", "frames": 8}   # pane to pane, never a frame without one
            shot["source"] = {"type": "glass", "bg": str(R / "s02_lit.png"), "ui": str(UI / "runs-en.png"),
                              "crop": [680, 670, 2805, 1880], "width": 0.62, "cx": 0.5, "cy": 0.5, "glint_at": [40]}
        elif sid == "s13":
            shot["source"] = {"type": "zoom",
                              "levels": [{"file": str(R / "s13a_lit.png"), "width_m": 0.60, "center": [LAKE[0] + (0.17 - LAKE[0]) * 0.12, LAKE[1] + (0.0 - LAKE[1]) * 0.12]},
                                         {"file": str(R / "s13b_lit.png"), "width_m": 1.125, "center": [LAKE[0] + (0.17 - LAKE[0]) * 0.55, LAKE[1] + (0.0 - LAKE[1]) * 0.55]},
                                         {"file": str(R / "s13c_lit.png"), "width_m": 2.25, "center": [0.17, 0.0]}],
                              "path": {"w_from": 0.34, "w_to": 2.0, "c_from": LAKE, "c_to": [0.26, 0.0], "start": 0, "end": 120, "ease": "inOutSine"},
                              "tint": {"start": 96, "end": 140, "amount": 0.8, "mask": str(R / "s13c_mask.png")}}
            shot["overlays"] = [{"file": str(TYPE / "type_lockup.png"), "from": 100, "fade_in": 16},
                                {"file": str(TYPE / "type_line.png"), "from": 104, "fade_in": 14},
                                {"file": str(TYPE / "type_url.png"), "from": 128, "fade_in": 14}]
            shot["grade_overlays_after"] = True
        shots.append(shot)
    return {"fps": FPS, "width": 1920, "height": 804, "look": str(HERE / "look.json"), "audio": str(MIX / "mix_web.wav"),
            "shots": shots, "outputs": [{"name": "channels_demo_h264", "codec": "h264"}, {"name": "channels_demo_prores", "codec": "prores"}]}


def sound():
    vo = lambda f, t, trim=0.0, length=None: {"file": str(VO / f), "t": t, "trim_in_s": trim, **({"length_s": length} if length else {})}
    s = lambda f, t, g, **k: {"file": str(SFX / f), "t": t, "gain_db": g, **k}
    room = [s("room_tone.mp3", t, -30, fade_in_s=0.8, fade_out_s=0.8) for t in (0.0, 9.2, 18.4, 27.6, 36.8)]
    return {
        "sr": 48000, "duration_s": TOTAL / FPS,
        "vo": [vo("b1_s101.mp3", 0.70, 0.0, 4.20), vo("b1_s101.mp3", 5.05, 4.45), vo("b2_s202.mp3", 8.20),
               vo("b3_s202.mp3", 11.30), vo("b4_s303.mp3", 22.70), vo("b5_s101.mp3", 26.15), vo("b6_s101.mp3", 29.75),
               vo("b7_s202.mp3", 34.10), vo("b8_s101.mp3", 39.80, 0.0, 1.15), vo("b8_s101.mp3", 42.10, 1.50)],
        "music": [{"file": str(SCORE), "t": 0.0, "gain_db": -5.0, "fade_out_s": 0.5,
                   "gain_points": [[0, 0], [21.55, 0], [22.05, -15], [25.35, -15], [25.75, 0], [47.0, 0]]}],
        "sfx": [s("clay_press.mp3", 0.35, -15), s("trickle_start.mp3", 1.2, -13), s("ping_a.mp3", 2.35, -19, pan=0.15),
                s("flow_branch.mp3", 5.0, -15), s("flow_branch.mp3", 8.1, -19, pan=-0.2),
                s("clock_cup.mp3", 11.25, -16), s("ping_b.mp3", 12.35, -16, pan=0.1),
                s("oven_dawn.mp3", 13.15, -15), s("ping_c.mp3", 14.15, -16),
                s("clinic_chime.mp3", 16.15, -15), s("field_birds.mp3", 17.15, -16), s("ping_a.mp3", 18.8, -21, pan=-0.25),
                s("wedding.mp3", 19.35, -16), s("ping_b.mp3", 20.15, -23, pan=-0.3), s("ping_c.mp3", 20.55, -23, pan=0.0), s("ping_b.mp3", 20.95, -23, pan=0.3),
                s("carrier.mp3", 21.95, -13), s("clay_scrape.mp3", 26.0, -10), s("water_rush.mp3", 26.55, -11),
                s("pane_in.mp3", 29.3, -14), s("ui_ticks.mp3", 30.7, -21), s("run_done.mp3", 34.7, -16),
                s("rise_air.mp3", 37.7, -14), s("reveal_shimmer.mp3", 39.3, -14),
                {"file": str(SONIC), "t": 43.5, "gain_db": -9}],
        "amb": room,
        "duck": {"depth_db": -7, "attack_s": 0.1, "release_s": 0.5},
        "targets": [{"name": "web", "lufs": -14.0, "true_peak_db": -1.0}, {"name": "broadcast", "lufs": -23.0, "true_peak_db": -2.0}],
    }


if __name__ == "__main__":
    P.mkdir(parents=True, exist_ok=True)
    (P / "edit.json").write_text(json.dumps(picture(), indent=1))
    (P / "cues.json").write_text(json.dumps(sound(), indent=1))
    print("edit.json and cues.json written;", TOTAL, "frames,", TOTAL / FPS, "s")
