from abc import ABC, abstractmethod

class MTEngine(ABC):
    @abstractmethod
    async def translate(self, text, source_lang, target_lang, context=None):
        pass

    @abstractmethod
    def is_available(self):
        pass

def get_language_display_name(code):
    # `zh` is product-default Simplified Chinese (see core.zh_normalize).
    langs = {
        "zh": "Simplified Chinese (简体中文)",
        "zh-cn": "Simplified Chinese (简体中文)",
        "zh-hans": "Simplified Chinese (简体中文)",
        "zh-tw": "Traditional Chinese (繁體中文)",
        "zh-hk": "Traditional Chinese (繁體中文)",
        "zh-hant": "Traditional Chinese (繁體中文)",
        "en": "English", "fr": "French", "ja": "Japanese",
        "ko": "Korean", "de": "German", "es": "Spanish", "ru": "Russian",
        "pt": "Portuguese", "it": "Italian", "vi": "Vietnamese", "th": "Thai",
        "ar": "Arabic", "hi": "Hindi", "id": "Indonesian", "ms": "Malay",
        "tr": "Turkish", "nl": "Dutch", "pl": "Polish", "sv": "Swedish",
        "da": "Danish", "fi": "Finnish", "no": "Norwegian", "cs": "Czech",
        "mg": "Malagasy", "sw": "Swahili",
    }
    if not code:
        return "auto"
    return langs.get(code, langs.get(str(code).lower(), code))
