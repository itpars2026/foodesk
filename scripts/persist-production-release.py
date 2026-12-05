#!/usr/bin/env python3
"""Atomically persist production release image references."""

import os
import re
import stat
import sys
import tempfile
from pathlib import Path

if len(sys.argv) != 3:
    raise SystemExit(
        "Usage: persist-production-release.py ENV_FILE SHA"
    )

path = Path(sys.argv[1])
sha = sys.argv[2]

if not re.fullmatch(r"[a-f0-9]{40}", sha):
    raise SystemExit("Invalid release SHA")

if not path.is_file() or path.is_symlink():
    raise SystemExit("Invalid environment file")

values = {
    "BACKEND_IMAGE_REPOSITORY":
        "ghcr.io/itpars2026/foodesk-backend",
    "FRONTEND_IMAGE_REPOSITORY":
        "ghcr.io/itpars2026/foodesk-frontend",
    "BACKEND_IMAGE_TAG": sha,
    "FRONTEND_IMAGE_TAG": sha,
}

original = path.read_text()
metadata = path.stat()

lines = []

for line in original.splitlines():
    match = re.match(
        r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=",
        line,
    )

    if match and match.group(1) in values:
        continue

    lines.append(line)

lines.append("")

for key, value in values.items():
    lines.append(f"{key}={value}")

fd, temporary = tempfile.mkstemp(
    prefix=".env-release-",
    dir=path.parent,
)

try:
    with os.fdopen(fd, "w") as handle:
        current = os.fstat(handle.fileno())

        if (current.st_uid, current.st_gid) != (
            metadata.st_uid, metadata.st_gid
        ):
            os.fchown(
                handle.fileno(),
                metadata.st_uid,
                metadata.st_gid,
            )

        os.fchmod(handle.fileno(), stat.S_IMODE(metadata.st_mode))
        handle.write("\n".join(lines) + "\n")
        handle.flush()
        os.fsync(handle.fileno())

    os.replace(temporary, path)

    directory_fd = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(directory_fd)
    finally:
        os.close(directory_fd)

finally:
    if os.path.exists(temporary):
        os.unlink(temporary)

print("PRODUCTION_RELEASE_PERSISTED=" + sha)
