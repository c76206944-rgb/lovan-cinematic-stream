import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('worker', Path(__file__).with_name('convert-all-mkv.py'))
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class ConversionRules(unittest.TestCase):
    def test_destination_preserves_original(self):
        self.assertEqual(worker.destination('videos/Film.MKV'), 'videos/Film.h264.mp4')
        with self.assertRaises(ValueError):
            worker.destination('r2/videos/Film.mkv')

    def test_resume_skips_finished_files(self):
        items = [{'status': 'verified'}, {'status': 'pending'}, {'status': 'failed', 'attempts': 3}]
        self.assertEqual(worker.pending(items), [items[1]])

    def test_audio_and_duration_must_survive(self):
        source = {'streams': [{'codec_type': 'audio'}], 'format': {'duration': '60'}}
        output = {'streams': [{'codec_type': 'video', 'codec_name': 'h264', 'pix_fmt': 'yuv420p'},
                              {'codec_type': 'audio', 'codec_name': 'aac'}], 'format': {'duration': '60'}}
        self.assertEqual(worker.validate(output, source), 60)
        output['streams'].pop()
        with self.assertRaises(ValueError):
            worker.validate(output, source)
        output['format']['duration'] = '50'
        with self.assertRaises(ValueError):
            worker.validate(output, {'streams': [], 'format': {'duration': '60'}})

    def test_faststart_rejects_media_first(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'file.mp4'
            path.write_bytes(b'\x00\x00\x00\x08moov\x00\x00\x00\x08mdat')
            self.assertTrue(worker.faststart(path))
            path.write_bytes(b'\x00\x00\x00\x08mdat\x00\x00\x00\x08moov')
            self.assertFalse(worker.faststart(path))


if __name__ == '__main__':
    unittest.main()