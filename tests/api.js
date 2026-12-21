'use strict';
const {assert,fs,vm,env,props,source}=require('./harness');
env.instalarProjeto();
const token=env.entrar({usuario:'admin',senha:'senha-inicial-supersegura'}).token;
const db=env.db_(),base='BASE_SAP_20261203023105_111111',rodadas=base.replace('BASE','RODADAS');
env.sh_('BASE_ESTOQUE').setName(base);
db.insertSheet('BASE_ESTOQUE');
env.sh_('AUDITORIA');
db.getSheetByName('RODADAS').setName(rodadas);
db.insertSheet('RODADAS');
assert.throws(()=>env.sh_('BASE_ESTOQUE'),/referência ativa/);
props.set('SAP_SNAPSHOT_ATIVO',JSON.stringify({base,rodadas}));
assert.equal(env.verificarInventario_().base,base);
props.delete('INVENTARIO_MODO');
assert.throws(()=>env.limparDadosTeste({token,confirmacao:'APAGAR TESTES'}),/Modo/);
props.set('INVENTARIO_MODO','TESTE');
const sap=source.getSheetByName('Data');
sap.rows.pop();
const n=db.getSheets().length;
const dto={token,assinatura:env.previsualizarAtualizacaoSAP({token}).assinatura,confirmacao:'ATUALIZAR BASE SAP'};
env.rejectBatch=true;
assert.throws(()=>env.atualizarBaseSAP(dto),/não confirmada/);
assert.equal(env.table_('BASE_ESTOQUE').length,4);
env.rejectBatch=false;
env.atualizarBaseSAP(dto);
assert.equal(env.table_('BASE_ESTOQUE').length,3);
assert.equal(env.table_('RODADAS').length,1);
assert.equal(db.getSheets().length,n);
assert.equal(db.getSheetByName('BASE_ESTOQUE').getLastRow(),0);
env.rejectBatch=true;
assert.throws(()=>env.iniciarInventarioOficial({token,confirmacao:'INICIAR INVENTARIO OFICIAL'}),/não confirmada/);
assert.equal(env.modoOperacao_(),'TESTE');
env.rejectBatch=false;
env.iniciarInventarioOficial({token,confirmacao:'INICIAR INVENTARIO OFICIAL'});
props.set('INVENTARIO_MODO','TESTE');
assert.equal(env.modoOperacao_(),'OFICIAL');
const src=fs.readFileSync(__dirname+'/../apps-script/Bridge.html','utf8')
 .split('<script>')[1].split('</script>')[0].replace('<?!= originJson ?>','"https://example.org"').replace('<?!= channelJson ?>','"canal-local-123"');
const replies=[],top={postMessage:d=>replies.push(d)};
let handler;
const run={withSuccessHandler(fn){this.success=fn;return this},withFailureHandler(fn){this.fail=fn;return this},ping(){this.success(env.ping())}};
const context={window:{top,addEventListener:(name,fn)=>handler=fn},google:{script:{run}}};
vm.runInNewContext(src,context);
const methods=vm.runInNewContext('Array.from(METHODS)',context);
for(const method of methods){
  assert.equal(typeof env[method],'function');
  if(!['ping','entrar'].includes(method))assert.throws(()=>env[method]({}),/Sessão/,method);
}
function call(method,payload={},origin='https://example.org'){
  handler({source:top,origin,data:{app:'inventario-sap',channel:'canal-local-123',type:'request',id:'chave-local-123',method,payload}});
}
call('ping',{},'https://outra.example.org');assert.equal(replies.length,1);
call('ping');assert.equal(replies.at(-1).result.versao,'2.1');
call('backupInventario_');assert.equal(replies.at(-1).ok,false);
call('ping',{text:'a'.repeat(16000)});assert.equal(replies.at(-1).ok,false);
console.log('OK',methods.length,'métodos, origem, tamanho, referências SAP, lote rejeitado e proteção oficial');
