from pathlib import Path
import ast, re, json, shutil, subprocess as sp
HOME=Path(__file__).resolve().parent
TS=Path('/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/node_modules/typescript/lib/typescript.js')
JS={'.ts','.tsx','.js','.jsx','.mjs','.cjs','.mts','.cts'}
CODE=JS|{'.py','.rs','.kt','.go','.java','.php','.swift','.rb','.vue','.svelte','.c','.cc','.cpp','.h','.cs','.html','.sql','.sh','.zsh','.dart'}
SKIP={'.git','.svn','.hg','node_modules','.venv','venv','.next','coverage','dist','build','.checkup','.runtime','__pycache__','.cache','.turbo','.pytest_cache','.mypy_cache','.ruff_cache','target','.gradle','.idea','.DS_Store','.nuxt'}
def files(root):
    import os
    def fail(e):raise e
    for p,dirs,items in os.walk(root,onerror=fail):
        p=Path(p)
        dirs[:]=sorted(d for d in dirs if d not in SKIP and not (p/d).is_symlink())
        for f in sorted(items):
            q=p/f
            if f not in SKIP and q.is_file() and not q.is_symlink():yield q

def python_calls(tree,symbol):
    class Calls(ast.NodeVisitor):
        caller='<module>'
        def visit_FunctionDef(self,node):
            parent=self.caller
            self.caller=node.name
            for stmt in node.body:self.visit(stmt)
            self.caller=parent
        visit_AsyncFunctionDef=visit_FunctionDef
        def visit_Call(self,node):
            f=node.func
            if isinstance(f,(ast.Name,ast.Attribute)):
                name=f.id if isinstance(f,ast.Name) else f.attr
                if symbol in (name,self.caller):
                    parts=[]
                    while isinstance(f,ast.Attribute):
                        parts.append(f.attr)
                        f=f.value
                    parts.append(f.id if isinstance(f,ast.Name) else '…')
                    hits.append((node.lineno,self.caller+' → '+'.'.join(reversed(parts))))
            self.generic_visit(node)
    hits=[]
    Calls().visit(tree)
    return hits

def inspect(root,mode,symbol=None):
    hits=[];js=[];count=0;miss=[];docs=[];unsupported=set()
    for path in files(root):
        # Keep support files in project snapshots, separate from application scans.
        if HOME.parent == root/'skills' and path.is_relative_to(HOME.parent):
            continue
        rel=str(path.relative_to(root))
        ext=path.suffix.lower()
        if path.name.upper() in {'README.MD','AGENTS.MD','PRD.MD','STATUS.MD','TODO.MD','DECISIONS.MD','FEEDBACK.MD','STRATEGY.MD','ARCHITECTURE.MD','INCOMING.MD'}:docs.append(rel)
        if not ext:
            with path.open('rb') as stream:first=stream.readline(180)
            if first.startswith(b'#!') and b'python' in first:ext='.py'
        if ext not in CODE or path.name.endswith(('.min.js','.d.ts')):continue
        if path.stat().st_size>1500000:miss.append(rel);continue
        try:s=path.read_text(encoding='utf8')
        except UnicodeError:miss.append(rel);continue
        count+=1
        if ext in JS:js.append(rel)
        elif ext!='.py':unsupported.add(ext)
        if mode!='map':
            for n,line in enumerate(s.splitlines(),1):
                m=re.search(r'\b(TODO|FIXME|STUB|MOCK|PLACEHOLDER|заглушк\w*)\b|not implemented|не реализован\w*',line,re.I)
                if m:hits.append([rel,n,'маркер '+m.group()[:25]])
        if ext!='.py':continue
        try:tree=ast.parse(s)
        except (ValueError,SyntaxError):miss.append(rel);continue
        if symbol:
            hits.extend([rel,n,msg] for n,msg in python_calls(tree,symbol))
            continue
        for node in ast.walk(tree):
            if mode=='map':
                if isinstance(node,ast.Import):hits.append([rel,node.lineno,', '.join(a.name for a in node.names)])
                if isinstance(node,ast.ImportFrom):hits.append([rel,node.lineno,'.'*node.level+(node.module or ', '.join(a.name for a in node.names))])
            elif isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)):
                b=node.body
                if ast.get_docstring(node) is not None:b=b[1:]
                if not b or len(b)==1 and (isinstance(b[0],ast.Pass) or isinstance(b[0],ast.Expr) and isinstance(b[0].value,ast.Constant) and b[0].value.value is Ellipsis or isinstance(b[0],ast.Return) and isinstance(b[0].value,ast.Constant) and b[0].value.value is True):
                    hits.append([rel,node.lineno,'проверить тело '+node.name])
            elif isinstance(node,ast.Raise) and node.exc and 'NotImplementedError' in ast.unparse(node.exc):
                hits.append([rel,node.lineno,'NotImplementedError'])
    engines=['Python ast','текст']
    if js and TS.is_file() and shutil.which('node'):
        p=sp.run(['node',HOME/'syntax.cjs',TS,mode,symbol or ''],input=json.dumps(js),text=True,cwd=root,capture_output=True)
        if p.returncode:miss.extend(js)
        else:
            data=json.loads(p.stdout);hits.extend(data['hits']);miss.extend(data['miss']);engines.append('TypeScript AST')
    elif js:miss.extend(js)
    print('Проверено исходников',count,'·',', '.join(engines),'· кандидатов' if mode!='map' else '· вызовов' if symbol else '· импортов',len(hits))
    if mode=='map' and not symbol:print('Для поиска вызовов используйте check map ИМЯ_ФУНКЦИИ')
    if symbol:print('Статические совпадения по имени. Проверьте одноимённые функции, псевдонимы и динамические вызовы отдельно.')
    print('Документы',', '.join(docs[:36]) or 'типовые имена не найдены')
    for f,n,msg in sorted(hits)[:100]:print(f'{f}:{n}  {msg}')
    if len(hits)>100:print('Не показано',len(hits)-100,'· сузьте папку')
    if unsupported:print('Без разбора дерева',', '.join(sorted(unsupported)))
    if miss:print('Пропуски разбора',len(miss),miss[:16])
    if not count:print('Нет поддерживаемых исходников. Приёмка не проводилась.')
    return len(hits)
