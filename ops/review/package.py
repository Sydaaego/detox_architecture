"""Create a minimal, synthetic-only review bundle. Never include a live test-results folder."""
from pathlib import Path
import hashlib,io,sys,tarfile,subprocess
root=Path(__file__).resolve().parents[2]
web=root/'web'
subprocess.run([sys.executable,'plans/evidence/2026-12-18/verify.py'],cwd=root,check=True)
paths=subprocess.check_output(['git','ls-files','-co','--exclude-standard','web'],cwd=root,text=True).splitlines()
files={}
for name in sorted(set(paths)):
    path=Path(name).relative_to('web')
    if path.parts[0] in ('tests','scripts') and str(path) not in ('scripts/beta.mjs','tests/beta-browser.mjs'):
        continue
    if str(path).endswith('.test.ts') or str(path)=='README.md':
        continue
    assert not (web/path).is_symlink()
    assert not set(path.parts).intersection({'test-results','.next','node_modules','.git'})
    assert not path.name.startswith('.env')
    files[str(path)]=(web/path).read_bytes()
files['review.grants.sql']=(root/'deploy/grants.sql').read_bytes()
# Keep the regular Next server bound to the container loopback. Only the test
# gateway gets a Unix listener, protected by a root-only parent on the host.
path='tests/beta-browser.mjs'
source=files[path].decode()
changes=[
    ("origin='http://127.0.0.1:'+await port()", "origin='http://127.0.0.1:45831'"),
    ("server.listen(Number(new URL(origin).port),'127.0.0.1')", "process.umask(0o077);server.listen('/bridge/review.sock')"),
    ("  await cp('public','.next/standalone/public',{recursive:true});", ""),
    ("  await cp('.next/static','.next/standalone/.next/static',{recursive:true});",""),
    ("HILING_BUILD:'beta-browser'", "HILING_BUILD:'4bb786a331df-preview'"),
    ("const panel='test-results/beta/open-local.html';","const panel='/bridge/operator.html';")
]
for old,new in changes:
    if source.count(old)!=1: raise RuntimeError('Review source changed')
    source=source.replace(old,new)
files[path]=source.encode()
files['Dockerfile']+=b"""
FROM build AS review
COPY review.grants.sql /deploy/grants.sql
RUN cp -R public .next/standalone/public && cp -R .next/static .next/standalone/.next/static && mkdir -p /app/test-results /bridge
ENV HOME=/tmp
USER node
CMD ["node","tests/beta-browser.mjs","--preview"]
"""
out=Path(sys.argv[1])
with tarfile.open(out,'x') as tar:
    for name,data in sorted(files.items()):
        member=tarfile.TarInfo(name)
        member.size=len(data)
        member.mode=0o644
        tar.addfile(member,io.BytesIO(data))
print(len(files),'files, SHA256',hashlib.sha256(out.read_bytes()).hexdigest())
