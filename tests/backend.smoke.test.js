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
  LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
  Logger:{log:x=>logs.push(x)}
};
vm.createContext(env);vm.runInContext(fs.readFileSync(require('node:path').resolve(__dirname,'../apps-script/Code.gs'),'utf8'),env);
function fail(fn,re){assert.throws(fn,re);}
const installed=env.instalarProjeto();assert.equal(installed.itens,4);assert.equal(installed.setores,2);
assert(!props.has('ADMIN_PASSWORD'),'a senha do bootstrap deveria ser removida');
assert.throws(()=>env.instalarProjeto(),/já instalado/);
const token=env.entrar({usuario:'admin',senha:'senha-inicial-supersegura'}).token;
assert.equal(env.sessaoAtual({token}).usuario.perfil,'ADMIN');

/* Segurança: limite no backend, além de maxlength do navegador. */
assert.equal(env.textoSeguro_('Maria da Silva','Conferente',2,120,false),'Maria da Silva');
assert.equal(env.textoSeguro_('Etiqueta rasurada — evitar uso','Motivo',5,300,true),
  'Etiqueta rasurada — evitar uso');
for(const dangerous of ['<script>alert(1)</script>','<img src=x onerror=alert(1)>',
  '=HYPERLINK("https://evil.example")','+SUM(A1:A2)','@cmd','-1','Nome\\nInjetado']){
  fail(()=>env.textoSeguro_(dangerous,'Nome',2,120,false),/caracteres não permitidos/);
}
fail(()=>env.textoSeguro_('A'.repeat(121),'Nome',2,120,false),/120 caracteres/);
fail(()=>env.textoSeguro_('','Nome',2,120,false),/entre 2 e 120/);
fail(()=>env.limitarFiltro_('A'.repeat(161),'Busca de materiais',160),/160 caracteres/);
fail(()=>env.integer_('1000000000','Rua'),/999.999.999/);
fail(()=>env.decimalContagem_('1'.repeat(31),'Quantidade Contada'),/limite de 30/);
fail(()=>env.entrar({usuario:'admin',senha:'S'.repeat(129)}),/Usuário ou senha inválidos/);
fail(()=>env.entrar({usuario:'<'+'script>',senha:'senha12345'}),/Usuário ou senha inválidos/);
fail(()=>env.cadastrarUsuario({token,usuario:{
  usuario:'TESTE.SCRIPT',nome:'<img src=x onerror=alert(1)>',senha:'senha-inicial-1234',perfil:'APONTADOR'
}}),/caracteres não permitidos/);
fail(()=>env.cadastrarUsuario({token,usuario:{
  usuario:'TESTE.SENHA',nome:'Nome Teste',senha:'S'.repeat(129),perfil:'APONTADOR'
}}),/entre 10 e 128/);

assert.equal(env.estadoAmbiente({token}).modo,'TESTE');
assert.equal(props.get('INVENTARIO_MODO'),'TESTE');

// O SAP pode exibir "1.106" como separador de milhar. O valor numérico
// subjacente deve entrar como 1106, não como 1.106.
assert.equal(env.decimalSAP_(1106,'SAP'),1106);
assert.equal(env.decimalSAP_('1.106','SAP'),1106,'Fallback para texto brasileiro com milhar');
assert.equal(env.decimalSAP_('12.345,67','SAP'),12345.67);
assert.equal(env.decimalSAP_(1.106,'SAP'),1.106,'Decimal real deve continuar decimal');
assert.equal(env.decimalSAP_('1,250','SAP'),1.25);
assert.equal(env.decimal_('1.106','Quantidade apontada'),1.106,'Parser legado de importação permanece independente');
// Entrada de apontamento agora rejeita todo ponto e outros caracteres.
assert.equal(env.decimalContagem_('1000','Quantidade Contada'),1000);
assert.equal(env.decimalContagem_('1000,250','Quantidade Contada'),1000.25);
assert.equal(env.decimalContagem_('0,5','Quantidade Contada'),0.5);
assert.equal(env.decimalContagem_('0','Quantidade Contada'),0);
for(const invalida of ['1.000','1.000,250','1.5','1,5,2','1 000','1/2','1e3','+100','-100','100,','', ' 100','100 ', 'ABC']){
  fail(()=>env.decimalContagem_(invalida,'Quantidade Contada'),/Quantidade Contada inválida/);
}
assert.equal(env.formatarDatasBR_('2026-12-08'), '08/12/2026');
assert.equal(env.formatarDatasBR_('2026-10-29 / 2026-11-01'),'29/10/2026 / 01/11/2026');

const sapHeader=header.slice();
const brRows=[
  ['000123','Estoque com milhar','UN','1025','1','Estoque','1.106','2.500,75','BRL','0','0','0'],
  ['000124','Estoque decimal','KG','1025','1','Estoque','1,106','2,50','BRL','0','0','0']
];
const brValues=[
  [123,'Estoque com milhar','UN',1025,1,'Estoque',1106,2500.75,'BRL',0,0,0],
  [124,'Estoque decimal','KG',1025,1,'Estoque',1.106,2.5,'BRL',0,0,0]
];
const brSource={getDataRange:()=>({
  getDisplayValues:()=>[sapHeader,...brRows],
  getValues:()=>[sapHeader,...brValues]
})};
const brParsed=env.lerBaseSAP_(brSource,'test-br');
assert.equal(brParsed.registros.length,2);
assert.equal(brParsed.registros.find(x=>x[2]==='000123')[8],1106,
  '1106 formatado como 1.106 deve ficar 1106 no snapshot');
assert.equal(brParsed.registros.find(x=>x[2]==='000123')[9],2500.75);
assert.equal(brParsed.registros.find(x=>x[2]==='000124')[8],1.106,
  'KG com valor numérico decimal verdadeiro não pode ser convertido em 1106');
assert.equal(brParsed.registros[0][2],'000123','Códigos com zeros iniciais preservados');
const sapItem=brParsed.registros.find(x=>x[2]==='000123');
const acuracidadeReal=env.acuracidadeEstoque_(
  [{codigo:sapItem[2],descricao:sapItem[3],um:sapItem[4],centro:sapItem[5],deposito:sapItem[6],quantidade_sap:sapItem[8]}],
  [{codigo:'000123',centro:'1025',deposito:'1',rodada_id:'br-r1',quantidade:1000}],
  [{rodada_id:'br-r1',numero:1,centro:'1025',deposito:'1'}],[]);
assert.equal(acuracidadeReal.percentual,90.4,'1000/1106 = 90,4%, não 90.415,9%');
assert.equal(acuracidadeReal.parcial.percentual,90.4,'O erro de milhar também não deve afetar a acuracidade parcial');
const brText={getDataRange:()=>({
  getDisplayValues:()=>[sapHeader,brRows[0]],
  getValues:()=>[sapHeader,[...brValues[0].slice(0,6),'1.106','2.500,75','BRL',0,0,0]]
})};
assert.equal(env.lerBaseSAP_(brText,'test-raw-text').registros[0][8],1106,
  'Texto brasileiro com ponto de milhar também é interpretado corretamente');

// Integração: prévia, atualização versionada e preservação da fonte SAP.
const sapSheet=source.getSheetByName('Data');
const originalRows=sapSheet.rows.map(row=>row.slice());
const preview0=env.previsualizarAtualizacaoSAP({token});
assert.equal(preview0.ha_alteracoes,false);
sapSheet.rows=sapSheet.rows.filter(row=>row[0]!=='3000');
sapSheet.rows.find(row=>row[0]==='1000'&&row[4]==='1')[6]='13';
sapSheet.rows.push(['4000','Produto Novo','UN','1025','16','Entrada','9','90,00','BRL','0','0','0']);
const previewSAP=env.previsualizarAtualizacaoSAP({token});
assert.equal(previewSAP.novos,1);
assert.equal(previewSAP.removidos,1);
assert.equal(previewSAP.alterados,1);
assert.equal(previewSAP.pode_atualizar,true);
assert.equal(env.table_('BASE_ESTOQUE').find(x=>x.codigo==='1000'&&x.deposito==='1').quantidade_sap,10);
fail(()=>env.atualizarBaseSAP({token,assinatura:'inválida',confirmacao:'ATUALIZAR BASE SAP'}),/prévia/);
const import1=env.atualizarBaseSAP({token,assinatura:previewSAP.assinatura,confirmacao:'ATUALIZAR BASE SAP'});
assert.equal(import1.ok,true);
assert.equal(env.table_('RODADAS').length,3);
assert.equal(env.table_('BASE_ESTOQUE').find(x=>x.codigo==='1000'&&x.deposito==='1').quantidade_sap,13);
assert(env.table_('BASE_ESTOQUE').some(x=>x.codigo==='4000'));
assert.equal(sheets.get(props.get('DB_SPREADSHEET_ID')).getSheetByName('BASE_ESTOQUE').getLastRow(),5,'snapshot original preservado');
assert.equal(env.previsualizarAtualizacaoSAP({token}).ha_alteracoes,false);
sapSheet.rows=originalRows.map(row=>row.slice());
const previewRetorno=env.previsualizarAtualizacaoSAP({token});
env.atualizarBaseSAP({token,assinatura:previewRetorno.assinatura,confirmacao:'ATUALIZAR BASE SAP'});
assert.equal(env.table_('RODADAS').length,2);
assert.equal(env.table_('BASE_ESTOQUE').length,4);
assert.equal(env.table_('BASE_ESTOQUE').find(x=>x.codigo==='1000'&&x.deposito==='1').quantidade_sap,10);
assert.equal(env.table_('AUDITORIA').filter(e=>e.acao==='BASE_SAP_ATUALIZADA').length,2);

