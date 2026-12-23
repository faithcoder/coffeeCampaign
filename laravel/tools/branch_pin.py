"""Keep branch PIN credentials readable by both runtimes during migration."""
import hashlib
import json
import secrets
import sys

pin, salt = json.load(sys.stdin)
if not salt:
    salt = secrets.token_hex(16)
digest = hashlib.scrypt(pin.encode(), salt=salt.encode("ascii"), n=16384, r=8,
                        p=1, dklen=64, maxmem=64 * 1024 * 1024)
print(f"{salt}:{digest.hex()}")
