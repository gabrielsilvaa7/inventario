# Implantação 2.1

1. Reserve janela de manutenção. Bloqueie novos envios, reconcilie papéis e guarde o código vigente do editor, versão de implantação e propriedades de maneira privada. Registre situações pendentes. O backup da planilha não inclui o projeto.
2. Use projeto isolado, cópia privada e credenciais fictícias para homologar. Não aponte o ensaio para o banco oficial. Autorize somente responsáveis. Use sessões e segredo independentes. Não execute instalarProjeto em instalação existente.
3. Copie apps-script/Code.gs e Bridge.html, habilite o serviço avançado Google Sheets API v4 conforme appsscript.json. Preserve ajustes de manifesto existentes. Em projeto Cloud próprio, confirme API habilitada. Autorize Drive e Sheets com conta de operação restrita. Revise o acesso da implantação.
4. Confirme DB_SPREADSHEET_ID, SAP_SOURCE_ID, SAP_SNAPSHOT_ATIVO, WEB_ORIGIN HTTPS e AUTH_PEPPER. Não gere outro segredo em produção. INVENTARIO_MODO precisa ser explícito. Se ausente, pare e classifique os dados com a gestão. TESTE somente em ambiente comprovadamente de treino. Nunca rebaixe OFICIAL para TESTE. Não trate registros antigos como descartáveis.
5. No editor, execute verificarInventario_ e confira abas, modo e vínculos. Execute backupInventario_, abra a cópia e confira contagens, rodadas, resultados e permissões. Execute agendarBackup_ uma vez. Verifique o gatilho horário, ULTIMO_BACKUP_OK, espaço, retenção e erros em Execuções. Acompanhe falhas e atraso de cópia. Não use agendamento em mais de uma conta.
6. Sob autorização para a mudança, atualize a implantação existente em Implantar > Gerenciar implantações > Editar > Nova versão. Confira a URL /exec de config.js. Publique index.html, app.js, etiquetas.js, styles.css e config.js em conjunto. Recarregue os postos sem rascunhos. A página exige ping 2.1. Não misture clientes.
7. Confirme o login nos quatro perfis. Faça o ensaio de 20 postos no ambiente isolado. Confira fichas, reenvios, etiquetas, reconexão, CSV, resultados, reabertura, aprovação, backup e restauração. Confira a capacidade com o volume de fim de turno. Não libere sem conciliação. As abas de etiquetas precisam estar prontas antes do uso.
8. Para atualização SAP ou limpeza de treinamento, faça inventário dos dados afetados, obtenha autorização, confira a cópia e use a prévia. Antes do modo oficial, valide corte, setores, etiquetas e usuários. A ativação oficial é permanente.

## Retorno e restauração

1. Congele os envios. Guarde o banco atual e o horário do incidente. Continue por ficha física. Nunca execute limpeza como recuperação.
2. Para falha só de código, restaure site e implantação compatíveis em conjunto. Confirme que a versão anterior reconhece o modo, as abas e as aprovações. Se houver incompatibilidade, permaneça em contingência.
3. Para falha de dados, duplique o backup em local privado, valide em projeto isolado e reconcilie lançamentos posteriores por ID, etiqueta, setor e rodada com auditoria e papel. Não sobreponha o banco atual. Invalide sessões da cópia por procedimento controlado. Preserve o segredo original.
4. Somente com aprovação, aponte o projeto para o banco recuperado, confira par SAP e modo, valide saldos, permissões e relatórios com dois responsáveis. Libere somente um projeto para gravar e documente o horário de retorno.

## Testes

Node 18+ para node tests/backend.smoke.test.js, node tests/api.js e node tests/concorrencia.js. Para python tests/interface.py instale Playwright com Chromium ou defina CHROME_BIN. A mensagem de rejeição de lote durante os testes é uma falha intencional.
