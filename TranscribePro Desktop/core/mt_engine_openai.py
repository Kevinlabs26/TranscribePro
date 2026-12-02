from config import settings
from core.mt_engine_base import MTEngine
from core.provider_http import provider_post, provider_url


class OpenAILLMEngine(MTEngine):
    def is_available(self, profile_id=None):
        profile = settings.get_provider_profile(profile_id or settings.text_provider_profile)
        return bool(profile.get("base_url") and settings.get_provider_model(profile_id or settings.text_provider_profile, "text"))

    async def complete(self, system_prompt, user_prompt, timeout=30.0, profile_id=None, model=None, max_tokens=4096):
        selected_profile_id = profile_id or settings.text_provider_profile
        profile = settings.get_provider_profile(selected_profile_id)
        base = str(profile.get("base_url", "")).rstrip("/")
        model = model or settings.get_provider_model(selected_profile_id, "text")
        api_format = str(profile.get("api_format", "chat_completions"))
        if not base or not model:
            raise RuntimeError("OpenAI-compatible Base URL and model are required.")
        base = provider_url(base).rstrip("/")

        headers = {"Content-Type": "application/json"}
        if api_format == "anthropic_messages":
            headers["anthropic-version"] = "2023-06-01"
            if profile.get("api_key"):
                headers["x-api-key"] = profile["api_key"]
            endpoint = f"{base}/messages"
            payload = {
                "model": model,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}],
                "max_tokens": max_tokens,  # headroom for reasoning models (gpt-oss et al.)
                "temperature": 0.2,
            }
        elif api_format == "responses":
            if profile.get("api_key"):
                headers["Authorization"] = f"Bearer {profile['api_key']}"
            endpoint = f"{base}/responses"
            payload = {
                "model": model,
                "input": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": 0.2,
                "max_output_tokens": max_tokens,
            }
        elif api_format == "chat_completions":
            if profile.get("api_key"):
                headers["Authorization"] = f"Bearer {profile['api_key']}"
            endpoint = f"{base}/chat/completions"
            payload = {
                "model": model,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": 0.2,
                # Explicit headroom — reasoning models (gpt-oss et al.) spend
                # completion tokens on hidden thinking before the answer.
                "max_tokens": max_tokens,
            }
        else:
            raise RuntimeError(f"Unsupported provider API format: {api_format}.")

        try:
            response = await provider_post(endpoint, timeout=timeout, headers=headers, json=payload)
        except Exception as exc:
            raise RuntimeError(f"OpenAI-compatible request failed: {exc}") from exc

        if response.status_code != 200:
            from core.errors import format_http_error
            raise RuntimeError(format_http_error("OpenAI-compatible", response, "chat"))
        try:
            data = response.json()
            if api_format == "anthropic_messages":
                content = "".join(part.get("text", "") for part in data["content"] if part.get("type") == "text").strip()
            elif api_format == "responses":
                content = str(data.get("output_text", "")).strip()
                if not content:
                    content = "".join(
                        part.get("text", "")
                        for output in data.get("output", [])
                        for part in output.get("content", [])
                        if part.get("type") == "output_text"
                    ).strip()
            else:
                content = data["choices"][0]["message"]["content"].strip()
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise RuntimeError("OpenAI-compatible response did not contain text.") from exc
        if not content:
            raise RuntimeError("OpenAI-compatible response was empty.")
        return content

    async def translate(self, text, source_lang, target_lang, context=None):
        from core.zh_normalize import language_display_name, normalize_chinese_text
        prompt = (
            f"Translate from {language_display_name(source_lang or 'auto')} "
            f"to {language_display_name(target_lang)}. "
            "Return only the translation, without commentary."
        )
        if context:
            prompt += f"\n{context}"
        out = await self.complete(prompt, text, timeout=15.0)
        return normalize_chinese_text(out, target_lang)
