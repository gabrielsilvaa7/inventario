# Sistema de Inventário

Aplicação web para registrar e acompanhar o inventário físico de materiais por **centro e depósito**.

## Funcionalidades

- Registro de contagens a partir de fichas físicas, com etiqueta, data, conferentes, quantidade e localização.
- **Padrão brasileiro na contagem:** o campo `Quantidade Contada` aceita apenas dígitos e uma vírgula decimal (`1000`, `1000,250`); ponto de milhar, sinais, letras e outros caracteres são bloqueados na digitação e rejeitados na API. Os números apresentados seguem `pt-BR` (milhar com ponto, decimal com vírgula).
- **Datas DD/MM/AAAA:** digitação com máscara brasileira; relatórios CSV também utilizam esse formato, inclusive quando há mais de uma data por material. O backend mantém a data em ISO internamente para preservar validação e ordenação.
- Até três rodadas por material, com identificação de divergências em relação à base SAP.
- Dashboard de progresso, **Acuracidade Parcial** (SAP dos itens apontados) e **Acuracidade Total** (SAP de todo o filtro), localizador de materiais e relatórios.
- **Acuracidade financeira Net e Gross:** cards Net/Gross e totais de excedentes/faltas; clique nos cards de Excedentes ou Faltas para abrir um modal com a lista completa dos materiais, paginada e ordenada pelo maior impacto financeiro. Utiliza `VALOR / QUANTIDADE` da base SAP já importada, sem exigir nova coluna.
  - Financeiro considera apenas a última contagem válida de cada material e depósito (não trata falta de apontamento/recontagem pendente como falta financeira).
  - Itens sem custo calculável são sinalizados e ficam fora do financeiro; valores em moedas distintas não são somados.
  - Net = valor físico dos itens avaliados / valor SAP dos mesmos itens × 100; Gross = (1 - soma dos desvios absolutos / valor SAP dos mesmos itens) × 100. A Gross pode ficar negativa em casos extremos.

- Acessos por perfil: **Apontador**, **Supervisor**, **Administrador** e **Espectador**. O Espectador acessa somente o Dashboard (indicadores, filtros, acompanhamento e localizador), sem registrar contagens, exportar arquivos ou administrar o inventário.

## Tecnologias

- **Interface:** HTML, CSS e JavaScript, hospedados no GitHub Pages.
- **Integração:** Google Apps Script.
- **Armazenamento:** Google Sheets.

## Estrutura

`index.html`, `styles.css` e `app.js` compõem a interface; `apps-script/` contém o backend e a ponte de comunicação.

**Implantação:** publique o site no GitHub Pages e configure o projeto Google Apps Script conforme o seu ambiente. Ao atualizar uma instalação existente, implante uma nova versão do Apps Script sem executar novamente `instalarProjeto`.

> Não publique credenciais, identificadores privados de planilhas ou dados reais de estoque no repositório.

**Atualização do backend em instalação existente:** somente substitua o conteúdo de `apps-script/Code.gs` e publique **nova versão da implantação ativa**. As planilhas e seus cabeçalhos não precisam ser alterados, e `instalarProjeto` não deve ser executado novamente.

**Detalhes de Excedentes/Faltas:** a lista não é carregada junto com o Dashboard. O clique no card chama o endpoint já permitido `filtrarAcompanhamento` com `detalhamento_financeiro` e consulta até 40 registros por página. Não há alteração no `Bridge.html`, nas planilhas ou no schema.
