/** SISTEMA DE INVENTÁRIO — Backend Google Apps Script v2
 * IMPORTANTE: configure as Propriedades do script antes de executar instalarProjeto().
 * Este script NÃO modifica a planilha SAP original.
 * Implantar como Aplicativo da Web > Executar como EU > Acesso QUALQUER PESSOA.
 * Segurança depende da validação de sessão em TODAS as operações de negócio.
 */
const SCHEMA = {
  INVENTARIOS: ['inventario_id','nome','criado_em','status','fonte_id'],
  BASE_ESTOQUE: ['inventario_id','chave','codigo','descricao','um','centro','deposito','descricao_deposito','quantidade_sap','valor_sap','moeda','estoque_bloqueado','transferencia_centro','transito_te'],
  USUARIOS: ['usuario_id','usuario','nome','perfil','ativo','salt','hash','criado_em'],
  SESSOES: ['token_hash','usuario','expira_em','criado_em','revogada'],
  RODADAS: ['rodada_id','inventario_id','centro','deposito','numero','status','aberta_em','encerrada_em','encerrada_por'],
  CONTAGENS: ['lancamento_id','request_id','rodada_id','inventario_id','codigo','centro','deposito','rua','zona','posicao','palete','quantidade','usuario','registrado_em','data_contagem','primeiro_conferente','segundo_conferente','etiqueta'],
  RESULTADOS: ['resultado_id','inventario_id','rodada_id','numero','codigo','centro','deposito','quantidade_sap','quantidade_contada','diferenca','status','fechado_em'],
  APROVACOES: ['aprovacao_id','resultado_id','inventario_id','codigo','centro','deposito','quantidade_sap','quantidade_contada','diferenca','motivo','aprovador','aprovado_em'],
  CONFIG: ['chave','valor'],
  AUDITORIA: ['evento_id','data_hora','usuario','acao','entidade','referencia','detalhes'],
  ETIQUETAS_MOVIMENTOS: ['movimento_id','inventario_id','tipo','centro_origem','deposito_origem','centro_destino','deposito_destino','inicio','fim','motivo','usuario','data_hora']
};
const DEFAULT_CONFIG = {PERMITIR_MESMO_CONTADOR_ENTRE_RODADAS:'NAO'};
// O modo oficial é irreversível pela aplicação. Fonte da verdade: Propriedades do script (privadas).
const MODO_TESTE = 'TESTE', MODO_OFICIAL = 'OFICIAL';
const SESSION_HOURS = 8;
const PASSWORD_ROUNDS = 5000; // MVP: hash salgado + segredo servidor; auditar autenticação antes de produção crítica.

function props_(){ return PropertiesService.getScriptProperties(); }
function prop_(name){ return String(props_().getProperty(name)||'').trim(); }
function db_(){ const id=prop_('DB_SPREADSHEET_ID'); if(!id)throw Error('Projeto ainda não instalado: DB_SPREADSHEET_ID ausente.'); return SpreadsheetApp.openById(id); }
function sh_(name){
  // A referência única SAP_SNAPSHOT_ATIVO muda base e rodadas simultaneamente.
  let actual=name;
  if(name==='BASE_ESTOQUE'||name==='RODADAS'){
    const raw=prop_('SAP_SNAPSHOT_ATIVO');
    if(raw){
      let snapshot;try{snapshot=JSON.parse(raw);}catch(e){throw Error('Referência de versão da base SAP inválida.');}
      actual=name==='BASE_ESTOQUE'?snapshot.base:snapshot.rodadas;
      if(!/^BASE_SAP_\d{14}_[a-f0-9]{6}$/.test(snapshot.base)||snapshot.rodadas!==snapshot.base.replace(/^BASE_/,'RODADAS_'))throw Error('Aba de versão da base SAP inválida.');
    }
  }
  if((name==='BASE_ESTOQUE'||name==='RODADAS')&&!prop_('SAP_SNAPSHOT_ATIVO')&&db_().getSheets().some(s=>/^BASE_SAP_/.test(s.getSheetName())))
    throw Error('Há versões SAP sem referência ativa. Verifique a configuração.');
  const x=db_().getSheetByName(actual);
  if(!x)throw Error('Aba do banco de dados ausente: '+actual);
  return x;
}
function table_(name){ const s=sh_(name),last=s.getLastRow(); if(last<2)return []; const head=SCHEMA[name],values=s.getRange(2,1,last-1,head.length).getValues(); if(['SESSOES','CONFIG','RODADAS'].includes(name)&&values.some(row=>row[0]===''||row[0]==null))throw Error('Linha vazia em '+name+'. Solicite revisão.');
  return values.filter(row=>row[0]!==''&&row[0]!==null).map(row=>Object.fromEntries(head.map((h,i)=>[h,row[i]]))); }
function appendMany_(name,rows){ if(!rows.length)return; const sheet=sh_(name),width=SCHEMA[name].length;
  if(tx_){
    if(sheet.getRange(1,1,1,width).getValues()[0].join('|')!==SCHEMA[name].join('|'))throw Error('Cabeçalho incorreto em '+name);
    if(rows.some(r=>r.length!==width))throw Error('Colunas inválidas em '+name);
    tx_.push({appendCells:{sheetId:sheet.getSheetId(),rows:cells_(rows),fields:'userEnteredValue'}});return;
  }
  // Instalação inicial, exclusiva do editor.
  for(let i=0;i<rows.length;i+=350){const part=rows.slice(i,i+350),start=sheet.getLastRow()+1,needed=start+part.length-1; if(needed>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),Math.max(needed-sheet.getMaxRows(),350)); sheet.getRange(start,1,part.length,width).setValues(part);} }
function iso_(){return new Date().toISOString();}
function str_(s){return String(s===null||s===undefined?'':s).trim();}
function norm_(s){return str_(s).toUpperCase();}
function normalizeKey_(codigo,centro,deposito){return [str_(codigo),str_(centro),str_(deposito)].join('|');}
function perfilExibido_(perfil){return str_(perfil)==='CONTADOR'?'APONTADOR':str_(perfil);}
function etiquetaChave_(numero){return str_(numero).replace(/^0+(?=\d)/,'');}
/** Migração incremental, sem reinstalação, para colunas extras em CONTAGENS. */
function validarDataContagem_(valor){
  const data=str_(valor);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(data))throw Error('Informe a data da contagem no formato dia/mês/ano.');
  const dt=new Date(data+'T00:00:00Z');
  if(!Number.isFinite(dt.getTime())||dt.toISOString().slice(0,10)!==data)throw Error('Data da contagem inválida.');
  return data;
}
function validarConferente_(valor,rotulo){return textoSeguro_(valor,rotulo,2,120,false);}

/** Campos digitados manualmente: limites reais no servidor e proteção contra
 * HTML/JS e fórmulas em células Google Sheets. O escaping na interface continua
 * obrigatório mesmo após a validação.
 */
function textoSeguro_(valor,rotulo,min,max,multilinha){
  if(typeof valor!=='string')throw Error(rotulo+' inválido: informe texto.');
  const texto=valor.trim();
  if(texto.length<min||texto.length>max)throw Error(rotulo+' deve ter entre '+min+' e '+max+' caracteres.');
  if(/[<>]/.test(texto)||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(texto)
    ||(!multilinha&&/[\r\n\t]/.test(texto))||/^[=+@-]/.test(texto))
    throw Error(rotulo+' contém caracteres não permitidos.');
  return texto;
}
function limitarFiltro_(valor,rotulo,max){
  const texto=str_(valor);
  if(texto.length>max)throw Error(rotulo+' excede o limite de '+max+' caracteres.');
  return texto;
}
function validarFiltros_(f){
  const limites={codigo:80,centro:20,deposito:20,rua:12,zona:12,
    posicao:24,palete:12,termo:160};
  for(const campo of Object.keys(limites))
    limitarFiltro_((f||{})[campo],campo,limites[campo]);
}

function validarEtiqueta_(valor){
  const numero=str_(valor);
  if(!/^\d{1,12}$/.test(numero)||Number(numero)===0)throw Error('Etiqueta deve conter de 1 a 12 dígitos e ser maior que zero.');
  return numero;
}

function uuid_(){return Utilities.getUuid();}
function sha_(s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,str_(s),Utilities.Charset.UTF_8).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');}
function random_(){return uuid_().replace(/-/g,'')+uuid_().replace(/-/g,'');}
function passHash_(password,salt){let h=str_(password)+'|'+str_(salt)+'|'+prop_('AUTH_PEPPER');for(let i=0;i<PASSWORD_ROUNDS;i++)h=sha_(h);return h;}
function decimal_(raw,label){ if(typeof raw==='number'){if(!Number.isFinite(raw))throw Error(label+' inválido.');return raw;}const v=str_(raw);if(!v)throw Error(label+' obrigatório.');let txt=v;if(txt.includes(','))txt=txt.replace(/\./g,'').replace(',','.');if(!/^-?\d+(\.\d+)?$/.test(txt))throw Error(label+' inválido.');const n=Number(txt);if(!Number.isFinite(n))throw Error(label+' inválido.');return n;}
/** Valores SAP de uma célula NUMÉRICA vêm de getValues() (sem formatação).
 * Texto de origem no padrão brasileiro com ponto de milhar é normalizado
 * só na importação SAP, sem mudar o parser de contagens dos apontadores.
 */
function decimalSAP_(raw,label){
  if(typeof raw==='number')return decimal_(raw,label);
  const v=str_(raw);
  if(/^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(v))return decimal_(v.replace(/\./g,''),label);
  return decimal_(v,label);
}
/** Apenas algarismos e uma vírgula decimal no apontamento físico.
 * A origem SAP continua com seu parser próprio, que aceita formatos de exportação.
 */
function decimalContagem_(raw,label){
  if(typeof raw==='string'&&raw.length>30)throw Error(label+' excede o limite de 30 caracteres.');
  if(typeof raw==='number'){
    if(!Number.isFinite(raw)||raw<0)throw Error(label+' inválida. Use somente números e vírgula decimal.');
    return raw; // Compatibilidade com integrações que enviam JSON numérico.
  }
  const v=String(raw===undefined||raw===null?'':raw);
  if(!/^\d+(?:,\d+)?$/.test(v))
    throw Error(label+' inválida. Digite apenas números e, se necessário, uma única vírgula decimal. Não use ponto ou separador de milhar.');
  const n=Number(v.replace(',','.'));
  if(!Number.isFinite(n))throw Error(label+' inválida.');
  return n;
}
/** Converte somente a representação de uma data para DD/MM/AAAA.
 * O armazenamento continua ISO YYYY-MM-DD para validação e ordenação.
 */
function formatarDatasBR_(valor){
  return str_(valor).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g,(_,ano,mes,dia)=>dia+'/'+mes+'/'+ano);
}
function integer_(raw,label){const n=Number(raw);if(!Number.isSafeInteger(n)||n<1||n>999999999)
  throw Error(label+' deve ser número inteiro entre 1 e 999.999.999.');return n;}
/** Endereço alfanumérico (p.ex. A01001), preservando zeros iniciais e normalizado em maiúsculas. */
function normalizarPosicao_(raw){
  const posicao=str_(raw).toUpperCase();
  if(!/^[A-Z0-9]{1,24}$/.test(posicao))throw Error('Posição deve ter de 1 a 24 letras ou números, sem espaços (ex.: A01001).');
  return posicao;
}
function noNeg_(n,label){if(n<0)throw Error(label+' não pode ser negativo.');return n;}
function toMillis_(x){const n=new Date(String(x)).getTime();return Number.isFinite(n)?n:0;}
function isSupervisor_(u){return u.perfil==='ADMIN'||u.perfil==='SUPERVISOR';}
function requireSupervisor_(u){if(!isSupervisor_(u))throw Error('Operação permitida somente para supervisor.');}
function requireDashboard_(u){if(!isSupervisor_(u)&&u.perfil!=='ESPECTADOR')throw Error('Operação permitida somente para supervisor, administrador ou espectador.');}
function requireCounting_(u){if(!['ADMIN','SUPERVISOR','APONTADOR','CONTADOR'].includes(u.perfil))throw Error('Perfil sem permissão para contagem.');}
function requireAdmin_(u){if(u.perfil!=='ADMIN')throw Error('Operação permitida somente para administrador.');}
function writeAudit_(usuario,acao,entidade,ref,detalhes){appendMany_('AUDITORIA',[[uuid_(),iso_(),usuario,acao,entidade,str_(ref),JSON.stringify(detalhes||{})]]);}
// Cada operação de negócio envia uma única requisição atômica ao Sheets.
// Nunca repetir automaticamente uma gravação no servidor após timeout.
let tx_=null;
function commit_(){
  if(!tx_||!tx_.length)return;
  const requests=tx_;tx_=[];
  SpreadsheetApp.flush();
  try { Sheets.Spreadsheets.batchUpdate({requests},prop_('DB_SPREADSHEET_ID')); }
  catch(e){console.error('Falha no lote Sheets',String(e.message).slice(0,250));throw Error('Gravação não confirmada. Confira a operação antes de repetir.');}
}
function withLock_(fn){
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(45000))throw Error('Servidor ocupado. Repita a mesma solicitação.');
  try {tx_=[];const result=fn();commit_();return result;}
  finally {tx_=null;lock.releaseLock();}
}
function cells_(rows){
  return rows.map(row=>({values:row.map(v=>{
    if(v==null||v==='')return {};
    if(typeof v==='number'&&!Number.isFinite(v))throw Error('Valor numérico inválido.');
    return {userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:String(v)}};
  })}));
}
function put_(sheet,row,col,rows){
  tx_.push({updateCells:{start:{sheetId:sheet.getSheetId(),rowIndex:row-1,columnIndex:col-1},rows:cells_(rows),fields:'userEnteredValue'}});
}
function replaceRows_(name,rows){
  const s=sh_(name),sheetId=s.getSheetId(),last=s.getLastRow(),width=SCHEMA[name].length;
  if(s.getRange(1,1,1,width).getValues()[0].join('|')!==SCHEMA[name].join('|'))throw Error('Cabeçalho inesperado em '+name);
  if(rows.length+1>s.getMaxRows())tx_.push({appendDimension:{sheetId,dimension:'ROWS',length:rows.length+1-s.getMaxRows()}});
  if(last>1)tx_.push({repeatCell:{range:{sheetId,startRowIndex:1,endRowIndex:last,startColumnIndex:0,endColumnIndex:width},cell:{},fields:'userEnteredValue'}});
  if(rows.length)put_(s,2,1,rows);
}
function verificarInventario_(){
  const base=sh_('BASE_ESTOQUE').getSheetName(),rodadas=sh_('RODADAS').getSheetName();
  if(!(base==='BASE_ESTOQUE'&&rodadas==='RODADAS')&&
     !(/^BASE_SAP_\d{14}_[a-f0-9]{6}$/.test(base)&&rodadas===base.replace(/^BASE_/,'RODADAS_')))throw Error('Par SAP inconsistente.');
  const ids=new Set(table_('RODADAS').map(r=>str_(r.rodada_id)));
  for(const n of ['CONTAGENS','RESULTADOS'])if(table_(n).some(r=>!ids.has(str_(r.rodada_id))))throw Error('Rodadas sem vínculo em '+n);
  const report={base,rodadas,modo:modoOperacao_(),itens:table_('BASE_ESTOQUE').length,quantidades:resumoAmbiente_().quantidades};
  console.log(JSON.stringify(report));return report;
}
function copiarBanco_(){
  const copy=DriveApp.getFileById(prop_('DB_SPREADSHEET_ID')).makeCopy('Inventário • backup '+iso_());
  if(copy.getSharingAccess()!==DriveApp.Access.PRIVATE||copy.getEditors().length||copy.getViewers().length)throw Error('Verifique as permissões da cópia no Drive.');
  const saved=SpreadsheetApp.openById(copy.getId());
  for(const sheet of db_().getSheets()){
    const other=saved.getSheetByName(sheet.getSheetName());
    if(!other||other.getLastRow()!==sheet.getLastRow())throw Error('Backup incompleto. Operação cancelada.');
  }
  props_().setProperty('ULTIMO_BACKUP_OK',iso_());return copy.getId();
}
function backupInventario_(){return withLock_(()=>copiarBanco_());}
function agendarBackup_(){
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='backupInventario_'))
    ScriptApp.newTrigger('backupInventario_').timeBased().everyHours(1).create();
}
function auth_(token){const texto=str_(token);if(texto.length<40||texto.length>256)throw Error('Sessão ausente: faça login.');const hash=sha_(texto);const s=table_('SESSOES').find(x=>x.token_hash===hash&&!x.revogada&&toMillis_(x.expira_em)>Date.now());if(!s)throw Error('Sessão expirada ou inválida. Faça login novamente.');const u=table_('USUARIOS').find(x=>x.usuario===s.usuario&&x.ativo==='SIM');if(!u)throw Error('Usuário desativado.');return {usuario:u.usuario,nome:u.nome,perfil:perfilExibido_(u.perfil)};}
function activeInventory_(){const list=table_('INVENTARIOS').filter(x=>x.status==='ATIVO');if(!list.length)throw Error('Não há inventário ativo.');if(list.length!==1)throw Error('Mais de um inventário ativo.');return list[0];}
function sector_(inv,center,depot){return table_('RODADAS').filter(x=>x.inventario_id===inv&&str_(x.centro)===str_(center)&&str_(x.deposito)===str_(depot)).sort((a,b)=>Number(a.numero)-Number(b.numero));}
/** Resultados de fechamentos revogados são mantidos para auditoria, mas não para cálculo. */
function resultadosAtivos_(){return table_('RESULTADOS').filter(x=>str_(x.status)!=='REABERTO');}
function targetForRound_(round,base,results){if(Number(round.numero)===1)return base;const prev=results.filter(x=>x.rodada_id!==round.rodada_id&&x.inventario_id===round.inventario_id&&str_(x.centro)===str_(round.centro)&&str_(x.deposito)===str_(round.deposito)&&Number(x.numero)===Number(round.numero)-1&&Math.abs(Number(x.diferenca))>0.0000001);const ids=new Set(prev.map(x=>str_(x.codigo)));return base.filter(x=>ids.has(str_(x.codigo)));}
function inventoryBase_(inv,center,depot){return table_('BASE_ESTOQUE').filter(x=>x.inventario_id===inv&&(center===undefined||center===null||str_(x.centro)===str_(center))&&(depot===undefined||depot===null||str_(x.deposito)===str_(depot)));}
function latestResultsMap_(results){const m=new Map();for(const r of results){const k=normalizeKey_(r.codigo,r.centro,r.deposito),prev=m.get(k);if(!prev||Number(r.numero)>Number(prev.numero))m.set(k,r);}return m;}
function getConfig_(k){const r=table_('CONFIG').find(x=>x.chave===k);return r?str_(r.valor):str_(DEFAULT_CONFIG[k]);}