fail(()=>env.estadoAmbiente({token:'token-invalido'}),/Sessão/);
for(const u of ['CONTA','CONTB','CONTC'])env.cadastrarUsuario({token,usuario:{usuario:u,nome:'Apontador '+u,senha:'senhafortedez123',perfil:'APONTADOR'}});
env.sh_('USUARIOS').rows.find(row=>row[1]==='CONTC')[3]='CONTADOR'; // legado sem migração destrutiva
const login=u=>env.entrar({usuario:u,senha:'senhafortedez123'}).token;
const a=login('CONTA'),b=login('CONTB'),c=login('CONTC');
assert.equal(env.sessaoAtual({token:c}).usuario.perfil,'APONTADOR');
assert.equal(env.entrar({usuario:'CONTC',senha:'senhafortedez123'}).usuario.perfil,'APONTADOR');
assert.equal(env.listarUsuarios({token}).find(u=>u.usuario==='CONTC').perfil,'APONTADOR');
assert.equal(env.listarPermissoesContadores({token}).length,3);
// Espectador: somente contexto de sessão e consultas do Dashboard, nunca operações.
env.cadastrarUsuario({token,usuario:{usuario:'VISOR1',nome:'Espectador',senha:'senhafortedez123',perfil:'ESPECTADOR'}});
const espectador=login('VISOR1');
assert.equal(env.sessaoAtual({token:espectador}).usuario.perfil,'ESPECTADOR');
assert.equal(env.listarUsuarios({token}).find(u=>u.usuario==='VISOR1').perfil,'ESPECTADOR');
assert.equal(env.listarPermissoesContadores({token}).length,3);
assert(env.carregarContexto({token:espectador}).setores.length>0);
const escopoEspectador={centro:'1025',deposito:'1'};
assert.deepEqual(env.painel({token:espectador,acompanhamento:escopoEspectador}).metricas,env.painel({token,acompanhamento:escopoEspectador}).metricas);
assert.equal(env.filtrarAcompanhamento({token:espectador,acompanhamento:escopoEspectador}).total,3);
for(const metodo of ['consultarProduto','catalogoProdutos','sugerirProdutos','salvarContagem'])
  fail(()=>env[metodo]({token:espectador,...escopoEspectador,codigo:'1000',termo:'1000',request_id:crypto.randomUUID()}),/permissão para contagem/);
for(const metodo of ['encerrarRodada','reabrirRodada','abrirProximaRodada','listarPermissoesContadores','definirPermissaoContador','atualizarConfiguracao','exportarListaRecontagem','exportarRelatorioInventario','exportarLocalizador'])
  fail(()=>env[metodo]({token:espectador,...escopoEspectador}),/supervisor/);
for(const metodo of ['listarUsuarios','cadastrarUsuario','estadoAmbiente','limparDadosTeste','iniciarInventarioOficial','previsualizarAtualizacaoSAP','atualizarBaseSAP'])
  fail(()=>env[metodo]({token:espectador}),/administrador/);
fail(()=>env.cadastrarUsuario({token,usuario:{usuario:'NOVO1',nome:'Teste',senha:'senhafortedez123',perfil:'CONTADOR'}}),/Perfil/);
fail(()=>env.previsualizarAtualizacaoSAP({token:a}),/administrador/);
fail(()=>env.atualizarBaseSAP({token:a,confirmacao:'ATUALIZAR BASE SAP'}),/administrador/);
let etiquetaSequencia=0;
const count=(t,code,qty,location={},depot='1',req,metadata={})=>env.salvarContagem({
 token:t,centro:'1025',deposito:depot,codigo:code,quantidade:qty,um:code==='2000'?'KG':'UN',
 rua:location.rua??'',zona:location.zona??'',posicao:location.posicao??'',palete:location.palete??'',
 data_contagem:'2026-10-29',primeiro_conferente:'Maria Silva',segundo_conferente:'Pedro Alves',
 etiqueta:String(++etiquetaSequencia).padStart(6,'0'),...metadata,request_id:req||crypto.randomUUID()
});
// Carregamento único do catálogo para busca local: somente SKUs permitidos por setor/usuário.
fail(()=>env.catalogoProdutos({token:'invalido',centro:'1025',deposito:'1'}),/Sessão/);
const umCatalogo=env.catalogoProdutos({token:a,centro:'1025',deposito:'1'});
assert.equal(umCatalogo.itens.length,3);
assert.equal(umCatalogo.unidades_medida.join(','),'KG,UN','UMs do estoque ativo devem ser distintas e ordenadas');
// Teste de uma UM que existe apenas em OUTRO depósito: deve aparecer no seletor.
const linhaOutroDeposito=env.sh_('BASE_ESTOQUE').rows.find(row=>String(row[6])==='9');
const umOutroDeposito=linhaOutroDeposito[4];
linhaOutroDeposito[4]='CX';
assert.equal(env.catalogoProdutos({token:a,centro:'1025',deposito:'1'}).unidades_medida.join(','),'CX,KG,UN');
linhaOutroDeposito[4]=umOutroDeposito;
assert.equal(env.catalogoProdutos({token:a,centro:'1025',deposito:'9'}).itens.length,1);
assert.equal(env.catalogoProdutos({token:a,centro:'1025',deposito:'99'}).itens.length,0);
fail(()=>env.filtrarAcompanhamento({token:a,acompanhamento:{centro:'1025',deposito:'1'}}),/supervisor/);
const quickBefore=env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1',termo:'2000'}});
assert.equal(quickBefore.total,3);
assert.equal(quickBefore.total_filtrado,1);
assert.equal(quickBefore.itens[0].codigo,'2000');
// Acuracidade soma todo o SAP do escopo, inclui quantidade zero e substitui rodadas.
const accBase=[
  {codigo:'A',descricao:'Produto A',centro:'1025',deposito:'1',quantidade_sap:100,um:'UN'},
  {codigo:'B',descricao:'Produto B',centro:'1025',deposito:'1',quantidade_sap:50,um:'UN'},
  {codigo:'A',descricao:'Produto A',centro:'1025',deposito:'2',quantidade_sap:100,um:'UN'},
  {codigo:'Z',descricao:'Produto Z',centro:'1025',deposito:'1',quantidade_sap:0,um:'UN'}
];
const accRounds=[
  {rodada_id:'acc-r1',numero:1,centro:'1025',deposito:'1'},
  {rodada_id:'acc-r2',numero:2,centro:'1025',deposito:'1'},
  {rodada_id:'acc-dep2',numero:1,centro:'1025',deposito:'2'}
];
const accCounts=[
  {codigo:'A',centro:'1025',deposito:'1',rodada_id:'acc-r1',quantidade:40},
  {codigo:'A',centro:'1025',deposito:'1',rodada_id:'acc-r1',quantidade:50},
  {codigo:'A',centro:'1025',deposito:'2',rodada_id:'acc-dep2',quantidade:110},
  {codigo:'Z',centro:'1025',deposito:'1',rodada_id:'acc-r1',quantidade:7}
];
const accCentro=env.acuracidadeEstoque_(accBase,accCounts,accRounds,[]);
assert.equal(accCentro.percentual,82.8,'Centro: (90+110+7)/(100+50+100+0)');
assert.equal(accCentro.quantidade_sap,250);
assert.equal(accCentro.quantidade_contada,207);
assert.equal(accCentro.produtos_base,4);
assert.equal(accCentro.produtos_apontados,3);
assert.equal(accCentro.sem_saldo_sap,1,'Produto SAP zero contribui ao físico');
const accDeposito=accBase.filter(x=>x.deposito==='1');
assert.equal(env.acuracidadeEstoque_(accDeposito,accCounts,accRounds,[]).percentual,64.7,'Depósito: 97/150');
assert.equal(env.acuracidadeEstoque_(accBase,[],accRounds,[]).percentual,0,'Sem apontamentos = 0%');
assert.equal(env.acuracidadeEstoque_([],accCounts,accRounds,[]).percentual,null,'Sem produtos');
assert.equal(env.acuracidadeEstoque_(accBase,accCounts,accRounds,[],{codigo:'A'}).percentual,100,'Filtro código nos 2 depósitos');
assert.equal(env.acuracidadeEstoque_(accBase,accCounts,accRounds,[],{codigo:'A',termo:'produto a'}).percentual,100,'Busca por descrição');
assert.equal(env.acuracidadeEstoque_(accBase,accCounts,accRounds,[],{codigo:'INEXISTENTE'}).percentual,null);
assert.equal(env.acuracidadeEstoque_(accBase,accCounts,accRounds,[],{termo:'produto b'}).percentual,0);
const accDiff1=[{codigo:'A',centro:'1025',deposito:'1',numero:1,diferenca:-10}];
assert.equal(env.acuracidadeEstoque_(accBase,accCounts,accRounds,accDiff1).percentual,46.8,
  '2ª rodada aberta sem apontamento: A contribui zero, não 90');
const accConferido=accCounts.concat({codigo:'B',centro:'1025',deposito:'1',rodada_id:'acc-r1',quantidade:50});
assert.equal(env.acuracidadeEstoque_(accBase,accConferido,accRounds,accDiff1).percentual,66.8,
  'SKU B já conferido mantém a quantidade da 1ª enquanto SKU A aguarda 2ª');
