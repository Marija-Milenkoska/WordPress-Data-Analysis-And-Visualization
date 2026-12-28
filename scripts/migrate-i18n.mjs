// One-time, idempotent codemod. Review the generated source; it is not a runtime translator.
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {parse} from '@babel/parser';
import traverseModule from '@babel/traverse';
import generateModule from '@babel/generator';
import * as b from '@babel/types';
const traverse=traverseModule.default ?? traverseModule,generate=generateModule.default ?? generateModule;
for(const name of await readdir('frontend')) {
 if(!/\.tsx?$/.test(name)||name==='i18n.ts')continue;
 const path='frontend/'+name;let source=await readFile(path,'utf8');
 source=source.replace(/const t = \(s: string\) => __\(s, "datascope-wp"\);\r?\n/g,'');
 const ast=parse(source,{sourceType:'module',plugins:['typescript','jsx']});
 const call=value=>b.callExpression(b.identifier('t'),[b.stringLiteral(value)]);
 traverse(ast,{
  JSXText(p){const text=p.node.value.replace(/\s+/g,' ').trim();if(text&&/[\p{L}]/u.test(text)){p.replaceWith(b.jsxExpressionContainer(call(text)));p.skip();}},
  JSXAttribute(p){if(['aria-label','title','placeholder','alt'].includes(p.node.name.name)&&b.isStringLiteral(p.node.value)){p.node.value=b.jsxExpressionContainer(call(p.node.value.value));p.skip();}},
  StringLiteral(p){if(!/[А-Яа-яЃѓЌќЉљЊњЅѕЈј]/u.test(p.node.value))return;
   if(p.parentPath.isCallExpression()&&['t','format','__'].includes(p.parent.callee.name))return;
   if(p.parentPath.isJSXAttribute()||p.parentPath.isTSLiteralType()||(p.parentPath.isObjectProperty()&&p.key==='key'))return;
   p.replaceWith(call(p.node.value));p.skip();},
  TemplateLiteral(p){if(!p.node.quasis.some(q=>/[А-Яа-яЃѓЌќЉљЊњЅѕЈј]/u.test(q.value.cooked??'')))return;
   const message=p.node.quasis.map((q,i)=>(q.value.cooked??'').replaceAll('%','%%')+(i<p.node.expressions.length?`%${i+1}$s`:'')).join('');
   p.replaceWith(b.callExpression(b.identifier('format'),[b.stringLiteral(message),...p.node.expressions]));p.skip();}
 });
 if(!ast.program.body.some(n=>b.isImportDeclaration(n)&&n.source.value==='./i18n'))ast.program.body.unshift(b.importDeclaration(['t','format'].map(n=>b.importSpecifier(b.identifier(n),b.identifier(n))),b.stringLiteral('./i18n')));
 // Keep non-UI demo CSV bytes out of the translation catalog.
 traverse(ast,{CallExpression(p){if(p.node.callee.name==='t'&&p.node.arguments[0]?.type==='StringLiteral'&&p.node.arguments[0].value.includes('\n')&&p.node.arguments[0].value.includes(',')){p.replaceWith(p.node.arguments[0]);p.skip();}},StringLiteral(p){delete p.node.extra;}});
 // JSX expressions do not receive the whitespace that JSX text previously had.
 traverse(ast,{JSXElement(p){const next=[]; for(const child of p.node.children){const previous=next.at(-1);const isMessage=n=>b.isJSXExpressionContainer(n)&&b.isCallExpression(n.expression)&&n.expression.callee.name==='t';const isSpace=n=>b.isJSXText(n)&&/^\s*$/.test(n.value)||b.isJSXExpressionContainer(n)&&b.isStringLiteral(n.expression)&&/^\s*$/.test(n.expression.value);if(previous&&!isSpace(previous)&&!isSpace(child)&&(isMessage(previous)||isMessage(child)))next.push(b.jsxExpressionContainer(b.stringLiteral(' ')));next.push(child);}p.node.children=next;}});
 await writeFile(path,generate(ast,{retainLines:false,jsescOption:{minimal:true}},source).code+'\n');
}