/** Recontagem de um mesmo material depende de liberação NOMINAL, não do parâmetro global legado. */
function podeRecontarUsuario_(usuario){
  return getConfig_('PERMITIR_RECONTAGEM_USUARIO_'+norm_(usuario))==='SIM';
}
function listarPermissoesContadores(d){
  const u=auth_(d.token);requireSupervisor_(u);
  const prefix='PERMITIR_RECONTAGEM_USUARIO_';
  const permissoes=new Map(table_('CONFIG').filter(x=>str_(x.chave).startsWith(prefix)).map(x=>[str_(x.chave).slice(prefix.length),norm_(x.valor)]));
  return table_('USUARIOS').filter(x=>['APONTADOR','CONTADOR'].includes(x.perfil)&&x.ativo==='SIM')
    .map(x=>({usuario:str_(x.usuario),nome:str_(x.nome),permitido:permissoes.get(str_(x.usuario))==='SIM'}))
    .sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
}
function definirPermissaoContador(d){return withLock_(()=>{
  const u=auth_(d.token);requireSupervisor_(u);
  const username=norm_(d.usuario),permitido=d.permitido;
  if(typeof permitido!=='boolean')throw Error('Permissão inválida: informe verdadeiro ou falso.');
  const target=table_('USUARIOS').find(x=>x.usuario===username&&['APONTADOR','CONTADOR'].includes(x.perfil)&&x.ativo==='SIM');
  if(!target)throw Error('Apontador não encontrado ou inativo.');
  const key='PERMITIR_RECONTAGEM_USUARIO_'+username,value=permitido?'SIM':'NAO';
  const rows=table_('CONFIG'),i=rows.findIndex(x=>x.chave===key),previous=i>=0?norm_(rows[i].valor):'NAO';
  if(i>=0)put_(sh_('CONFIG'),i+2,2,[[value]]);else appendMany_('CONFIG',[[key,value]]);
  writeAudit_(u.usuario,'PERMISSAO_RECONTAGEM_USUARIO','USUARIO',username,{anterior:previous,atual:value});
  return {ok:true,usuario:username,permitido};
});}

function modoOperacao_(){
  const value=norm_(prop_('INVENTARIO_MODO'));
  if(value===MODO_OFICIAL||getConfig_('OFICIAL_CONFIRMADO')==='SIM')return MODO_OFICIAL;
  if(![MODO_TESTE,MODO_OFICIAL].includes(value))throw Error('Modo do inventário inválido. Consulte a administração.');
  return value;
}
function exigirSemLimpeza_(){
  if(![MODO_TESTE,MODO_OFICIAL].includes(norm_(prop_('INVENTARIO_MODO'))))throw Error('Modo do inventário inválido. Consulte a administração.');
  if(prop_('LIMPEZA_EM_ANDAMENTO')==='SIM')throw Error('Limpeza de testes pendente. O administrador deve concluí-la antes de continuar.');
}
function resumoAmbiente_(){
  const nomes=['CONTAGENS','RESULTADOS','APROVACOES','RODADAS'];
  const quantidades=Object.fromEntries(nomes.map(nome=>[nome.toLowerCase(),table_(nome).length]));
  return {modo:modoOperacao_(),limpeza_pendente:prop_('LIMPEZA_EM_ANDAMENTO')==='SIM',
    quantidades,rodadas_superiores:table_('RODADAS').filter(x=>Number(x.numero)>1||x.status!=='ABERTA').length};
}
/** Consulta administrativa; não expõe senhas, tokens ou dados do SAP. */
function estadoAmbiente(d){const u=auth_(d.token);requireAdmin_(u);return resumoAmbiente_();}
/** Exclusivamente modo TESTE: apaga dados operacionais de simulação e restaura rodada 1.
 * Conserva BASE_ESTOQUE, INVENTARIOS, USUARIOS, SESSOES e CONFIG.
 * Em caso de interrupção, bloqueia novas operações até nova chamada de limpeza.
 */
function limparDadosTeste(d){return withLock_(()=>{
  const u=auth_(d.token);requireAdmin_(u);
  if(modoOperacao_()!==MODO_TESTE)throw Error('Limpeza proibida: o inventário já está em modo OFICIAL.');
  if(str_(d.confirmacao)!=='APAGAR TESTES')throw Error('Confirmação inválida. Digite APAGAR TESTES.');
  const inv=activeInventory_(),base=inventoryBase_(inv.inventario_id);
  if(!base.length)throw Error('Não há base SAP disponível para reabrir a rodada inicial.');
  verificarInventario_();
  const antes=resumoAmbiente_();
  const setores=[...new Set(base.map(x=>str_(x.centro)+'|'+str_(x.deposito)))].sort();
  const backup=copiarBanco_();
  for(const name of ['CONTAGENS','RESULTADOS','APROVACOES'])replaceRows_(name,[]);
  replaceRows_('RODADAS',setores.map(item=>{
    const divisor=item.indexOf('|'),centro=item.slice(0,divisor),deposito=item.slice(divisor+1);
    return [uuid_(),inv.inventario_id,centro,deposito,1,'ABERTA',iso_(),'',''];
  }));
  writeAudit_(u.usuario,'AMBIENTE_TESTE_LIMPO','INVENTARIO',inv.inventario_id,
    {backup,contagens:antes.quantidades.contagens,resultados:antes.quantidades.resultados,
     aprovacoes:antes.quantidades.aprovacoes,rodadas:antes.quantidades.rodadas,
     setores_restaurados:setores.length});
  commit_();
  props_().deleteProperty('LIMPEZA_EM_ANDAMENTO');
  return {ok:true,modo:MODO_TESTE,limpeza_pendente:false,quantidades:{contagens:0,resultados:0,aprovacoes:0,rodadas:setores.length},rodadas_superiores:false,setores_restaurados:setores.length};
});}
/** Transição permanente TESTE -> OFICIAL. Nunca há método inverso. */
function iniciarInventarioOficial(d){return withLock_(()=>{
  const u=auth_(d.token);requireAdmin_(u);
  if(modoOperacao_()!==MODO_TESTE)throw Error('O inventário já está no modo OFICIAL; não pode ser revertido.');
  exigirSemLimpeza_();
  if(str_(d.confirmacao)!=='INICIAR INVENTARIO OFICIAL')throw Error('Confirmação inválida. Digite INICIAR INVENTARIO OFICIAL.');
  const resumo=resumoAmbiente_();
  if(resumo.quantidades.contagens||resumo.quantidades.resultados||resumo.quantidades.aprovacoes||resumo.rodadas_superiores)
    throw Error('Há dados ou rodadas de teste. Utilize Limpar registros de teste antes de ativar o modo OFICIAL.');
  if(!resumo.quantidades.rodadas)throw Error('Nenhuma rodada inicial está disponível.');
  verificarInventario_();
  const backup=copiarBanco_();
  appendMany_('CONFIG',[['OFICIAL_CONFIRMADO','SIM']]);
  const inv=activeInventory_();
  writeAudit_(u.usuario,'MODO_OFICIAL_ATIVADO','INVENTARIO',inv.inventario_id,
    {backup,modo_anterior:MODO_TESTE,modo_novo:MODO_OFICIAL});
  commit_();
  // Mantém compatibilidade com versões antigas. O marcador e a auditoria já estão persistidos.
  props_().setProperty('INVENTARIO_MODO',MODO_OFICIAL);
  return {ok:true,modo:MODO_OFICIAL};
});}


/** Execute MANUALMENTE no editor Apps Script ANTES de publicar a Web App.
 * Propriedades: SAP_SOURCE_ID, WEB_ORIGIN, ADMIN_USER, ADMIN_PASSWORD.
 */