const accParciais=accCounts.concat(
  {codigo:'A',centro:'1025',deposito:'1',rodada_id:'acc-r2',quantidade:30},
  {codigo:'A',centro:'1025',deposito:'1',rodada_id:'acc-r2',quantidade:50});
assert.equal(env.acuracidadeEstoque_(accBase,accParciais,accRounds,accDiff1).percentual,78.8,
  'Lançamentos parciais da mesma rodada são somados sem duplicar a 1ª');
const accRecontagem=accCounts.concat({codigo:'A',centro:'1025',deposito:'1',rodada_id:'acc-r2',quantidade:80});
assert.equal(env.acuracidadeEstoque_(accDeposito,accRecontagem,accRounds,accDiff1).percentual,58,'Depósito 2ª: 87/150');
assert.equal(env.acuracidadeEstoque_(accBase,accRecontagem,accRounds,accDiff1).percentual,78.8,'Centro 2ª: 197/250');
const accRounds3=accRounds.concat({rodada_id:'acc-r3',numero:3,centro:'1025',deposito:'1'});
const accDiff2=accDiff1.concat({codigo:'A',centro:'1025',deposito:'1',numero:2,diferenca:-20});
assert.equal(env.acuracidadeEstoque_(accBase,accRecontagem,accRounds3,accDiff2).percentual,46.8,
  '3ª rodada aberta sem apontamento: 2ª não conta');
const accThird=accRecontagem.concat({codigo:'A',centro:'1025',deposito:'1',rodada_id:'acc-r3',quantidade:75});
assert.equal(env.acuracidadeEstoque_(accBase,accThird,accRounds3,accDiff2).percentual,76.8,
  '3ª rodada substitui 2ª e 1ª');
const accComKg=accBase.concat({codigo:'KG1',centro:'1025',deposito:'1',quantidade_sap:5,um:'KG'});
const accKgCounts=accRecontagem.concat({codigo:'KG1',centro:'1025',deposito:'1',rodada_id:'acc-r1',quantidade:5});
assert.equal(env.acuracidadeEstoque_(accComKg,accKgCounts,accRounds,accDiff1).unidades_mistas,true);
assert.equal(env.acuracidadeEstoque_([{codigo:'Z',centro:'1025',deposito:'1',quantidade_sap:0,um:'UN'}],
  accCounts,accRounds,[]).percentual,null,'SAP total zero: sem divisão');
// Dois índices com o mesmo filtro e o mesmo numerador, mas denominadores diferentes.
assert.equal(accCentro.parcial.percentual,103.5,'Parcial: (90 + 110 + 7) / (100 + 100 + 0)');
assert.equal(accCentro.parcial.quantidade_sap,200,'Parcial não inclui SAP de B sem apontamento');
assert.equal(accCentro.parcial.quantidade_contada,207);
assert.equal(accCentro.parcial.produtos_apontados,3);
assert.equal(accCentro.parcial.sem_saldo_sap,1);
assert.equal(env.acuracidadeEstoque_(accDeposito,accCounts,accRounds,[]).parcial.percentual,97,
  'Parcial do depósito: (90 + 7) / 100');
assert.equal(env.acuracidadeEstoque_(accBase,[],accRounds,[]).parcial.percentual,null,
  'Sem contagens: parcial indefinida; total é zero');
assert.equal(env.acuracidadeEstoque_(accBase,accCounts,accRounds,[],{codigo:'A'}).parcial.percentual,100,
  'Filtro por código aplicado aos dois índices');
assert.equal(env.acuracidadeEstoque_(accBase,accCounts,accRounds,[],{termo:'produto b'}).parcial.percentual,null,
  'Produto sem apontamento não aparece no parcial');
assert.equal(env.acuracidadeEstoque_(accBase,accCounts,accRounds,accDiff1).parcial.percentual,117,
  'Aguardando 2ª rodada: parcial ignora quantidade SAP e física anterior do alvo');
assert.equal(env.acuracidadeEstoque_(accBase,accConferido,accRounds,accDiff1).parcial.percentual,111.3,
  'SKU conferido na 1ª rodada é preservado no índice parcial');
assert.equal(env.acuracidadeEstoque_(accBase,accParciais,accRounds,accDiff1).parcial.percentual,98.5,
  'Dois lançamentos físicos na rodada 2 somam juntos sem contar a rodada 1');
assert.equal(env.acuracidadeEstoque_(accBase,accRecontagem,accRounds,accDiff1).parcial.percentual,98.5,
  'Recontagem substitui a quantidade da rodada anterior');
assert.equal(env.acuracidadeEstoque_(accBase,accRecontagem,accRounds3,accDiff2).parcial.percentual,117,
  'Aguardando 3ª rodada: excluir do parcial A do depósito 1');
assert.equal(env.acuracidadeEstoque_(accBase,accThird,accRounds3,accDiff2).parcial.percentual,96,
  'Terceira rodada substitui a segunda no índice parcial');
assert.equal(env.acuracidadeEstoque_(accComKg,accKgCounts,accRounds,accDiff1).parcial.unidades_mistas,true,
  'Aviso de UMs mistas também no indicador parcial');
assert.equal(env.acuracidadeEstoque_([{codigo:'Z',centro:'1025',deposito:'1',quantidade_sap:0,um:'UN'}],
  accCounts,accRounds,[]).parcial.percentual,null,'Sem saldo SAP positivo no parcial');
// As sugestões são privadas, limitadas ao centro/deposito/rodada e pesquisáveis por descrição.
fail(()=>env.sugerirProdutos({token:'invalido',centro:'1025',deposito:'1',termo:'prod'}),/Sessão/);
assert.equal(env.sugerirProdutos({token:a,centro:'1025',deposito:'1',termo:'prod'}).itens.length,3);
assert.equal(env.sugerirProdutos({token:a,centro:'1025',deposito:'1',termo:'1000'}).itens[0].codigo,'1000');
assert.equal(env.sugerirProdutos({token:a,centro:'1025',deposito:'9',termo:'produto'}).itens.length,1);
assert.equal(env.sugerirProdutos({token:a,centro:'1025',deposito:'1',termo:'a'}).itens.length,0);
const beforeClose=env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).acompanhamento;
assert.equal(beforeClose.total,3);
assert.equal(env.painel({token}).progresso_geral.total,4);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'9'}}).metricas.total,1);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'9'}}).metricas.total,1);
assert.equal(env.painel({token}).progresso_geral.contados,0);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.percentual,0);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.parcial.percentual,null);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.percentual,0);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.parcial.percentual,null);
fail(()=>env.exportarListaRecontagem({token,centro:'1025',deposito:'1',numero:2}),/encerrada/);
fail(()=>env.exportarListaRecontagem({token,centro:'1025',deposito:'1',numero:4}),/2ª ou 3ª/);
fail(()=>env.exportarListaRecontagem({token:a,centro:'1025',deposito:'1',numero:2}),/supervisor/);
assert.equal(beforeClose.contados,0);
assert.equal(beforeClose.conclusao,0);
assert.equal(beforeClose.itens.find(x=>x.codigo==='1000').situacao,'Não iniciado');
assert(!('auditoria' in env.painel({token})), 'auditoria não deve ser exposta pelo dashboard');
fail(()=>env.painel({token:a}),/supervisor/);
fail(()=>count(a,'9999',1,{rua:1,zona:1,posicao:1,palete:1}),/ausente/);
fail(()=>count(a,'1000','1,5',{rua:1,zona:1,posicao:1,palete:1}),/casa/);
fail(()=>count(a,'1000','1',{rua:0,zona:1,posicao:1,palete:1}),/inteiro/);
const l1={rua:3,zona:2,posicao:'A01001',palete:4},l2={rua:4,zona:2,posicao:'A10028',palete:1};
fail(()=>count(a,'1000',1,{rua:3,zona:2,posicao:'A-01001',palete:4}),/Posição/);
fail(()=>count(a,'1000',1,l1,'1',undefined,{um:'KG'}),/Unidade de Medida selecionada/);
fail(()=>count(a,'1000',1,l1,'1',undefined,{um:''}),/Selecione a Unidade/);
fail(()=>count(a,'2000',1,l1,'1',undefined,{um:'UN'}),/Unidade de Medida selecionada/);
fail(()=>count(a,'1000',1,{rua:3,zona:2,posicao:'A 01001',palete:4}),/Posição/);
fail(()=>count(a,'1000',1,{rua:3,zona:2,posicao:'A'.repeat(25),palete:4}),/Posição/);
assert.equal(env.normalizarPosicao_('a01001'),'A01001');
assert.equal(env.normalizarPosicao_('a10028'),'A10028');
assert.equal(env.normalizarPosicao_('00015'),'00015');
assert.equal(env.normalizarPosicao_(15),'15');
const sheetContagens=env.sh_('CONTAGENS');sheetContagens.rows[0]=sheetContagens.rows[0].slice(0,14); // banco antigo
fail(()=>count(a,'1000',8,l1,'1',undefined,{etiqueta:'ABC'}),/Etiqueta/);
fail(()=>count(a,'1000',8,l1,'1',undefined,{data_contagem:'2026-02-30'}),/Data/);
fail(()=>count(a,'1000',8,l1,'1',undefined,{primeiro_conferente:'X'}),/Conferente/);
fail(()=>count(a,'1000',8,l1,'1',undefined,{segundo_conferente:'Maria Silva'}),/distintos/);
const uuid=crypto.randomUUID();count(a,'1000',8,l1,'1',uuid);assert.equal(count(a,'1000',8,l1,'1',uuid).duplicado,true);
assert.equal(env.table_('CONTAGENS')[0].posicao,'A01001');
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.percentual,65.3);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.parcial.percentual,80);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.percentual,65.3);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.parcial.percentual,80);
assert.equal(env.table_('CONTAGENS')[0].rua,3);
assert.equal(env.table_('CONTAGENS')[0].palete,4);
assert.equal(env.table_('AUDITORIA').filter(x=>x.acao==='CONTAGEM_REGISTRADA')[0].detalhes.includes('"um":"UN"'),true,'UM validada também aparece na auditoria');
assert.equal(sheetContagens.rows[0].length,18,'Novas colunas adicionadas sem reinstalar');
assert.equal(sheetContagens.rows[0][17],'etiqueta');
assert(/^0{1,5}\d{1,5}$/.test(env.table_('CONTAGENS')[0].etiqueta),'Zeros à esquerda preservados');
const etiquetaOriginal=env.table_('CONTAGENS')[0].etiqueta;
fail(()=>count(a,'1000',1,l2,'1',undefined,{etiqueta:etiquetaOriginal}),/já lançada/);
fail(()=>count(a,'2000',1,l1,'1',undefined,{etiqueta:etiquetaOriginal}),/outro produto/);
count(a,'1000',1,l2);count(a,'2000','1,250',l1);
assert(env.table_('AUDITORIA').some(x=>x.acao==='CONTAGEM_REGISTRADA'&&String(x.detalhes).includes('"um":"KG"')),'Contagem decimal usa a UM KG da base');
assert.equal(env.painel({token}).metricas.etiquetas,3);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:''}}).metricas.total,4);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:''}}).metricas.total,4);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:''}}).metricas.etiquetas,3);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:''}}).total,4);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:''}}).acompanhamento.itens.length,4);
assert.equal(env.painel({token}).progresso_geral.contados,2);
assert.equal(env.painel({token}).progresso_geral.percentual,50);
const quickScoped=env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1',termo:'2000'}});
assert.equal(quickScoped.metricas.total,3,'Cards não mudam com o termo do filtro da lista');
assert.equal(quickScoped.metricas.contados,2);
assert.equal(quickScoped.metricas.percentual,66.7);
assert.equal(quickScoped.metricas.acuracidade.produtos_base,1);
assert.equal(quickScoped.metricas.acuracidade.produtos_apontados,1);
assert.equal(quickScoped.metricas.acuracidade.unidades_mistas,false);
assert.equal(quickScoped.metricas.acuracidade.percentual,100,'Busca 2000: 1,25/1,25');
assert.equal(quickScoped.metricas.acuracidade.parcial.percentual,100,'Parcial com filtro do código 2000');
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.percentual,83.7);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.parcial.percentual,91.1);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'9'}}).metricas.acuracidade.percentual,0);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1',termo:'1000'}}).metricas.acuracidade.percentual,90);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1',codigo:'1000'}}).metricas.acuracidade.percentual,90);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1',codigo:'NENHUM'}}).metricas.acuracidade.percentual,null);
assert.equal(quickScoped.total_filtrado,1);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'9'}}).metricas.contados,0);
assert.equal(env.previsualizarAtualizacaoSAP({token}).pode_atualizar,false);
fail(()=>env.atualizarBaseSAP({token,assinatura:'errado',confirmacao:'ATUALIZAR BASE SAP'}),/CONTAGENS/);
const duringFirst=env.painel({token,acompanhamento:{centro:'1025',deposito:'1',pagina:1,termo:'1000'}}).acompanhamento;
assert.equal(duringFirst.contados,2);
assert.equal(duringFirst.progresso,67);
assert.equal(duringFirst.conclusao,0);
assert.equal(duringFirst.total_filtrado,1);
assert.equal(duringFirst.itens[0].rodadas[0],'EM_CONTAGEM');
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1',termo:'1000'}}).itens[0].rodadas[0],'EM_CONTAGEM');

