"""
Scene presets for Desktop workflows.
Mirrors src/shared/scenes.ts — keep IDs and defaults in sync.
"""

SCENE_IDS = ("meeting", "lecture", "media", "customer", "speak")

SCENES = {
    "meeting": {
        "id": "meeting",
        "label": "Meeting",
        "summary_mode": "meeting",
        "insight_type": "meeting",
        "prefer_brief": True,
    },
    "lecture": {
        "id": "lecture",
        "label": "Lecture",
        "summary_mode": "lecture",
        "insight_type": "lecture",
        "prefer_brief": False,
    },
    "media": {
        "id": "media",
        "label": "Media",
        "summary_mode": "video",
        "insight_type": "media",
        "prefer_brief": False,
    },
    "customer": {
        "id": "customer",
        "label": "Customer",
        "summary_mode": "meeting",
        "insight_type": "customer",
        "prefer_brief": True,
    },
    "speak": {
        "id": "speak",
        "label": "Speak",
        "summary_mode": "brief",
        "insight_type": "general",
        "prefer_brief": False,
    },
}


def normalize_scene(value) -> str:
    return value if value in SCENES else "meeting"


def get_scene(value=None) -> dict:
    return SCENES[normalize_scene(value)]