function instalarProjeto(){
  if(prop_('DB_SPREADSHEET_ID'))throw Error('Banco já instalado. Operação cancelada para preservar dados.');
  const sourceId=prop_('SAP_SOURCE_ID'),origin=prop_('WEB_ORIGIN'),user=norm_(prop_('ADMIN_USER')),password=prop_('ADMIN_PASSWORD');
  if(!sourceId||!origin||!user||!password)throw Error('Configure SAP_SOURCE_ID, WEB_ORIGIN, ADMIN_USER e ADMIN_PASSWORD nas Propriedades do script.');
  if(!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin))throw Error('WEB_ORIGIN deve ser somente a origem HTTPS, sem caminho nem barra final.');
  if(password.length<12)throw Error('ADMIN_PASSWORD precisa ter no mínimo 12 caracteres.');
  const source=SpreadsheetApp.openById(sourceId).getSheetByName('Data');if(!source)throw Error('Aba Data ausente na planilha SAP de origem.');
  const pepper=random_();props_().setProperty('AUTH_PEPPER',pepper);
  const db=SpreadsheetApp.create('INVENTARIO - BANCO DE DADOS');props_().setProperty('DB_SPREADSHEET_ID',db.getId());
  const original=db.getSheets()[0];let first=true;
  for(const [name,headers] of Object.entries(SCHEMA)){
    const s=first?original:db.insertSheet(name);first=false;s.setName(name);
    s.getRange(1,1,1,headers.length).setValues([headers]);s.setFrozenRows(1);s.getRange(1,1,1,headers.length).setBackground('#edf1f5').setFontWeight('bold');
    if(name==='CONTAGENS')s.getRange(2,18,Math.max(1,s.getMaxRows()-1),1).setNumberFormat('@');
  }
  for(const [k,v] of Object.entries(DEFAULT_CONFIG))appendMany_('CONFIG',[[k,v]]);
  const salt=random_();appendMany_('USUARIOS',[[uuid_(),user,'Administrador inicial','ADMIN','SIM',salt,passHash_(password,salt),iso_()]]);
  props_().deleteProperty('ADMIN_PASSWORD');
  const imported=importarSAPInterno_(sourceId,source);
  props_().setProperty('INVENTARIO_MODO',MODO_TESTE);
  writeAudit_(user,'INSTALAR_PROJETO','INVENTARIO',imported.inventario_id,{importados:imported.itens,consolidados:imported.duplicados});
  Logger.log('INSTALAÇÃO CONCLUÍDA. Banco: '+db.getUrl());
  return {banco_url:db.getUrl(),...imported};
}
/** Valida a origem SAP e constrói uma nova fotografia, sem alterar a planilha origem. */
function lerBaseSAP_(source,inventoryId){
  const range=source.getDataRange();
  // getDisplayValues conserva códigos com zeros à esquerda; getValues evita que
  // a quantidade numérica 1106, exibida como "1.106", seja importada como 1.106.
  const values=range.getDisplayValues(),rawValues=range.getValues();
  if(values.length<2)throw Error('A base SAP de origem está vazia.');
  const names=values.shift().map(s=>norm_(s).normalize('NFD').replace(/[\u0300-\u036f]/g,''));
  const required=['CODIGO PRODUTO','DESCRICAO PRODUTO','UNIDADE DE MEDIDA','CENTRO','DEPOSITO','DESCRICAO DO DEPOSITO','QUANTIDADE','VALOR','MOEDA','ESTOQUE BLOQUEADO','EM TRANSFERENCIA (CENTRO)','TRANSITO E TE'];
  const indices=required.map(x=>{const n=names.indexOf(x);if(n<0)throw Error('Coluna SAP ausente: '+x);return n;});
  const mapped=new Map();let duplicated=0;
  values.forEach((row,index)=>{
    const c=indices.map(i=>str_(row[i]));
    if(!c[0]){if(c.some(x=>x!==''))throw Error('Linha '+(index+2)+' do SAP sem código de produto.');return;}
    if(!c[3])throw Error('Linha '+(index+2)+' sem centro.');
    if(!c[2])throw Error('Linha '+(index+2)+' sem unidade de medida.');
    if(!c[8])throw Error('Linha '+(index+2)+' sem moeda.');
    const key=normalizeKey_(c[0],c[3],c[4]);
    const rawRow=rawValues[index+1]||[];
    const quantidadeSAP=(field,label)=>{
      const raw=rawRow[indices[field]];
      return decimalSAP_(raw===null||raw===undefined||raw===''?(c[field]||'0'):raw,label);
    };
    const qty=quantidadeSAP(6,'QUANTIDADE na linha '+(index+2));
    const valor=quantidadeSAP(7,'VALOR na linha '+(index+2));
    const bloq=quantidadeSAP(9,'ESTOQUE BLOQUEADO');
    const trans=quantidadeSAP(10,'EM TRANSFERENCIA');
    const te=quantidadeSAP(11,'TRANSITO E TE');
    if(mapped.has(key)){
      const prev=mapped.get(key);
      if(norm_(prev[4])!==norm_(c[2])||norm_(prev[10])!==norm_(c[8]))throw Error('Mesmo código/centro/depósito com UM ou moeda diferente: '+key);
      prev[8]+=qty;prev[9]+=valor;prev[11]+=bloq;prev[12]+=trans;prev[13]+=te;duplicated++;
    }else mapped.set(key,[inventoryId,key,c[0],c[1],c[2],c[3],c[4],c[5],qty,valor,c[8],bloq,trans,te]);
  });
  if(!mapped.size)throw Error('A origem SAP não contém produtos importáveis.');
  return {registros:[...mapped.values()].sort((a,b)=>a[1].localeCompare(b[1])),duplicados:duplicated};
}
function setoresDaBaseSAP_(registros,inventoryId){
  const setores=[...new Set(registros.map(x=>str_(x[5])+'|'+str_(x[6])))].sort();
  return setores.map(item=>{
    const div=item.indexOf('|'),centro=item.slice(0,div),deposito=item.slice(div+1);
    return [uuid_(),inventoryId,centro,deposito,1,'ABERTA',iso_(),'',''];
  });
}
function importarSAPInterno_(sourceId,source){
  const inv=uuid_(),parsed=lerBaseSAP_(source,inv);
  appendMany_('BASE_ESTOQUE',parsed.registros);
  appendMany_('INVENTARIOS',[[inv,'Inventário Geral',iso_(),'ATIVO',sourceId]]);
  const setores=setoresDaBaseSAP_(parsed.registros,inv);
  appendMany_('RODADAS',setores);
  return {inventario_id:inv,itens:parsed.registros.length,duplicados:parsed.duplicados,setores:setores.length};
}
/** A atualização não pode invalidar contagens já executadas. */
function bloqueiosAtualizacaoSAP_(){
  const impedimentos=[];
  if(modoOperacao_()!==MODO_TESTE)impedimentos.push('A base SAP está congelada no modo OFICIAL.');
  if(prop_('LIMPEZA_EM_ANDAMENTO')==='SIM')impedimentos.push('Há limpeza de testes interrompida.');
  for(const nome of ['CONTAGENS','RESULTADOS','APROVACOES'])
    if(table_(nome).length)impedimentos.push('Há registros na aba '+nome+'. Use Limpar registros de teste antes de sincronizar.');
  if(table_('RODADAS').some(r=>Number(r.numero)!==1||str_(r.status)!=='ABERTA'||str_(r.encerrada_em)!==''))
    impedimentos.push('Há rodadas encerradas/reabertas ou posteriores à primeira. Limpe os testes antes de sincronizar.');
  return impedimentos;
}
function resumoDiferencasSAP_(anteriores,proximos){
  const keys=SCHEMA.BASE_ESTOQUE;
  const oldMap=new Map(anteriores.map(x=>[str_(x.chave),x]));
  const novoMap=new Map(proximos.map(row=>[str_(row[1]),Object.fromEntries(keys.map((k,i)=>[k,row[i]]))]));
  let novos=0,removidos=0,alterados=0,saldos=0,descricoes=0,unidades=0;
  const exemplos=[];
  for(const [key,novo] of novoMap){
    const antigo=oldMap.get(key);
    if(!antigo){novos++;if(exemplos.length<8)exemplos.push({chave:key,tipo:'NOVO'});continue;}
    if(keys.slice(2).some(k=>str_(antigo[k])!==str_(novo[k]))){
      alterados++;
      if(Number(antigo.quantidade_sap)!==Number(novo.quantidade_sap))saldos++;
      if(str_(antigo.descricao)!==str_(novo.descricao))descricoes++;
      if(str_(antigo.um)!==str_(novo.um))unidades++;
      if(exemplos.length<8)exemplos.push({chave:key,tipo:'ALTERADO'});
    }
  }
  for(const key of oldMap.keys())if(!novoMap.has(key)){
    removidos++;if(exemplos.length<8)exemplos.push({chave:key,tipo:'REMOVIDO'});
  }
  return {anteriores:anteriores.length,atuais:proximos.length,novos,removidos,alterados,saldos,descricoes,unidades,exemplos,
    setores:[...new Set(proximos.map(r=>str_(r[5])+'|'+str_(r[6])))].length,
    ha_alteracoes:Boolean(novos||removidos||alterados)};
}
function prepararAtualizacaoSAP_(){
  const inv=activeInventory_(),sourceId=prop_('SAP_SOURCE_ID');
  if(!sourceId||str_(inv.fonte_id)!==sourceId)throw Error('A origem SAP cadastrada diverge da origem do inventário.');
  const source=SpreadsheetApp.openById(sourceId).getSheetByName('Data');
  if(!source)throw Error('A aba Data não existe na planilha SAP de origem.');
  const dados=lerBaseSAP_(source,inv.inventario_id),anteriores=table_('BASE_ESTOQUE');
  const resumo=resumoDiferencasSAP_(anteriores,dados.registros);
  const assinatura=sha_(JSON.stringify({inv:inv.inventario_id,
    old:anteriores.map(r=>SCHEMA.BASE_ESTOQUE.map(k=>str_(r[k]))).sort((a,b)=>a[1].localeCompare(b[1])),
    novo:dados.registros}));
  return {inv,dados,resumo,assinatura};
}
function previsualizarAtualizacaoSAP(d){
  const u=auth_(d.token);requireAdmin_(u);exigirSemLimpeza_();
  const preparado=prepararAtualizacaoSAP_(),impedimentos=bloqueiosAtualizacaoSAP_();
  return {...preparado.resumo,assinatura:preparado.assinatura,impedimentos,
    pode_atualizar:impedimentos.length===0&&preparado.resumo.ha_alteracoes};
}
function atualizarBaseSAP(d){return withLock_(()=>{
  const u=auth_(d.token);requireAdmin_(u);exigirSemLimpeza_();
  const impedimentos=bloqueiosAtualizacaoSAP_();
  if(impedimentos.length)throw Error(impedimentos.join(' '));
  if(str_(d.confirmacao)!=='ATUALIZAR BASE SAP')throw Error('Confirmação inválida. Digite ATUALIZAR BASE SAP.');
  const preparado=prepararAtualizacaoSAP_();
  if(!preparado.resumo.ha_alteracoes)throw Error('A base SAP já está atualizada.');
  if(str_(d.assinatura)!==preparado.assinatura)throw Error('A planilha SAP ou a base atual mudou após a prévia. Faça uma nova pré-visualização.');
  const atual=verificarInventario_(),backup=copiarBanco_();
  const novas=setoresDaBaseSAP_(preparado.dados.registros,preparado.inv.inventario_id);
  replaceRows_('BASE_ESTOQUE',preparado.dados.registros);
  replaceRows_('RODADAS',novas);
  writeAudit_(u.usuario,'BASE_SAP_ATUALIZADA','INVENTARIO',preparado.inv.inventario_id,
    {...preparado.resumo,setores:novas.length,versao:atual.base,backup,assinatura:preparado.assinatura});
  return {ok:true,...preparado.resumo,versao:atual.base,quando:iso_()};
});}

/** Apenas identificação do transporte (não revela informações SAP). */
function ping(){return {ok:true,servico:'Sistema de Inventário',versao:'2.1'};}
function entrar(d){return withLock_(()=>{
  modoOperacao_();
  const user=norm_(d&&d.usuario),pass=str_(d&&d.senha);
  if(!user||!pass)throw Error('Informe usuário e senha.');
  if(!/^[A-Z0-9._-]{3,40}$/.test(user)||pass.length>128)
    throw Error('Usuário ou senha inválidos.');
  const cache=CacheService.getScriptCache(),key='fail:'+sha_(user).slice(0,24),fails=Number(cache.get(key)||0);
  if(fails>=5)throw Error('Muitas tentativas. Tente novamente em 15 minutos.');
  const row=table_('USUARIOS').find(x=>x.usuario===user&&x.ativo==='SIM');
  const known=passHash_(pass,row?row.salt:'usuario-desconhecido');
  if(!row||row.hash!==known){cache.put(key,String(fails+1),900);writeAudit_(user,'LOGIN_FALHA','USUARIO',user,{});commit_();throw Error('Usuário ou senha inválidos.');}
  cache.remove(key);
  const token=random_(),expires=new Date(Date.now()+SESSION_HOURS*3600000).toISOString();
  appendMany_('SESSOES',[[sha_(token),user,expires,iso_(),'']]);
  writeAudit_(user,'LOGIN','SESSAO',user,{});
  return {token,usuario:{usuario:row.usuario,nome:row.nome,perfil:perfilExibido_(row.perfil)},expira_em:expires};
});}
function sair(d){return withLock_(()=>{
  const u=auth_(d.token),rows=table_('SESSOES'),idx=rows.findIndex(r=>r.token_hash===sha_(d.token));
  if(idx>=0)put_(sh_('SESSOES'),idx+2,5,[['SIM']]);
  writeAudit_(u.usuario,'LOGOUT','SESSAO',u.usuario,{});return {ok:true};
});}
function sessaoAtual(d){return {usuario:auth_(d.token),inventario:activeInventory_().nome};}
function carregarContexto(d){exigirSemLimpeza_();const u=auth_(d.token),inv=activeInventory_();const rounds=table_('RODADAS').filter(r=>r.inventario_id===inv.inventario_id);const grouping=new Map();for(const r of rounds){const k=r.centro+'|'+r.deposito,prev=grouping.get(k);if(!prev||Number(r.numero)>Number(prev.numero))grouping.set(k,r);}
  return {usuario:u,inventario:{id:inv.inventario_id,nome:'Inventário Geral'},modo:modoOperacao_(),setores:[...grouping.values()].map(r=>({centro:String(r.centro),deposito:String(r.deposito),rodada_id:r.rodada_id,numero:Number(r.numero),status:r.status})).sort((a,b)=>a.centro.localeCompare(b.centro)||a.deposito.localeCompare(b.deposito))};}
function consultarProduto(d){exigirSemLimpeza_();const u=auth_(d.token);requireCounting_(u);
  const inv=activeInventory_(),center=limitarFiltro_(d.centro,'Centro',20),
    depot=limitarFiltro_(d.deposito,'Depósito',20),code=limitarFiltro_(d.codigo,'Código SAP',80);
  const rounds=sector_(inv.inventario_id,center,depot),r=rounds[rounds.length-1];if(!r||r.status!=='ABERTA')throw Error('Não há rodada aberta para o centro/depósito escolhido.');
  const lista=table_('BASE_ESTOQUE'),index=lista.findIndex(x=>x.inventario_id===inv.inventario_id&&str_(x.centro)===center&&str_(x.deposito)===depot&&str_(x.codigo)===code),p=lista[index];if(!p)throw Error('Código não encontrado na base SAP deste centro e depósito.');
  const targets=targetForRound_(r,[p],resultadosAtivos_());
  if(!targets.some(x=>str_(x.codigo)===code))throw Error('Este material já foi conferido ou não pertence à rodada atual.');
  if(!podeRecontarUsuario_(u.usuario)&&Number(r.numero)>1){
    const olderIds=new Set(rounds.filter(x=>Number(x.numero)<Number(r.numero)).map(x=>x.rodada_id));
    if(table_('CONTAGENS').some(x=>olderIds.has(x.rodada_id)&&str_(x.codigo)===code&&x.usuario===u.usuario))throw Error('Você já contou este material em rodada anterior. Solicite outro apontador.');
  }
  return {modo:modoOperacao_(),codigo:code,descricao:p.descricao,um:p.um,centro:center,deposito:depot,rodada_id:r.rodada_id,rodada_numero:Number(r.numero),linha:index+2,aberta_em:str_(r.aberta_em),ja_contado:table_('CONTAGENS').some(c=>c.rodada_id===r.rodada_id&&str_(c.codigo)===code)};
}
/** Carregamento por centro/depósito e usuário: um acesso em vez de um acesso por tecla.
 * A lista é auxiliar (somente código/descrição/UM), NUNCA substitui consultarProduto/salvarContagem
 * que validam autorização e rodada novamente na hora de registrar.
 */
function catalogoProdutos(d){
  exigirSemLimpeza_();
  const u=auth_(d.token);requireCounting_(u);const inv=activeInventory_(),
    centro=limitarFiltro_(d.centro,'Centro',20),deposito=limitarFiltro_(d.deposito,'Depósito',20);
  if(!centro)throw Error('Selecione o centro e o depósito antes de pesquisar.');
  const rodadas=sector_(inv.inventario_id,centro,deposito),rodada=rodadas[rodadas.length-1];
  if(!rodada||rodada.status!=='ABERTA')return {rodada_id:rodada?rodada.rodada_id:'',itens:[],unidades_medida:[]};
  // Catálogo leva apenas as 7 colunas necessárias, em vez das 14 da base inteira.
  const sheet=sh_('BASE_ESTOQUE'),last=sheet.getLastRow();
  const rows=last>1?sheet.getRange(2,1,last-1,7).getValues():[];
  // A consulta já percorre a base ativa: devolva somente as UMs distintas, inclusive
  // as de outros depósitos, sem novas chamadas nem exposição de estoque SAP.
  const unidades_medida=[...new Set(rows
    .filter(row=>str_(row[0])===str_(inv.inventario_id))
    .map(row=>norm_(row[4])).filter(Boolean))]
    .sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true}));
  const base=rows.filter(row=>str_(row[0])===str_(inv.inventario_id)&&str_(row[5])===centro&&str_(row[6])===deposito)
    .map(row=>({codigo:str_(row[2]),descricao:str_(row[3]),um:str_(row[4]),centro:str_(row[5]),deposito:str_(row[6])}));
  const alvos=Number(rodada.numero)===1?base:targetForRound_(rodada,base,resultadosAtivos_());
  let jaContados=new Set();
  if(Number(rodada.numero)>1&&!podeRecontarUsuario_(u.usuario)){
    const anteriores=new Set(rodadas.filter(r=>Number(r.numero)<Number(rodada.numero)).map(r=>str_(r.rodada_id)));
    jaContados=new Set(table_('CONTAGENS').filter(c=>c.usuario===u.usuario&&anteriores.has(str_(c.rodada_id))).map(c=>str_(c.codigo)));
  }
  return {rodada_id:rodada.rodada_id,unidades_medida,itens:alvos.filter(p=>!jaContados.has(str_(p.codigo))).map(p=>({codigo:str_(p.codigo),descricao:str_(p.descricao),um:str_(p.um)}))};
}