assert.equal(duringFirst.itens[0].situacao,'1ª contagem em andamento');
fail(()=>env.encerrarRodada({token,rodada_id:env.carregarContexto({token}).setores.find(x=>x.deposito==='1').rodada_id}),/sem contagem/);
count(a,'3000',0);
const etiqueta3000=env.table_('CONTAGENS').find(x=>x.codigo==='3000').etiqueta;
count(b,'2000',0); // mesma SKU, dois contadores: autorizações e relatório precisam listar ambos
assert.equal(env.painel({token}).progresso_geral.contados,3);
assert.equal(env.painel({token}).progresso_geral.percentual,75);
const firstRound=env.carregarContexto({token}).setores.find(x=>x.deposito==='1').rodada_id;
const firstClose=env.encerrarRodada({token,rodada_id:firstRound});assert.equal(firstClose.divergentes,2);
assert(env.resultadosAtivos_().every(x=>x.status!=='APROVACAO_PENDENTE'),'Nova versão não gera aprovação pendente');
fail(()=>env.exportarRelatorioInventario({token:a,centro:'1025',deposito:'1',tipo:'RODADA',numero:1}),/supervisor/);
fail(()=>env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'FINAL'}),/próxima contagem/);
const primeiraPlanilha=env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'RODADA',numero:1});
assert.equal(primeiraPlanilha.total,3);
const produtoKG=primeiraPlanilha.itens.find(x=>x.codigo==='2000');
assert.equal(produtoKG.quantidade_encontrada,1.25);
assert.equal(produtoKG.quantidade_sap,1.25);
assert.equal(produtoKG.diferenca,0);
assert.equal(produtoKG.rodada,1);
assert.equal(produtoKG.data_contagem,'29/10/2026','CSV: data da contagem deve vir em DD/MM/AAAA');
assert(primeiraPlanilha.itens.every(x=>x.data_contagem.split(' / ').every(z=>z.length===10&&z[2]==='/'&&z[5]==='/')),
  'Nenhuma data da contagem deve sair no formato ISO no relatório');
assert(produtoKG.contador.includes('CONTA')&&produtoKG.contador.includes('CONTB'),'Contribuidores de contagens parciais precisam estar identificados');
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').relatorio_final_disponivel,false);
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').relatorios_rodadas.length,1);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.batendo,1);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.divergentes,0,'Divergência na 1ª rodada não é final');
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').divergentes_na_rodada,2);
const exp2=env.exportarListaRecontagem({token,centro:'1025',deposito:'1',numero:2});
assert.equal(exp2.total,2);
assert.equal(exp2.itens.map(x=>x.codigo).join(','),'1000,3000');
assert(exp2.itens.every(x=>!('quantidade_sap' in x)&&!('diferenca' in x)));
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').exportacao_segunda,2);
fail(()=>env.exportarListaRecontagem({token,centro:'1025',deposito:'1',numero:3}),/encerrada/);
// Reabertura de fechamento acidental: lançamentos e resultado histórico permanecem.
fail(()=>env.reabrirRodada({token:a,rodada_id:firstRound,motivo:'Fechado antes do inventário terminar'}),/supervisor/);
fail(()=>env.reabrirRodada({token,rodada_id:firstRound,motivo:'curto'}),/justificativa/);
fail(()=>env.reabrirRodada({token,rodada_id:'id-nao-existe',motivo:'Fechamento incorreto da rodada'}),/não encontrada/);
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').pode_reabrir,true);
const originallyClosed=env.resultadosAtivos_().filter(x=>x.rodada_id===firstRound);
assert.equal(originallyClosed.length,3);
const launchCountBeforeReopen=env.table_('CONTAGENS').length;
const reopenedFirst=env.reabrirRodada({token,rodada_id:firstRound,motivo:'Encerrado antes do término da verificação física'});
assert.equal(reopenedFirst.lancamentos_preservados,true);
assert.equal(env.carregarContexto({token}).setores.find(x=>x.deposito==='1').status,'ABERTA');
fail(()=>env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'RODADA',numero:1}),/encerramento/);
fail(()=>env.exportarListaRecontagem({token,centro:'1025',deposito:'1',numero:2}),/encerrada/);
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').exportacao_segunda,0);
assert.equal(env.resultadosAtivos_().filter(x=>x.rodada_id===firstRound).length,0,'resultado fechado deve sair dos indicadores');
assert.equal(env.table_('RESULTADOS').filter(x=>x.rodada_id===firstRound&&x.status==='REABERTO').length,3,'histórico não pode ser apagado');
assert.equal(env.table_('CONTAGENS').length,launchCountBeforeReopen);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).acompanhamento.concluidos,0,'dashboard não pode exibir resultado anulado como conferido');
fail(()=>env.reabrirRodada({token,rodada_id:firstRound,motivo:'Fechamento incorreto da rodada'}),/deve estar encerrada/);
// O operador pode lançar novamente, preservando quantidade total.
count(a,'1000',0);
assert.equal(env.encerrarRodada({token,rodada_id:firstRound}).divergentes,2);
const currentResultIds=env.resultadosAtivos_().filter(x=>x.rodada_id===firstRound).map(x=>x.resultado_id);
assert.equal(currentResultIds.length,3);
assert(currentResultIds.every(id=>!originallyClosed.some(x=>x.resultado_id===id)),'novo fechamento deve gerar novos resultados');
assert(env.table_('AUDITORIA').some(x=>x.acao==='RODADA_REABERTA'&&String(x.detalhes).includes('Encerrado antes')));

