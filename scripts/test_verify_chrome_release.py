"""Offline tests for the upload verifier. Run with python3 scripts/test_verify_chrome_release.py."""
import hashlib
import io
import runpy
import struct
import sys
import tempfile
import unittest
import warnings
import zipfile
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

verifier = runpy.run_path(str(Path(__file__).with_name("verify-chrome-release.py")))


def archive(content=b"{}", duplicate=False):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        z.writestr("manifest.json", content)
        if duplicate:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                z.writestr("manifest.json", content)
    return data.getvalue()


def number(value):
    if value < 128:
        return bytes([value])
    return bytes([128 | (value & 127)]) + number(value >> 7)


def field(index, data):
    return number(index * 8 + 2) + number(len(data)) + data


def packed(key, payload, extension_id=None):
    public = key.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    signed = field(1, extension_id or hashlib.sha256(public).digest()[:16])
    message = b"CRX3 SignedData\0" + struct.pack("<I", len(signed)) + signed + payload
    signature = key.sign(message, padding.PKCS1v15(), hashes.SHA256())
    header = field(2, field(1, public) + field(2, signature)) + field(10000, signed)
    return struct.pack("<4sII", b"Cr24", 3, len(header)) + header + payload


class ReleaseVerification(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key = rsa.generate_private_key(65537, 2048)
        cls.package = archive()
        cls.candidate = packed(cls.key, cls.package)

    def check_package(self, candidate, digest=None):
        with tempfile.TemporaryDirectory() as root:
            old, new, bundle = [Path(root, name) for name in ("old.crx", "new.crx", "new.zip")]
            old.write_bytes(packed(self.key, archive(b'{"version":"0.5.0"}')))
            new.write_bytes(candidate)
            bundle.write_bytes(self.package)
            expected = digest or hashlib.sha256(self.package).hexdigest()
            args = ["verify", str(old), str(new), str(bundle), expected]
            with patch.object(sys, "argv", args), redirect_stdout(io.StringIO()):
                verifier["main"]()

    def test_matching_release(self):
        self.check_package(self.candidate)

    def test_wrong_ci_digest(self):
        with self.assertRaisesRegex(ValueError, "digest"):
            self.check_package(self.candidate, "0" * 64)

    def test_different_upload_key(self):
        with self.assertRaisesRegex(ValueError, "Upload key"):
            self.check_package(packed(rsa.generate_private_key(65537, 2048), self.package))

    def test_inconsistent_signed_id(self):
        with self.assertRaisesRegex(ValueError, "extension ID"):
            self.check_package(packed(self.key, self.package, bytes(16)))

    def test_changed_file(self):
        with self.assertRaisesRegex(ValueError, "contents"):
            self.check_package(packed(self.key, archive(b'{"different":true}')))

    def test_duplicate_file(self):
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            self.check_package(packed(self.key, archive(duplicate=True)))

    def test_truncated_signature_payload(self):
        with self.assertRaises(InvalidSignature):
            self.check_package(self.candidate[:-1])


if __name__ == "__main__":
    unittest.main()