/** Acompanhamento leve: filtros/paginação sem remontar endereços, aprovações ou painel inteiro. */
function filtrarAcompanhamento(d){
  exigirSemLimpeza_();
  const u=auth_(d.token);requireDashboard_(u);
  const inv=activeInventory_(),f=d.acompanhamento||{},
    centro=limitarFiltro_(f.centro,'Centro',20),deposito=limitarFiltro_(f.deposito,'Depósito',20);
  limitarFiltro_(f.termo,'Busca',160);limitarFiltro_(f.codigo,'Código',80);
  if(!centro){
    if(d.detalhamento_financeiro)throw Error('Selecione um centro para consultar as divergências financeiras.');
    return {...acompanharProdutos_([],[],[],[],f),metricas:{...metricasProdutos_([],[],[]),acuracidade:acuracidadeEstoque_([],[],[],[],f)}};
  }
  // Consulta leve: 11 colunas, incluindo quantidade, valor e moeda SAP.
  const sheet=sh_('BASE_ESTOQUE'),last=sheet.getLastRow();
  const rows=last>1?sheet.getRange(2,1,last-1,11).getValues():[];
  const itens=rows.filter(row=>str_(row[0])===str_(inv.inventario_id)&&str_(row[5])===centro&&(!deposito||str_(row[6])===deposito))
    .map(row=>({chave:str_(row[1]),codigo:str_(row[2]),descricao:str_(row[3]),
      um:str_(row[4]),centro:str_(row[5]),deposito:str_(row[6]),
      quantidade_sap:row[8],valor_sap:row[9],moeda:str_(row[10])}));
  const contagens=table_('CONTAGENS').filter(c=>c.inventario_id===inv.inventario_id&&str_(c.centro)===centro&&(!deposito||str_(c.deposito)===deposito));
  const resultados=resultadosAtivos_().filter(r=>r.inventario_id===inv.inventario_id&&str_(r.centro)===centro&&(!deposito||str_(r.deposito)===deposito));
  const rodadas=table_('RODADAS').filter(r=>r.inventario_id===inv.inventario_id&&str_(r.centro)===centro&&(!deposito||str_(r.deposito)===deposito));
  // Detalhamento financeiro somente sob demanda (ao clicar em Excedentes/Faltas).
  // Reutiliza a rota já autorizada pelo Bridge e limita o retorno a 40 materiais.
  if(d.detalhamento_financeiro){
    const tipo=norm_(d.detalhamento_financeiro.tipo);
    if(!['EXCEDENTE','FALTA'].includes(tipo))throw Error('Tipo de divergência financeira inválido.');
    const paginaSolicitada=Number(d.detalhamento_financeiro.pagina||1);
    if(!Number.isSafeInteger(paginaSolicitada)||paginaSolicitada<1)throw Error('Página financeira inválida.');
    const financeiro=acuracidadeEstoque_(itens,contagens,rodadas,resultados,{...f,detalhar_financeiro:true}).financeira;
    const itensTipo=financeiro.status==='OK'?financeiro.divergencias
      .filter(x=>tipo==='EXCEDENTE'?x.diferenca>0:x.diferenca<0):[];
    const limite=40,total=itensTipo.length,total_paginas=Math.max(1,Math.ceil(total/limite));
    const pagina=Math.min(paginaSolicitada,total_paginas);
    const inicio=(pagina-1)*limite;
    return {financeiro_detalhes:{
      tipo,status:financeiro.status,moeda:financeiro.moeda,centro,deposito,
      total,pagina,total_paginas,
      valor_total:tipo==='EXCEDENTE'?financeiro.excedentes:financeiro.faltas,
      itens:itensTipo.slice(inicio,inicio+limite)
    }};
  }
  return {...acompanharProdutos_(itens,contagens,resultados,rodadas,f),
    metricas:{...metricasProdutos_(itens,contagens,resultados),acuracidade:acuracidadeEstoque_(itens,contagens,rodadas,resultados,f)}};
}

/** Sugestões por código ou descrição, limitadas a 12, sempre no setor/rodada permitidos. */
function sugerirProdutos(d){
  exigirSemLimpeza_();
  const u=auth_(d.token);requireCounting_(u);const inv=activeInventory_();
  const center=limitarFiltro_(d.centro,'Centro',20),depot=limitarFiltro_(d.deposito,'Depósito',20),
    term=norm_(limitarFiltro_(d.termo,'Busca de materiais',160)).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  if(!center||term.length<2)return {itens:[],limite:12};
  const rounds=sector_(inv.inventario_id,center,depot),r=rounds[rounds.length-1];
  if(!r||r.status!=='ABERTA')return {itens:[],limite:12};
  const base=inventoryBase_(inv.inventario_id,center,depot);
  const targets=targetForRound_(r,base,resultadosAtivos_());
  const past=Number(r.numero)>1&&!podeRecontarUsuario_(u.usuario)
    ?new Set(table_('CONTAGENS').filter(x=>x.usuario===u.usuario&&rounds.some(z=>z.rodada_id===x.rodada_id&&Number(z.numero)<Number(r.numero))).map(x=>str_(x.codigo)))
    :new Set();
  const itens=[];
  for(const x of targets){
    if(past.has(str_(x.codigo)))continue;
    const descricao=norm_(x.descricao).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    if(str_(x.codigo).toUpperCase().includes(term)||descricao.includes(term)){
      itens.push({codigo:str_(x.codigo),descricao:str_(x.descricao),um:str_(x.um)});
      if(itens.length===12)break;
    }
  }
  return {itens,limite:12};
}

function salvarContagem(d){return withLock_(()=>{
  if(!d||typeof d!=='object'||Array.isArray(d)||JSON.stringify(d).length>16000)throw Error('Ficha inválida.');

  exigirSemLimpeza_();const u=auth_(d.token);requireCounting_(u);const inv=activeInventory_(),req=str_(d.request_id);if(req.length<12)throw Error('Identificador do lançamento inválido.');
  if(!/^[a-zA-Z0-9_-]{12,128}$/.test(req))throw Error('Identificador do lançamento inválido.');
  const registros=table_('CONTAGENS'),old=registros.find(x=>x.request_id===req);
  const campos=['modo','centro','deposito','codigo','rodada_id','aberta_em','quantidade','rua','zona','posicao','palete','um','data_contagem','primeiro_conferente','segundo_conferente','etiqueta','lote'];
  if(campos.some(k=>d[k]!=null&&!['string','number'].includes(typeof d[k])))throw Error('Campo da ficha inválido.');
  const assinatura=sha_(JSON.stringify(campos.map(k=>str_(d[k]))));
  if(old){
    const log=table_('AUDITORIA').find(x=>x.acao==='CONTAGEM_REGISTRADA'&&x.referencia===old.lancamento_id);
    if(old.usuario!==u.usuario||old.inventario_id!==inv.inventario_id||!log||JSON.parse(log.detalhes).assinatura!==assinatura)
      throw Error('Identificador em conflito. Consulte a supervisão.');
    return {ok:true,duplicado:true,lancamento_id:old.lancamento_id};
  }
  if(d.modo!==modoOperacao_())throw Error('Modo alterado. Atualize a página e consulte a supervisão.');
  const lote=str_(d.lote)?textoSeguro_(d.lote,'Lote',1,40,false):'';
  const dispositivo=str_(d.dispositivo)?textoSeguro_(d.dispositivo,'Dispositivo',1,100,false):'sem identificação';
  const center=str_(d.centro),depot=str_(d.deposito),code=str_(d.codigo),rounds=sector_(inv.inventario_id,center,depot),r=rounds[rounds.length-1];
  if(!r||r.status!=='ABERTA')throw Error('Rodada encerrada ou inexistente.');
  if(rounds.filter(x=>x.status==='ABERTA').length!==1)throw Error('Rodadas simultâneas no mesmo depósito. Solicite revisão.');
  if(!d.rodada_id||str_(d.rodada_id)!==str_(r.rodada_id)||str_(d.aberta_em)!==str_(r.aberta_em))throw Error('Rodada mudou. Atualize e busque o produto novamente.');
  const resultados=resultadosAtivos_();
  if(resultados.some(x=>x.rodada_id===r.rodada_id))throw Error('Esta rodada está em processo de fechamento. Solicite ao supervisor a conclusão.');
  // A linha é só uma pista. Revalidar no servidor todos os componentes da chave.
  let p;
  const pos=Number(d.linha),sheet=sh_('BASE_ESTOQUE');
  if(Number.isSafeInteger(pos)&&pos>=2&&pos<=sheet.getLastRow()){
    const row=sheet.getRange(pos,1,1,7).getValues()[0];
    if(row[0]===inv.inventario_id&&str_(row[2])===code&&str_(row[5])===center&&str_(row[6])===depot)p={codigo:code,um:row[4]};
  }
  if(!p)p=inventoryBase_(inv.inventario_id,center,depot).find(x=>str_(x.codigo)===code);
  if(!p)throw Error('Produto ausente na base SAP.');
  if(!targetForRound_(r,[p],resultados).some(x=>str_(x.codigo)===code))throw Error('Produto já conferido; não pode ser contado novamente.');
  const um=norm_(p.um),umEscolhida=norm_(d.um);
  if(!umEscolhida)throw Error('Selecione a Unidade de Medida do produto.');
  if(!um||umEscolhida!==um)throw Error('Unidade de Medida selecionada não corresponde à base SAP deste produto: '+(um||'não cadastrada')+'.');
  const qty=decimalContagem_(d.quantidade,'Quantidade Contada');
  const precision=['UN','UND','PÇ','PC','PCS','EA','CX','KIT'].includes(um)?0:3;
  if((typeof d.quantidade==='string'&&d.quantidade.includes(',')&&d.quantidade.split(',')[1].replace(/0+$/,'').length>precision)||qty>999999999999||!Number.isSafeInteger(Math.round(qty*1000))||Math.abs(qty*Math.pow(10,precision)-Math.round(qty*Math.pow(10,precision)))>0.000001)throw Error('Unidade '+um+' aceita no máximo '+precision+' casa(s) decimal(is).');
  if(qty>0&&['rua','zona','posicao','palete'].some(k=>str_(d[k])===''))throw Error('Informe Rua, Zona, Posição e Palete.');
  // Rua, Zona e Palete permanecem numéricos. Posição é um identificador alfanumérico, não um número.
  const location=['rua','zona','posicao','palete'].map(k=>{
    if(qty===0&&str_(d[k])==='')return '';
    return k==='posicao'?normalizarPosicao_(d[k]):integer_(d[k],k);
  });
  if(!podeRecontarUsuario_(u.usuario)&&Number(r.numero)>1){const prevIds=new Set(rounds.filter(x=>Number(x.numero)<Number(r.numero)).map(x=>x.rodada_id));if(registros.some(x=>prevIds.has(x.rodada_id)&&str_(x.codigo)===code&&x.usuario===u.usuario))throw Error('Outro apontador deve realizar esta rodada.');}
  const dataContagem=validarDataContagem_(d.data_contagem),
    primeiroConferente=validarConferente_(d.primeiro_conferente,'1º Conferente'),
    segundoConferente=validarConferente_(d.segundo_conferente,'2º Conferente'),
    etiqueta=validarEtiqueta_(d.etiqueta);
  if(norm_(primeiroConferente)===norm_(segundoConferente))throw Error('Informe dois conferentes distintos.');
  // Controle progressivo: depósitos com faixas configuradas exigem etiqueta
  // atribuída e não baixada. Depósitos sem faixa mantêm compatibilidade legado.
  const movimentosEtiquetas=lerMovimentosEtiquetas_();
  if(movimentosEtiquetas.some(m=>str_(m.inventario_id)===str_(inv.inventario_id))){
    const estadoEtiquetas=reconstruirEtiquetas_(movimentosEtiquetas,inv.inventario_id);
    // Uma vez que o setor recebe etiquetas, não volta à entrada livre quando
    // toda a faixa é retirada/transferida: isso impediria contagens sem alocação.
    const setorConfigurado=movimentosEtiquetas.some(x=>
      str_(x.inventario_id)===str_(inv.inventario_id)&&(
        (str_(x.centro_origem)===center&&str_(x.deposito_origem)===depot)||
        (str_(x.centro_destino)===center&&str_(x.deposito_destino)===depot)
      ));
    if(setorConfigurado){
      const numero=Number(etiqueta),atribuida=estadoEtiquetas.atribuicoes.some(x=>
        pertenceAoSetor_(x,center,depot)&&conterEtiquetaEmFaixa_(numero,x));
      const reservadaFora=estadoEtiquetas.atribuicoes.some(x=>
        conterEtiquetaEmFaixa_(numero,x)&&!pertenceAoSetor_(x,center,depot));
      const baixada=estadoEtiquetas.danificadas.some(x=>conterEtiquetaEmFaixa_(numero,x));
      if(reservadaFora||baixada||(setorConfigurado&&!atribuida))
        throw Error('Etiqueta não disponível para este centro/depósito: fora da distribuição, transferida ou baixada.');
    }
  }
  const existentes=registros;
  const etiquetaNormalizada=etiquetaChave_(etiqueta);
  for(const lancamento of existentes){
    if(str_(lancamento.inventario_id)!==str_(inv.inventario_id)
      ||str_(lancamento.centro)!==center||str_(lancamento.deposito)!==depot
      ||etiquetaChave_(lancamento.etiqueta)!==etiquetaNormalizada)continue;
    if(str_(lancamento.codigo)!==code)throw Error('Etiqueta já vinculada a outro produto deste centro e depósito.');
    if(str_(lancamento.rodada_id)===str_(r.rodada_id))throw Error('Etiqueta já lançada nesta rodada. Confira a ficha para evitar duplicidade.');
  }
  const id=uuid_();appendMany_('CONTAGENS',[[id,req,r.rodada_id,inv.inventario_id,code,center,depot,...location,qty,u.usuario,iso_(),dataContagem,primeiroConferente,segundoConferente,etiqueta]]);
  writeAudit_(u.usuario,'CONTAGEM_REGISTRADA','CONTAGEM',id,{codigo:code,centro:center,deposito:depot,rodada:Number(r.numero),quantidade:qty,
    rua:location[0],zona:location[1],posicao:location[2],palete:location[3],
    data_contagem:dataContagem,primeiro_conferente:primeiroConferente,segundo_conferente:segundoConferente,etiqueta,um,lote,dispositivo,assinatura,request_id:req});
  return {ok:true,duplicado:false,lancamento_id:id};
});}

/** CONTROLE DE ETIQUETAS — ledger por faixas inclusivas, sem gerar uma linha por número.
 * Instalação incremental: a nova aba só é criada durante a primeira operação administrativa.
 * O cadastro preserva a numeração (zeros à esquerda); a comparação usa inteiros seguros.
 */
