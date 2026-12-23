"""Temporary Node credential compatibility check. Read only from standard input."""
import hashlib
import hmac
import json
import sys

password, encoded = json.load(sys.stdin)
salt, digest = encoded.split(":")
actual = hashlib.scrypt(
    password.encode(), salt=salt.encode("ascii"), n=32768, r=8, p=3,
    maxmem=64 * 1024 * 1024, dklen=64,
)
sys.exit(0 if hmac.compare_digest(actual.hex(), digest) else 1)
