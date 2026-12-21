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

- **Distribuição de etiquetas:** na Administração, o administrador pode distribuir intervalos numéricos por centro e depósito, transferir faixas não utilizadas, retirar intervalos para redistribuição e dar baixa em etiquetas danificadas/rasuradas.
  - Faixas são **inclusivas**: `002000` a `003500` contém **1.501** etiquetas. Para exatamente 1.500 etiquetas, utilize `002000` a `003499`.
  - Um intervalo não pode estar atribuído a dois depósitos; faixas baixadas não podem ser reaproveitadas. Etiquetas já apontadas não podem ser transferidas, retiradas ou baixadas.
  - Para depósitos já configurados, o formulário de contagem aceita somente etiquetas atualmente atribuídas àquele setor. Em depósitos ainda sem distribuição, o comportamento anterior é preservado, mas números reservados para outros setores são bloqueados.
  - Distribuição exige a aba ETIQUETAS_MOVIMENTOS já preparada. A interface não altera a estrutura automaticamente.
  - Na Supervisão, clique no **número do depósito** para abrir o gráfico focado, com o fundo escurecido e desfocado, mostrando apontadas, disponíveis e baixadas.

- Acessos por perfil: **Apontador**, **Supervisor**, **Administrador** e **Espectador**. O Espectador acessa somente o Dashboard (indicadores, filtros, acompanhamento e localizador), sem registrar contagens, exportar arquivos ou administrar o inventário.

## Tecnologias

- **Interface:** HTML, CSS e JavaScript, hospedados no GitHub Pages.
- **Integração:** Google Apps Script.
- **Armazenamento:** Google Sheets.

## Estrutura

`index.html`, `styles.css`, `app.js` e `etiquetas.js` compõem a interface; `apps-script/` contém o backend e a ponte de comunicação.

## Versão 2.1 • homologação

Não publique apenas a interface. A nova versão exige o backend 2.1. Leia docs/IMPLANTACAO.md antes da atualização. Não reinstale em um projeto existente.

- Reenvio usa a mesma ficha e ID. Uma resposta ambígua mantém uma pendência na mesma aba.
- A aprovação da divergência final registra uma decisão separada e bloqueia a reabertura da rodada.
- A atualização SAP substitui o conteúdo das duas abas ativas após backup externo. A auditoria sobrevive à limpeza de testes.
- Lote é informativo por ficha. Não altera o agrupamento do saldo SAP.
- Testes locais com dados fictícios em tests/. Os testes não certificam capacidade nem permissões do Google.

## Validação de segurança e entrada de dados

- **Login:** colagem (teclado, menu contextual e arrastar/soltar) é bloqueada nos campos de usuário e senha. A política exige digitação manual na interface. Os controles do navegador não conseguem distinguir perfeitamente digitação humana de preenchimento automatizado; isso **não substitui** a verificação de credenciais no servidor. Também pode dificultar o uso de gerenciadores de senhas.
- **Campos:** limites máximos de caracteres no navegador e validações obrigatórias no `Code.gs`. Usuário até 40 caracteres, senha até 128, nomes até 120, motivos até 300/500 e quantidade contada até 30 caracteres. Campos físicos numéricos até 999.999.999. Códigos SAP e filtros têm limites próprios.
- **Prevenção de injeções:** nomes, conferentes e justificativas são verificados no backend para rejeitar delimitadores HTML, caracteres de controle e prefixos que poderiam gerar fórmulas nas células. A interface continua escapando textos antes de inseri-los em HTML.
- **Defesa no navegador:** Content Security Policy (CSP) por `meta` restringe JavaScript a arquivos do próprio site, mantém o iframe autorizado do Apps Script e impede carregamento de objetos externos. A ponte também limita requisições a 16 KB e aceita somente métodos definidos.
- **Limitações:** a CSP fornecida por `meta` não tem todas as proteções que exigem cabeçalhos HTTP (como `frame-ancestors`); para uso corporativo, ainda são recomendados revisão técnica, monitoramento, HTTPS, gestão de acessos e backups. Segurança efetiva não deve depender apenas de `maxlength` ou de proibir colagem.
