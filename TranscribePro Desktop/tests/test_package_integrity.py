import runpy
from pathlib import Path

import pytest


VERIFY = Path(__file__).resolve().parents[1] / "scripts" / "verify-test-package.py"


@pytest.mark.parametrize("change", ["missing", "extra", "modified"])
def test_core_package_matches_every_module(tmp_path, change):
    verify = runpy.run_path(str(VERIFY))["verify_core_sources"]
    source, bundle = tmp_path / "source", tmp_path / "bundle"
    for root in (source, bundle):
        (root / "nested").mkdir(parents=True)
        (root / "nested/module.py").write_bytes(b"version = 1")
    verify(source, bundle)
    if change == "missing":
        (source / "new.py").write_bytes(b"")
    elif change == "extra":
        (bundle / "stale.py").write_bytes(b"")
    else:
        (bundle / "nested/module.py").write_bytes(b"version = 2")
    with pytest.raises(ValueError, match="Core .*mismatch"):
        verify(source, bundle)
