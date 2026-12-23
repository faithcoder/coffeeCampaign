"""Preserve shared staff credentials during migration. Input is stdin only."""
import hashlib
import hmac
import json
import secrets
import sys

password, encoded = json.load(sys.stdin)
salt, digest = encoded.split(":") if encoded else (secrets.token_hex(16), None)
actual = hashlib.scrypt(
    password.encode(), salt=salt.encode("ascii"), n=32768, r=8, p=3,
    maxmem=64 * 1024 * 1024, dklen=64,
)
if digest is None:
    print(f"{salt}:{actual.hex()}")
else:
    sys.exit(0 if hmac.compare_digest(actual.hex(), digest) else 1)