const closedFirst=env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).acompanhamento;
assert.equal(closedFirst.contados,3);
assert.equal(closedFirst.concluidos,1);
assert.equal(closedFirst.progresso,100);
assert.equal(closedFirst.itens.find(x=>x.codigo==='2000').rodadas[0],'CONFERIDO');
assert.equal(closedFirst.itens.find(x=>x.codigo==='2000').situacao,'Estoque Batendo');
assert.equal(closedFirst.itens.find(x=>x.codigo==='1000').rodadas[0],'SEGUNDA_CONTAGEM');
assert.equal(closedFirst.itens.find(x=>x.codigo==='1000').situacao,'Aguardando 2ª contagem');
assert.equal(env.catalogoProdutos({token:a,centro:'1025',deposito:'1'}).itens.length,0,'rodada encerrada não permite catálogo');
assert.equal(env.sugerirProdutos({token:a,centro:'1025',deposito:'1',termo:'2000'}).itens.length,0);
fail(()=>count(a,'1000',2,l1),/encerrada/);
let second=env.abrirProximaRodada({token,centro:'1025',deposito:'1'});assert.equal(second.alvos,2);
const accPendingSecond=env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade;
assert.equal(accPendingSecond.parcial.percentual,100,
  'Abertura da 2ª deixa somente o SKU 2000 no parcial');
assert.equal(accPendingSecond.percentual,10.2,'Físico ainda não recontado contribui zero no total');
fail(()=>env.reabrirRodada({token,rodada_id:firstRound,motivo:'Há mais produtos a registrar na primeira'}),/posterior/);
fail(()=>env.consultarProduto({token:b,centro:'1025',deposito:'1',codigo:'2000'}),/já foi conferido/);
fail(()=>count(a,'1000',10,l1),/Outro apontador/);
// Permissão nominal de recontagem: somente quem foi liberado, com auditoria.
fail(()=>env.listarPermissoesContadores({token:a}),/supervisor/);
const permissaoAntes=env.listarPermissoesContadores({token});
assert.equal(permissaoAntes.filter(x=>x.permitido).length,0);
fail(()=>env.definirPermissaoContador({token:a,usuario:'CONTA',permitido:true}),/supervisor/);
fail(()=>env.definirPermissaoContador({token,usuario:'NAO_EXISTE',permitido:true}),/não encontrado/);
const granted=env.definirPermissaoContador({token,usuario:'CONTA',permitido:true});
assert.equal(granted.permitido,true);
assert.equal(env.listarPermissoesContadores({token}).find(x=>x.usuario==='CONTA').permitido,true);
assert.equal(env.consultarProduto({token:a,centro:'1025',deposito:'1',codigo:'1000'}).codigo,'1000');
assert.equal(env.catalogoProdutos({token:a,centro:'1025',deposito:'1'}).itens.length,2);
env.definirPermissaoContador({token,usuario:'CONTA',permitido:false});
assert.equal(env.listarPermissoesContadores({token}).find(x=>x.usuario==='CONTA').permitido,false);
fail(()=>count(a,'1000',10,l1),/Outro apontador/);
assert(env.table_('AUDITORIA').some(x=>x.acao==='PERMISSAO_RECONTAGEM_USUARIO'&&x.referencia==='CONTA'));
count(b,'1000',10,l1);count(b,'3000',0);
const duringSecond=env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).acompanhamento;
assert.equal(duringSecond.itens.find(x=>x.codigo==='1000').rodadas[1],'EM_CONTAGEM');
assert.equal(env.sugerirProdutos({token:a,centro:'1025',deposito:'1',termo:'1000'}).itens.length,0, 'não mostrar SKU proibido em segunda rodada');
assert.equal(env.catalogoProdutos({token:a,centro:'1025',deposito:'1'}).itens.length,0,'apontador anterior não pode buscar SKU novamente');
assert.equal(env.catalogoProdutos({token:b,centro:'1025',deposito:'1'}).itens.length,2,'segundo contador pode buscar divergentes');

assert.equal(env.sugerirProdutos({token:b,centro:'1025',deposito:'1',termo:'1000'}).itens.length,1);
assert.equal(env.encerrarRodada({token,rodada_id:second.rodada_id}).divergentes,1);
// Retomada de execução parcialmente interrompida: alguns resultados já foram invalidados.
const testDb=sheets.get(props.get('DB_SPREADSHEET_ID'));
const roundsTable=env.sh_('RODADAS');
const resultsTable=testDb.getSheetByName('RESULTADOS');
const roundTwoRow=roundsTable.rows.findIndex(x=>x[0]===second.rodada_id);
const secondResultRow=resultsTable.rows.findIndex(x=>x[2]===second.rodada_id);
assert(roundTwoRow>0 && secondResultRow>0);
roundsTable.rows[roundTwoRow][5]='REABRINDO';
resultsTable.rows[secondResultRow][10]='REABERTO';
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').status,'REABRINDO');
const recoveredReopen=env.reabrirRodada({token,rodada_id:second.rodada_id,motivo:'Retomando reabertura interrompida pelo servidor'});
assert.equal(recoveredReopen.numero,2);
assert.equal(env.carregarContexto({token}).setores.find(x=>x.deposito==='1').status,'ABERTA');
assert.equal(env.resultadosAtivos_().filter(x=>x.rodada_id===second.rodada_id).length,0);
assert.equal(env.encerrarRodada({token,rodada_id:second.rodada_id}).divergentes,1);

const segundaPlanilha=env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'RODADA',numero:2});
assert.equal(segundaPlanilha.total,2);
assert(segundaPlanilha.itens.every(x=>x.rodada===2));
assert(segundaPlanilha.itens.some(x=>x.codigo==='1000'&&x.quantidade_encontrada===10));
fail(()=>env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'FINAL'}),/próxima contagem/);
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').relatorios_rodadas.length,2);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.batendo,2);
assert.equal(env.painel({token}).metricas.divergentes,0,'Divergência na 2ª rodada não é final');
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').divergentes_na_rodada,1);
// Segundo encerramento sem divergência final: relatório final liberado antes de abrir a 3ª.
const secondTab=env.sh_('RESULTADOS');
const secondTempIndex=secondTab.rows.findIndex(row=>row[2]===second.rodada_id&&row[4]==='3000'&&row[10]!=='REABERTO');
assert(secondTempIndex>0);
const secondOriginal=secondTab.rows[secondTempIndex].slice();
secondTab.rows[secondTempIndex][8]=1;secondTab.rows[secondTempIndex][9]=0;secondTab.rows[secondTempIndex][10]='CONFERIDO';
const secondMatching=env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'FINAL'});
assert.equal(secondMatching.total,3);
assert.equal(secondMatching.itens.find(x=>x.codigo==='3000').rodada,2);
secondTab.rows[secondTempIndex]=secondOriginal;
const closedSecond=env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).acompanhamento;
const exp3=env.exportarListaRecontagem({token,centro:'1025',deposito:'1',numero:3});
assert.equal(exp3.total,1);
assert.equal(exp3.itens[0].codigo,'3000');
assert.equal(env.painel({token}).setores.find(x=>x.deposito==='1').exportacao_terceira,1);
assert.equal(closedSecond.itens.find(x=>x.codigo==='1000').rodadas[1],'CONFERIDO');
assert.equal(closedSecond.itens.find(x=>x.codigo==='1000').situacao,'Estoque Batendo');
assert.equal(closedSecond.itens.find(x=>x.codigo==='3000').rodadas[1],'SEGUNDA_CONTAGEM');
assert.equal(closedSecond.itens.find(x=>x.codigo==='3000').situacao,'Aguardando 3ª contagem');
let third=env.abrirProximaRodada({token,centro:'1025',deposito:'1'});assert.equal(third.alvos,1);
const accPendingThird=env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade;
assert.equal(accPendingThird.parcial.percentual,100,
  '3ª aberta: SKU pendente sai somente do denominador parcial');