function normalizarNumeroEtiqueta_(valor){
  const raw=str_(valor);
  if(!/^\d{1,12}$/.test(raw)||Number(raw)<1||!Number.isSafeInteger(Number(raw)))
    throw Error('Etiqueta inválida: informe de 1 a 12 dígitos e um número maior que zero.');
  return raw.padStart(6,'0');
}
function faixaEtiquetas_(ini,fim){
  const inicio=normalizarNumeroEtiqueta_(ini),final=normalizarNumeroEtiqueta_(fim),
    a=Number(inicio),b=Number(final);
  if(a>b)throw Error('A etiqueta inicial não pode ser maior que a final.');
  const largura=Math.max(inicio.length,final.length,6);
  return {inicio:String(a).padStart(largura,'0'),fim:String(b).padStart(largura,'0'),a,b,total:b-a+1};
}
function garantirPlanilhaEtiquetas_(){
  const banco=db_();
  if(banco.getSheetByName('ETIQUETAS_MOVIMENTOS'))return;
  copiarBanco_();
  const sheet=banco.insertSheet('ETIQUETAS_MOVIMENTOS');
  const colunas=SCHEMA.ETIQUETAS_MOVIMENTOS;
  sheet.getRange(1,1,1,colunas.length).setValues([colunas]);
  sheet.setFrozenRows(1);
  sheet.getRange(1,1,1,colunas.length).setBackground('#edf1f5').setFontWeight('bold');
  // Intervalos com zeros iniciais são textos, não números.
  sheet.getRange(2,8,Math.max(1,sheet.getMaxRows()-1),2).setNumberFormat('@');
}
function lerMovimentosEtiquetas_(){
  if(!db_().getSheetByName('ETIQUETAS_MOVIMENTOS'))return [];
  return table_('ETIQUETAS_MOVIMENTOS');
}
function setoresInventarioEtiquetas_(inv){
  return new Set(table_('RODADAS').filter(r=>str_(r.inventario_id)===str_(inv))
    .map(r=>str_(r.centro)+'|'+str_(r.deposito)));
}
function conterEtiquetaEmFaixa_(num,faixa){return num>=faixa.a&&num<=faixa.b;}
function sobreposicaoEtiquetas_(a,b){return a.a<=b.b&&b.a<=a.b;}
function pertenceAoSetor_(faixa,centro,deposito){
  return faixa.centro===centro&&faixa.deposito===deposito;
}
function faixaCobertaEtiquetas_(partes,faixa,centro,deposito){
  const segmentos=partes.filter(x=>pertenceAoSetor_(x,centro,deposito)&&sobreposicaoEtiquetas_(x,faixa))
    .sort((x,y)=>x.a-y.a);
  let esperado=faixa.a;
  for(const trecho of segmentos){
    if(trecho.a>esperado)return false;
    esperado=Math.max(esperado,trecho.b+1);
    if(esperado>faixa.b)return true;
  }
  return false;
}
function retirarFaixaEtiquetas_(segmentos,faixa,centro,deposito){
  const resultado=[];
  for(const s of segmentos){
    if(!pertenceAoSetor_(s,centro,deposito)||!sobreposicaoEtiquetas_(s,faixa)){
      resultado.push(s);continue;
    }
    if(s.a<faixa.a)resultado.push({...s,b:faixa.a-1});
    if(s.b>faixa.b)resultado.push({...s,a:faixa.b+1});
  }
  return resultado;
}
function reconstruirEtiquetas_(movimentos,invId){
  let atribuicoes=[],danificadas=[];
  const configurados=new Set();
  for(const m of movimentos){
    if(str_(m.inventario_id)!==str_(invId))continue;
    const tipo=str_(m.tipo),r=faixaEtiquetas_(m.inicio,m.fim);
    const origemCentro=str_(m.centro_origem),origemDeposito=str_(m.deposito_origem),
      destinoCentro=str_(m.centro_destino),destinoDeposito=str_(m.deposito_destino);
    if(tipo==='ALOCAR'){
      configurados.add(destinoCentro+'|'+destinoDeposito);
      if(atribuicoes.some(x=>sobreposicaoEtiquetas_(x,r))||danificadas.some(x=>sobreposicaoEtiquetas_(x,r)))
        throw Error('Existem etiquetas já atribuídas ou baixadas nesta faixa.');
      atribuicoes.push({a:r.a,b:r.b,centro:destinoCentro,deposito:destinoDeposito});
      continue;
    }
    if(!['TRANSFERIR','RETIRAR','BAIXAR'].includes(tipo))
      throw Error('Movimento de etiqueta inválido na planilha: '+tipo);
    configurados.add(origemCentro+'|'+origemDeposito);
    if(tipo==='TRANSFERIR')configurados.add(destinoCentro+'|'+destinoDeposito);
    if(!faixaCobertaEtiquetas_(atribuicoes,r,origemCentro,origemDeposito))
      throw Error('A faixa informada não pertence integralmente ao centro/depósito de origem.');
    atribuicoes=retirarFaixaEtiquetas_(atribuicoes,r,origemCentro,origemDeposito);
    if(tipo==='TRANSFERIR'){
      if(atribuicoes.some(x=>sobreposicaoEtiquetas_(x,r))||danificadas.some(x=>sobreposicaoEtiquetas_(x,r)))
        throw Error('Transferência geraria sobreposição de etiquetas.');
      atribuicoes.push({a:r.a,b:r.b,centro:destinoCentro,deposito:destinoDeposito});
    }else if(tipo==='BAIXAR'){
      danificadas.push({a:r.a,b:r.b,centro:origemCentro,deposito:origemDeposito});
    }
  }
  return {atribuicoes,danificadas,configurados};
}
function etiquetasUsadasSetor_(contagens,invId,centro,deposito){
  const etiquetas=new Set();
  for(const c of contagens){
    if(str_(c.inventario_id)!==str_(invId)||str_(c.centro)!==centro||str_(c.deposito)!==deposito)continue;
    const raw=str_(c.etiqueta);
    if(/^\d{1,12}$/.test(raw))etiquetas.add(Number(raw));
  }
  return etiquetas;
}
function resumoEtiquetasCalculado_(estado,contagens,invId,centro,deposito){
  const faixas=estado.atribuicoes.filter(f=>pertenceAoSetor_(f,centro,deposito)).sort((a,b)=>a.a-b.a);
  const baixas=estado.danificadas.filter(f=>pertenceAoSetor_(f,centro,deposito)).sort((a,b)=>a.a-b.a);
  const totalAtivo=faixas.reduce((n,r)=>n+r.b-r.a+1,0);
  const totalBaixado=baixas.reduce((n,r)=>n+r.b-r.a+1,0);
  const historico=etiquetasUsadasSetor_(contagens,invId,centro,deposito);
  let usadas=0,foraDaFaixa=0;
  for(const tag of historico){
    if(faixas.some(x=>conterEtiquetaEmFaixa_(tag,x)))usadas++;
    else foraDaFaixa++;
  }
  const total=totalAtivo+totalBaixado,disponiveis=totalAtivo-usadas;
  return {
    centro,deposito,configurado:estado.configurados.has(centro+'|'+deposito),distribuidas:total,apontadas:usadas,
    baixadas:totalBaixado,disponiveis,fora_da_faixa:foraDaFaixa,
    percentual:total?Math.round(usadas/total*1000)/10:null,
    faixas:faixas.map(x=>({inicio:String(x.a).padStart(6,'0'),fim:String(x.b).padStart(6,'0'),total:x.b-x.a+1})),
    faixas_baixadas:baixas.map(x=>({inicio:String(x.a).padStart(6,'0'),fim:String(x.b).padStart(6,'0'),total:x.b-x.a+1}))
  };
}
/** Administrador: distribuição, realocação e baixa por faixa, com histórico imutável.
 * Uma etiqueta já utilizada nunca pode sair de seu depósito nem ser baixada.
 */
function movimentarEtiquetas(d){return withLock_(()=>{
  exigirSemLimpeza_();
  const u=auth_(d.token);requireAdmin_(u);
  const inv=activeInventory_(),tipo=norm_(d.tipo);
  if(!['ALOCAR','TRANSFERIR','RETIRAR','BAIXAR'].includes(tipo))throw Error('Operação de etiquetas inválida.');
  const faixa=faixaEtiquetas_(d.inicio,d.fim),
    origemCentro=str_(d.centro_origem),origemDeposito=str_(d.deposito_origem),
    destinoCentro=str_(d.centro_destino),destinoDeposito=str_(d.deposito_destino),
    motivo=textoSeguro_(d.motivo||'','Motivo da movimentação',tipo==='ALOCAR'?0:5,300,true);
  const setores=setoresInventarioEtiquetas_(inv.inventario_id);
  const origem=origemCentro+'|'+origemDeposito,destino=destinoCentro+'|'+destinoDeposito;
  if(tipo==='ALOCAR'||tipo==='TRANSFERIR'){
    if(!setores.has(destino))throw Error('Centro/depósito de destino não encontrado no inventário ativo.');
  }
  if(tipo!=='ALOCAR'&&!setores.has(origem))
    throw Error('Centro/depósito de origem não encontrado no inventário ativo.');
  if(tipo==='TRANSFERIR'&&origem===destino)
    throw Error('Informe um depósito de destino diferente da origem.');
  if(tipo!=='ALOCAR'&&motivo.length<5)
    throw Error('Informe o motivo da transferência, retirada ou baixa (mínimo 5 caracteres).');
  const historico=lerMovimentosEtiquetas_(),estado=reconstruirEtiquetas_(historico,inv.inventario_id);
  const evento={
    movimento_id:uuid_(),inventario_id:inv.inventario_id,tipo,centro_origem:origemCentro,
    deposito_origem:origemDeposito,centro_destino:destinoCentro,deposito_destino:destinoDeposito,
    inicio:faixa.inicio,fim:faixa.fim,motivo,usuario:u.usuario,data_hora:iso_()
  };
  // Validação de sobreposição e propriedade antes de escrever qualquer dado.
  const proximo=reconstruirEtiquetas_([...historico,evento],inv.inventario_id);
  const contagens=table_('CONTAGENS').filter(x=>str_(x.inventario_id)===str_(inv.inventario_id));
  if(tipo==='ALOCAR'){
    for(const c of contagens){
      const numero=Number(c.etiqueta);
      if(Number.isSafeInteger(numero)&&conterEtiquetaEmFaixa_(numero,faixa)
        &&(str_(c.centro)!==destinoCentro||str_(c.deposito)!==destinoDeposito))
        throw Error('Há etiquetas desta faixa já apontadas em outro depósito. Não é possível atribuí-las.');
    }
  }else{
    for(const c of contagens){
      const numero=Number(c.etiqueta);
      if(Number.isSafeInteger(numero)&&conterEtiquetaEmFaixa_(numero,faixa)
        &&str_(c.centro)===origemCentro&&str_(c.deposito)===origemDeposito)
        throw Error('A faixa contém etiqueta já apontada. Transfira, retire ou baixe somente etiquetas não utilizadas.');
    }
  }
  if(!db_().getSheetByName('ETIQUETAS_MOVIMENTOS'))throw Error('Administração deve preparar as etiquetas após backup e autorização.');
  const campos=SCHEMA.ETIQUETAS_MOVIMENTOS.map(c=>evento[c]);
  appendMany_('ETIQUETAS_MOVIMENTOS',[campos]);
  writeAudit_(u.usuario,'ETIQUETAS_'+tipo,'ETIQUETAS',evento.movimento_id,{
    faixa:[faixa.inicio,faixa.fim],quantidade:faixa.total,origem,destino,motivo
  });
  const setor=tipo==='ALOCAR'||tipo==='TRANSFERIR'?destino:origem;
  const [centro,deposito]=setor.split('|');
  return {ok:true,tipo,quantidade:faixa.total,faixa:{inicio:faixa.inicio,fim:faixa.fim},
    resumo:resumoEtiquetasCalculado_(proximo,contagens,inv.inventario_id,centro,deposito)};
});}
function listarControleEtiquetas(d){
  exigirSemLimpeza_();const u=auth_(d.token);requireAdmin_(u);
  const inv=activeInventory_(),movimentos=lerMovimentosEtiquetas_()
    .filter(x=>str_(x.inventario_id)===str_(inv.inventario_id));
  const estado=reconstruirEtiquetas_(movimentos,inv.inventario_id);
  const contagens=table_('CONTAGENS').filter(x=>str_(x.inventario_id)===str_(inv.inventario_id));
  const setores=[...setoresInventarioEtiquetas_(inv.inventario_id)].sort();
  return {setores:setores.map(s=>{
      const [centro,deposito]=s.split('|');
      return resumoEtiquetasCalculado_(estado,contagens,inv.inventario_id,centro,deposito);
    }),
    movimentos:movimentos.slice(-50).reverse().map(x=>({
      tipo:str_(x.tipo),centro_origem:str_(x.centro_origem),deposito_origem:str_(x.deposito_origem),
      centro_destino:str_(x.centro_destino),deposito_destino:str_(x.deposito_destino),
      inicio:str_(x.inicio),fim:str_(x.fim),usuario:str_(x.usuario),
      motivo:str_(x.motivo),data_hora:str_(x.data_hora)
    }))
  };
}
function resumoEtiquetasDeposito(d){
  exigirSemLimpeza_();const u=auth_(d.token);requireSupervisor_(u);
  const inv=activeInventory_(),centro=str_(d.centro),deposito=str_(d.deposito);
  if(!setoresInventarioEtiquetas_(inv.inventario_id).has(centro+'|'+deposito))
    throw Error('Centro e depósito não encontrados no inventário ativo.');
  const estado=reconstruirEtiquetas_(lerMovimentosEtiquetas_(),inv.inventario_id),
    contagens=table_('CONTAGENS').filter(x=>str_(x.inventario_id)===str_(inv.inventario_id));
  return resumoEtiquetasCalculado_(estado,contagens,inv.inventario_id,centro,deposito);
}

/** Progresso global: cada Código + Centro + Depósito conta apenas uma vez, inclusive contagem zero.
 * Não utiliza a quantidade de unidades, nem exige que a rodada esteja encerrada.
 */
function progressoGlobalProdutos_(base,contagens){
  const chaves=new Set(base.map(p=>normalizeKey_(p.codigo,p.centro,p.deposito)));
  const contados=new Set();
  for(const c of contagens){
    const chave=normalizeKey_(c.codigo,c.centro,c.deposito);
    if(chaves.has(chave))contados.add(chave);
  }
  const total=chaves.size;
  return {total,contados:contados.size,pendentes:total-contados.size,percentual:total?Math.round(contados.size/total*1000)/10:0};
}


/** Indicadores por Código + Centro + Depósito: sem duplicar parciais ou rodadas.
 * Divergente só após a 3ª rodada ENCERRADA, ainda que aprovado posteriormente.
 */
function contarEtiquetas_(contagens){
  const etiquetas=new Set();
  for(const x of contagens){
    const numero=str_(x.etiqueta);
    if(numero)etiquetas.add(JSON.stringify([str_(x.centro),str_(x.deposito),etiquetaChave_(numero)]));
  }
  return etiquetas.size;
}
function metricasProdutos_(base,contagens,resultados){
  const progresso=progressoGlobalProdutos_(base,contagens);
  const ultimo=latestResultsMap_(resultados);
  let batendo=0,divergentes=0;
  for(const p of base){
    const resultado=ultimo.get(normalizeKey_(p.codigo,p.centro,p.deposito));
    if(!resultado)continue;
    if(Math.abs(Number(resultado.diferenca))<0.0000001)batendo++;
    else if(Number(resultado.numero)===3)divergentes++;
  }
  return {...progresso,batendo,divergentes,etiquetas:contarEtiquetas_(contagens)};
}

