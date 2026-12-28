import {describe,it,expect,afterEach} from 'vitest';
import {readFileSync} from 'node:fs';
import Papa from 'papaparse';
import {csv,csvCell,datasetCsv,chartCsv,widgetCsv} from '../frontend/export';
import {parseCSV,convertTable,type Format} from '../frontend/import';
import {statistics,pearson,filterRows,transform} from '../frontend/data-engine';
import {chartData} from '../frontend/chart-engine';
import {executeQuery} from '../frontend/query-engine';
import {t,format,setMessages} from '../frontend/i18n';
const manifest=JSON.parse(readFileSync('fixtures/demo/manifest.json','utf8'));
function load(name:string){const def=manifest.find((d:any)=>d.name===name);const raw=parseCSV(readFileSync(`fixtures/demo/${name}.csv`,'utf8'));
 const formats:Format[]=def.columns.map((c:string[])=>({type:c[1],decimal:'.',thousands:'',dateFormat:'ISO'}));
 return convertTable(raw,formats,def.title,true).dataset;
}
afterEach(()=>setMessages({}));
describe('safe complete exports',()=>{
 it.each(['=1+1','+SUM(A1)','-text','@function',' \t=1','\r@x','\n+1','\tordinary'])('escapes formula text %j',value=>expect(csvCell(value)).toBe('"\''+value+'"'));
 it('preserves true negative numbers, zero, boolean, Unicode and quotes',()=>{
  const content=csv(['Код','Износ','Белешка'],[['001',-20,'кирилица, "цитат"\nвтор ред'],['002',0,null],['003',true,'@x']]);
  expect(content.startsWith('\ufeff')).toBe(true);
  const rows=Papa.parse<string[]>(content).data;
  expect(rows[1]).toEqual(['001','-20','кирилица, "цитат"\nвтор ред']);
  expect(rows[2]).toEqual(['002','0','']);expect(rows[3][2]).toBe("'@x");
 });
 it('exports the entire filtered subset instead of a table page',()=>{
  const d=load('sales');d.rows=Array.from({length:65},(_,i)=>({...d.rows[i%6],c_3:i}));
  const q=executeQuery(d,{filters:[{columnId:'c_3',op:'range',min:10,max:50}]});
  const rows=Papa.parse<string[]>(datasetCsv(d,q.indices),{skipEmptyLines:true}).data;
  expect(rows).toHaveLength(42);expect(rows[1][2]).toBe('10');expect(rows.at(-1)![2]).toBe('50');
 });
 it('exports full scatter results even when the canvas is sampled',()=>{
  const d=load('companies');d.rows=Array.from({length:2001},(_,i)=>({...d.rows[0],c_3:i,c_4:i*2}));
  const r=chartData(d,d.rows,{type:'scatter',x:'c_3',y:'c_4',title:'Test',reduction:'sample'});
  expect(r.display).toHaveLength(1000);expect(Papa.parse(chartCsv(r),{skipEmptyLines:true}).data).toHaveLength(2002);
 });
 it('exports zero filtered rows with stable headers',()=>expect(Papa.parse(datasetCsv(load('sales'),[]),{skipEmptyLines:true}).data).toHaveLength(1));
 it('exports aggregate values at source precision and histogram boundaries',()=>{
  const d=load('sales'),r=chartData(d,d.rows,{type:'histogram',x:'c_3',bins:2,title:'Histogram'});
  const rows=Papa.parse<string[]>(chartCsv(r),{skipEmptyLines:true}).data;
  expect(rows[1].slice(2)).toEqual(['3','3','3','100','350','false']);expect(rows[2].slice(2)).toEqual(['3','3','3','350','600','true']);
 });
});
describe('independent golden values across three schemas',()=>{
 it('sales totals, categories, median and sample SD',()=>{
  const d=load('sales'),s=statistics(d.rows.map(r=>r.c_3));
  expect(s.sum).toBe(2100);expect(s.mean).toBe(350);expect(s.median).toBe(350);expect(s.stddev).toBeCloseTo(Math.sqrt(35000),10);
  expect(chartData(d,d.rows,{type:'bar',x:'c_2',aggregation:{op:'sum',columnId:'c_3'},title:'Totals'}).points.map(p=>p.y)).toEqual([900,1200]);
 });
 it('company revenue and employees',()=>{
  const d=load('companies'),s=statistics(d.rows.map(r=>r.c_3));expect(s.sum).toBe(180);expect(s.mean).toBe(30);expect(s.median).toBe(25);
  const p=pearson(d.rows,'c_3','c_4');expect(p.r).toBeCloseTo(1,12);expect(p.n).toBe(6);
  expect(chartData(d,d.rows,{type:'line',x:'c_2',aggregation:{op:'sum',columnId:'c_3'},title:'Years'}).points.map(p=>p.y)).toEqual([30,60,90]);
 });
 it('tourism monthly filter and region totals',()=>{
  const d=load('tourism'),s=statistics(d.rows.map(r=>r.c_3));expect(s.sum).toBe(810);expect(s.median).toBe(135);expect(s.min).toBe(80);expect(s.max).toBe(200);
  const rows=filterRows(d,[{columnId:'c_2',op:'range',min:'2025-02-01',max:'2025-02-28'}]);expect(statistics(rows.map(r=>r.c_3)).sum).toBe(270);
 });
 it('dirty import preserves IDs and tracks invalid/missing independently',()=>{
  const raw=parseCSV(readFileSync('fixtures/demo/dirty.csv','utf8'));
  const types=['text','category','date','number','text'] as const;
  const c=convertTable(raw,types.map(type=>({type,decimal:'.',thousands:'',dateFormat:'ISO'})),'Dirty',true);
  expect(c.invalidCount).toBe(2);expect(c.dataset.rows[0].c_1).toBe('001');expect(statistics(c.dataset.rows.map(r=>r.c_4)).sum).toBe(180);
  const dedup=transform(c.dataset,{op:'deduplicate',columnIds:[]},'a'.repeat(64));expect(dedup.rows).toHaveLength(5);expect(statistics(dedup.rows.map(r=>r.c_4)).sum).toBe(80);
 });
 it('translates strings and allows positional placeholders to be reordered',()=>{
  setMessages({'Наслов':'Title','%1$s од %2$s':'%2$s total, %1$s selected'});expect(t('Наслов')).toBe('Title');expect(format('%1$s од %2$s',2,6)).toBe('6 total, 2 selected');
 });
});
