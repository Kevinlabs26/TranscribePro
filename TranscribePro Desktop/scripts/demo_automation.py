"""
Manual demo: post-session automation end-to-end, without the GUI.

Everything below is the REAL production path — SQLite history, timed
transcript builder, local term-candidate extraction, DOCX/SRT exports,
atomic artifact/report writes, and the full TranslationManager stop ->
schedule trigger chain. ONLY the LLM call is stubbed, so the demo runs
offline with zero cost.

Usage:
    python scripts/demo_automation.py           # offline: LLM call stubbed
    python scripts/demo_automation.py --live    # REAL LLM via your configured provider

All data lives in a throwaway temp dir (TRANSCRIBEPRO_DATA_DIR); nothing
touches your real history or exports.
"""
import asyncio
import json
import os
import sys
import tempfile
from pathlib import Path

LIVE = "--live" in sys.argv

# Throwaway data dir MUST be set before config is imported.
_TMP = Path(tempfile.mkdtemp(prefix="tp-automation-demo-"))
os.environ["TRANSCRIBEPRO_DATA_DIR"] = str(_TMP)

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from loguru import logger  # noqa: E402

logger.remove()
logger.add(sys.stderr, level="INFO", colorize=False)

from config import settings  # noqa: E402
from core.history import history_manager  # noqa: E402
from core.mt_engine import mt_manager  # noqa: E402
from core.pipeline import translation_manager  # noqa: E402

SESSION_ID = "20260823_100500"

# A small bilingual product-launch sync.
LINES = [
    ("Alex", "Morning everyone. Quick sync on the v1.1 launch, fifteen minutes max.", "大家早上好，快速同步一下 v1.1 上线，最多十五分钟。"),
    ("Maria", "The installer is ready. SHA256 checksums are published on the release page.", "安装包已就绪，SHA256 校验值已发布在发布页。"),
    ("Alex", "Great. Maria, please send the checksums to the newsletter list today.", "很好。Maria，请今天把校验值发到邮件列表。"),
    ("Maria", "Will do. Support inbox is quiet — two tickets, both answered.", "没问题。支持邮箱很安静——两张工单都已回复。"),
    ("Kenji", "Docs update: the automation guide needs screenshots before Friday.", "文档更新：自动化指南需要在周五前补上截图。"),
    ("Alex", "Noted. Kenji owns the docs screenshots, due Friday.", "记下了。Kenji 负责文档截图，周五截止。"),
    ("Kenji", "One risk: the updater feed certificate expires next month.", "一个风险：更新源证书下个月到期。"),
    ("Maria", "I will renew the certificate this week and confirm in writing.", "我这周会续期证书并书面确认。"),
    ("Alex", "Decision: we ship Friday unless a blocker appears in testing.", "决定：除非测试出现阻塞问题，我们周五上线。"),
    ("Kenji", "Perfect. I will post the checklist in the channel after this call.", "好，通话结束后我把清单发到频道里。"),
]

BRIEF_JSON = json.dumps({
    "summary": "Team confirmed the v1.1 launch readiness: installer published with checksums, support quiet, docs pending screenshots.",
    "decisions": [
        {"text": "Ship Friday unless a blocker appears in testing", "timestamp_ms": 16000, "evidence": "Decision: we ship Friday"}
    ],
    "action_items": [
        {"text": "Send checksums to the newsletter list", "timestamp_ms": 4000, "evidence": "please send the checksums", "owner": "Maria", "due_date": "today"},
        {"text": "Add screenshots to the automation guide", "timestamp_ms": 8000, "evidence": "needs screenshots before Friday", "owner": "Kenji", "due_date": "Friday"},
        {"text": "Renew the updater feed certificate", "timestamp_ms": 12000, "evidence": "certificate expires next month", "owner": "Maria", "due_date": "this week"},
        {"text": "Post the launch checklist to the channel", "timestamp_ms": 18000, "evidence": "post the checklist", "owner": "Kenji", "due_date": ""}
    ],
    "risks": [
        {"text": "Updater feed certificate expires next month", "timestamp_ms": 12000, "evidence": ""}
    ],
    "open_questions": []
}, ensure_ascii=False)


