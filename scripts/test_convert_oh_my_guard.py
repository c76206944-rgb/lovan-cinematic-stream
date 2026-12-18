import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("converter", Path(__file__).with_name("convert-oh-my-guard.py"))
converter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(converter)

class MigratedSourceTests(unittest.TestCase):
    def test_b2_path(self):
        self.assertEqual(converter.b2_source_key("b2/videos/episode.mkv"), "videos/episode.mkv")
    def test_legacy_r2_path(self):
        self.assertEqual(converter.b2_source_key("r2/videos/episode.mkv"), "videos/episode.mkv")
    def test_legacy_storage_path(self):
        self.assertEqual(converter.b2_source_key("videos/episode.mkv"), "videos/episode.mkv")
    def test_reject_external_path(self):
        with self.assertRaises(ValueError):
            converter.b2_source_key("https://example.com/episode.mkv")

if __name__ == "__main__":
    unittest.main()
