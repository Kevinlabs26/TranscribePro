import os
import sys
import json
import urllib.request
import urllib.parse
import time

try:
    sys.stdout.reconfigure(encoding='utf-8')
except AttributeError:
    pass

def translate_text(text, target_lang):
    if not text or text.strip() == "":
        return text
    url = f"https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl={target_lang}&dt=t&q={urllib.parse.quote(text)}"
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=10) as response:
            data = json.loads(response.read().decode('utf-8'))
            return "".join([part[0] for part in data[0] if part[0]])
    except Exception as e:
        print(f"Error translating '{text}' to {target_lang}: {e}")
        return text

def main():
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    i18n_dir = os.path.join(base_dir, 'src', 'i18n')
    zh_path = os.path.join(i18n_dir, 'zh.json')
    
    if not os.path.exists(zh_path):
        print(f"Error: zh.json not found at {zh_path}")
        return
        
    with open(zh_path, 'r', encoding='utf-8') as f:
        zh_data = json.load(f)
        
    target_langs = {
        'ja': 'ja', # Japanese
        'ko': 'ko', # Korean
        'fr': 'fr', # French
        'de': 'de', # German
        'es': 'es', # Spanish
        'ru': 'ru', # Russian
    }
    
    for lang_code, google_code in target_langs.items():
        lang_path = os.path.join(i18n_dir, f"{lang_code}.json")
        lang_data = {}
        if os.path.exists(lang_path):
            try:
                with open(lang_path, 'r', encoding='utf-8') as f:
                    lang_data = json.load(f)
            except Exception:
                lang_data = {}
                
        print(f"Translating to {lang_code}...")
        updated = False
        for key, val in zh_data.items():
            if key not in lang_data or not lang_data[key]:
                if key in ['app.name', 'app.version', 'history.export_txt', 'history.export_srt', 'history.export_json']:
                    lang_data[key] = val
                else:
                    translated = translate_text(val, google_code)
                    lang_data[key] = translated
                    try:
                        print(f"  {key}: {val} -> {translated}")
                    except Exception:
                        pass
                    time.sleep(0.1) # small delay to avoid rate limit
                updated = True
                
        if updated:
            ordered_data = {}
            for key in zh_data.keys():
                if key in lang_data:
                    ordered_data[key] = lang_data[key]
            
            with open(lang_path, 'w', encoding='utf-8') as f:
                json.dump(ordered_data, f, ensure_ascii=False, indent=2)
            try:
                print(f"Saved {lang_path}")
            except Exception:
                pass
        else:
            print(f"{lang_code}.json is already up to date.")

if __name__ == '__main__':
    main()
