# cartaopontoituano

## Cadastro de líderes no Firebase

O painel usa o UID do Firebase Authentication para consultar o próprio perfil em
`lideres/{uid}`. No console do Firestore, crie ou atualize um documento por
líder ativo, com o UID da conta como ID do documento e o campo `nome` do tipo
string. O formulário usa o nome cadastrado no perfil.

Quando o nome de uma mesma pessoa mudou, inclua o campo opcional
`nomesAnteriores` do tipo array, com até nove nomes exibidos em seus
comunicados históricos. Antes de incluir um nome anterior, confirme que ele
pertence à mesma pessoa. Esse campo concede acesso aos comunicados armazenados
com aqueles nomes. Use contas individuais para novos líderes.

Para ativar a mudança, cadastre os perfis, publique `firestore.rules` e
publique o formulário e o painel atualizados na mesma janela de manutenção.
Em um ambiente de teste, envie um comunicado para um líder atual e confirme
que ele aparece no painel desse líder. Se houver nomes anteriores cadastrados,
confira o histórico e verifique que outra conta não consegue consultá-lo.

## C.P. Digital 2.0

O preenchimento manual funciona sem login. Se houver uma conta do
colaborador com sessão ativa no mesmo site, cadastre o nome em
`colaboradores/{uid}.nome` para permitir o preenchimento automático. O nome
continua editável no formulário. Os líderes são listados pelos perfis
`lideres/{uid}`. O campo opcional `ativo: false` retira o perfil do diretório
de novos comunicados.

Cada linha tem uma modalidade. O catálogo fica em `functions/cp-model.js`.
A gestão pode deixar a classificação em branco.
Cada novo C.P. aceita até 10 movimentações e até 1.000 caracteres por motivo.
Data e justificativa são obrigatórias. Quando o horário se aplica, a saída
deve ser posterior à entrada. Banco de horas integral dispensa horários e
Home Office aceita a descrição do período na justificativa. A janela de
três meses usa o fuso de São Paulo.

O envio gera `comunicados/{id}` e um recibo em `recibosComunicados` na mesma
transação. O envio manual pode consultar o recibo com um segredo aleatório
do documento, mantido na sessão do navegador. Preserve os recibos durante o período em que novas tentativas
podem ocorrer, inclusive se o comunicado for excluído. As versões 2.0 usam
`liderUid` para encaminhamento e `liderNome` para exibição. O painel continua
lendo os antigos por `lider` e pelos nomes anteriores do perfil, e usa
`pdf.js` para emitir seus PDFs pelo modelo legado.

Os C.P.s enviados ficam em **Seus comunicados** por até sete dias neste
navegador, contados a partir do envio. O histórico local é separado por
ambiente e, se houver login, por conta. A expiração da cópia do navegador
não altera o documento nem o recibo no Firestore.

### Homologação local

1. Instale as dependências com `npm ci`. Use Node.js 22,
   Java 21 e Firebase CLI.
2. Mantenha o Live Server em `http://127.0.0.1:5501/`. Na raiz do projeto,
   execute `firebase emulators:start --project demo-ituano-cp`.
   Na interface dos emuladores, cadastre usuários locais e seus perfis em
   `lideres/{uid}` e `rh/{uid}` com o UID de Authentication.
3. Use perfis de navegador separados para colaborar, assinar na Gestão e
   receber no RH. Envie um C.P. pelo formulário, assine em **Pendentes** e
   encaminhe ao RH pela aba **Assinados**.
4. Valide C.P. único, várias movimentações no mesmo PDF, lote com líderes
   distintos, falha parcial, perda de resposta após gravar e os dois formatos
   históricos (`opcaoA` e justificativa livre em `opcaoB`). Confira o PDF,
   a devolução, o reenvio e as exclusões na lixeira do RH.

O painel do RH mostra os C.P.s por data de encaminhamento, com a opção de
inverter a ordem. **Visualizar C.P.** abre o PDF no navegador e marca o
encaminhamento atual como visto. Em **Organizar**, o RH pode voltar a
marcá-lo como não visto, confirmar a impressão ou mover o item à lixeira.
A impressão é confirmada manualmente depois de usar o comando do navegador.
Na lixeira, o RH pode restaurar os encaminhamentos ou excluí-los
definitivamente da própria caixa, um por vez ou pela data em que foram
movidos para a lixeira. O intervalo inclui as duas datas no fuso de São
Paulo. O registro da exclusão e o PDF arquivado permanecem no histórico do
C.P. Os marcadores ficam registrados por encaminhamento, de modo que um
reenvio volte como não visto.

Os avisos aparecem na tela de envio do colaborador, junto das abas de
pendências e devoluções da gestão e no topo da caixa do RH.

### Regras do novo fluxo

- Configure um usuário individual do RH no Firebase Authentication e o
  perfil `rh/{uid}` com `nome` e `ativo: true`. O RH lista apenas
  encaminhamentos efetivamente registrados. As operações e os PDFs exigem
  conta autorizada. Os PDFs anteriores já emitidos continuam disponíveis.
