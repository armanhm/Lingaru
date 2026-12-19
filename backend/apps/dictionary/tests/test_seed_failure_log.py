from pathlib import Path

from apps.dictionary.management.commands import seed_dictionary_fr as seed


def test_write_path_is_data_dir_when_writable(monkeypatch, tmp_path):
    monkeypatch.setattr(seed, "FAILURE_LOG_PATH", tmp_path / "failures.log")
    assert seed.failure_log_path_for_write() == tmp_path / "failures.log"


def test_write_path_falls_back_when_data_dir_not_writable(monkeypatch, tmp_path):
    monkeypatch.setattr(seed, "FAILURE_LOG_PATH", tmp_path / "failures.log")
    monkeypatch.setattr(seed, "FALLBACK_FAILURE_LOG_PATH", tmp_path / "tmp" / "failures.log")
    monkeypatch.setattr(seed.os, "access", lambda *_a, **_k: False)
    assert seed.failure_log_path_for_write() == tmp_path / "tmp" / "failures.log"


def test_read_path_prefers_primary_then_fallback(monkeypatch, tmp_path):
    primary = tmp_path / "failures.log"
    fallback = tmp_path / "fallback.log"
    monkeypatch.setattr(seed, "FAILURE_LOG_PATH", primary)
    monkeypatch.setattr(seed, "FALLBACK_FAILURE_LOG_PATH", fallback)
    assert seed.failure_log_path_for_read() == primary
    fallback.write_text("a\n")
    assert seed.failure_log_path_for_read() == fallback
    primary.write_text("b\n")
    assert seed.failure_log_path_for_read() == primary
    assert isinstance(primary, Path)
