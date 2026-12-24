"""Compile the Python files of a new release that the previous one used, before the upgrade stops anything.

OMA keeps bytecode under the Agent's home, by source path, so a new release starts with none and its first start takes
about twice as long. Arguments: PREFIX PREVIOUS_RELEASE NEW_RELEASE. Only speed depends on this: every problem is skipped.
"""
import importlib.util
import os
import pathlib
import py_compile
import re
import sys

prefix, previous, new = map(pathlib.Path, sys.argv[1:4])
sys.pycache_prefix = str(prefix)
os.umask(0o077)
os.nice(10)  # The previous release is still working.
used = prefix / previous.relative_to("/")
# The bundled interpreter's folder names its exact version, which a release can change.
interpreter = next((path.name for path in sorted((new / "tools").glob("python-*")) if path.is_dir()), None)
compiled = 0
for cached in used.rglob(f"*.{sys.implementation.cache_tag}.pyc"):
    relative = str(cached.relative_to(used).with_name(cached.name.split(".")[0] + ".py"))
    if interpreter:
        relative = re.sub(r"^tools/python-[^/]+", lambda _: f"tools/{interpreter}", relative)
    source = new / relative
    try:
        if source.is_file() and not os.path.exists(importlib.util.cache_from_source(str(source))):
            py_compile.compile(str(source), doraise=True)
            compiled += 1
    except (OSError, ValueError, py_compile.PyCompileError):
        continue
print(compiled)
