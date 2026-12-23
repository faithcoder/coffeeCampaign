"""Exercise the private terminal guard only on the disposable Enhance fixture."""
import os
import pty
import re
import subprocess
import sys

if (os.environ.get("DB_DATABASE") != "enhance_test"
        or not os.environ.get("DB_SOCKET", "").startswith("/tmp/coffee-drill-")
        or os.environ.get("APP_ENV") != "enhance"):
    sys.exit(1)

master, slave = pty.openpty()
with subprocess.Popen(["php", "artisan", "campaign:setup-owner"], stdin=slave,
                      stdout=slave, stderr=slave) as process:
    if process.wait(timeout=15):
        sys.exit(1)
    output = os.read(master, 4096)
    password = re.search(rb"\b[a-f0-9]{48}\b", output)
    if not password:
        sys.exit(1)
    sys.stdout.buffer.write(password.group())
