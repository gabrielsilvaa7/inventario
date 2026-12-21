"""Teste local. Requer Playwright e Chromium. Não conecta ao Drive."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]
def route(r):
    path=r.request.url.split('?')[0].split('/')[-1] or 'index.html'
    if r.request.url.startswith('https://teste.local/') and path in ['index.html','app.js','config.js','etiquetas.js','styles.css']:
        r.fulfill(path=root/path)
    else:
        r.abort()
def enter(page):
    page.evaluate("""async ()=>{
      api=async(method,d)=>{
        if(method==='carregarContexto')return {modo:'TESTE',inventario:{id:'teste'},setores:[{centro:'1025',deposito:'1',numero:1,status:'ABERTA',rodada_id:'r1'}]};
        if(method==='consultarProduto')return {...d,modo:'TESTE',um:'UN',descricao:'Produto fictício',rodada_numero:1,rodada_id:'r1',aberta_em:'hoje',ja_contado:true};
        if(method==='catalogoProdutos')return {itens:[],unidades_medida:['UN']};
        if(method==='salvarContagem'){window.sent=d;return {ok:true,lancamento_id:'id1'};}
        return {};
      };
      state.usuario={nome:'Equipe teste',usuario:'TESTE',perfil:'APONTADOR'};
      await enterApp();
    }""")
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--no-sandbox'])
    for width in (390,768,1366):
        page=browser.new_page(viewport={'width':width,'height':900})
        page.set_default_timeout(4000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/*',route)
        page.goto('https://teste.local/')
        if width==1366 and os.getenv('CAPTURAS'):
            page.evaluate("show('loginPage')")
            page.locator('#loginPage .auth-card').screenshot(path='/tmp/login.png')
        enter(page)
        assert page.evaluate("()=>{const ids=[...document.querySelectorAll('[id]')].map(x=>x.id);return new Set(ids).size===ids.length}")
        assert not page.is_visible('[data-tab="supervisao"]')
        page.select_option('#sectorSelect','1025|1')
        page.fill('#productCode','1000')
        page.press('#productCode','Enter')
        page.wait_for_selector('text=Já contado',state='attached')
        for k,v in dict(countTag='000101',firstChecker='Maria',secondChecker='Paulo',lot='A8',rua='1',zona='2',posicao='a1',palete='1',quantity='2').items():
            page.fill('#'+k,v)
        if width==1366 and os.getenv('CAPTURAS'):
            page.locator('#tab-contagem .two-col').screenshot(path='/tmp/form.png')
        page.click('#saveCount')
        page.wait_for_selector('#countConfirmDialog[open]')
        assert 'A8' in page.inner_text('#countConfirmDetails')
        if width==1366 and os.getenv('CAPTURAS'):
            page.locator('#countConfirmDialog').screenshot(path='/tmp/dialog.png')
        page.context.set_offline(True)
        page.click('#countConfirmSave')
        page.wait_for_selector('#countConfirmCancel:enabled')
        assert not page.evaluate('window.sent')
        key=page.evaluate("JSON.parse(sessionStorage.getItem(storageKey_('envio'))).id")
        page.context.set_offline(False)
        page.reload()
        enter(page)
        page.click('#recover')
        page.click('#countConfirmSave')
        page.wait_for_selector('#lastSaved')
        assert page.evaluate('window.sent.request_id')==key
        assert page.evaluate('window.sent.etiqueta')=='000101'
        assert not page.evaluate("sessionStorage.getItem(storageKey_('envio'))")
        assert not errors,errors
        print('OK',width,'px, Enter, lote, sem rede, recarga, mesmo ID e recibo')
        page.close()
    browser.close()