- O protocolo foi mantido. O primeiro envio ao RH e cada reenvio geram uma
  versão com responsável, horário e PDF. O ID da assinatura da gestão
  identifica a tentativa de encaminhamento. O líder pode corrigir a
  classificação e as observações e assinar novamente. Para mudanças de data,
  horários, modalidade ou motivo, o colaborador precisa enviar um novo C.P.
  assinado. O fluxo de envio do modelo legado continua disponível no painel.
- **Home Office** registra o período remoto da própria linha. Descreva o
  período na justificativa e preencha entrada e saída quando quiser registrá-las
  separadamente. Outra linha da mesma data pode registrar um período
  presencial. Para banco de horas
  parcial, use **Ajuste de ponto**, informe o intervalo e descreva a
  compensação na justificativa. **Banco de horas (integral)** continua
  disponível como modalidade e dispensa horários. C.P.s novos inteiramente
  de banco de horas integral recebem a classificação **Banco de Horas**.
  Em C.P.s mistos, a classificação geral é opcional. A classificação por
  movimentação e a conversão do dia integral em horas dependem de validação
  com o RH.
- Gestão e RH podem buscar por nome, termos da justificativa e protocolo,
  além de filtrar por data ou período, modalidade e situação. A gestão
  pode usar a data de registro e o RH pode usar a data do primeiro
  encaminhamento. A modalidade parcial antiga continua consultável no histórico.
- **Excluir** em Enviados retira o C.P. da lista da gestão. A operação
  registra o responsável, a data, a situação e o encaminhamento anterior
  em `exclusoesComunicados/{id}`. O RH continua com o PDF e o histórico e
  visualiza a situação **Excluído na gestão**.
- As **Observações da Liderança** são opcionais. O PDF inclui esse trecho
  somente quando preenchido. Os PDFs já emitidos e armazenados são preservados.

### Recuperar a conta de um líder

1. No Firebase Authentication, localize a conta pelo UID e confira se
   `lideres/{uid}` no Firestore corresponde à mesma pessoa.
2. Use o Firebase Admin SDK em um ambiente administrativo e confirme o
   projeto selecionado. Na pasta `functions`, inicialize o SDK com
   `initializeApp({ projectId })` usando as credenciais administrativas do
   ambiente. Defina `auth = getAuth()` e revise a conta com
   `await auth.getUser(uid)`. Para um e-mail real, execute
   `await auth.updateUser(uid, { email: novoEmail, emailVerified: false })`
   e dispare a redefinição para o novo e-mail pelo Firebase Console. Se o
   e-mail continuar fictício, defina uma nova senha diretamente com
   `await auth.updateUser(uid, { password: novaSenha })`. Guarde a nova
   senha fora do código, dos logs e do Firestore.
3. Faça primeiro com um único líder. Confirme o mesmo UID, teste o login e
   confira os pendentes e o histórico. Preserve o perfil e seus nomes
   anteriores. No emulador, use somente as contas de teste e obtenha os links
   de redefinição no terminal ou na interface do emulador. Defina
   `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099` e use o projeto
   `demo-ituano-cp` para executar a simulação.

### Publicação em etapas

1. Confira os UIDs de Authentication e os perfis `lideres/{uid}` e `rh/{uid}`.
   A prévia de testes pessoais usa a Vercel Hobby e o Firebase Spark.
   A API da Vercel verifica os tokens do Firebase. Firestore guarda os C.P.s
   e cada versão do PDF em uma coleção privada. Os PDFs maiores são divididos
   em documentos menores. Acompanhe a cota do Firestore no console.
2. Configure a [federação OIDC da Vercel](https://vercel.com/docs/oidc/gcp)
   para a conta de serviço dedicada com `roles/datastore.user`. Restrinja
   o provedor ao ID do projeto da Vercel e ao ambiente `preview`. Use
   `GCP_PROJECT_ID`, `GCP_PROJECT_NUMBER`, `GCP_WORKLOAD_IDENTITY_POOL_ID`,
   `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID` e `GCP_SERVICE_ACCOUNT_EMAIL`
   nas variáveis da prévia da branch `melhorias`. A credencial é obtida em
   tempo de execução.
   No Node.js 22 da Vercel, defina `NODE_OPTIONS=--experimental-require-module`
   para carregar a dependência ESM do Firebase Admin.
3. Publique as regras e índices com
   `firebase deploy --only firestore --project <id-do-projeto>` e aguarde
   os índices. A Vercel publica o conteúdo de `dist/` e a API de `api/cp/`
   na prévia da branch `melhorias`. `main` é a branch de produção. Valide o
   envio, os acessos do líder e do RH, os PDFs e a leitura dos registros
   históricos antes da troca.
4. Depois da troca, retire a permissão de criação legada e de exclusão
   direta de enviados legados em `firestore.rules`. Essas permissões
   mantêm o site antigo compatível durante a prévia. Para reverter o
   formulário, mantenha o painel compatível e preserve os registros e recibos
   2.0 já gravados.
