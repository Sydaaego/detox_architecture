"""Recompute the local candidate fingerprint and check the coverage ledger."""
import hashlib
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parents[3]
files = subprocess.check_output(
    ["git", "ls-files", "-co", "--exclude-standard", "web", "deploy"], cwd=root, text=True
).splitlines()
digest = hashlib.sha256()
for name in sorted(set(files)):
    path = root / name
    if path.is_file():
        value = hashlib.sha256(path.read_bytes()).hexdigest()
        digest.update((name + "\0" + value + "\n").encode())
print("web + deploy SHA256", digest.hexdigest())
ledger = Path(__file__).with_name("README.md").read_text()
if digest.hexdigest() not in ledger:
    raise SystemExit("Working files differ from recorded build")
spec = (root / "plans/acceptance.md").read_text()
tests = re.findall(r"^\| ([A-Z][0-9]{2}) \|", spec, re.M)
rows = re.findall(r"^\| Б-(\d{2}) \| ([A-Z0-9 ]+) \|", ledger, re.M)
actual = [name for _, names in rows for name in names.split()]
if len(tests) != 49 or sorted(tests) != sorted(actual) or [int(n) for n,_ in rows] != list(range(1,13)):
    raise SystemExit("Coverage ledger missing or duplicate IDs")
print("49 unique acceptance criteria mapped in 12 groups. This checks coverage only.")
