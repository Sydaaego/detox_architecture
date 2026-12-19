"""Bundle only the app and bootstrap SQL. Never package state or credentials."""
from pathlib import Path
import hashlib,io,sys,tarfile
root=Path(__file__).resolve().parents[2]
files=['deploy/grants.sql','ops/pilot/account.sql','ops/pilot/favorites.sql','ops/pilot/sleep.sql','ops/pilot/trainer.sql','ops/pilot/chat.sql','ops/pilot/labs.sql','ops/pilot/preferences.sql',
       'web/scripts/beta.mjs','web/scripts/pilot.mjs','web/next.config.ts',
       'web/package.json','web/package-lock.json','web/postcss.config.mjs',
       'web/prisma.config.ts','web/tsconfig.json']
for folder in ['web/src','web/public','web/prisma']:
    for path in (root/folder).rglob('*'):
        if not path.is_file() or 'generated' in path.parts or path.name.endswith('.test.ts'):
            continue
        if path.suffix not in {'.ts','.tsx','.css','.sql','.toml','.prisma','.js','.webmanifest','.html','.png','.webp','.woff2'}:
            raise ValueError(path.name)
        files.append(str(path.relative_to(root)))
out=Path(sys.argv[1])
with tarfile.open(out,'x') as tar:
    for name in sorted(files):
        path=root/name
        if path.resolve()!=path: raise ValueError(name)
        data=path.read_bytes()
        info=tarfile.TarInfo(name)
        info.mode=0o600
        info.size=len(data)
        tar.addfile(info,io.BytesIO(data))
print(len(files),'files',hashlib.sha256(out.read_bytes()).hexdigest())