fail(()=>count(b,'3000',0),/Outro apontador/);
count(c,'3000',0,{},'1',undefined,{etiqueta:etiqueta3000});
assert.equal(env.contarEtiquetas_(env.table_('CONTAGENS').filter(x=>x.codigo==='3000')),2,'Etiqueta repetida em rodada posterior não é duplicada');
assert.equal(env.encerrarRodada({token,rodada_id:third.rodada_id}).divergentes,1);
const finalizedStats=env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}});
// Compatibilidade: instalações antigas podem ter resultados da 3ª rodada com status legado de aprovação.
const legacyTab=env.sh_('RESULTADOS');
const legacyIndex=legacyTab.rows.findIndex(row=>row[2]===third.rodada_id&&row[4]==='3000');
assert(legacyIndex>0);
legacyTab.rows[legacyIndex][10]='APROVACAO_PENDENTE';
assert.equal(env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'FINAL'}).itens.find(x=>x.codigo==='3000').diferenca,-1);
legacyTab.rows[legacyIndex][10]='DIVERGENTE_FINAL';
assert.equal(finalizedStats.metricas.contados,3);
assert.equal(finalizedStats.metricas.batendo,2);
assert.equal(finalizedStats.metricas.divergentes,1);
assert.equal(finalizedStats.metricas.acuracidade.quantidade_contada,11.25,'Não soma rodadas diferentes');
assert.equal(finalizedStats.metricas.acuracidade.quantidade_sap,12.25,'SAP integral do depósito');
assert.equal(finalizedStats.metricas.acuracidade.percentual,91.8);
assert.equal(finalizedStats.metricas.acuracidade.parcial.percentual,91.8);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.percentual,91.8);
assert.equal(finalizedStats.setores.find(x=>x.deposito==='1').divergentes_na_rodada,1);
assert.equal(env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.divergentes,1);
const closedThird=finalizedStats.acompanhamento;
assert.equal(closedThird.batendo,2);
assert.equal(closedThird.divergentes,1);
assert.equal(closedThird.concluidos,3);
assert.equal(closedThird.conclusao,100);
assert.equal(closedThird.itens.find(x=>x.codigo==='3000').rodadas[2],'DIVERGENTE');
assert.equal(closedThird.itens.find(x=>x.codigo==='3000').situacao,'Estoque Divergente');
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1',termo:'cobre'}}).acompanhamento.total_filtrado,0);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1',termo:'produto'}}).acompanhamento.total_filtrado,3);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'9'}}).acompanhamento.total,1);
fail(()=>env.abrirProximaRodada({token,centro:'1025',deposito:'1'}),/três rodadas/);
let panel=env.painel({token});
assert.equal(panel.metricas.batendo,2);assert.equal(panel.metricas.divergentes,1);
assert(!('divergencias' in panel),'Aprovação removida da interface e dos dados de dashboard');
assert.equal(env.table_('APROVACOES').length,0,'A nova versão não deve criar aprovações');
const sectorFinal=panel.setores.find(x=>x.deposito==='1');
assert.equal(sectorFinal.relatorio_final_disponivel,true);
assert.equal(sectorFinal.relatorios_rodadas.length,3);
const consolidado=env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'FINAL'});
assert.equal(consolidado.total,3,'Final inclui todos os produtos do depósito');
assert.equal(consolidado.itens.find(x=>x.codigo==='1000').rodada,2);
assert.equal(consolidado.itens.find(x=>x.codigo==='1000').quantidade_encontrada,10);
assert.equal(consolidado.itens.find(x=>x.codigo==='2000').rodada,1);
assert.equal(consolidado.itens.find(x=>x.codigo==='3000').rodada,3);
assert.equal(consolidado.itens.find(x=>x.codigo==='3000').quantidade_encontrada,0);
assert.equal(consolidado.itens.find(x=>x.codigo==='3000').quantidade_sap,1);
assert.equal(consolidado.itens.find(x=>x.codigo==='3000').diferenca,-1);
assert.equal(consolidado.itens.find(x=>x.codigo==='3000').situacao,'Estoque Divergente');
assert(consolidado.itens.every(x=>x.contador&&x.descricao&&x.centro==='1025'&&x.deposito==='1'));
assert(env.table_('AUDITORIA').some(x=>x.acao==='RELATORIO_INVENTARIO_EXPORTADO'));
assert.equal(env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'RODADA',numero:3}).total,1);
const listaEnderecos=env.exportarLocalizador({token,filtro:{centro:'1025',deposito:'1'}});
assert(listaEnderecos.itens.some(x=>x.posicao==='A01001'||x.posicao==='A10028'),'CSV mantém a posição alfanumérica');
const localizaMinuscula=env.exportarLocalizador({token,filtro:{centro:'1025',deposito:'1',posicao:'a01001'}});
assert(localizaMinuscula.itens.every(x=>x.posicao==='A01001'));
assert(listaEnderecos.itens.every(x=>x.centro==='1025'&&x.deposito==='1'));
assert(listaEnderecos.itens.some(x=>x.codigo==='1000'&&x.quantidade===10&&x.rua==='3'));
assert(!listaEnderecos.itens.some(x=>x.codigo==='3000'),'Lançamento zero não representa endereço físico');
const apenasRua=env.exportarLocalizador({token,filtro:{centro:'1025',deposito:'1',codigo:'2000',rua:'3'}});
assert.equal(apenasRua.total,1);
fail(()=>env.exportarLocalizador({token:a,filtro:{}}),/supervisor/);
fail(()=>env.exportarLocalizador({token,filtro:{codigo:'PRODUTO-INEXISTENTE'}}),/Nenhum endereço/);
assert(env.table_('AUDITORIA').some(x=>x.acao==='LOCALIZADOR_EXPORTADO'));
assert.equal(sectorFinal.pode_reabrir,true,'Aprovação removida não bloqueia reabertura');
assert.equal(env.reabrirRodada({token,rodada_id:third.rodada_id,motivo:'Ajustar a conferência da terceira rodada com registro'}).numero,3);
fail(()=>env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'FINAL'}),/encerrada/);
assert.equal(env.encerrarRodada({token,rodada_id:third.rodada_id}).divergentes,1);
assert.equal(env.exportarRelatorioInventario({token,centro:'1025',deposito:'1',tipo:'FINAL'}).total,3);
panel=env.painel({token});
const address=panel.enderecos.filter(x=>x.codigo==='1000'&&x.deposito==='1');
assert.equal(address.length,1);assert.equal(address[0].quantidade,10);
// Simula falha parcial de fechamento: RESULTADOS já recebeu a linha, mas rodada continua aberta.
const sector9=env.carregarContexto({token}).setores.find(x=>x.deposito==='9');
count(a,'1000',2,l1,'9');
const db=sheets.get(props.get('DB_SPREADSHEET_ID'));
db.getSheetByName('RESULTADOS').rows.push([crypto.randomUUID(),installed.inventario_id,sector9.rodada_id,1,'1000','1025','9',2,2,0,'CONFERIDO',new Date().toISOString()]);
fail(()=>count(a,'1000',1,l1,'9'),/processo de fechamento/);
const recovered=env.encerrarRodada({token,rodada_id:sector9.rodada_id});assert.equal(recovered.divergentes,0);
assert.equal(db.getSheetByName('RESULTADOS').rows.filter(x=>x[2]===sector9.rodada_id).length,1,'não duplicar resultados na recuperação');
assert.equal(env.exportarRelatorioInventario({token,centro:'1025',deposito:'9',tipo:'FINAL'}).total,1);
const matchedFirst=env.exportarRelatorioInventario({token,centro:'1025',deposito:'9',tipo:'FINAL'}).itens[0];
assert.equal(matchedFirst.rodada,1);
assert.equal(matchedFirst.diferenca,0);
assert.equal(matchedFirst.quantidade_sap,2);
assert.equal(matchedFirst.quantidade_encontrada,2);
assert.equal(env.painel({token}).progresso_geral.contados,4);
assert.equal(env.painel({token}).metricas.etiquetas,env.contarEtiquetas_(env.table_('CONTAGENS')));
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'9'}}).metricas.contados,1);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'9'}}).metricas.batendo,1);
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'9'}}).metricas.divergentes,0);
assert.equal(env.painel({token}).progresso_geral.percentual,100);
assert.equal(source.getSheetByName('Data').getLastRow(),5,'fonte SAP deveria permanecer intacta');
// Administração de ambiente: testes de todas as rodadas, relatórios e limpeza total.
const before=env.estadoAmbiente({token});
assert(before.quantidades.contagens>0 && before.quantidades.resultados>0 && before.quantidades.aprovacoes===0);
fail(()=>env.limparDadosTeste({token:a,confirmacao:'APAGAR TESTES'}),/administrador/);
fail(()=>env.limparDadosTeste({token,confirmacao:'ERRADO'}),/Confirmação/);
fail(()=>env.iniciarInventarioOficial({token,confirmacao:'INICIAR INVENTARIO OFICIAL'}),/dados ou rodadas de teste/);
const cleaned=env.limparDadosTeste({token,confirmacao:'APAGAR TESTES'});
assert.equal(cleaned.modo,'TESTE');assert.equal(cleaned.setores_restaurados,2);
for(const name of ['CONTAGENS','RESULTADOS','APROVACOES'])assert.equal(env.table_(name).length,0,name+' não foi limpa');
assert.equal(env.table_('RODADAS').length,2);
assert(env.table_('RODADAS').every(x=>Number(x.numero)===1&&x.status==='ABERTA'));
assert.equal(env.painel({token,acompanhamento:{centro:'1025',deposito:'1'}}).acompanhamento.conclusao,0);
assert.equal(env.table_('BASE_ESTOQUE').length,4);
assert.equal(env.table_('USUARIOS').length,5);
assert.equal(env.table_('AUDITORIA').length,1);
assert.equal(env.table_('AUDITORIA')[0].acao,'AMBIENTE_TESTE_LIMPO');
assert.equal(env.painel({token}).resumo.total_lancamentos,0);
assert.equal(env.painel({token}).progresso_geral.contados,0);
assert.equal(env.painel({token}).progresso_geral.percentual,0);
// Localizador: a extração usa todas as localizações válidas, além do corte visual de 400.
const baseEndereco=[{codigo:'ITEM',descricao:'Produto teste',um:'UN',centro:'1025',deposito:'X'}];
const rodadasEndereco=[{rodada_id:'r-endereco',numero:1,centro:'1025',deposito:'X'}];
const muitasLocalizacoes=Array.from({length:450},(_,i)=>({rodada_id:'r-endereco',codigo:'ITEM',centro:'1025',deposito:'X',
  rua:String(i+1),zona:'1',posicao:'1',palete:'1',quantidade:1}));
