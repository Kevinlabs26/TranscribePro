"""Keep test imports and settings migrations away from the user's credentials."""
import os
import tempfile
from pathlib import Path


_test_root = Path(__file__).resolve().parents[1] / ".pytest-data"
_test_root.mkdir(exist_ok=True)
_profile = tempfile.TemporaryDirectory(prefix="profile-", dir=_test_root, ignore_cleanup_errors=True)
# Set these before test collection imports config; a fixture would be too late.
os.environ.update(
    TRANSCRIBEPRO_DATA_DIR=_profile.name,
    PYTHON_KEYRING_BACKEND="keyring.backends.null.Keyring",
    PYTHON_DOTENV_DISABLED="1",
    GROQ_API_KEY="",
    GROQ_API_KEYS="[]",
    OPENAI_API_KEY="",
    PROVIDER_PROFILES="[]",
)


def pytest_unconfigure(config):
    assert Path(_profile.name).resolve().is_relative_to(_test_root.resolve())
    _profile.cleanup()
