import importlib.util, unittest
from unittest.mock import patch
from pathlib import Path
spec=importlib.util.spec_from_file_location("spider_worker",Path(__file__).with_name("spider-worker.py"))
worker=importlib.util.module_from_spec(spec); spec.loader.exec_module(worker)

class SpiderPolicyTests(unittest.TestCase):
    def public_resolver(self,*args,**kwargs): return [(None,None,None,None,("8.8.8.8",443))]
    def private_resolver(self,*args,**kwargs): return [(None,None,None,None,("127.0.0.1",443))]
    def test_normalizes_b2_hostname(self):
        self.assertEqual(worker.normalize_b2_endpoint("s3.us-east-005.backblazeb2.com"),"https://s3.us-east-005.backblazeb2.com")
    def test_normalizes_b2_url(self):
        self.assertEqual(worker.normalize_b2_endpoint("https://s3.us-east-005.backblazeb2.com/"),"https://s3.us-east-005.backblazeb2.com")
    def test_rejects_b2_http(self):
        with self.assertRaises(ValueError): worker.normalize_b2_endpoint("http://s3.us-east-005.backblazeb2.com")
    def test_derives_b2_region(self):
        self.assertEqual(worker.b2_region("https://s3.us-west-004.backblazeb2.com"),"us-west-004")
    def test_accepts_allowlisted_https(self):
        self.assertEqual(worker.safe_url("https://media.example/movie.mkv",{"media.example"},self.public_resolver).hostname,"media.example")
    def test_rejects_unlisted_host(self):
        with self.assertRaises(ValueError): worker.safe_url("https://bad.example/a",{"media.example"},self.public_resolver)
    def test_rejects_http(self):
        with self.assertRaises(ValueError): worker.safe_url("http://media.example/a",{"media.example"},self.public_resolver)
    def test_rejects_credentials(self):
        with self.assertRaises(ValueError): worker.safe_url("https://u:p@media.example/a",{"media.example"},self.public_resolver)
    def test_rejects_non_public_destination(self):
        with self.assertRaises(ValueError): worker.safe_url("https://media.example/a",{"media.example"},self.private_resolver)
    def test_rejects_nonstandard_port(self):
        with self.assertRaises(ValueError): worker.safe_url("https://media.example:8443/a",{"media.example"},self.public_resolver)

if __name__=="__main__": unittest.main()
