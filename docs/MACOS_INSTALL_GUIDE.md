# TranscribePro macOS 版安装与测试指南

本指南适用于 **TranscribePro v1.0.54 (Apple Silicon)**，对应安装包为 `TranscribePro-1.0.54-mac-arm64.dmg`。

## 1. 系统要求

- **芯片架构**：仅支持 Apple Silicon（M1 / M2 / M3 / M4，`arm64`），**不支持 Intel 芯片 Mac**。
- **系统版本**：macOS 14 (Sonoma) 及以上版本。
- **虚拟声卡**：如需进行双路通话实时翻译，需安装 [BlackHole 2ch](https://github.com/ExistentialAudio/BlackHole) 与 **BlackHole 16ch**。

## 2. 安装与首次打开（绕过 Gatekeeper）

> [!IMPORTANT]
> 当前 DMG 使用临时签名（Ad-hoc signing），尚未进行 Apple Developer ID 签名与公证。从 GitHub 下载后直接双击启动，会被 macOS Gatekeeper 拦截并提示“无法验证开发者”或“应用已损坏”。请按以下步骤操作：

1. 双击打开 `TranscribePro-1.0.54-mac-arm64.dmg`。
2. 将 `TranscribePro.app` 拖入 `/Applications`（应用程序）文件夹。
3. 打开“终端（Terminal）”，执行以下命令移除下载隔离属性：
   ```bash
   xattr -cr /Applications/TranscribePro.app
   ```
4. 之后即可正常从“应用程序”启动 `TranscribePro`。首次使用时请根据系统弹窗授予 **麦克风权限**。

## 3. 双路通话音频配置（BlackHole 2ch + BlackHole 16ch）

请先安装 **BlackHole 2ch** 和 **BlackHole 16ch**，并全程使用**耳机**（防止物理麦克风收录扬声器外放声音造成回声）：

| 音频流向 | TranscribePro 设置 | 通话软件（Zoom / Teams / Meet 等）设置 |
|---|---|---|
| **听取对方语音（Listen）** | Listen 输入设备：`BlackHole 16ch` | 扬声器：在“音频 MIDI 设置”中创建的 **多输出设备**（包含 `BlackHole 16ch` + 耳机） |
| **发送译文语音（Speak）** | 物理麦克风输入 → `BlackHole 2ch` 输出 | 麦克风：`BlackHole 2ch` |

> [!WARNING]
> **切勿将 `BlackHole 2ch` 加入“多输出设备”**，也不要将其作为系统默认输出，否则会导致对方听到的语音回流形成死循环回声。

## 4. 真机自测检查清单（追加到 v1.0.54 Release 前建议确认）

1. **引擎与配置**：启动后本地 Python 引擎正常连接；在“设置 → API”中保存密钥或配置后重启仍可正常保留。
2. **Listen 接收字幕**：打开 Listen 并播放语音或对方说话，确认字幕与翻译能够实时跟随。
3. **Speak 译文播报**：打开 Speak（如中文 → 法语），选择 Edge / Google / OpenAI TTS 或 Gemini Live，使用物理麦克风说话，确认译文语音播放到 `BlackHole 2ch` 且你的耳机中无本地播报回声。
4. **防泄漏保护**：在麦克风与扬声器仍可用的情况下，临时移除或断开 `BlackHole 2ch` 路由，确认应用会报错或拦截该句播报，且**不会**直接从 Mac 外放扬声器播放出来。

## 5. 安装包 SHA256 校验

如需校验下载文件完整性，可将 DMG 与 `SHA256SUMS-mac-arm64.txt` 放在同一目录后执行：

```bash
shasum -a 256 -c SHA256SUMS-mac-arm64.txt
```