assert.equal(env.localizadorMateriais_(baseEndereco,muitasLocalizacoes,rodadasEndereco,{}).length,450);
assert.equal(env.localizadorMateriais_(baseEndereco,muitasLocalizacoes,rodadasEndereco,{rua:'200'}).length,1);
// Visão agregada dinâmica de um centro diferente e etiquetas com zeros iniciais.
const variosCentros=[
  {chave:'A|1025|1',codigo:'A',descricao:'Peça A',centro:'1025',deposito:'1'},
  {chave:'B|1026|2',codigo:'B',descricao:'Peça B',centro:'1026',deposito:'2'},
  {chave:'C|1026|16',codigo:'C',descricao:'Peça C',centro:'1026',deposito:'16'}
];
const center1026=env.acompanharProdutos_(variosCentros,[],[],[],{centro:'1026',deposito:''});
assert.equal(center1026.total,2);
assert(center1026.itens.every(x=>x.centro==='1026'));
assert.equal(env.acompanharProdutos_(variosCentros,[],[],[],{centro:'1026',deposito:'16'}).total,1);
assert.equal(env.contarEtiquetas_([{centro:'1025',deposito:'1',etiqueta:'000001'},{centro:'1025',deposito:'1',etiqueta:'1'},
 {centro:'1025',deposito:'9',etiqueta:'000001'},{centro:'1025',deposito:'1',etiqueta:''}]),2);
// Paginação do acompanhamento e interpretação da 3ª rodada conferida.
const many=Array.from({length:61},(_,i)=>({chave:(7000+i)+'|1025|1',codigo:String(7000+i),descricao:'Tubo cobre '+i,centro:'1025',deposito:'1'}));
const paged=env.acompanharProdutos_(many,[],[],[],{centro:'1025',deposito:'1',pagina:2});
assert.equal(paged.total,61);assert.equal(paged.total_paginas,2);assert.equal(paged.itens.length,11);
const pagedSearch=env.acompanharProdutos_(many,[],[],[],{centro:'1025',deposito:'1',termo:'TUBO',pagina:99});
assert.equal(pagedSearch.pagina,2);
const thirdPass=env.acompanharProdutos_(many,[],[
  {codigo:'7000',centro:'1025',deposito:'1',numero:1,diferenca:1},
  {codigo:'7000',centro:'1025',deposito:'1',numero:2,diferenca:1},
  {codigo:'7000',centro:'1025',deposito:'1',numero:3,diferenca:0}
],[],{centro:'1025',deposito:'1'}).itens[0];
assert.equal(thirdPass.rodadas[0],'SEGUNDA_CONTAGEM');
assert.equal(thirdPass.rodadas[1],'SEGUNDA_CONTAGEM');
assert.equal(thirdPass.rodadas[2],'CONFERIDO');
assert.equal(thirdPass.situacao,'Estoque Batendo');
// É possível repetir o teste e a limpeza antes da ativação oficial.
count(a,'1000',2,l1);
assert.equal(env.table_('CONTAGENS').length,1);
env.limparDadosTeste({token,confirmacao:'APAGAR TESTES'});
fail(()=>env.iniciarInventarioOficial({token:a,confirmacao:'INICIAR INVENTARIO OFICIAL'}),/administrador/);
fail(()=>env.iniciarInventarioOficial({token,confirmacao:'CONFIRMO'}),/Confirmação/);
const official=env.iniciarInventarioOficial({token,confirmacao:'INICIAR INVENTARIO OFICIAL'});
assert.equal(official.modo,'OFICIAL');assert.equal(props.get('INVENTARIO_MODO'),'OFICIAL');
assert.equal(env.estadoAmbiente({token}).modo,'OFICIAL');
assert.equal(env.previsualizarAtualizacaoSAP({token}).pode_atualizar,false);
fail(()=>env.atualizarBaseSAP({token,assinatura:'x',confirmacao:'ATUALIZAR BASE SAP'}),/OFICIAL|congelada/);
assert.equal(env.carregarContexto({token:a}).modo,'OFICIAL');
fail(()=>env.limparDadosTeste({token,confirmacao:'APAGAR TESTES'}),/proibida/);
fail(()=>env.iniciarInventarioOficial({token,confirmacao:'INICIAR INVENTARIO OFICIAL'}),/OFICIAL/);
assert.equal(env.table_('RODADAS').length,2);
count(a,'1000',3,l2);assert.equal(env.painel({token}).resumo.total_lancamentos,1);
// No modo oficial: reabrir NÃO equivale a limpeza e continua possível com auditoria.
count(a,'2000','1,250',l1);
count(a,'3000',0);
const officialRound=env.carregarContexto({token}).setores.find(x=>x.deposito==='1').rodada_id;
assert.equal(env.encerrarRodada({token,rodada_id:officialRound}).numero,1);
assert.equal(env.reabrirRodada({token,rodada_id:officialRound,motivo:'Necessário completar conferência no modo oficial'}).numero,1);
assert.equal(props.get('INVENTARIO_MODO'),'OFICIAL');
assert.equal(env.table_('RESULTADOS').filter(x=>x.rodada_id===officialRound).every(x=>x.status==='REABERTO'),true);
assert.equal(env.table_('CONTAGENS').filter(x=>x.rodada_id===officialRound).length,3);

fail(()=>env.limparDadosTeste({token,confirmacao:'APAGAR TESTES'}),/proibida/);
assert.equal(env.table_('CONTAGENS').length,3);
assert.equal(source.getSheetByName('Data').getLastRow(),5,'fonte SAP não deve mudar durante resets/ativação');

// Acuracidade financeira NET/GROSS: compensação líquida x perda bruta.
// O denominador usa SOMENTE os itens efetivamente contados e com custo válido.
const finBase=[
 {codigo:'FA',descricao:'Excedente',centro:'1025',deposito:'1',um:'UN',quantidade_sap:100,valor_sap:1000,moeda:'BRL'},
 {codigo:'FB',descricao:'Falta',centro:'1025',deposito:'1',um:'UN',quantidade_sap:100,valor_sap:1000,moeda:'BRL'},
 {codigo:'FC',descricao:'Sem contagem',centro:'1025',deposito:'1',um:'UN',quantidade_sap:50,valor_sap:500,moeda:'BRL'},
 {codigo:'FZ',descricao:'SAP zero',centro:'1025',deposito:'1',um:'UN',quantidade_sap:0,valor_sap:0,moeda:'BRL'}
];
const finRound=[{rodada_id:'f1',numero:1,centro:'1025',deposito:'1'}];
const finCounts=[
 {codigo:'FA',centro:'1025',deposito:'1',rodada_id:'f1',quantidade:70},
 {codigo:'FA',centro:'1025',deposito:'1',rodada_id:'f1',quantidade:50},
 {codigo:'FB',centro:'1025',deposito:'1',rodada_id:'f1',quantidade:80},
 {codigo:'FZ',centro:'1025',deposito:'1',rodada_id:'f1',quantidade:3}
];
const fin=env.acuracidadeEstoque_(finBase,finCounts,finRound,[]).financeira;
assert.equal(fin.status,'OK');
assert.equal(fin.moeda,'BRL');
assert.equal(fin.valor_sap,2000,'Não incluir item sem contagem ou SAP zero na base financeira');
assert.equal(fin.valor_fisico,2000);
assert.equal(fin.net_percentual,100,'+R$200 compensa -R$200 na Net');
assert.equal(fin.gross_percentual,80,'Gross considera R$400 de desvio bruto / R$2000');
assert.equal(fin.excedentes,200);
assert.equal(fin.faltas,-200);
assert.equal(fin.divergencia_bruta,400);
assert.equal(fin.sem_apontamento,1);
assert.equal(fin.sem_preco,1,'SAP zero com físico positivo não deve ser precificado arbitrariamente');
assert.equal(fin.divergencias.length,0,'Não enviar detalhes de materiais ao Dashboard antes do clique');
const finDetalhes=env.acuracidadeEstoque_(finBase,finCounts,finRound,[],{detalhar_financeiro:true}).financeira;
assert.equal(finDetalhes.divergencias.length,2,'Detalhes sob demanda incluem faltas e excedentes');
assert.equal(finDetalhes.divergencias[0].preco_unitario,10);
assert.equal(finDetalhes.divergencias[0].quantidade_fisica,120);
assert.equal(env.acuracidadeEstoque_(finBase,finCounts,finRound,[],{codigo:'FA'}).financeira.net_percentual,120,
 'Net por material pode exceder 100%');
assert.equal(env.acuracidadeEstoque_(finBase,finCounts,finRound,[],{codigo:'FB'}).financeira.net_percentual,80,
 'Falta individual deve ficar abaixo de 100%');
assert.equal(env.acuracidadeEstoque_(finBase,[],finRound,[]).financeira.status,'SEM_VALORACAO',
 'Nenhuma contagem não pode ser tratada como falta financeira');
