"""Verify local Chrome-packed RSA CRX3 files against a trusted older release and CI ZIP.

Requires Python 3 and cryptography. This checks Keyvault's local upload format,
not Web Store distribution packages with multiple proofs. No private key needed.
"""
import argparse
import hashlib
import io
import struct
import zipfile
from pathlib import Path

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa


def varint(stream):
    value = 0
    for shift in range(0, 64, 7):
        byte = stream.read(1)
        if not byte:
            raise ValueError("Truncated CRX header")
        value |= (byte[0] & 127) << shift
        if byte[0] < 128:
            return value
    raise ValueError("Invalid CRX header integer")


def fields(data):
    stream = io.BytesIO(data)
    result = {}
    while stream.tell() < len(data):
        number, wire = divmod(varint(stream), 8)
        size = varint(stream)
        if not number or wire != 2 or number in result or size > len(data) - stream.tell():
            raise ValueError("Expected unique length-delimited CRX fields")
        result[number] = stream.read(size)
    return result


def verify(path):
    raw = path.read_bytes()
    magic, version, size = struct.unpack_from("<4sII", raw)
    if (magic, version) != (b"Cr24", 3) or size >= len(raw) - 12:
        raise ValueError("Expected a local CRX3 package")
    header = fields(raw[12:12 + size])
    if set(header) != {2, 10000}:
        raise ValueError("Expected a single RSA proof and signed header")
    proof = fields(header[2])
    signed = header[10000]
    payload = raw[12 + size:]
    key = serialization.load_der_public_key(proof[1])
    if not isinstance(key, rsa.RSAPublicKey):
        raise ValueError("Expected an RSA upload key")
    message = b"CRX3 SignedData\0" + struct.pack("<I", len(signed)) + signed + payload
    key.verify(proof[2], message, padding.PKCS1v15(), hashes.SHA256())
    if fields(signed)[1] != hashlib.sha256(proof[1]).digest()[:16]:
        raise ValueError("Signed extension ID does not match the public key")
    return proof[1], payload


def entries(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        files = {}
        for item in archive.infolist():
            if item.is_dir():
                continue
            if item.filename in files:
                raise ValueError("Duplicate archive entry")
            files[item.filename] = archive.read(item)
        if "manifest.json" not in files:
            raise ValueError("Missing extension manifest")
        return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trusted_crx", type=Path)
    parser.add_argument("candidate_crx", type=Path)
    parser.add_argument("candidate_zip", type=Path)
    parser.add_argument("ci_sha256")
    args = parser.parse_args()
    package = args.candidate_zip.read_bytes()
    if hashlib.sha256(package).hexdigest() != args.ci_sha256.lower():
        raise ValueError("ZIP digest differs from CI")
    previous, _ = verify(args.trusted_crx)
    current, payload = verify(args.candidate_crx)
    if previous != current:
        raise ValueError("Upload key changed")
    files = entries(package)
    if files != entries(payload):
        raise ValueError("CRX contents differ from ZIP")
    print(f"Verified ZIP digest, both CRX3 signatures, upload identity and {len(files)} files")


if __name__ == "__main__":
    main()