/** Acuracidade Total: físico válido / SAP de todo o escopo pesquisado.
 * Acuracidade Parcial: físico válido / SAP dos mesmos itens já apontados.
 * Ambas respeitam a última rodada válida de cada SKU.
 * Produtos sem apontamento contribuem com zero físico; itens com SAP zero ainda
 * contribuem com o apontamento (se o SAP total do escopo for positivo).
 * Cada SKU usa apenas a última rodada à qual pertence. Quando uma recontagem
 * é aberta, os alvos dessa rodada deixam de herdar o valor físico anterior.
 */
function acuracidadeEstoque_(base,contagens,rodadas,resultados,filtro){
  const f=filtro||{},codigo=norm_(f.codigo),termo=norm_(f.termo).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const selecionados=base.filter(p=>(!codigo||norm_(p.codigo).includes(codigo))
    &&(!termo||norm_(p.codigo).includes(termo)
      ||norm_(p.descricao).normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes(termo)));
  const rodadasPorId=new Map(),ultimaPorSetor=new Map();
  for(const r of rodadas){
    const id=str_(r.rodada_id),n=Number(r.numero),setor=normalizeKey_('',r.centro,r.deposito);
    if(!Number.isFinite(n)||n<1)continue;
    rodadasPorId.set(id,n);
    const anterior=ultimaPorSetor.get(setor);
    if(!anterior||n>Number(anterior.numero))ultimaPorSetor.set(setor,r);
  }
  // Determina quais produtos deverão ser contados na rodada ATUAL (2ª/3ª).
  const alvosPorSetor=new Map();
  for(const [setor,r] of ultimaPorSetor){
    const codigos=new Set();
    if(Number(r.numero)>1){
      for(const x of resultados||[]){
        if(str_(x.centro)!==str_(r.centro)||str_(x.deposito)!==str_(r.deposito)
          ||Number(x.numero)!==Number(r.numero)-1)continue;
        if(Math.abs(Number(x.diferenca))>0.0000001)codigos.add(str_(x.codigo));
      }
    }
    alvosPorSetor.set(setor,codigos);
  }
  // Agrega diferentes endereços de um mesmo produto na mesma rodada.
  const fisicoPorSku=new Map();
  for(const c of contagens){
    const n=rodadasPorId.get(str_(c.rodada_id)),q=Number(c.quantidade);
    if(!n||!Number.isFinite(q))continue;
    const chave=normalizeKey_(c.codigo,c.centro,c.deposito),item=fisicoPorSku.get(chave);
    if(!item||n>item.numero)fisicoPorSku.set(chave,{numero:n,quantidade:q});
    else if(n===item.numero)item.quantidade+=q;
  }
  // Financeiro: somente SKUs com apontamento válido da última rodada aplicável.
  // Não tratar produto ainda não contado (ou aguardando recontagem) como falta.
  const financeiro={moedas:new Set(),valor_sap:0,valor_fisico:0,excedentes:0,faltas:0,
    avaliados:0,sem_preco:0,sem_apontamento:0,pendentes_recontagem:0,divergencias:[]};
  let quantidadeSap=0,quantidadeContada=0,produtosApontados=0,semSaldoSap=0;
  let quantidadeSapParcial=0,quantidadeContadaParcial=0,semSaldoSapParcial=0;
  const unidades=new Set(),unidadesParcial=new Set();
  for(const p of selecionados){
    const sap=Number(p.quantidade_sap);
    if(!Number.isFinite(sap))throw Error('Quantidade SAP inválida na base do inventário: '+str_(p.codigo));
    quantidadeSap+=sap;
    unidades.add(norm_(p.um));
    if(sap<=0)semSaldoSap++;
    const chave=normalizeKey_(p.codigo,p.centro,p.deposito),fisico=fisicoPorSku.get(chave);
    const setor=normalizeKey_('',p.centro,p.deposito),rodada=ultimaPorSetor.get(setor);
    const deveRecontar=rodada&&Number(rodada.numero)>1
      &&alvosPorSetor.get(setor)?.has(str_(p.codigo));
    if(fisico&&(!deveRecontar||fisico.numero===Number(rodada.numero))){
      quantidadeContada+=fisico.quantidade;
      quantidadeContadaParcial+=fisico.quantidade;
      quantidadeSapParcial+=sap;
      unidadesParcial.add(norm_(p.um));
      if(sap<=0)semSaldoSapParcial++;
      produtosApontados++;
      const valorRaw=p.valor_sap,moeda=norm_(p.moeda);
      const valor=Number(valorRaw);
      // Saldo SAP zero/negativo, preço ausente ou valor inválido não permitem
      // valoração segura do excedente: excluir e sinalizar no dashboard.
      if(valorRaw===undefined||valorRaw===null||str_(valorRaw)===''
        ||!Number.isFinite(valor)||valor<=0||sap<=0||!moeda||!/^[A-Z]{3}$/.test(moeda)){
        financeiro.sem_preco++;
      }else{
        const valorFisico=fisico.quantidade*(valor/sap);
        let diferenca=valorFisico-valor;
        if(Math.abs(diferenca)<0.0000001)diferenca=0;
        if(!Number.isFinite(valorFisico)||!Number.isFinite(diferenca)){
          financeiro.sem_preco++;
        }else{
          financeiro.moedas.add(moeda);
          financeiro.valor_sap+=valor;
          financeiro.valor_fisico+=valorFisico;
          financeiro.excedentes+=Math.max(0,diferenca);
          financeiro.faltas+=Math.min(0,diferenca);
          financeiro.avaliados++;
          if(diferenca!==0&&f.detalhar_financeiro)financeiro.divergencias.push({
            codigo:str_(p.codigo),descricao:str_(p.descricao),centro:str_(p.centro),
            deposito:str_(p.deposito),um:str_(p.um),
            quantidade_sap:sap,quantidade_fisica:fisico.quantidade,
            diferenca_quantidade:fisico.quantidade-sap,
            preco_unitario:valor/sap,valor_sap:valor,valor_fisico:valorFisico,diferenca
          });
        }
      }
    }else if(deveRecontar)financeiro.pendentes_recontagem++;
    else financeiro.sem_apontamento++;
  }
  const moedas=[...financeiro.moedas].sort();
  const moedaUnica=moedas.length===1,valorBase=financeiro.valor_sap;
  const financeiroStatus=moedas.length>1?'MULTIPLAS_MOEDAS'
    :!financeiro.avaliados?'SEM_VALORACAO'
    :!(valorBase>0)?'VALOR_SAP_ZERO':'OK';
  // Nunca agregar valores de moedas distintas. Gross pode ser negativo
  // quando o desvio absoluto superar o valor da referência.
  const dinheiro=n=>Math.round(n*100)/100;
  const financeira={
    status:financeiroStatus,moeda:moedaUnica?moedas[0]:null,moedas,
    produtos_escopo:selecionados.length,produtos_avaliados:financeiro.avaliados,
    sem_preco:financeiro.sem_preco,sem_apontamento:financeiro.sem_apontamento,
    pendentes_recontagem:financeiro.pendentes_recontagem,
    net_percentual:financeiroStatus==='OK'?Math.round(financeiro.valor_fisico/valorBase*1000)/10:null,
    gross_percentual:financeiroStatus==='OK'
      ?Math.round((1-(financeiro.excedentes-financeiro.faltas)/valorBase)*1000)/10:null,
    valor_sap:moedaUnica?dinheiro(valorBase):null,
    valor_fisico:moedaUnica?dinheiro(financeiro.valor_fisico):null,
    diferenca_liquida:moedaUnica?dinheiro(financeiro.excedentes+financeiro.faltas):null,
    excedentes:moedaUnica?dinheiro(financeiro.excedentes):null,
    faltas:moedaUnica?dinheiro(financeiro.faltas):null,
    divergencia_bruta:moedaUnica?dinheiro(financeiro.excedentes-financeiro.faltas):null,
    divergencias:moedaUnica&&f.detalhar_financeiro?financeiro.divergencias
      .sort((a,b)=>Math.abs(b.diferenca)-Math.abs(a.diferenca))
      .map(x=>({...x,diferenca:dinheiro(x.diferenca)})):[]
  };
  return {
    financeira,
    percentual:selecionados.length&&quantidadeSap>0
      ?Math.round(quantidadeContada/quantidadeSap*1000)/10:null,
    quantidade_sap:Math.round(quantidadeSap*1000)/1000,
    quantidade_contada:Math.round(quantidadeContada*1000)/1000,
    produtos_base:selecionados.length,produtos_apontados:produtosApontados,
    sem_saldo_sap:semSaldoSap,unidades_mistas:unidades.size>1,
    // Parcial: exatamente os mesmos produtos no numerador e denominador;
    // produtos que aguardam nova rodada não participam até novo apontamento.
    parcial:{
      percentual:produtosApontados>0&&quantidadeSapParcial>0
        ?Math.round(quantidadeContadaParcial/quantidadeSapParcial*1000)/10:null,
      quantidade_sap:Math.round(quantidadeSapParcial*1000)/1000,
      quantidade_contada:Math.round(quantidadeContadaParcial*1000)/1000,
      produtos_apontados:produtosApontados,
      sem_saldo_sap:semSaldoSapParcial,unidades_mistas:unidadesParcial.size>1
    }
  };
}

/** Exportação cega, restrita a supervisor: exclusivamente divergentes da rodada anterior já encerrada.
 * Não inclui saldos SAP, valores monetários ou quantidades já contadas.
 */
function exportarListaRecontagem(d){return withLock_(()=>{
  exigirSemLimpeza_();
  const u=auth_(d.token);requireSupervisor_(u);
  const numero=Number(d.numero),centro=str_(d.centro),deposito=str_(d.deposito);
  if(![2,3].includes(numero)||!centro)throw Error('Selecione uma 2ª ou 3ª contagem e um centro/depósito válidos.');
  const inv=activeInventory_();
  const rodadaAnterior=sector_(inv.inventario_id,centro,deposito).find(r=>Number(r.numero)===numero-1);
  if(!rodadaAnterior||rodadaAnterior.status!=='ENCERRADA')throw Error('A rodada anterior precisa estar encerrada para exportar a recontagem.');
  const resultados=resultadosAtivos_().filter(r=>r.inventario_id===inv.inventario_id&&r.rodada_id===rodadaAnterior.rodada_id&&Math.abs(Number(r.diferenca))>0.0000001);
  const codigos=new Set(resultados.map(r=>str_(r.codigo)));
  if(!codigos.size)throw Error('Não há produtos divergentes para esta recontagem.');
  const itens=inventoryBase_(inv.inventario_id,centro,deposito)
    .filter(p=>codigos.has(str_(p.codigo)))
    .map(p=>({codigo:str_(p.codigo),descricao:str_(p.descricao),um:str_(p.um),centro:str_(p.centro),deposito:str_(p.deposito)}))
    .sort((a,b)=>a.codigo.localeCompare(b.codigo,'pt-BR',{numeric:true}));
  if(itens.length!==codigos.size)throw Error('Inconsistência entre a lista de divergências e a base SAP. Consulte o administrador.');
  writeAudit_(u.usuario,'LISTA_RECONTAGEM_EXPORTADA','RODADA',rodadaAnterior.rodada_id,{numero,centro,deposito,produtos:itens.length});
  return {numero,centro,deposito,total:itens.length,itens};
});}

/** Evolução por centro/depósito: uma linha por SKU, sem misturar rodadas.
 * Progresso de contagem = SKUs com pelo menos um lançamento / SKUs da base.
 * Concluídos = SKUs batendo em rodada fechada OU divergentes após a 3ª.
 * A situação só muda para conferido/divergente após fechamento formal.
 */
function acompanharProdutos_(base,counts,results,rounds,filter){
  const center=str_(filter.centro)||str_(base[0]?.centro),depot=str_(filter.deposito);
  const scope=base.filter(x=>str_(x.centro)===center&&(!depot||str_(x.deposito)===depot));
  const statusByKey=new Map(),countedByKey=new Map(),roundById=new Map();
  for(const r of rounds)if(str_(r.centro)===center&&(!depot||str_(r.deposito)===depot))roundById.set(str_(r.rodada_id),Number(r.numero));
  for(const r of results){
    if(str_(r.centro)!==center||(depot&&str_(r.deposito)!==depot))continue;
    const key=normalizeKey_(r.codigo,r.centro,r.deposito),items=statusByKey.get(key)||{};
    items[Number(r.numero)]=Math.abs(Number(r.diferenca))<0.0000001?'CONFERIDO':'DIVERGENTE';
    statusByKey.set(key,items);
  }
  for(const c of counts){
    if(str_(c.centro)!==center||(depot&&str_(c.deposito)!==depot))continue;
    const n=roundById.get(str_(c.rodada_id));if(!n)continue;
    const key=normalizeKey_(c.codigo,c.centro,c.deposito),items=countedByKey.get(key)||{};
    items[n]=true;countedByKey.set(key,items);
  }
  let contados=0,concluidos=0,batendo=0,divergentes=0;
  const items=scope.map(p=>{
    const s=statusByKey.get(p.chave)||{},seen=countedByKey.get(p.chave)||{};
    const roundsStatus=[1,2,3].map(n=>{
      if(s[n]==='CONFERIDO')return 'CONFERIDO';
      if(s[n]==='DIVERGENTE')return n<3?'SEGUNDA_CONTAGEM':'DIVERGENTE';
      return seen[n]?'EM_CONTAGEM':'PENDENTE';
    });
    if(Object.keys(seen).length)contados++;
    let situacao='Não iniciado',tipo='pending';
    if([s[1],s[2],s[3]].includes('CONFERIDO')){situacao='Estoque Batendo';tipo='passed';batendo++;concluidos++;}
    else if(s[3]==='DIVERGENTE'){situacao='Estoque Divergente';tipo='failed';divergentes++;concluidos++;}
    else if(seen[3]){situacao='3ª contagem em andamento';tipo='active';}
    else if(s[2]==='DIVERGENTE'){situacao='Aguardando 3ª contagem';tipo='warning';}
    else if(seen[2]){situacao='2ª contagem em andamento';tipo='active';}
    else if(s[1]==='DIVERGENTE'){situacao='Aguardando 2ª contagem';tipo='warning';}
    else if(seen[1]){situacao='1ª contagem em andamento';tipo='active';}
    return {codigo:str_(p.codigo),descricao:str_(p.descricao),centro:str_(p.centro),deposito:str_(p.deposito),rodadas:roundsStatus,situacao,tipo};
  });
  const termo=norm_(filter.termo).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const filtered=termo?items.filter(x=>norm_(x.codigo).includes(termo)||norm_(x.descricao).normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes(termo)):items;
  const pageSize=50,totalPages=Math.max(1,Math.ceil(filtered.length/pageSize));
  const requestedPage=Number(filter.pagina);const page=Number.isSafeInteger(requestedPage)?Math.min(totalPages,Math.max(1,requestedPage)):1;
  const total=scope.length;
  return {centro:center,deposito:depot,total,contados,concluidos,batendo,divergentes,
    progresso:total?Math.round(contados/total*100):0,conclusao:total?Math.round(concluidos/total*100):0,
    total_filtrado:filtered.length,pagina:page,total_paginas:totalPages,itens:filtered.slice((page-1)*pageSize,page*pageSize)};
}

