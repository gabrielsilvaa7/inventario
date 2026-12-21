/** Execute com Node.js 18+: node tests/backend.smoke.test.js
 * Emula APIs básicas do Apps Script para testes de regras, sem conexão com o Drive.
 */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
class Sheet {
  constructor(name='',rows=[]){this.name=name;this.rows=rows.map(r=>r.slice());}
  setName(n){this.name=n;return this;}
  getLastRow(){return this.rows.length;}
  getMaxRows(){return 10000;}
  insertRowsAfter(){return this;}
  getSheetName(){return this.name;}
  getDataRange(){return {getDisplayValues:()=>this.rows.map(r=>r.map(x=>String(x??''))),getValues:()=>this.rows.map(r=>r.slice())};}
  setFrozenRows(){return this;}
  getRange(row,col,n=1,m=1){const self=this;return {
    setValues(values){for(let i=0;i<n;i++){const at=row-1+i;while(self.rows.length<=at)self.rows.push([]);for(let j=0;j<m;j++)self.rows[at][col-1+j]=values[i][j];}return this;},
    setValue(value){return this.setValues([[value]]);},
    clearContent(){for(let i=0;i<n;i++){const at=row-1+i;for(let j=0;j<m;j++)if(self.rows[at])self.rows[at][col-1+j]='';}while(self.rows.length>0&&self.rows[self.rows.length-1].every(x=>x===''||x===undefined))self.rows.pop();return this;},
    getValues(){return Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>self.rows[row-1+i]?.[col-1+j]??''));},
    setBackground(){return this;},setFontWeight(){return this;},setNumberFormat(){return this;}
  };}
}
class Spreadsheet {
  constructor(id,name,init=false){this.id=id;this.name=name;this.sheets=init?[]:[new Sheet('Planilha1')];}
  getSheetByName(n){return this.sheets.find(x=>x.name===n)||null;}
  getSheets(){return this.sheets;}
  insertSheet(n){const x=new Sheet(n);this.sheets.push(x);return x;}
  getId(){return this.id;}
  getUrl(){return 'https://docs.google.com/spreadsheets/d/'+this.id+'/edit';}
}
const header=['CODIGO PRODUTO','DESCRIÇÃO PRODUTO','UNIDADE DE MEDIDA','CENTRO','DEPÓSITO','DESCRIÇÃO DO DEPÓSITO','QUANTIDADE','VALOR','MOEDA','ESTOQUE BLOQUEADO','EM TRANSFERENCIA (CENTRO)','TRANSITO E TE'];
const source=new Spreadsheet('source-sap','SAP',true);source.sheets.push(new Sheet('Data',[header,
 ['1000','Produto A','UN','1025','1','Livre Utilização','10','100,00','BRL','0','0','0'],
 ['2000','Produto KG','KG','1025','1','Livre Utilização','1,250','20,00','BRL','0','0','0'],
 ['3000','Produto ausente','UN','1025','1','Livre Utilização','1','5,00','BRL','0','0','0'],
 ['1000','Produto A','UN','1025','9','Descasado','2','20,00','BRL','0','0','0']
]));
const sheets=new Map([['source-sap',source]]);
const props=new Map([['SAP_SOURCE_ID','source-sap'],['WEB_ORIGIN','https://empresa.github.io'],['ADMIN_USER','ADMIN'],['ADMIN_PASSWORD','senha-inicial-supersegura']]);
const cache=new Map();const logs=[];
const env={
  console,Date,JSON,Math,Map,Set,String,Number,Array,Error,Object,RegExp,
  SpreadsheetApp:{openById:id=>{if(!sheets.has(id))throw Error('planilha desconhecida');return sheets.get(id);},create:name=>{const id='db-'+crypto.randomUUID();const sheet=new Spreadsheet(id,name);sheets.set(id,sheet);return sheet;}},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
  Utilities:{getUuid:()=>crypto.randomUUID(),computeDigest:(_,value)=>Array.from(crypto.createHash('sha256').update(String(value)).digest()).map(b=>b>127?b-256:b),DigestAlgorithm:{SHA_256:'SHA_256'},Charset:{UTF_8:'UTF_8'}},
  LockService:{getScriptLock:()=>({tryLock(){return true},releaseLock(){}})},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
  Logger:{log:x=>logs.push(x)}
};
Sheet.prototype.getSheetId=function(){return this.name};
env.SpreadsheetApp.flush=()=>{};
env.DriveApp={Access:{PRIVATE:1},getFileById:id=>({makeCopy:()=>{
  const c=new Spreadsheet(crypto.randomUUID(),'Backup',true);
  c.sheets=sheets.get(id).sheets.map(s=>new Sheet(s.name,s.rows));
  sheets.set(c.id,c);
  return {getId:()=>c.id,getSharingAccess:()=>1,getEditors:()=>[],getViewers:()=>[]};
}})};
env.Sheets={Spreadsheets:{batchUpdate({requests},id){
  const db=sheets.get(id),next=new Map(db.sheets.map(s=>[s.name,new Sheet(s.name,s.rows)]));
  for(const req of requests){
    const q=req.appendCells||req.updateCells||req.repeatCell||req.appendDimension;
    const loc=q.start||q.range||q,s=next.get(loc.sheetId);
    if(req.repeatCell)s.getRange(loc.startRowIndex+1,1,loc.endRowIndex-loc.startRowIndex,loc.endColumnIndex).clearContent();
    else if(!req.appendDimension) {
      const rows=q.rows.map(r=>r.values.map(c=>c.userEnteredValue?.stringValue??c.userEnteredValue?.numberValue??''));
      s.getRange(req.appendCells?s.getLastRow()+1:loc.rowIndex+1,(loc.columnIndex||0)+1,rows.length,rows[0].length).setValues(rows);
    }
    if(env.rejectBatch)throw Error('Simulação de lote rejeitado');
  }
  for(const s of db.sheets)s.rows=next.get(s.name).rows;
}}};

vm.createContext(env);vm.runInContext(fs.readFileSync(require('node:path').resolve(__dirname,'../apps-script/Code.gs'),'utf8'),env);
function fail(fn,re){assert.throws(fn,re);}
module.exports={assert,fs,vm,crypto,Sheet,Spreadsheet,header,source,sheets,props,cache,logs,env,fail};