const noCost=env.acuracidadeEstoque_([{...finBase[0],valor_sap:0}],finCounts,finRound,[]).financeira;
assert.equal(noCost.status,'SEM_VALORACAO','Preço de estoque zerado não é custo confiável');
assert.equal(noCost.sem_preco,1);
const mixedBase=[...finBase,{codigo:'FD',descricao:'Moeda USD',centro:'1025',deposito:'1',um:'UN',quantidade_sap:10,valor_sap:100,moeda:'USD'}];
const mixedCounts=[...finCounts,{codigo:'FD',centro:'1025',deposito:'1',rodada_id:'f1',quantidade:10}];
const multi=env.acuracidadeEstoque_(mixedBase,mixedCounts,finRound,[]).financeira;
assert.equal(multi.status,'MULTIPLAS_MOEDAS','Não misturar BRL e USD');
assert.equal(multi.net_percentual,null);
assert.equal(multi.valor_sap,null);
assert.equal(multi.divergencias.length,0);
const finRound2=[...finRound,{rodada_id:'f2',numero:2,centro:'1025',deposito:'1'}];
const finPrevResults=[{codigo:'FB',centro:'1025',deposito:'1',rodada_id:'f1',numero:1,diferenca:-20}];
const pendingFin=env.acuracidadeEstoque_(finBase,finCounts,finRound2,finPrevResults).financeira;
assert.equal(pendingFin.pendentes_recontagem,1,'Item da 2ª rodada sem contagem fica fora da base');
assert.equal(pendingFin.valor_sap,1000,'Apenas FA tem contagem válida nesta etapa');
assert.equal(pendingFin.net_percentual,120);
assert.equal(pendingFin.gross_percentual,80);
const recountedFin=env.acuracidadeEstoque_(finBase,
  [...finCounts,{codigo:'FB',centro:'1025',deposito:'1',rodada_id:'f2',quantidade:100}],
  finRound2,finPrevResults).financeira;
assert.equal(recountedFin.net_percentual,110,'A recontagem substitui o lançamento de FB da rodada anterior');
assert.equal(recountedFin.gross_percentual,90);
assert.equal(recountedFin.pendentes_recontagem,0);
// O endpoint leve também deve trazer preço e moeda (colunas 10 e 11 do snapshot).
const finLive=env.filtrarAcompanhamento({token,acompanhamento:{centro:'1025',deposito:'1'}}).metricas.acuracidade.financeira;
assert.equal(finLive.moeda,'BRL');
assert(finLive.produtos_avaliados>0,'Endpoint leve deve possuir informações monetárias');
// O detalhe está protegido pela mesma autenticação do Dashboard.
const finScope={centro:'1025',deposito:'1'};
const devExc=env.filtrarAcompanhamento({
  token,acompanhamento:finScope,detalhamento_financeiro:{tipo:'EXCEDENTE',pagina:1}
}).financeiro_detalhes;
assert.equal(devExc.tipo,'EXCEDENTE');
assert.equal(devExc.pagina,1);
assert(devExc.itens.every(x=>x.diferenca>0));
assert.equal(devExc.total_paginas,Math.max(1,Math.ceil(devExc.total/40)));
assert(devExc.itens.length<=40);
assert(devExc.itens.every(x=>x.preco_unitario>0&&x.quantidade_sap>0));
const devFal=env.filtrarAcompanhamento({
  token:espectador,acompanhamento:finScope,detalhamento_financeiro:{tipo:'FALTA',pagina:1}
}).financeiro_detalhes;
assert.equal(devFal.tipo,'FALTA','O Espectador usa somente a consulta autorizada do Dashboard');
assert(devFal.itens.every(x=>x.diferenca<0));
assert.equal(env.filtrarAcompanhamento({
  token,acompanhamento:finScope,detalhamento_financeiro:{tipo:'EXCEDENTE',pagina:999}
}).financeiro_detalhes.pagina,devExc.total_paginas,'Página fora do intervalo é ajustada');
fail(()=>env.filtrarAcompanhamento({
  token,acompanhamento:finScope,detalhamento_financeiro:{tipo:'INDEFINIDO',pagina:1}
}),/Tipo de divergência/);
fail(()=>env.filtrarAcompanhamento({
  token,acompanhamento:finScope,detalhamento_financeiro:{tipo:'EXCEDENTE',pagina:-1}
}),/Página financeira/);
fail(()=>env.filtrarAcompanhamento({
  token:'token-invalido',acompanhamento:finScope,detalhamento_financeiro:{tipo:'EXCEDENTE',pagina:1}
}),/Sessão|Token|inválid|expirad/i);
// Sem limite artificial de 12 itens: modal pode paginar listas grandes.
const manyFinanceBase=Array.from({length:47},(_,i)=>({
  codigo:'F'+i,descricao:'SKU '+i,centro:'1025',deposito:'1',um:'UN',
  quantidade_sap:10,valor_sap:100,moeda:'BRL'
}));
const manyFinanceCounts=manyFinanceBase.map(x=>({
  codigo:x.codigo,centro:x.centro,deposito:x.deposito,rodada_id:'f1',quantidade:11
}));
const manyFinance=env.acuracidadeEstoque_(
  manyFinanceBase,manyFinanceCounts,finRound,[],{detalhar_financeiro:true}
).financeira;
assert.equal(manyFinance.divergencias.length,47);
assert.equal(manyFinance.divergencias[0].diferenca,10);



// Controle de faixas inclusivas: atribuição, transferência, retirada, baixa e auditoria.
assert.equal(env.faixaEtiquetas_('002000','003500').total,1501,
  'Os extremos são inclusivos: 2000..3500 totaliza 1501.');
assert.equal(env.normalizarNumeroEtiqueta_('2000'),'002000');
fail(()=>env.faixaEtiquetas_('003500','002000'),/inicial/);
fail(()=>env.faixaEtiquetas_('0','000001'),/Etiqueta inválida/);
const tagPayload=(tipo,ini,fim,orig='1',dest='1',reason='Redistribuição documentada')=>({
  token,tipo,inicio:ini,fim,motivo:reason,
  centro_origem:'1025',deposito_origem:orig,centro_destino:'1025',deposito_destino:dest
});
fail(()=>env.movimentarEtiquetas({...tagPayload('ALOCAR','500000','500020'),token:espectador}),/administrador/);
fail(()=>env.resumoEtiquetasDeposito({token:espectador,centro:'1025',deposito:'1'}),/supervisor/);
const aTag=env.movimentarEtiquetas(tagPayload('ALOCAR','500000','500050'));
assert.equal(aTag.quantidade,51);
const rTag=env.resumoEtiquetasDeposito({token,centro:'1025',deposito:'9'});
assert.equal(rTag.distribuidas,0);
const firstTags=env.resumoEtiquetasDeposito({token,centro:'1025',deposito:'9'});
assert.equal(firstTags.configurado,false);
fail(()=>env.movimentarEtiquetas(tagPayload('ALOCAR','500020','500055')),/atribuídas|baixadas|sobreposição/);
const transfer=env.movimentarEtiquetas(tagPayload('TRANSFERIR','500020','500030','1','9'));
assert.equal(transfer.quantidade,11);
assert.equal(env.resumoEtiquetasDeposito({token,centro:'1025',deposito:'1'}).distribuidas,40);
assert.equal(env.resumoEtiquetasDeposito({token,centro:'1025',deposito:'9'}).distribuidas,11);
const damaged=env.movimentarEtiquetas(tagPayload('BAIXAR','500025','500027','9','','Etiquetas rasuradas na operação'));
assert.equal(damaged.quantidade,3);
assert.equal(env.resumoEtiquetasDeposito({token,centro:'1025',deposito:'9'}).baixadas,3);
fail(()=>env.movimentarEtiquetas(tagPayload('TRANSFERIR','500026','500026','9','1')),/pertence integralmente/);
fail(()=>env.movimentarEtiquetas(tagPayload('ALOCAR','500026','500026')),/baixadas/);
env.movimentarEtiquetas(tagPayload('RETIRAR','500028','500030','9','','Realocação para origem'));
assert.equal(env.resumoEtiquetasDeposito({token,centro:'1025',deposito:'9'}).distribuidas,8);
env.movimentarEtiquetas(tagPayload('ALOCAR','500028','500030','9','1'));
assert.equal(env.resumoEtiquetasDeposito({token,centro:'1025',deposito:'1'}).distribuidas,43);
const adminTags=env.listarControleEtiquetas({token});
assert(adminTags.setores.some(x=>x.centro==='1025'&&x.deposito==='9'));
assert(adminTags.movimentos.some(x=>x.tipo==='BAIXAR'));
fail(()=>env.listarControleEtiquetas({token:espectador}),/administrador/);
// Não pode transferir etiqueta que já foi apontada no mesmo inventário.
const usadosOutrosSetores=new Set(env.table_('CONTAGENS')
  .filter(c=>c.inventario_id===installed.inventario_id&&(c.centro!=='1025'||c.deposito!=='1'))
  .map(c=>Number(c.etiqueta)));
const usado=env.table_('CONTAGENS').find(c=>c.inventario_id===installed.inventario_id
  &&c.centro==='1025'&&c.deposito==='1'&&!usadosOutrosSetores.has(Number(c.etiqueta)));
assert(usado,'É necessário haver contagem exclusiva do depósito para validar proteção de transferência.');
const etiquetaUsada=String(usado.etiqueta).padStart(6,'0');
env.movimentarEtiquetas(tagPayload('ALOCAR',etiquetaUsada,etiquetaUsada));
fail(()=>env.movimentarEtiquetas(tagPayload('TRANSFERIR',etiquetaUsada,etiquetaUsada,'1','9')),/já apontada/);
const usadoSum=env.resumoEtiquetasDeposito({token,centro:'1025',deposito:'1'});
assert(usadoSum.apontadas>=1,'O progresso conta etiquetas efetivamente apontadas.');
assert(usadoSum.fora_da_faixa>=0);

env.sair({token});fail(()=>env.sessaoAtual({token}),/expirada|inválida/);
console.log('OK: UMs distintas de toda a base, seleção obrigatória e validação contra a UM SAP; testes de contagem, etiquetas, recontagens, relatórios e inventário preservados.');
