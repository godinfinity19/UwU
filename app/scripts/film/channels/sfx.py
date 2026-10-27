"""CHANNELS' sound effects and sonic logo, generated with ElevenLabs Sound Effects (allowed in a TV
master on every paid plan, unlike Eleven Music).

    python sfx.py <work_dir>/sfx [name ...]      every cue, or only the named ones

Each cue is (name, prompt, seconds, prompt influence). The takes the cut uses live in ./audio/sfx;
a new run writes to the work folder, and a better take is copied over by hand after listening.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
from eleven import post  # noqa: E402

CUES = [
    ("room_tone", "quiet empty photography studio room tone, soft still air, very subtle, no hum, no hiss, steady", 10.0, 0.5),
    ("clay_press", "close-up foley of soft wet clay pressed slowly by a thumb, gentle squelch, tactile, dry studio", 1.5, 0.7),
    ("clay_scrape", "close-mic foley of a wooden sculpting tool carving a long groove through soft wet clay, slow scrape, tiny crumbs falling", 3.0, 0.7),
    ("trickle_start", "a thin trickle of water starting to flow along a tiny clay channel, delicate and close, with a faint crystalline shimmer", 4.0, 0.6),
    ("flow_branch", "gentle water flowing through small clay channels, soft gurgle, with a subtle glassy shimmer, intimate and calm", 4.0, 0.6),
    ("ping_a", "a single tiny crystal glass ping, pure clean tone, very short, soft", 1.0, 0.8),
    ("ping_b", "a single small glass bell tink, pure and soft, short decay", 1.0, 0.8),
    ("ping_c", "one delicate crystal chime note, clean, soft, short", 1.0, 0.8),
    ("clock_cup", "a small mantel clock ticking softly, then a porcelain teacup set down gently on a saucer, close and quiet", 2.0, 0.6),
    ("oven_dawn", "a wood-fired bread oven crackling softly before dawn, a rooster crowing far away in a quiet village", 2.5, 0.6),
    ("clinic_chime", "a soft two-tone clinic queue chime in a quiet waiting room, gentle and warm", 1.5, 0.7),
    ("field_birds", "early morning birds and a soft breeze through young crops, water gurgling in a small irrigation channel", 2.5, 0.6),
    ("wedding", "a distant joyful wedding celebration, glasses clinking softly, a warm murmur and a far-off ululation", 2.5, 0.6),
    ("carrier", "slow footsteps on dry earth and two clay water jars knocking gently against a wooden yoke, heavy and tired", 3.5, 0.6),
    ("water_rush", "water rushing into a freshly carved clay channel, a satisfying gush settling into a smooth flow, warm shimmer", 3.0, 0.6),
    ("pane_in", "a soft glassy whoosh as a clear pane of glass glides into place, ending in a delicate glass tap", 1.5, 0.7),
    ("ui_ticks", "three soft precise interface ticks, like a premium app confirming steps, subtle and clean", 1.5, 0.7),
    ("run_done", "a warm soft confirmation chime, two gentle rising notes, premium app, clean", 1.0, 0.7),
    ("rise_air", "a slow airy whoosh rising upward, wind gently swelling, smooth and cinematic, no impact", 3.5, 0.6),
    ("reveal_shimmer", "a luminous shimmering swell of glass and light, warm and magical but subtle, no impact", 3.0, 0.6),
    ("sonic_logo", "Organic sonic logo: a single water droplet, a soft leaf rustle and a crisp glass tone blending into one warm luminous chord, nature meets technology, clean studio, no voice", 3.5, 0.75),
]


def main(out_dir, names):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    total = 0
    for name, prompt, seconds, influence in CUES:
        if names and name not in names:
            continue
        body = {"text": prompt, "duration_seconds": seconds, "prompt_influence": influence}
        status, cost = post("/sound-generation?output_format=mp3_44100_192", body, out / f"{name}.mp3")
        total += cost
        print(f"{name:15s} HTTP {status} cost {cost}")
    print("credits", total)


if __name__ == "__main__":
    main(sys.argv[1], set(sys.argv[2:]))
