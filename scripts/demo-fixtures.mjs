import {mkdir,writeFile} from "node:fs/promises";
const datasets=[
 {name:"sales",title:"СИНТЕТИЧКИ — продажба",columns:[["Датум","date"],["Категорија","category"],["Приход EUR","number"]],rows:Array.from({length:6},(_,i)=>[`2025-${String(i+1).padStart(2,"0")}-01`,i%2?"Бета":"Алфа",(i+1)*100])},
 {name:"companies",title:"СИНТЕТИЧКИ — компании",columns:[["Компанија","category"],["Година","number"],["Приход милиони EUR","number"],["Вработени лица","number"]],rows:[['Алфа',2023,10,100],['Алфа',2024,20,200],['Алфа',2025,30,300],['Бета',2023,20,200],['Бета',2024,40,400],['Бета',2025,60,600]]},
 {name:"tourism",title:"СИНТЕТИЧКИ — туризам",columns:[["Регион","category"],["Месец","date"],["Посетители лица","number"]],rows:[['Север','2025-01-01',100],['Север','2025-02-01',150],['Север','2025-03-01',200],['Југ','2025-01-01',80],['Југ','2025-02-01',120],['Југ','2025-03-01',160]]}
];
await mkdir('fixtures/demo',{recursive:true});
for(const d of datasets){
 const cell=v=>'"'+String(v).replaceAll('"','""')+'"';
 await writeFile(`fixtures/demo/${d.name}.csv`, '\ufeff'+[d.columns.map(c=>c[0]),...d.rows].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n');
}
await writeFile('fixtures/demo/manifest.json',JSON.stringify(datasets,null,2)+'\n');
await writeFile('fixtures/demo/dirty.csv','\ufeffКод,Категорија,Датум,Износ,Белешка\r\n001," Алфа ",2025-01-01,100,"=1+1"\r\n002,Бета,2025-02-30,невалидно,"+SUM(A1:A2)"\r\n003,,2025-03-01,,"@опасно"\r\n001," Алфа ",2025-01-01,100,"=1+1"\r\n004,Бета,2025-04-01,-20,"-текст"\r\n005,Алфа,2025-05-01,0,"ред 1\nред 2, со наводник ""тест"""\r\n');
console.log('Generated three deterministic synthetic CSVs, manifest and dirty fixture.');
