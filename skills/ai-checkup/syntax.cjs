const fs=require("node:fs"),ts=require(process.argv[2]),mode=process.argv[3],symbol=process.argv[4], hits=[],miss=[];
for(const f of JSON.parse(fs.readFileSync(0,'utf8'))){
 const src=ts.createSourceFile(f,fs.readFileSync(f,"utf8"),ts.ScriptTarget.Latest,true)
 if(src.parseDiagnostics.length)miss.push(f)
 const visit=n=>{
  const hit=s=>hits.push([f,1+src.getLineAndCharacterOfPosition(n.getStart(src)).line,s])
  if(mode==='map'&&symbol){
   if(ts.isCallExpression(n)){
    let scope=n.parent
    while(scope&&!ts.isFunctionLike(scope))scope=scope.parent
    const name=scope?.name || scope?.parent?.name
    const caller=name&&ts.isIdentifier(name)?name.text:scope?'<anonymous>':'<module>'
    let target=n.expression, parts=[]
    while(ts.isPropertyAccessExpression(target)){
     parts.unshift(target.name.text)
     target=target.expression
    }
    parts.unshift(ts.isIdentifier(target)?target.text:target.kind===ts.SyntaxKind.ThisKeyword?'this':'…')
    if(symbol===caller||symbol===parts.at(-1))hit(caller+' → '+parts.join('.'))
   }
  }else if(mode==='map'){
   if((ts.isImportDeclaration(n)||ts.isExportDeclaration(n))&&n.moduleSpecifier)hit(n.moduleSpecifier.text.split(/[?#]/)[0].slice(0,160))
   if(ts.isCallExpression(n)&&['require','import'].includes(n.expression.getText(src))&&n.arguments[0]&&ts.isStringLiteral(n.arguments[0]))hit(n.arguments[0].text.split(/[?#]/)[0].slice(0,160))
  }else if(ts.isFunctionLike(n)&&n.body){
   const b=n.body
   if(ts.isBlock(b)&&b.statements.length===0)hit('пустая функция')
   if(b.kind===ts.SyntaxKind.TrueKeyword||ts.isBlock(b)&&b.statements.length===1&&ts.isReturnStatement(b.statements[0])&&b.statements[0].expression?.kind===ts.SyntaxKind.TrueKeyword)hit('безусловный успех')
  }else if(ts.isCatchClause(n)&&!n.block.statements.length)hit('пустая обработка ошибки')
  ts.forEachChild(n,visit)
 }
 visit(src)
}
console.log(JSON.stringify({hits,miss}))
