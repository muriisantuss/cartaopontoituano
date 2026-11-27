# cartaopontoituano

## Cadastro de líderes no Firebase

O painel usa o UID do Firebase Authentication para consultar o próprio perfil em
`lideres/{uid}`. No console do Firestore, crie ou atualize um documento por
líder ativo, com o UID da conta como ID do documento e o campo `nome` do tipo
string. A grafia deve ser idêntica à opção do formulário e à lista de
`firestore.rules`.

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
