from typing import Callable, Dict, Optional
from dataclasses import dataclass
from enum import Enum

from pynput import keyboard
from loguru import logger


class HotkeyAction(Enum):
    START_RECEIVE = "start_receive"
    STOP_RECEIVE = "stop_receive"
    TOGGLE_RECEIVE = "toggle_receive"
    START_SEND = "start_send"
    STOP_SEND = "stop_send"
    TOGGLE_SEND = "toggle_send"
    TOGGLE_ALL = "toggle_all"


@dataclass
class HotkeyConfig:
    action: HotkeyAction
    key_combo: str
    description: str


DEFAULT_HOTKEYS = [
    HotkeyConfig(HotkeyAction.TOGGLE_RECEIVE, "<ctrl>+<shift>+r", "Toggle receive translation"),
    HotkeyConfig(HotkeyAction.TOGGLE_SEND, "<ctrl>+<shift>+s", "Toggle send translation"),
    HotkeyConfig(HotkeyAction.TOGGLE_ALL, "<ctrl>+<shift>+a", "Toggle all translation"),
]


class HotkeyManager:
    def __init__(self):
        self.callbacks = {}
        self.hotkeys = {}
        self.listener = None
        self._running = False

    def register(self, action, callback):
        self.callbacks[action] = callback

    def start(self, hotkey_configs=None):
        if self._running:
            return
        configs = hotkey_configs or DEFAULT_HOTKEYS
        hotkey_map = {}
        for config in configs:
            if config.action in self.callbacks:
                hotkey_map[config.key_combo] = self._make_handler(config.action)
                self.hotkeys[config.key_combo] = config.action
        if not hotkey_map:
            return
        try:
            self.listener = keyboard.GlobalHotKeys(hotkey_map)
            self.listener.start()
            self._running = True
        except Exception as e:
            logger.error(f"Hotkey listener failed: {e}")

    def _make_handler(self, action):
        def handler():
            if action in self.callbacks:
                try:
                    self.callbacks[action]()
                except Exception as e:
                    logger.error(f"Hotkey callback error: {e}")
        return handler

    def stop(self):
        if self.listener and self._running:
            self.listener.stop()
            self._running = False

    def is_running(self):
        return self._running


hotkey_manager = HotkeyManager()
