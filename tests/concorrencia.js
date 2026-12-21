// Banco sintético compartilhado entre processos de execução do Code.gs.
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const {env,props,sheets,assert,crypto,Sheet,Spreadsheet,fs}=require('./harness');
const os=require('node:os'),path=require('node:path');
function save(file,db){fs.writeFileSync(file,JSON.stringify(db.sheets));}
function read(file,db){db.sheets=JSON.parse(fs.readFileSync(file)).map(x=>new Sheet(x.name,x.rows));}
if(isMainThread){
  (async()=>{
    const folder=fs.mkdtempSync(path.join(os.tmpdir(),'contagens-')),file=path.join(folder,'db.json');
    try{
      env.instalarProjeto();
      const token=env.entrar({usuario:'ADMIN',senha:'senha-inicial-supersegura'}).token;
      const usuarios=[];
      for(let i=1;i<=20;i++){
        const usuario='POSTO'+i,senha='senha-local-de-teste';
        env.cadastrarUsuario({token,usuario:{usuario,nome:'Equipe '+i,senha,perfil:'APONTADOR'}});
        usuarios.push(env.entrar({usuario,senha}).token);
      }
      const p=env.consultarProduto({token,codigo:'1000',centro:'1025',deposito:'1'});
      const sample={...p,token:usuarios[0],request_id:crypto.randomUUID(),etiqueta:'999',quantidade:'1',rua:1,zona:2,posicao:'A1',palete:3,primeiro_conferente:'Alice',segundo_conferente:'Bruno',data_contagem:'2026-12-20'};
      assert.throws(()=>env.salvarContagem({...sample,rodada_id:'obsoleta'}),/Rodada mudou/);
      assert.throws(()=>env.salvarContagem({...sample,quantidade:'-1'}),/inválida/);
      env.rejectBatch=true;
      assert.throws(()=>env.salvarContagem(sample),/não confirmada/);
      env.rejectBatch=false;
      assert.equal(env.table_('CONTAGENS').length,0);
      assert.equal(env.table_('AUDITORIA').filter(x=>x.acao==='CONTAGEM_REGISTRADA').length,0);
      const db=env.db_(),base=env.sh_('BASE_ESTOQUE');
      for(let i=0;i<8276;i++)base.rows.push([p.inventario_id||env.activeInventory_().inventario_id,'item'+i,'item'+i,'Teste','UN','1025','1','',1,0,'BRL',0,0,0]);
      save(file,db);
      const shared=new SharedArrayBuffer(12),a=new Int32Array(shared);
      const tasks=usuarios.map((token,i)=>new Promise((resolve,reject)=>{
        const worker=new Worker(__filename,{workerData:{file,shared,config:[...props],sample:{...sample,token},i}});
        worker.on('error',reject);worker.on('message',resolve);
      }));
      const result=await Promise.all(tasks);
      read(file,db);
      const rows=env.table_('CONTAGENS'),log=env.table_('AUDITORIA').filter(x=>x.acao==='CONTAGEM_REGISTRADA');
      assert.equal(rows.length,201);assert.equal(log.length,201);
      for(const field of ['request_id','etiqueta','lancamento_id'])assert.equal(new Set(rows.map(x=>x[field])).size,201);
      assert.equal(new Set(rows.map(x=>x.usuario)).size,20);
      const byId=new Map(rows.map(r=>[r.lancamento_id,r]));
      for(const r of log)assert.equal(JSON.parse(r.detalhes).request_id,byId.get(r.referencia).request_id);
      for(const [i,o] of result.entries())for(const [j,id] of o.ids.entries()){
        assert.equal(byId.get(id).usuario,'POSTO'+(i+1));assert.equal(byId.get(id).quantidade,j+1);
        assert.equal(byId.get(id).etiqueta,String(1000+i*10+j));
      }
      assert.equal(result.filter(r=>r.won).length,1);
      const report=env.exportarConferencia({token});
      assert.equal(report.filter(r=>r[4]==='CONTADO').length,201);
      assert.equal(report.filter(r=>r[4]==='PENDENTE').length,8279);
      const times=result.flatMap(x=>x.times).sort((a,b)=>a-b);
      console.log(JSON.stringify({ambiente:'Node local, Sheets emulado, 8280 itens',usuarios:a[1],fichas:200,reenvios:200,conflitosRecusados:200,disputasMesmaEtiqueta:20,aceitasDisputa:1,persistidas:rows.length,auditorias:log.length,perdas:0,duplicatas:0,p95LocalMs:Math.ceil(times[189])}));
    }finally{fs.rmSync(folder,{recursive:true,force:true});}
  })().catch(e=>{console.error(e);process.exit(1)});
}else{
  const {file,shared,config,sample,i}=workerData,a=new Int32Array(shared);
  props.clear();for(const [k,v] of config)props.set(k,v);
  const id=props.get('DB_SPREADSHEET_ID'),db=new Spreadsheet(id,'Teste',true);sheets.set(id,db);
  env.LockService.getScriptLock=()=>({
    tryLock(ms){
      while(Atomics.compareExchange(a,0,0,1)!==0)if(Atomics.wait(a,0,1,ms)==='timed-out')return false;
      read(file,db);return true;
    },
    releaseLock(){Atomics.store(a,0,0);Atomics.notify(a,0,1);}
  });
  const batch=env.Sheets.Spreadsheets.batchUpdate;
  env.Sheets.Spreadsheets.batchUpdate=(...args)=>{batch(...args);save(file,db);};
  if(Atomics.add(a,1,1)===19){Atomics.store(a,2,1);Atomics.notify(a,2);}
  else Atomics.wait(a,2,0,30000);
  const ids=[],times=[];
  for(let j=0;j<10;j++){
    const d={...sample,request_id:crypto.randomUUID(),quantidade:String(j+1),etiqueta:String(1000+i*10+j),lote:'LT'+j,dispositivo:'posto'+i};
    const begin=performance.now(),saved=env.salvarContagem(d);
    times.push(performance.now()-begin);ids.push(saved.lancamento_id);
    const retry=env.salvarContagem(d);
    assert(retry.duplicado);assert.equal(retry.lancamento_id,saved.lancamento_id);
    assert.throws(()=>env.salvarContagem({...d,quantidade:'100'}),/conflito/);
  }
  let won=false;
  try{env.salvarContagem({...sample,request_id:crypto.randomUUID()});won=true;}
  catch(e){assert.match(e.message,/Etiqueta já lançada/);}
  parentPort.postMessage({ids,times,won});
}
