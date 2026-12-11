"""
Suite-wide test isolation.

1. Tests never touch the developer's real data: MEDIA_ROOT and BASE_DIR (which holds the RAG
   vector cache at BASE_DIR/data/vector_cache.json) are redirected to a per-session temp dir,
   and Chroma is pointed at an unreachable port.
2. Tests never make paid OpenAI / Google Vision calls: API keys are blanked so the services use
   their offline fallbacks. Tests that genuinely need live AI are skipped unless
   MEDIVAULT_LIVE_AI_TESTS=1 is set (in which case the real keys from .env are used).
3. Each test starts with an empty cache, so DRF rate-limit counters (anonymous requests are
   capped per minute) and other cached state do not carry over from earlier tests.
"""
import os

import pytest

LIVE_AI = os.environ.get("MEDIVAULT_LIVE_AI_TESTS") == "1"

# Tests whose assertions depend on real OCR / LLM output.
LIVE_AI_ONLY_TESTS = {
    "tests/test_documents.py::TestPhase3DocumentProcessing::test_document_upload_and_ocr_pipeline",
    "tests/test_documents.py::TestPhase3DocumentProcessing::test_zero_config_upload_and_auto_classification",
    "tests/test_documents.py::TestPhase3DocumentProcessing::test_multi_page_exhaustive_extraction_and_audit",
}

os.environ["CHROMA_HOST"] = "127.0.0.1"
os.environ["CHROMA_PORT"] = "1"


def pytest_collection_modifyitems(config, items):
    if LIVE_AI:
        return
    skip_live = pytest.mark.skip(reason="needs live OCR/OpenAI; run with MEDIVAULT_LIVE_AI_TESTS=1")
    for item in items:
        if item.nodeid.replace("\\", "/") in LIVE_AI_ONLY_TESTS:
            item.add_marker(skip_live)


@pytest.fixture(scope="session")
def _isolated_data_root(tmp_path_factory):
    root = tmp_path_factory.mktemp("medivault_test_data")
    (root / "media").mkdir()
    (root / "data").mkdir()
    return root


@pytest.fixture(autouse=True)
def _isolate_external_state(settings, monkeypatch, _isolated_data_root):
    settings.MEDIA_ROOT = str(_isolated_data_root / "media")
    settings.BASE_DIR = _isolated_data_root
    settings.CHROMA_HOST = "127.0.0.1"
    settings.CHROMA_PORT = 1
    if not LIVE_AI:
        # The services fall back to os.environ (populated from .env by django-environ),
        # so blank both the settings and the environment.
        for key in ("OPENAI_API_KEY", "GOOGLE_API_KEY"):
            setattr(settings, key, "")
            monkeypatch.setenv(key, "")
    from django.core.cache import cache
    cache.clear()
    yield
