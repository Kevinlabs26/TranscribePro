import asyncio
import re

from loguru import logger

from config import settings
from core.provider_http import provider_post


# NOTE: keep in sync with models actually served by Groq; retired names 404.
GROQ_CHAT_MODEL = "openai/gpt-oss-120b"


def subtitle_summary_markdown(response: str) -> str:
    from core.errors import parse_llm_json, strip_markdown_fence

    text = strip_markdown_fence(response)
    if (re.search(r"^\s*```[ \t]*json\b", response, re.IGNORECASE | re.MULTILINE)
            or text.startswith("{") or re.match(r'^\[\s*["{\]]', text)):
        try:
            data = parse_llm_json(response)
        except ValueError:
            raise RuntimeError("The model returned an unreadable summary. Try again.") from None
        if isinstance(data, dict):
            data = data.get("summary") or data.get("key_points") or data.get("bullets")
        if isinstance(data, list):
            items = [item.get("text") if isinstance(item, dict) else item for item in data]
            text = "\n".join(f"- {' '.join(item.split())}" for item in items if isinstance(item, str) and item.strip())
        else:
            text = strip_markdown_fence(data) if isinstance(data, str) else ""
    if not text:
        raise RuntimeError("The model returned no readable summary. Try again.")
    return text


class MTManager:
    async def _groq_chat(self, system_prompt, user_prompt, timeout=30.0, max_tokens=4096):
        if not settings.get_current_api_key():
            raise RuntimeError("Groq API key is not configured.")

        last_error = "Groq request failed."
        for attempt in range(3):
            key = settings.get_current_api_key()
            try:
                response = await provider_post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    timeout=timeout,
                    headers={"Authorization": f"Bearer {key}"},
                    json={
                        "model": GROQ_CHAT_MODEL,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                        "temperature": 0.2,
                        "max_tokens": max_tokens,
                    },
                )
            except Exception as exc:
                raise RuntimeError(f"Groq request failed: {exc}") from exc

            if response.status_code == 200:
                try:
                    content = response.json()["choices"][0]["message"]["content"].strip()
                except (KeyError, IndexError, TypeError, ValueError) as exc:
                    raise RuntimeError("Groq response did not contain text.") from exc
                if not content:
                    raise RuntimeError("Groq response was empty.")
                return content
            if response.status_code == 429:
                last_error = "Groq rate limit reached."
                logger.warning(f"Groq hit 429 (attempt {attempt + 1}/3); rotating API key.")
                if settings.rotate_api_key():
                    await asyncio.sleep(0.1)
                    continue
            else:
                from core.errors import format_http_error
                last_error = format_http_error("Groq", response, "chat")
            break
        raise RuntimeError(last_error)

    def _text_provider_ids(self):
        profiles = settings.provider_profiles if isinstance(settings.provider_profiles, list) else []
        valid = {
            str(profile.get("id"))
            for profile in profiles
            if isinstance(profile, dict) and profile.get("id")
        }
        configured_primary = str(settings.text_provider_profile or "")
        primary = configured_primary if configured_primary in valid else next(iter(valid), "")
        selected = settings.provider_failover_profiles if settings.provider_failover_enabled else []
        return [profile_id for profile_id in dict.fromkeys([primary, *selected]) if profile_id and profile_id in valid]

    async def _complete_text_provider(self, system_prompt, user_prompt, timeout=30.0, max_tokens=4096):
        provider_ids = self._text_provider_ids()
        if provider_ids:
            from core.mt_engine_openai import OpenAILLMEngine

            last_error = None
            for index, profile_id in enumerate(provider_ids):
                profile = settings.get_provider_profile(profile_id)
                try:
                    result = await OpenAILLMEngine().complete(
                        system_prompt,
                        user_prompt,
                        timeout=timeout,
                        profile_id=profile_id,
                        max_tokens=max_tokens,
                    )
                    return result, str(profile.get("name") or profile_id)
                except Exception as exc:
                    last_error = exc
                    from core.errors import is_retryable_provider_error
                    if index >= len(provider_ids) - 1 or not is_retryable_provider_error(exc):
                        raise
                    logger.warning(
                        f"Provider {profile.get('name') or profile_id} failed; "
                        f"trying failover provider {index + 2}/{len(provider_ids)}: {exc}"
                    )
            if last_error:
                raise last_error

        profile = settings.get_provider_profile(settings.text_provider_profile)
        base = str(profile.get("base_url", "") or "").rstrip("/")
        if base or settings.api_provider == "custom_openai":
            from core.mt_engine_openai import OpenAILLMEngine
            return await OpenAILLMEngine().complete(system_prompt, user_prompt, timeout=timeout, max_tokens=max_tokens), str(profile.get("name") or "openai-compatible")
        if settings.api_provider == "groq" or settings.get_current_api_key():
            return await self._groq_chat(system_prompt, user_prompt, timeout=timeout, max_tokens=max_tokens), "groq"
        raise RuntimeError(
            "Translation provider is not configured. Add a provider in Settings → API."
        )

    async def translate(self, text, source_lang=None, target_lang=None):
        sl = source_lang or "en"
        tl = target_lang or "zh"

        from core.cache import translation_cache
        from core.zh_normalize import normalize_chinese_text as _norm_zh
        generation = translation_cache.generation
        cached = translation_cache.get(text, sl, tl)
        if cached:
            return _norm_zh(cached, tl), "cache"

        if settings.offline_mode and settings.mt_engine != "local_ollama":
            # Defensive: offline_mode should already pin mt_engine via apply_offline_mode_engines.
            settings.mt_engine = "local_ollama"

        if settings.mt_engine == "local_ollama":
            from core.mt_engine_ollama import OllamaEngine
            from core.zh_normalize import normalize_chinese_text
            translated = await OllamaEngine(settings.ollama_model).translate(text, sl, tl)
            translated = normalize_chinese_text(translated, tl)
            return translated, "ollama"
        if settings.mt_engine == "local_nllb":
            raise RuntimeError(
                "NLLB local translation is not shipped. Use Ollama (Settings → Translation) "
                "or enable Offline mode (local ASR + Ollama + Windows SAPI)."
            )

        from core.glossary import glossary_manager
        from core.zh_normalize import language_display_name, normalize_chinese_text
        terms = glossary_manager.get_terms_for_text(text, sl, tl)
        src_name = language_display_name(sl)
        tgt_name = language_display_name(tl)
        system_prompt = (
            f"Translate from {src_name} to {tgt_name}. "
            "Use natural spoken phrasing and punctuation for pauses. Preserve meaning and do not invent missing words. "
            "Return only the translated text, without commentary."
        )
        system_prompt += glossary_manager.format_prompt(terms)

        translated, provider = await self._complete_text_provider(system_prompt, text, timeout=15.0, max_tokens=1024)

        translated = normalize_chinese_text(translated, tl)
        if translated and translated.strip():
            translation_cache.put(text, translated, sl, tl, generation=generation)
        return translated, provider

    async def summarize(self, transcript, mode="meeting"):
        instructions = {
            "meeting": "Create meeting minutes with key points, decisions, action items, owners and deadlines.",
            "lecture": "Create structured lecture notes with concepts, explanations and takeaways.",
            "video": "Summarize the content, main arguments and notable examples.",
            "story": "Summarize the interview or story, preserving viewpoints and important quotes without inventing details.",
            "brief": "Give a very concise summary in no more than five bullets.",
            "subtitle_selection": (
                "Summarize the selected subtitles in no more than five Markdown bullet points. "
                "Start each point with '- '. Output the summary directly, without JSON or code fences."
            ),
            "meeting_brief": (
                "Return a JSON object only, with these fields: summary (string), decisions (array), "
                "action_items (array), risks (array), and open_questions (array). Each array item must "
                "contain text, timestamp_ms, and evidence. For action_items also include owner and due_date. "
                "Use timestamp_ms values that appear in the transcript markers exactly. Use empty strings "
                "when an owner or deadline is not stated."
            ),
            "insight_recommendation": (
                "Return a JSON object only with type, confidence, and reason. type must be one of: "
                "meeting, tutorial, news, customer, interview, lecture, media, general. confidence must be an "
                "integer from 0 to 100. Recommend general when the transcript is ambiguous."
            ),
            "insight_meeting": "Create a meeting outcome: concise summary, decisions, action items with owner and due date when stated, risks, and open questions.",
            "insight_tutorial": "Create a practical guide: goal, materials or prerequisites, ordered steps, key techniques, common mistakes, and a short bilingual vocabulary list when relevant.",
            "insight_news": "Create a fact brief: key facts, 5W1H, timeline, named people or organizations, direct claims, and items that need verification.",
            "insight_customer": "Create a customer follow-up: needs, pain points, objections, commitments, next steps, and a concise CRM note.",
            "insight_interview": "Create an interview or podcast brief: themes, viewpoints by speaker when clear, notable quotes, chapter headings, and a publishable description.",
            "insight_lecture": "Create learning notes: key concepts, structured outline, examples, knowledge cards, review questions, and a short bilingual vocabulary list when relevant.",
            "insight_media": "Create a language-learning media pack: scene or topic summary, useful phrases, vocabulary, cultural context when stated, and practice prompts. Do not reproduce long dialogue verbatim.",
            "insight_general": "Create a concise structured summary with key points, notable details, and suggested next steps only when supported by the transcript.",
        }
        instruction = instructions.get(mode, instructions["meeting"])
        # Follow UI language; zh = Simplified Chinese (product default).
        language = {
            "zh": "Simplified Chinese (简体中文)",
            "zh-cn": "Simplified Chinese (简体中文)",
            "zh-hans": "Simplified Chinese (简体中文)",
            "en": "English",
            "fr": "French",
            "ja": "Japanese",
            "ko": "Korean",
        }.get(str(settings.app_language or "").lower(), "the same language as the interface user prefers")
        response_format = (
            "Return JSON only, without a Markdown code fence. Keep JSON field names in English."
            if mode in {"meeting_brief", "insight_recommendation"} else "Return readable Markdown."
        )
        system_prompt = (
            "You are a precise transcript summarizer. "
            f"{instruction} "
            f"Write all natural-language fields (summary, titles, descriptions, reasons, action text) in {language}. "
            f"{response_format} "
            "Use only facts present in the transcript and do not invent missing details."
        )

        requests = 0
        deadline = asyncio.get_running_loop().time() + 240
        async def complete(prompt, text, depth=0):
            nonlocal requests
            remaining = deadline - asyncio.get_running_loop().time()
            if remaining <= 0:
                raise RuntimeError("Summarizing timed out. Retry with a shorter session or a faster model.")
            if depth >= 10 or requests >= 80:
                raise RuntimeError("The provider still rejects reduced summary requests. Use a model with a larger request allowance or retry with a shorter session.")
            try:
                requests += 1
                result, _provider = await self._complete_text_provider(prompt, text, timeout=min(45.0, remaining), max_tokens=2048)
                return result
            except Exception as exc:
                message = str(exc).lower()
                too_large = any(marker in message for marker in (
                    "http 413", "request too large", "context_length_exceeded",
                    "maximum context length", "too many tokens", "prompt is too long",
                ))
                if not too_large or len(text) < 512:
                    raise
                midpoint = len(text) // 2
                left = await complete(prompt, text[:midpoint], depth + 1)
                right = await complete(prompt, text[midpoint:], depth + 1)
                return await complete(system_prompt + " Consolidate these partial summaries without duplication.",
                                      left + "\n\n" + right, depth + 1)

        if len(transcript) > 240000:
            raise RuntimeError("Transcript is too long to summarize safely (maximum 240,000 characters).")
        chunks = [transcript[index:index + 12000] for index in range(0, len(transcript), 12000)] or [""]
        if len(chunks) == 1:
            return await complete(system_prompt, transcript)
        partials = []
        for index, chunk in enumerate(chunks, 1):
            partials.append(await complete(
                system_prompt + f" Summarize only transcript part {index} of {len(chunks)}.", chunk,
            ))
        combined = "\n\n".join(f"Part {index}:\n{text}" for index, text in enumerate(partials, 1))
        return await complete(system_prompt + " Consolidate these partial summaries without duplication.", combined)



mt_manager = MTManager()
