/* Controle de etiquetas — UI de Administração e Supervisão.
 * Complemento do app.js: usa a mesma sessão, ponte autenticada e inventário ativo.
 */
'use strict';
const tagUI={pending:null,busy:false,seq:0};
const tagSetor_=v=>String(v||'').split('|');
const tagLabel_=(c,d)=>c&&d?'Centro '+c+' / Depósito '+d:'—';

function popularSetoresEtiquetas_(){
  const setores=state.context?.setores||[],opcoes=['<option value="">Selecione centro e depósito</option>'];
  const vistos=new Set();
  for(const s of setores){
    const v=String(s.centro)+'|'+String(s.deposito);
    if(vistos.has(v))continue;
    vistos.add(v);
    opcoes.push('<option value="'+safe(v)+'">Centro '+safe(s.centro)+' · Depósito '+safe(s.deposito)+'</option>');
  }
  for(const id of ['tagOrigin','tagDestination']){
    const select=$(id),antigo=select.value;
    select.innerHTML=opcoes.join('');
    if(vistos.has(antigo))select.value=antigo;
  }
  tagAtualizarCampos_();
}
function tagAtualizarCampos_(){
  const tipo=$('tagAction').value,alocar=tipo==='ALOCAR',transferir=tipo==='TRANSFERIR';
  $('tagOriginWrap').hidden=alocar;
  $('tagDestinationWrap').hidden=!alocar&&!transferir;
  $('tagOrigin').disabled=alocar;
  $('tagDestination').disabled=!alocar&&!transferir;
  $('tagOrigin').required=!alocar;
  $('tagDestination').required=alocar||transferir;
  $('tagReason').required=!alocar;
  $('tagReason').placeholder=tipo==='BAIXAR'?'Descreva as etiquetas danificadas ou rasuradas (mín. 5 caracteres)'
    :tipo==='RETIRAR'?'Informe o motivo da retirada (mín. 5 caracteres)'
    :tipo==='TRANSFERIR'?'Informe o motivo da transferência (mín. 5 caracteres)'
    :'Motivo da distribuição (opcional)';
  tagPrevia_();
}
function tagPrevia_(){
  const a=$('tagStart').value.trim(),b=$('tagEnd').value.trim();
  $('tagQuantityPreview').textContent=/^\\d{1,12}$/.test(a)&&/^\\d{1,12}$/.test(b)&&Number(a)>0&&Number(a)<=Number(b)
    ?'Faixa inclusiva: '+num(Number(b)-Number(a)+1)+' etiquetas, considerando início e fim.'
    :'Informe o intervalo inicial e final. Os dois números entram no total.';
}
function tagDate_(s){
  return formatarDatasBR_(String(s||'')).replace('T',' ').slice(0,16)||'—';
}
function tagRenderAdmin_(dados){
  const setores=dados?.setores||[],movimentos=dados?.movimentos||[];
  $('tagAdminStatus').textContent='Depósitos com faixas de etiquetas: '+num(setores.filter(x=>x.configurado).length)+' de '+num(setores.length)+'.';
  $('tagAdminBody').innerHTML=setores.length?setores.map(x=>{
    const aviso=x.fora_da_faixa?'<small class="tag-admin-warning">⚠ '+num(x.fora_da_faixa)+' etiquetas históricas fora da faixa</small>':'';
    return '<tr><td>'+safe(x.centro)+'</td><td>'+safe(x.deposito)+'</td><td>'+num(x.distribuidas)
      +'</td><td>'+num(x.apontadas)+'</td><td>'+num(x.baixadas)+'</td><td>'+num(x.disponiveis)
      +'</td><td>'+(x.percentual===null?'—':num(x.percentual)+'%')+aviso+'</td></tr>';
  }).join(''):'<tr><td colspan="7" class="empty">Nenhum depósito disponível.</td></tr>';
  const nome={ALOCAR:'Distribuição',TRANSFERIR:'Transferência',RETIRAR:'Retirada',BAIXAR:'Baixa'};
  $('tagHistoryBody').innerHTML=movimentos.length?movimentos.map(m=>{
    return '<tr><td>'+safe(tagDate_(m.data_hora))+'</td><td>'+safe(nome[m.tipo]||m.tipo)+'</td>'
      +'<td>'+safe(tagLabel_(m.centro_origem,m.deposito_origem))+'</td>'
      +'<td>'+safe(tagLabel_(m.centro_destino,m.deposito_destino))+'</td>'
      +'<td>'+safe(m.inicio)+' – '+safe(m.fim)+'</td><td>'+num(Number(m.fim)-Number(m.inicio)+1)+'</td>'
      +'<td><strong>'+safe(m.usuario)+'</strong><small>'+safe(m.motivo||'—')+'</small></td></tr>';
  }).join(''):'<tr><td colspan="7" class="empty">Nenhuma movimentação registrada.</td></tr>';
}
async function carregarControleEtiquetas_(){
  if(state.usuario?.perfil!=='ADMIN')return;
  btnBusy($('tagRefresh'),true,'Carregando…');
  try{tagRenderAdmin_(await api('listarControleEtiquetas'));}
  catch(e){$('tagAdminStatus').textContent='Não foi possível consultar as etiquetas: '+e.message;}
  finally{btnBusy($('tagRefresh'),false);}
}
function tagPrepararMovimentacao_(event){
  event.preventDefault();
  if(state.usuario?.perfil!=='ADMIN'||tagUI.busy)return;
  const tipo=$('tagAction').value,inicio=$('tagStart').value.trim(),fim=$('tagEnd').value.trim(),
    origem=$('tagOrigin').value,destino=$('tagDestination').value,motivo=$('tagReason').value.trim();
  if(!/^\\d{1,12}$/.test(inicio)||!/^\\d{1,12}$/.test(fim)||Number(inicio)<1||Number(inicio)>Number(fim)){
    toast('Digite uma faixa de etiquetas válida.','error');return;
  }
  if(tipo!=='ALOCAR'&&(!origem||motivo.length<5)){
    toast('Selecione o depósito de origem e informe um motivo com 5 caracteres ou mais.','error');return;
  }
  if(['ALOCAR','TRANSFERIR'].includes(tipo)&&!destino){toast('Selecione o depósito de destino.','error');return;}
  if(tipo==='TRANSFERIR'&&origem===destino){toast('A origem e o destino devem ser diferentes.','error');return;}
  const [centro_origem='',deposito_origem='']=tagSetor_(origem);
  const [centro_destino='',deposito_destino='']=tagSetor_(destino);
  tagUI.pending={tipo,inicio,fim,motivo,centro_origem,deposito_origem,centro_destino,deposito_destino};
  const nomes={ALOCAR:'Distribuir',TRANSFERIR:'Transferir',RETIRAR:'Retirar',BAIXAR:'Dar baixa em'};
  $('tagConfirmTitle').textContent=nomes[tipo]+' etiquetas';
  $('tagConfirmDescription').textContent='Confirme a movimentação. As faixas e o responsável serão registrados no histórico.';
  $('tagConfirmDetails').innerHTML=[
    ['Operação',nomes[tipo]],['Numeração',inicio+' – '+fim],['Quantidade',num(Number(fim)-Number(inicio)+1)],
    ['Origem',tagLabel_(centro_origem,deposito_origem)],
    ['Destino',tagLabel_(centro_destino,deposito_destino)],['Motivo',motivo||'Distribuição inicial'],
    ['Responsável',state.usuario.usuario]
  ].map(p=>'<div><span>'+safe(p[0])+'</span><strong>'+safe(p[1])+'</strong></div>').join('');
  $('tagConfirmStatus').textContent='';
  $('tagConfirmDialog').showModal();
}
async function tagSalvarMovimentacao_(){
  if(!tagUI.pending||tagUI.busy)return;
  tagUI.busy=true;btnBusy($('tagConfirmSubmit'),true,'Registrando…');
  $('tagConfirmCancel').disabled=true;
  try{
    const result=await api('movimentarEtiquetas',tagUI.pending,180000);
    $('tagConfirmDialog').close();tagUI.pending=null;
    $('tagStart').value='';$('tagEnd').value='';$('tagReason').value='';
    tagPrevia_();
    toast('Movimentação realizada: '+num(result.quantidade)+' etiquetas.','success');
    await carregarControleEtiquetas_();
  }catch(e){$('tagConfirmStatus').textContent='Não foi possível registrar: '+e.message;}
  finally{tagUI.busy=false;btnBusy($('tagConfirmSubmit'),false);$('tagConfirmCancel').disabled=false;}
}
function tagFecharConfirmacao_(){
  if(tagUI.busy)return;
  if($('tagConfirmDialog').open)$('tagConfirmDialog').close();
  tagUI.pending=null;
}
async function tagAbrirGrafico_(centro,deposito){
  if(!canSupervise())return;
  const seq=++tagUI.seq,modal=$('tagProgressDialog');
  $('tagProgressTitle').textContent='Centro '+centro+' · Depósito '+deposito;
  $('tagProgressDescription').textContent='Progresso das etiquetas distribuídas neste depósito.';
  $('tagProgressStatus').textContent='Consultando etiquetas…';
  $('tagProgressContent').hidden=true;
  if(!modal.open)modal.showModal();
  try{
    const r=await api('resumoEtiquetasDeposito',{centro,deposito});
    if(seq!==tagUI.seq||!modal.open)return;
    $('tagProgressStatus').textContent=r.configurado
      ?'Distribuição atual e etiquetas apontadas em todas as rodadas.'
      :'Este depósito ainda não possui faixas de etiquetas distribuídas.';
    $('tagProgressContent').hidden=false;
    $('tagProgressPercentage').textContent=r.percentual===null?'—':num(r.percentual)+'%';
    for(const [id,v] of [['tagProgressTotal',r.distribuidas],['tagProgressUsed',r.apontadas],
      ['tagProgressDamaged',r.baixadas],['tagProgressFree',r.disponiveis]])$(id).textContent=num(v);
    const total=Number(r.distribuidas)||0;
    const largura=v=>total?Math.max(0,Math.min(100,Number(v)*100/total)).toFixed(2)+'%':'0%';
    $('tagProgressUsedBar').style.width=largura(r.apontadas);
    $('tagProgressDamagedBar').style.width=largura(r.baixadas);
    $('tagProgressFreeBar').style.width=largura(r.disponiveis);
    $('tagProgressChart').setAttribute('aria-label',num(r.apontadas)+' apontadas, '+num(r.baixadas)
      +' baixadas e '+num(r.disponiveis)+' disponíveis, de '+num(r.distribuidas)+' distribuídas.');
    const alerta=r.fora_da_faixa
      ?'Atenção: '+num(r.fora_da_faixa)+' etiqueta(s) apontadas antes da distribuição ou fora das faixas atuais.':'';
    $('tagProgressWarning').hidden=!alerta;$('tagProgressWarning').textContent=alerta;
    $('tagProgressRanges').innerHTML=(r.faixas||[]).length?r.faixas.map(x=>
      '<div class="tag-range"><span>'+safe(x.inicio)+' – '+safe(x.fim)+'</span><strong>'+num(x.total)+' etiquetas na faixa</strong></div>'
    ).join(''):'<p class="hint">Nenhuma faixa de etiquetas ativa neste depósito.</p>';
  }catch(e){
    if(seq===tagUI.seq)$('tagProgressStatus').textContent='Erro ao consultar etiquetas: '+e.message;
  }
}
function tagFecharGrafico_(){
  tagUI.seq++;
  if($('tagProgressDialog').open)$('tagProgressDialog').close();
}
$('tagAction').addEventListener('change',tagAtualizarCampos_);
for(const id of ['tagStart','tagEnd'])$(id).addEventListener('input',tagPrevia_);
$('tagMovementForm').addEventListener('submit',tagPrepararMovimentacao_);
$('tagRefresh').addEventListener('click',carregarControleEtiquetas_);
$('tagConfirmCancel').addEventListener('click',tagFecharConfirmacao_);
$('tagConfirmSubmit').addEventListener('click',tagSalvarMovimentacao_);
$('tagConfirmDialog').addEventListener('cancel',e=>{if(tagUI.busy)e.preventDefault();else tagUI.pending=null;});
$('sectorsBody').addEventListener('click',e=>{
  const btn=e.target.closest('button[data-tags-center]');
  if(btn)tagAbrirGrafico_(btn.dataset.tagsCenter,btn.dataset.tagsDepot);
});
$('tagProgressClose').addEventListener('click',tagFecharGrafico_);
$('tagProgressDialog').addEventListener('close',()=>{tagUI.seq++;});
$('logoutButton').addEventListener('click',()=>{tagFecharGrafico_();tagFecharConfirmacao_();});
tagAtualizarCampos_();
// Inicia a ponte somente depois que os controles adicionais estão instalados.
initBridge();