/** Para relatórios e badges só consideramos resultados não anulados na rodada encerrada. */
function resultadosAtivosDeRodada_(resultados,rodada){
  return resultados.filter(x=>str_(x.rodada_id)===str_(rodada.rodada_id));
}

/** Os endereços representam exclusivamente a rodada física mais recente de cada SKU.
 * Contagens com zero não constituem localizações físicas. Reaproveitado pelo painel e exportação completa.
 */
function localizadorMateriais_(base,contagens,rodadas,filtro){
  const roundNumberById=new Map(rodadas.map(r=>[str_(r.rodada_id),Number(r.numero)]));
  const currentRoundOf=new Map();
  for(const c of contagens){
    const key=normalizeKey_(c.codigo,c.centro,c.deposito),number=roundNumberById.get(str_(c.rodada_id))||0;
    const previous=currentRoundOf.get(key);
    if(number&&(!previous||number>previous.numero))currentRoundOf.set(key,{numero:number,rodada_id:str_(c.rodada_id)});
  }
  const grouped=new Map();
  for(const c of contagens){
    const key=normalizeKey_(c.codigo,c.centro,c.deposito),current=currentRoundOf.get(key);
    if(!current||current.rodada_id!==str_(c.rodada_id)||Number(c.quantidade)===0)continue;
    const address=[c.centro,c.deposito,c.codigo,c.rua,c.zona,c.posicao,c.palete].map(str_);
    const addressKey=JSON.stringify(address);
    let row=grouped.get(addressKey);
    if(!row){
      row={centro:str_(c.centro),deposito:str_(c.deposito),codigo:str_(c.codigo),
        rua:str_(c.rua),zona:str_(c.zona),posicao:str_(c.posicao),palete:str_(c.palete),
        quantidade:0,rodada:current.numero};grouped.set(addressKey,row);
    }
    row.quantidade+=Number(c.quantidade);
  }
  const byCode=new Map(base.map(p=>[normalizeKey_(p.codigo,p.centro,p.deposito),p]));
  const f=filtro||{};
  const rows=[];
  for(const x of grouped.values()){
    if(str_(f.codigo)&&!str_(x.codigo).includes(str_(f.codigo)))continue;
    if(['centro','deposito','rua','zona','posicao','palete'].some(k=>str_(f[k])&&
      (k==='posicao'?str_(x[k]).toUpperCase()!==str_(f[k]).toUpperCase():str_(x[k])!==str_(f[k]))))continue;
    const produto=byCode.get(normalizeKey_(x.codigo,x.centro,x.deposito));
    if(!produto)continue;
    rows.push({...x,descricao:str_(produto.descricao),um:str_(produto.um)});
  }
  rows.sort((a,b)=>a.centro.localeCompare(b.centro,'pt-BR',{numeric:true})
    ||a.deposito.localeCompare(b.deposito,'pt-BR',{numeric:true})
    ||a.codigo.localeCompare(b.codigo,'pt-BR',{numeric:true})
    ||a.rua.localeCompare(b.rua,'pt-BR',{numeric:true})
    ||a.zona.localeCompare(b.zona,'pt-BR',{numeric:true})
    ||a.posicao.localeCompare(b.posicao,'pt-BR',{numeric:true})
    ||a.palete.localeCompare(b.palete,'pt-BR',{numeric:true}));
  return rows;
}

/** Exporta resultado de uma rodada encerrada ou o último resultado de todos os SKUs de um setor finalizado.
 * O nome pode conter múltiplos responsáveis quando um SKU teve lançamentos parciais.
 * Nunca mistura quantidades entre rodadas e nunca expõe outras áreas.
 */
function exportarRelatorioInventario(d){return withLock_(()=>{
  exigirSemLimpeza_();
  const u=auth_(d.token);requireSupervisor_(u);
  const inv=activeInventory_(),centro=str_(d.centro),deposito=str_(d.deposito),tipo=str_(d.tipo);
  if(!centro||!['FINAL','RODADA'].includes(tipo))throw Error('Informe centro, depósito e tipo de relatório válidos.');
  const rodadas=sector_(inv.inventario_id,centro,deposito),ultima=rodadas[rodadas.length-1];
  if(!ultima)throw Error('Centro e depósito não encontrados no inventário.');
  const resultados=resultadosAtivos_().filter(x=>x.inventario_id===inv.inventario_id&&str_(x.centro)===centro&&str_(x.deposito)===deposito);
  const base=inventoryBase_(inv.inventario_id,centro,deposito);
  let escolhida=null,linhas=[];
  if(tipo==='RODADA'){
    const numero=Number(d.numero);
    if(![1,2,3].includes(numero))throw Error('Selecione uma rodada válida.');
    escolhida=rodadas.find(x=>Number(x.numero)===numero);
    if(!escolhida||escolhida.status!=='ENCERRADA')throw Error('O relatório desta rodada só fica disponível após seu encerramento.');
    linhas=resultados.filter(x=>str_(x.rodada_id)===str_(escolhida.rodada_id));
  }else{
    if(ultima.status!=='ENCERRADA')throw Error('A rodada atual precisa estar encerrada para gerar o relatório final.');
    const finalizados=resultadosAtivosDeRodada_(resultados,ultima);
    if(!finalizados.length)throw Error('Não existem resultados válidos para a última rodada.');
    const divergentes=finalizados.some(x=>Math.abs(Number(x.diferenca))>0.0000001);
    if(Number(ultima.numero)<3&&divergentes)throw Error('Ainda há materiais para a próxima contagem. O relatório final ficará disponível quando o setor for concluído.');
    const latest=latestResultsMap_(resultados);
    linhas=base.map(p=>latest.get(normalizeKey_(p.codigo,p.centro,p.deposito))).filter(Boolean);
    if(linhas.length!==base.length)throw Error('Há produtos sem resultado consolidado neste setor. Revise os fechamentos.');
  }
  if(!linhas.length)throw Error('Esta rodada não possui resultados consolidados.');
  const resultadosUnicos=new Set(linhas.map(x=>normalizeKey_(x.codigo,x.centro,x.deposito)));
  if(resultadosUnicos.size!==linhas.length)throw Error('Resultados repetidos detectados. Acione o administrador.');
  const bases=new Map(base.map(x=>[normalizeKey_(x.codigo,x.centro,x.deposito),x]));
  const usuarios=new Map(table_('USUARIOS').map(x=>[str_(x.usuario),str_(x.nome)]));
  const resultadosIds=new Set(linhas.map(x=>str_(x.rodada_id)+'|'+str_(x.codigo)));
  const autores=new Map(),fichas=new Map();
  for(const c of table_('CONTAGENS')){
    if(str_(c.inventario_id)!==str_(inv.inventario_id)||str_(c.centro)!==centro||str_(c.deposito)!==deposito)continue;
    const key=str_(c.rodada_id)+'|'+str_(c.codigo);
    if(!resultadosIds.has(key))continue;
    if(!autores.has(key))autores.set(key,new Set());
    autores.get(key).add(str_(c.usuario));
    if(!fichas.has(key))fichas.set(key,{primeiro:new Set(),segundo:new Set(),datas:new Set(),etiquetas:new Set()});
    const f=fichas.get(key);
    if(str_(c.primeiro_conferente))f.primeiro.add(str_(c.primeiro_conferente));
    if(str_(c.segundo_conferente))f.segundo.add(str_(c.segundo_conferente));
    if(str_(c.data_contagem))f.datas.add(str_(c.data_contagem));
    if(str_(c.etiqueta))f.etiquetas.add(str_(c.etiqueta));
  }
  const itens=linhas.map(x=>{
    const chave=normalizeKey_(x.codigo,x.centro,x.deposito),p=bases.get(chave);
    if(!p)throw Error('Produto sem cadastro correspondente na base SAP: '+str_(x.codigo));
    const key=str_(x.rodada_id)+'|'+str_(x.codigo);
    const membros=[...(autores.get(key)||new Set())].sort();
    if(!membros.length)throw Error('Lançamentos ausentes para o produto '+str_(x.codigo)+' na rodada '+Number(x.numero)+'.');
    const contador=membros.map(id=>usuarios.has(id)?usuarios.get(id)+' ('+id+')':id).join(' / ');
    const f=fichas.get(key)||{primeiro:new Set(),segundo:new Set(),datas:new Set(),etiquetas:new Set()};
    const juntar=valores=>[...valores].sort().join(' / ');
    return {contador,apontador:contador,primeiro_conferente:juntar(f.primeiro),segundo_conferente:juntar(f.segundo),
      data_contagem:formatarDatasBR_(juntar(f.datas)),etiquetas:juntar(f.etiquetas),
      codigo:str_(x.codigo),descricao:str_(p.descricao),centro,deposito,
      rodada:Number(x.numero),quantidade_encontrada:Number(x.quantidade_contada),
      quantidade_sap:Number(x.quantidade_sap),diferenca:Number(x.diferenca),
      situacao:Math.abs(Number(x.diferenca))<0.0000001?'Estoque Batendo':'Estoque Divergente'};
  }).sort((a,b)=>a.codigo.localeCompare(b.codigo,'pt-BR',{numeric:true}));
  writeAudit_(u.usuario,'RELATORIO_INVENTARIO_EXPORTADO','INVENTARIO',inv.inventario_id,
    {tipo,centro,deposito,rodada:escolhida?Number(escolhida.numero):Number(ultima.numero),produtos:itens.length});
  return {tipo,centro,deposito,rodada:escolhida?Number(escolhida.numero):Number(ultima.numero),
    total:itens.length,gerado_em:iso_(),itens};
});}
/** Extrai TODOS os endereços físicos correspondentes aos filtros do Localizador, sem o corte visual de 400 linhas. */
function exportarLocalizador(d){return withLock_(()=>{
  exigirSemLimpeza_();
  const u=auth_(d.token);requireSupervisor_(u);
  const inv=activeInventory_(),f=d.filtro||{};
  validarFiltros_(f);
  const base=inventoryBase_(inv.inventario_id);
  const contagens=table_('CONTAGENS').filter(x=>x.inventario_id===inv.inventario_id);
  const rodadas=table_('RODADAS').filter(x=>x.inventario_id===inv.inventario_id);
  const itens=localizadorMateriais_(base,contagens,rodadas,f);
  if(!itens.length)throw Error('Nenhum endereço físico encontrado para os filtros informados.');
  if(itens.length>20000)throw Error('A exportação possui '+itens.length+' endereços. Refine os filtros para até 20.000 linhas por arquivo, sem perda de registros.');
  writeAudit_(u.usuario,'LOCALIZADOR_EXPORTADO','INVENTARIO',inv.inventario_id,{filtro:f,total:itens.length});
  return {total:itens.length,gerado_em:iso_(),filtro:f,itens};
});}

/** Dashboard disponível para supervisor, administrador e espectador. Consolidação por endereço da última rodada de cada produto. */
function painel(d){exigirSemLimpeza_();const u=auth_(d.token);requireDashboard_(u);
  validarFiltros_(d.filtro);validarFiltros_(d.acompanhamento);
  const inv=activeInventory_();const base=inventoryBase_(inv.inventario_id),counts=table_('CONTAGENS').filter(x=>x.inventario_id===inv.inventario_id),rounds=table_('RODADAS').filter(x=>x.inventario_id===inv.inventario_id),results=resultadosAtivos_().filter(x=>x.inventario_id===inv.inventario_id);
  const latestRound=new Map();
  for(const r of rounds){const k=r.centro+'|'+r.deposito,old=latestRound.get(k);if(!old||Number(r.numero)>Number(old.numero))latestRound.set(k,r);}
  const divergentesPorRodada=new Map(),rodadasPorSetor=new Map();
  for(const r of results)if(Math.abs(Number(r.diferenca))>0.0000001)divergentesPorRodada.set(str_(r.rodada_id),(divergentesPorRodada.get(str_(r.rodada_id))||0)+1);
  for(const r of rounds){const key=str_(r.centro)+'|'+str_(r.deposito);if(!rodadasPorSetor.has(key))rodadasPorSetor.set(key,[]);rodadasPorSetor.get(key).push(r);}
  const aprovacoes=new Set(table_('APROVACOES').map(a=>a.resultado_id));
  const bloqueadas=new Set(results.filter(x=>aprovacoes.has(x.resultado_id)).map(x=>x.rodada_id));
  const sectorData=[];
  for(const round of latestRound.values()){
    const items=base.filter(x=>x.centro===round.centro&&x.deposito===round.deposito),target=targetForRound_(round,items,results),set=new Set(counts.filter(c=>c.rodada_id===round.rodada_id).map(c=>c.codigo));
    const historico=rodadasPorSetor.get(str_(round.centro)+'|'+str_(round.deposito))||[];
    const anterior1=historico.find(r=>Number(r.numero)===1),anterior2=historico.find(r=>Number(r.numero)===2);
    const exportacao_segunda=anterior1&&anterior1.status==='ENCERRADA'?(divergentesPorRodada.get(str_(anterior1.rodada_id))||0):0;
    const exportacao_terceira=anterior2&&anterior2.status==='ENCERRADA'?(divergentesPorRodada.get(str_(anterior2.rodada_id))||0):0;
    const divergentesRodada=divergentesPorRodada.get(str_(round.rodada_id))||0;
    const relatoriosRodadas=historico.filter(x=>x.status==='ENCERRADA'&&results.some(z=>z.rodada_id===x.rodada_id))
      .map(x=>({numero:Number(x.numero),rodada_id:str_(x.rodada_id)})).sort((a,b)=>a.numero-b.numero);
    const finalDisponivel=round.status==='ENCERRADA'&&Boolean(resultadosAtivosDeRodada_(results,round).length)&&(Number(round.numero)===3||divergentesRodada===0);
    sectorData.push({divergentes_na_rodada:divergentesRodada,exportacao_segunda,exportacao_terceira,
      relatorios_rodadas:relatoriosRodadas,relatorio_final_disponivel:finalDisponivel,
      pode_reabrir:round.status==='ENCERRADA'&&!bloqueadas.has(round.rodada_id)&&results.some(x=>x.rodada_id===round.rodada_id),
      centro:round.centro,deposito:round.deposito,rodada_id:round.rodada_id,numero:Number(round.numero),status:round.status,
      total_alvo:target.length,produtos_registrados:target.filter(x=>set.has(x.codigo)).length,
      produtos_faltando:target.filter(x=>!set.has(x.codigo)).slice(0,25).map(x=>x.codigo),faltando_total:target.filter(x=>!set.has(x.codigo)).length});
  }
  const locations=localizadorMateriais_(base,counts,rounds,d.filtro||{});

  const acompanhamento=acompanharProdutos_(base,counts,results,rounds,d&&d.acompanhamento||{});
  const centroEscopo=acompanhamento.centro,depositoEscopo=acompanhamento.deposito;
  const baseSetor=base.filter(x=>str_(x.centro)===centroEscopo&&(!depositoEscopo||str_(x.deposito)===depositoEscopo));
  const contagensSetor=counts.filter(x=>str_(x.centro)===centroEscopo&&(!depositoEscopo||str_(x.deposito)===depositoEscopo));
  const resultadosSetor=results.filter(x=>str_(x.centro)===centroEscopo&&(!depositoEscopo||str_(x.deposito)===depositoEscopo));
  const rodadasSetor=rounds.filter(x=>str_(x.centro)===centroEscopo&&(!depositoEscopo||str_(x.deposito)===depositoEscopo));
  const metricas={...metricasProdutos_(baseSetor,contagensSetor,resultadosSetor),
    acuracidade:acuracidadeEstoque_(baseSetor,contagensSetor,rodadasSetor,resultadosSetor,
      {termo:d&&d.acompanhamento&&d.acompanhamento.termo,codigo:d&&d.acompanhamento&&d.acompanhamento.codigo||d&&d.filtro&&d.filtro.codigo})};
  return {usuario:u,inventario:{id:inv.inventario_id,nome:'Inventário Geral'},modo:modoOperacao_(),
    resumo:{total_skus:base.length,total_lancamentos:counts.length},
    progresso_geral:metricas,metricas,
    setores:sectorData.sort((a,b)=>String(a.centro).localeCompare(String(b.centro))||String(a.deposito).localeCompare(String(b.deposito))),
    enderecos:locations.slice(0,400),total_enderecos_filtrados:locations.length,acompanhamento};
}
function encerrarRodada(d){return withLock_(()=>{
  exigirSemLimpeza_();const u=auth_(d.token);requireSupervisor_(u);const inv=activeInventory_();const allRounds=table_('RODADAS'),r=allRounds.find(x=>x.rodada_id===str_(d.rodada_id)&&x.inventario_id===inv.inventario_id);
  if(!r||r.status!=='ABERTA')throw Error('Rodada já encerrada ou inválida.');
  const base=inventoryBase_(inv.inventario_id,r.centro,r.deposito),results=resultadosAtivos_(),targets=targetForRound_(r,base,results),counts=table_('CONTAGENS').filter(c=>c.rodada_id===r.rodada_id),totals=new Map();
  for(const c of counts)totals.set(str_(c.codigo),(totals.get(str_(c.codigo))||0)+Number(c.quantidade));
  const missing=targets.filter(b=>!totals.has(str_(b.codigo)));if(missing.length)throw Error('Não é possível encerrar: '+missing.length+' materiais sem contagem (nem zero). Primeiros códigos: '+missing.slice(0,12).map(x=>x.codigo).join(', '));
  if(!targets.length)throw Error('Nenhum material pendente nesta rodada.');
  const now=iso_(),out=targets.map(b=>{const qty=totals.get(str_(b.codigo)),diff=Math.round((qty-Number(b.quantidade_sap))*1000)/1000,status=Math.abs(diff)<0.0000001?'CONFERIDO':Number(r.numero)===3?'DIVERGENTE_FINAL':'DIVERGENTE';return [uuid_(),inv.inventario_id,r.rodada_id,Number(r.numero),b.codigo,r.centro,r.deposito,Number(b.quantidade_sap),qty,diff,status,now];});
  // Recuperável: se a execução parou após gravar parte dos resultados, retoma somente os faltantes.
  const persisted=results.filter(x=>x.rodada_id===r.rodada_id);const seen=new Map();
  for(const row of persisted){if(seen.has(str_(row.codigo)))throw Error('Resultado duplicado no fechamento: revisão manual necessária.');seen.set(str_(row.codigo),row);}
  for(const item of out){const old=seen.get(str_(item[4]));if(old&&(Math.abs(Number(old.quantidade_contada)-Number(item[8]))>0.000001||Math.abs(Number(old.diferenca)-Number(item[9]))>0.000001))throw Error('Quantidade mudou durante fechamento parcial: bloqueado para auditoria.');}
  appendMany_('RESULTADOS',out.filter(item=>!seen.has(str_(item[4]))));
  const s=sh_('RODADAS'),idx=allRounds.findIndex(x=>x.rodada_id===r.rodada_id);put_(s,idx+2,6,[['ENCERRADA',r.aberta_em,now,u.usuario]]);
  const divergentes=out.filter(x=>x[10]!=='CONFERIDO').length;
  writeAudit_(u.usuario,'RODADA_ENCERRADA','RODADA',r.rodada_id,{centro:r.centro,deposito:r.deposito,numero:r.numero,materiais:out.length,divergentes});
  return {ok:true,numero:Number(r.numero),materiais:out.length,divergentes};
});}
/** Reabre exclusivamente a ÚLTIMA rodada encerrada de um centro/depósito.
 * Não remove contagens nem resultados antigos: marca os resultados anteriores como
 * REABERTO (histórico), e os cálculos usam somente resultados ativos.
 * O estado intermediário REABRINDO permite retomar uma execução interrompida.
 */