async def main() -> None:
    print("=" * 72)
    print("Post-session automation DEMO")
    print(f"  throwaway data dir : {_TMP}")
    print("=" * 72)

    # 1) Flip the switches exactly like the Settings page would.
    settings.automation_enabled = True
    settings.automation_summary_enabled = True
    settings.automation_glossary_candidates = True
    settings.automation_export_docx = True
    settings.automation_export_srt = True
    settings.automation_webhook_url = ""
    print("[setup] automation_enabled =", settings.automation_enabled)

    # 2) Seed the REAL SQLite history.
    for i, (speaker, src, tgt) in enumerate(LINES):
        history_manager.add(
            source_text=src,
            translated_text=tgt,
            source_lang="en",
            target_lang="zh",
            direction="receive",
            session_id=SESSION_ID,
            session_name="Launch Sync",
            speaker_id=hash(speaker) % 3,
            start_ms=i * 2000,
            end_ms=i * 2000 + 1800,
            scene="meeting",
        )
    n = len(history_manager.get_by_session(SESSION_ID))
    print(f"[seed ] wrote {n} real entries into SQLite ({_TMP / 'transcribepro.db'})")

    # 3) LLM step: live via your configured provider (--live), else stubbed.
    if LIVE:
        configured = settings.get_provider_model(settings.text_provider_profile, "text")
        # Known-retired names get an in-memory swap so the demo can run;
        # your saved settings are NOT modified.
        if configured.strip() in {"llama-3.3-70b-versatile", "llama-3.1-8b-instant"}:
            fallback = "openai/gpt-oss-120b"
            prof = settings.get_provider_profile(settings.text_provider_profile)
            prof["text_model"] = fallback
            # Drop retired text entries from the in-memory models list so the
            # resolver picks up the fallback above.
            prof["models"] = [
                m for m in (prof.get("models") or [])
                if not (isinstance(m, dict) and m.get("type") == "text")
            ]
            print(f"[llm  ] NOTE: configured text model '{configured}' is retired on this provider;")
            print(f"[llm  ]       using '{fallback}' for THIS RUN only (saved settings untouched).")
        print("[llm  ] LIVE mode — calling your configured provider for real")
    else:
        async def fake_summarize(transcript, mode="meeting"):
            print(f"[llm  ] STUB summarize(mode={mode!r}) <- {len(transcript)} chars of timed transcript")
            return BRIEF_JSON

        mt_manager.summarize = fake_summarize

    # 4) Trigger through the REAL production chain:
    #    stop_send() -> stash session id -> drain -> schedule() -> bg task.
    class FakeStoppedPipeline:
        _session_id = SESSION_ID

        async def stop(self):
            pass

    translation_manager.send_pipeline = FakeStoppedPipeline()
    await translation_manager.stop_send()
    drained = translation_manager.finished_session_ids
    print(f"[hook ] stop_send() finished; drained ids = {drained} (empty = already handed to scheduler)")

    # 5) Wait for the background task to finish, then show the artifacts.
    out_dir = Path(settings.automation_export_dir or (_TMP / "exports"))
    report_fp = out_dir / f"{SESSION_ID}.automation.json"
    for _ in range(60):
        if report_fp.exists():
            break
        await asyncio.sleep(0.1)

    print("\n--- artifacts -----------------------------------------------------")
    for p in sorted(out_dir.iterdir()):
        print(f"  {p.name:42s} {p.stat().st_size:>7,} bytes")

    brief_fp = out_dir / f"{SESSION_ID}.brief.json"
    if brief_fp.exists():
        brief = json.loads(brief_fp.read_text(encoding="utf-8"))
        print("\n--- AI brief (summary) --------------------------------------------")
        print(" ", brief["summary"])
        print("--- action items --------------------------------------------------")
        for a in brief["action_items"]:
            owner = a.get("owner") or "-"
            due = a.get("due_date") or "-"
            print(f"  [ ] {a['text']}  (owner: {owner}, due: {due})")
    else:
        print("\n--- AI brief --------------------------------------------------------")
        print("  (no brief — the live LLM step failed this run; local steps still completed)")

    report = json.loads(report_fp.read_text(encoding="utf-8"))
    print("--- run report ------------------------------------------------------")
    for s in report["steps"]:
        status = "ok  " if s.get("ok") else "FAIL"
        extra = s.get("count", s.get("status", ""))
        print(f"  {s['step']:16s} {status} {extra}")

    srt_head = next(out_dir.glob("*.srt")).read_text(encoding="utf-8").splitlines()[:6]
    print("--- SRT preview -----------------------------------------------------")
    print("\n".join(srt_head))

    print("\nDEMO DONE — temp data left for inspection at:", _TMP)


if __name__ == "__main__":
    asyncio.run(main())
