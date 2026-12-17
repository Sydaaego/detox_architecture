#!/usr/bin/env python3
"""Preview or add project documentation without overwriting existing artifacts."""
from __future__ import annotations

import argparse
from datetime import date
from pathlib import Path
import re
import sys

TEMPLATE_ROOT = Path(__file__).resolve().parents[1] / 'assets' / 'project-template'
WEB_FILES = {'DESIGN.md', 'DESIGN-CONTRACT.md', 'UX-SCREENS.md', 'CONTENT.md'}


def no_symlink_components(path: Path) -> None:
    for part in (path, *path.parents):
        if part.is_symlink():
            raise ValueError(f'Refusing a symbolic-link path: {part}')
        if part != path and part.exists() and not part.is_dir():
            raise ValueError(f'An ancestor is not a directory: {part}')


def pick_docs(root: Path, supplied: str | None) -> Path:
    if supplied is not None:
        value = Path(supplied)
        if value.is_absolute() or '..' in value.parts:
            raise ValueError('--docs-dir must stay inside the project root')
        return value
    choices = [Path(x) for x in ('docs', 'hermes-site') if (root / x).is_dir()]
    if (root / 'ARCHITECTURE.md').is_file() or (root / 'DECISIONS.md').is_file():
        choices.append(Path('.'))
    if len(choices) > 1:
        raise ValueError('Multiple documentation roots found; pass --docs-dir explicitly')
    return choices[0] if choices else Path('docs')


def plan(root: Path, docs: Path, name: str, day: str, profile: str, claude: bool):
    result = []
    docs_text = docs.as_posix()
    from_plans = '..' if docs_text == '.' else '../' + docs_text
    variables = {
        'PROJECT_NAME': name, 'PROJECT_ROOT': str(root), 'DATE': day,
        'DOCS_DIR': docs_text, 'DOCS_FROM_PLANS': from_plans,
    }
    for source in sorted(TEMPLATE_ROOT.rglob('*')):
        if not source.is_file():
            continue
        rel = source.relative_to(TEMPLATE_ROOT)
        if rel.name == 'CLAUDE.md' and not claude:
            continue
        if rel.name in WEB_FILES and profile != 'web':
            continue
        parts = rel.parts
        target = root / (docs / Path(*parts[1:]) if parts[0] == '__DOCS__' else rel)
        no_symlink_components(target)
        if not target.resolve().is_relative_to(root):
            raise ValueError(f'Target escapes project root: {target}')
        if target.exists() and not target.is_file():
            raise ValueError(f'Expected file target, found a directory: {target}')
        content = source.read_text(encoding='utf-8')
        for key, val in variables.items():
            content = content.replace('{{' + key + '}}', val)
        if re.search(r'\{\{[A-Z_]+\}\}', content):
            raise ValueError(f'Unexpanded template value: {source}')
        if rel.as_posix() == '__DOCS__/STATUS.md':
            history = '../ИСТОРИЯ/' if docs_text != '.' else 'ИСТОРИЯ/'
            if len(docs.parts) > 1:
                history = '../' * len(docs.parts) + 'ИСТОРИЯ/'
            content = content.replace('../ИСТОРИЯ/', history)
        if rel.as_posix() == '__DOCS__/WORKFLOW.md':
            incoming = '../' * (0 if docs_text == '.' else len(docs.parts)) + 'source/incoming/'
            content = content.replace('../source/incoming/', incoming)
        if rel.as_posix() == '__DOCS__/STRATEGY.md':
            plans = '../' * (0 if docs_text == '.' else len(docs.parts)) + 'plans/'
            content = content.replace('../plans/', plans)
        result.append((target, content, target.exists()))
    targets = [x[0] for x in result]
    if len(set(targets)) != len(targets):
        raise ValueError('Template target collision')
    return result


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('project_root', type=Path)
    p.add_argument('--name')
    p.add_argument('--docs-dir', help='Existing or new relative documentation directory; . is supported')
    p.add_argument('--profile', choices=('core', 'web'), default='core')
    p.add_argument('--claude', action='store_true', help='Add CLAUDE.md pointing at AGENTS.md')
    p.add_argument('--date', default=date.today().isoformat(), help='Project date in YYYY-MM-DD; pass user timezone date')
    p.add_argument('--apply', action='store_true', help='Create missing files; default is read-only preview')
    args = p.parse_args()
    try:
        date.fromisoformat(args.date)
        raw_root = args.project_root.absolute()
        no_symlink_components(raw_root)
        root = raw_root.resolve()
        if root.exists() and not root.is_dir():
            raise ValueError('Project root is not a directory')
        docs = pick_docs(root, args.docs_dir)
        entries = plan(root, docs, args.name or root.name, args.date, args.profile, args.claude)
        # Build and validate the complete plan before any writes.
        for target, _, exists in entries:
            print(('KEEP ' if exists else 'ADD  ') + str(target.relative_to(root)))
        if not args.apply:
            print('Preview only; no files changed. Pass --apply to add missing files.')
            return 0
        for target, content, existed in entries:
            if existed:
                continue
            no_symlink_components(target)
            target.parent.mkdir(parents=True, exist_ok=True)
            # Exclusive creation also preserves a file created after planning.
            try:
                with target.open('x', encoding='utf-8') as stream:
                    stream.write(content)
            except FileExistsError:
                print('KEEP concurrent file: ' + str(target))
        print('Created missing documentation. Existing files preserved; content still requires project research.')
        return 0
    except (ValueError, OSError) as exc:
        print(f'Error: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