function reabrirRodada(d){return withLock_(()=>{
  exigirSemLimpeza_();
  const u=auth_(d&&d.token);requireSupervisor_(u);
  const motivo=textoSeguro_(d&&d.motivo,'justificativa da reabertura',10,500,true);
  const inv=activeInventory_(),id=str_(d&&d.rodada_id);
  const rodadas=table_('RODADAS').filter(x=>x.inventario_id===inv.inventario_id);
  const rodada=rodadas.find(x=>str_(x.rodada_id)===id);
  if(!rodada)throw Error('Rodada não encontrada no inventário ativo.');
  if(!['ENCERRADA','REABRINDO'].includes(str_(rodada.status)))throw Error('A rodada deve estar encerrada para ser reaberta.');
  const seguintes=rodadas.filter(x=>str_(x.centro)===str_(rodada.centro)&&str_(x.deposito)===str_(rodada.deposito)&&Number(x.numero)>Number(rodada.numero));
  if(seguintes.length)throw Error('Não é possível reabrir: uma rodada posterior já foi iniciada.');

  const todos=table_('RESULTADOS').filter(x=>str_(x.rodada_id)===id&&x.inventario_id===inv.inventario_id);
  if(table_('APROVACOES').some(a=>todos.some(r=>r.resultado_id===a.resultado_id)))throw Error('Rodada com aprovação registrada. Reabertura bloqueada.');
  if(!todos.length)throw Error('Fechamento sem resultados consolidados. Solicite verificação administrativa.');
  // Registra intenção antes da alteração dos resultados. Em uma falha intermediária,
  // a rodada fica REABRINDO e o supervisor poderá repetir a operação para concluir.
  const allRounds=table_('RODADAS'),index=allRounds.findIndex(x=>str_(x.rodada_id)===id);
  const roundSheet=sh_('RODADAS');
  if(rodada.status==='ENCERRADA'){
    writeAudit_(u.usuario,'REABERTURA_INICIADA','RODADA',id,
      {centro:rodada.centro,deposito:rodada.deposito,numero:Number(rodada.numero),motivo,resultados:todos.length});
    // Invalidação e reabertura serão confirmadas juntas.
  }

  const resultSheet=sh_('RESULTADOS'),last=resultSheet.getLastRow();
  const values=last>1?resultSheet.getRange(2,1,last-1,SCHEMA.RESULTADOS.length).getValues():[];
  // Atualiza blocos contíguos em lote; somente resultados da rodada são invalidados.
  let invalidated=0,runStart=-1,runLength=0;
  const flush=()=>{
    if(runLength){put_(resultSheet,runStart+2,11,Array.from({length:runLength},()=>['REABERTO']));runStart=-1;runLength=0;}
  };
  for(let i=0;i<values.length;i++){
    const row=values[i],target=str_(row[2])===id&&str_(row[10])!=='REABERTO';
    if(target){if(runLength===0)runStart=i;runLength++;invalidated++;}else flush();
  }
  flush();
  // Preserva todos os lançamentos da contagem física e suas localizações.
  writeAudit_(u.usuario,'RODADA_REABERTA','RODADA',id,
    {centro:rodada.centro,deposito:rodada.deposito,numero:Number(rodada.numero),motivo,resultados_anteriores:todos.length,resultados_invalidados_nesta_execucao:invalidated});
  put_(roundSheet,index+2,6,[['ABERTA',iso_(),'','']]);
  return {ok:true,numero:Number(rodada.numero),centro:str_(rodada.centro),deposito:str_(rodada.deposito),resultados_anteriores:todos.length,lancamentos_preservados:true};
});}
function abrirProximaRodada(d){return withLock_(()=>{
  exigirSemLimpeza_();const u=auth_(d.token);requireSupervisor_(u);const inv=activeInventory_(),rounds=sector_(inv.inventario_id,d.centro,d.deposito);const r=rounds[rounds.length-1];
  if(!r||r.status!=='ENCERRADA')throw Error('Encerre a rodada atual primeiro.');if(Number(r.numero)>=3)throw Error('Limite de três rodadas atingido.');
  const divergents=resultadosAtivos_().filter(x=>x.rodada_id===r.rodada_id&&Math.abs(Number(x.diferenca))>0.0000001);
  if(!divergents.length)throw Error('Todos os materiais foram conferidos; não há divergências.');
  const id=uuid_();appendMany_('RODADAS',[[id,inv.inventario_id,str_(r.centro),str_(r.deposito),Number(r.numero)+1,'ABERTA',iso_(),'','']]);
  writeAudit_(u.usuario,'RODADA_ABERTA','RODADA',id,{centro:r.centro,deposito:r.deposito,numero:Number(r.numero)+1,alvos:divergents.length});
  return {ok:true,rodada_id:id,numero:Number(r.numero)+1,alvos:divergents.length};
});}
function listarUsuarios(d){const u=auth_(d.token);requireAdmin_(u);return table_('USUARIOS').map(x=>({usuario:x.usuario,nome:x.nome,perfil:perfilExibido_(x.perfil),ativo:x.ativo}));}
function cadastrarUsuario(d){return withLock_(()=>{
  const u=auth_(d.token);requireAdmin_(u);const data=d.usuario||{},username=norm_(data.usuario),
    name=textoSeguro_(data.nome,'Nome',2,120,false),role=norm_(data.perfil),pass=str_(data.senha);
  if(!/^[A-Z0-9._-]{3,40}$/.test(username))throw Error('Usuário: use 3 a 40 caracteres (letras, números, ponto, _ ou -).');
  if(!['APONTADOR','SUPERVISOR','ADMIN','ESPECTADOR'].includes(role))throw Error('Perfil inválido.');
  if(pass.length<10||pass.length>128)throw Error('Senha inicial deve ter entre 10 e 128 caracteres.');
  if(table_('USUARIOS').some(x=>x.usuario===username))throw Error('Usuário já cadastrado.');
  const salt=random_();appendMany_('USUARIOS',[[uuid_(),username,name,role,'SIM',salt,passHash_(pass,salt),iso_()]]);
  writeAudit_(u.usuario,'USUARIO_CRIADO','USUARIO',username,{perfil:role});return {ok:true};
});}
function atualizarConfiguracao(d){
  const u=auth_(d.token);requireSupervisor_(u);
  throw Error('A permissão de recontagem agora é individual. Utilize as configurações por contador.');
}

/** GitHub Pages usa esta ponte HTML (Google.script.run exige origem Apps Script). */
function doGet(e){
  const origin=prop_('WEB_ORIGIN');if(!origin)throw Error('WEB_ORIGIN não configurada.');
  const channel=str_(e&&e.parameter&&e.parameter.channel);
  if(!/^[a-zA-Z0-9_-]{12,100}$/.test(channel))return HtmlService.createHtmlOutput('A ponte exige um canal válido.');
  const tpl=HtmlService.createTemplateFromFile('Bridge');tpl.originJson=JSON.stringify(origin);tpl.channelJson=JSON.stringify(channel);
  return tpl.evaluate().setTitle('Sistema de Inventário — Ponte').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Conferência por resultado, sem alterar saldo SAP ou apagar divergência.
function finais_(inv){
  const reviewed=new Set(table_('APROVACOES').map(a=>a.resultado_id));
  const closed=new Set(table_('RODADAS').filter(r=>r.inventario_id===inv&&Number(r.numero)===3&&r.status==='ENCERRADA').map(r=>r.rodada_id));
  return resultadosAtivos_().filter(r=>r.inventario_id===inv&&closed.has(r.rodada_id)&&Number(r.diferenca)!==0)
    .map(r=>({...r,aprovado:reviewed.has(r.resultado_id)}));
}
function listarFinais(d){
  const u=auth_(d.token);requireSupervisor_(u);exigirSemLimpeza_();
  return finais_(activeInventory_().inventario_id);
}
function aprovarFinal(d){return withLock_(()=>{
  const u=auth_(d.token);requireSupervisor_(u);exigirSemLimpeza_();
  const inv=activeInventory_().inventario_id,r=finais_(inv).find(r=>r.resultado_id===d.resultado_id);
  if(!r)throw Error('Resultado alterado. Atualize a lista.');
  if(r.aprovado)return {ok:true,duplicado:true};
  const motivo=textoSeguro_(d.motivo,'Justificativa',10,500,true);
  if(table_('CONTAGENS').some(c=>c.rodada_id===r.rodada_id&&str_(c.codigo)===str_(r.codigo)&&c.usuario===u.usuario))
    throw Error('Outro supervisor deve aprovar este resultado.');
  appendMany_('APROVACOES',[[uuid_(),r.resultado_id,inv,r.codigo,r.centro,r.deposito,r.quantidade_sap,r.quantidade_contada,r.diferenca,motivo,u.usuario,iso_()]]);
  writeAudit_(u.usuario,'DIVERGENCIA_APROVADA','RESULTADO',r.resultado_id,{motivo,diferenca:r.diferenca});
  return {ok:true};
});}
function exportarConferencia(d){return withLock_(()=>{
  const u=auth_(d.token);requireSupervisor_(u);exigirSemLimpeza_();
  const inv=activeInventory_().inventario_id,rounds=table_('RODADAS').filter(r=>r.inventario_id===inv);
  const byId=new Map(rounds.map(r=>[r.rodada_id,r])),seen=new Set(),rows=[],info=new Map();
  for(const log of table_('AUDITORIA'))if(log.acao==='CONTAGEM_REGISTRADA'){
    try{info.set(log.referencia,JSON.parse(log.detalhes));}catch(e){/* histórico legado */}
  }
  for(const c of table_('CONTAGENS').filter(c=>c.inventario_id===inv)){
    const r=byId.get(c.rodada_id),meta=info.get(c.lancamento_id)||{};
    if(!r)throw Error('Rodada ausente. Solicite revisão.');
    seen.add(JSON.stringify([r.rodada_id,str_(c.codigo)]));
    rows.push([c.centro,c.deposito,r.numero,c.codigo,'CONTADO',c.usuario,c.etiqueta,c.quantidade,meta.um||'',meta.lote||'',c.rua,c.zona,c.posicao,c.palete,c.lancamento_id]);
  }
  const base=inventoryBase_(inv),results=resultadosAtivos_();
  for(const r of rounds.filter(r=>r.status==='ABERTA')){
    const sector=base.filter(b=>str_(b.centro)===str_(r.centro)&&str_(b.deposito)===str_(r.deposito));
    for(const p of targetForRound_(r,sector,results))if(!seen.has(JSON.stringify([r.rodada_id,str_(p.codigo)])))
      rows.push([r.centro,r.deposito,r.numero,p.codigo,'PENDENTE','','','',p.um,'','','','','','']);
  }
  writeAudit_(u.usuario,'CONFERENCIA_EXPORTADA','INVENTARIO',inv,{linhas:rows.length});
  return rows;
});}
