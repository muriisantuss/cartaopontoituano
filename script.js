import { auth, chamar, emuladores, paginaFirebase } from './firebase-client.js';
import { guardarNoHistorico, historicoValido, lerHistorico, validadeHistorico } from './cp-historico.js';

const obter = id => document.getElementById(id);
const chaveSessao = emuladores ? 'ituano:cp:2:demo' : 'ituano:cp:2';
const telas = ['sessao-cp', 'editor-cp'];
let sessao = recuperarSessao();
let atual = null;
let lideres = null;
let configurando;
let processando = false;
let avisoSessao = '';
let pad;
let tamanhoCanvas = { largura: 0, altura: 0 };
let historico = [];
let contaAtiva;
let temporizadorHistorico;
const verificando = new Set();

obter('acesso-gestao').href = paginaFirebase('login.html');
const exemplosJustificativa = {
    ajuste_ponto: 'Ex.: Esqueci de marcar a entrada às 08:00. Ou: usei 2 horas do banco, das 14:00 às 16:00.',
    banco_integral: 'Ex.: Compensação de banco de horas referente ao dia inteiro.',
    home_office: 'Ex.: Trabalhei de casa das 14:00 às 18:00 após o período presencial no clube.'
};

function novaSessao(modo = null) {
    return { modo, colaborador: '', documentos: [] };
}

function recuperarSessao() {
    try {
        const anterior = JSON.parse(sessionStorage.getItem(chaveSessao));
        if (!['unico', 'varios'].includes(anterior?.modo) || !Array.isArray(anterior.documentos)) {
            return novaSessao();
        }
        for (const cp of anterior.documentos) {
            if (cp.estado === 'enviando') cp.estado = 'incerto';
            if (cp.estado === 'confirmado' && cp.confirmadoEm == null && cp.dataAssinaturaColaborador) {
                // Um registro antigo fica disponível, no máximo, a partir do dia da assinatura.
                cp.confirmadoEm = Date.parse(cp.dataAssinaturaColaborador + 'T00:00:00-03:00');
            }
        }
        anterior.documentos = anterior.documentos.filter(cp => cp.estado !== 'confirmado' || historicoValido(cp.confirmadoEm));
        return anterior;
    } catch {
        return novaSessao();
    }
}

function salvarSessao() {
    try {
        if (sessao.modo) sessionStorage.setItem(chaveSessao, JSON.stringify(sessao));
        else sessionStorage.removeItem(chaveSessao);
        avisoSessao = '';
    } catch {
        avisoSessao = 'Mantenha esta página aberta para preservar os dados e as assinaturas.';
    }
    obter('feedback-sessao').textContent = avisoSessao;
}

function contaHistorico(uid) {
    return chaveSessao + ':' + (uid ? 'uid:' + uid : 'manual');
}

async function atualizarHistorico(conta) {
    try {
        const registros = await lerHistorico(conta);
        if (contaAtiva !== conta) return;
        historico = registros;
        obter('feedback-historico').textContent = '';
        agendarExpiracao();
        atualizaLista();
    } catch {
        if (contaAtiva === conta) obter('feedback-historico').textContent =
            'O navegador não disponibilizou o histórico local.';
    }
}

function agendarExpiracao() {
    clearTimeout(temporizadorHistorico);
    const datas = [...historico, ...sessao.documentos.filter(cp => cp.estado === 'confirmado')]
        .map(cp => cp.confirmadoEm).filter(data => historicoValido(data));
    if (!datas.length) return;
    temporizadorHistorico = setTimeout(() => {
        const expirados = sessao.documentos.filter(cp => cp.estado === 'confirmado' && !historicoValido(cp.confirmadoEm));
        sessao.documentos = sessao.documentos.filter(cp => !expirados.includes(cp));
        historico = historico.filter(cp => historicoValido(cp.confirmadoEm));
        const previa = obter('previa-cp');
        if (previa.open && Number(previa.dataset.expira) <= Date.now()) previa.close();
        salvarSessao();
        atualizaLista();
        agendarExpiracao();
        if (contaAtiva) void atualizarHistorico(contaAtiva);
    }, Math.max(0, validadeHistorico(Math.min(...datas)) - Date.now()));
}

function mostrar(id, foco) {
    telas.forEach(tela => { obter(tela).hidden = tela !== id; });
    if (foco) obter(foco).focus();
}

function elemento(tag, texto, classe) {
    const node = document.createElement(tag);
    if (texto) node.textContent = texto;
    if (classe) node.className = classe;
    return node;
}

function botao(texto, acao, classe = 'cp-secondary') {
    const node = elemento('button', texto, classe);
    node.type = 'button';
    node.addEventListener('click', acao);
    return node;
}

function resumoCP(cp, editavel = false) {
    const resumo = elemento('div');
    const identificacao = elemento('dl', '', 'cp-identificacao');
    for (const [rotulo, valor] of [
        ['Colaborador', cp.colaborador], ['Líder responsável', cp.liderNome], ['Protocolo', cp.protocolo]
    ]) {
        if (!valor && rotulo === 'Protocolo') continue;
        const campo = elemento('div');
        campo.append(elemento('dt', rotulo), elemento('dd', valor || '—'));
        identificacao.append(campo);
    }
    const tabela = elemento('table', '', 'cp-table cp-table-colaborador');
    const cabecalho = tabela.createTHead().insertRow();
    const colunas = ['Data', 'Entrada', 'Saída', 'Justificativa'];
    if (editavel) {
        colunas.push('Ações');
        tabela.classList.add('cp-table-revisao');
        tabela.setAttribute('role', 'table');
        tabela.tHead.setAttribute('role', 'rowgroup');
        cabecalho.setAttribute('role', 'row');
    }
    colunas.forEach(rotulo => {
        const th = elemento('th', rotulo);
        th.scope = 'col';
        if (editavel) th.setAttribute('role', 'columnheader');
        cabecalho.append(th);
    });
    const corpo = tabela.createTBody();
    if (editavel) corpo.setAttribute('role', 'rowgroup');
    const itens = CP.ordenar(cp.movimentacoes);
    itens.forEach((item, indice) => {
        const linha = corpo.insertRow();
        if (editavel) linha.setAttribute('role', 'row');
        [CP.formatarData(item.data), CP.diaInteiro(item) ? 'Dia inteiro' : item.entrada,
            item.saida].forEach((valor, coluna) => {
            const celula = linha.insertCell();
            if (editavel) identificarCelulaRevisao(celula, colunas[coluna]);
            celula.append(document.createTextNode(valor || '—'));
        });
        const justificativa = linha.insertCell();
        justificativa.className = 'cp-celula-justificativa';
        if (editavel) identificarCelulaRevisao(justificativa, 'Justificativa');
        justificativa.append(elemento('span', item.motivo, 'cp-texto-justificativa'),
            elemento('span', CP.modalidadeDe(item), 'cp-etiqueta-modalidade'));
        if (editavel) {
            const acoes = linha.insertCell();
            acoes.className = 'cp-acoes-movimento';
            acoes.setAttribute('role', 'cell');
            const controles = elemento('div', '', 'cp-botoes-movimento');
            acoes.append(controles);
            const editar = botao('', () => {
                abrirEditor(cp);
                obter('movimentacoes').children[cp.movimentacoes.indexOf(item)].querySelector('input').focus();
            });
            editar.setAttribute('aria-label', 'Editar linha ' + (indice + 1));
            editar.title = 'Editar';
            const lapis = elemento('span', '✎', 'cp-icone-editar');
            lapis.setAttribute('aria-hidden', 'true');
            editar.append(lapis);
            controles.append(editar);
            if (itens.length > 1) {
                const remover = botao('', () => {
                    cp.movimentacoes.splice(cp.movimentacoes.indexOf(item), 1);
                    invalidarAssinatura();
                    abrirRevisao();
                });
                remover.setAttribute('aria-label', 'Remover linha ' + (indice + 1));
                remover.title = 'Remover';
                remover.classList.add('cp-remover-revisao');
                const lixeira = elemento('span', '', 'cp-icone-remover');
                lixeira.setAttribute('aria-hidden', 'true');
                remover.append(lixeira);
                controles.append(remover);
            }
        }
    });
    const rolagem = elemento('div', '', 'cp-table-wrap');
    if (editavel) rolagem.classList.add('cp-revisao-movimentos');
    rolagem.tabIndex = 0;
    rolagem.setAttribute('role', 'region');
    rolagem.setAttribute('aria-label', 'Tabela de movimentações');
    rolagem.append(tabela);
    const dias = new Set(itens.map(item => item.data)).size;
    resumo.append(identificacao, elemento('p', dias + (dias === 1 ? ' data · ' : ' datas · ') +
        itens.length + (itens.length === 1 ? ' registro' : ' registros')), rolagem);
    if (editavel && sobrepostos(itens)) resumo.append(elemento('p',
        'Confira os registros repetidos ou horários sobrepostos na mesma data.', 'cp-feedback'));
    return resumo;
}

function identificarCelulaRevisao(celula, rotulo) {
    celula.setAttribute('role', 'cell');
    const titulo = elemento('span', rotulo, 'cp-rotulo-revisao');
    titulo.setAttribute('aria-hidden', 'true');
    celula.append(titulo);
}

function nomeDocumento(cp) {
    return sessao.modo === 'unico' ? 'Comunicado pessoal' : 'C.P. ' + (sessao.documentos.indexOf(cp) + 1);
}

function atualizaLista(focar = false) {
    const lista = obter('lista-rascunhos');
    const focoAnterior = document.activeElement?.dataset.foco;
    lista.replaceChildren();
    const documentos = sessao.documentos.filter(cp => cp.estado !== 'confirmado' ||
        (historicoValido(cp.confirmadoEm) && (!contaAtiva || contaAtiva === contaHistorico(cp.uid))));
    const protocolos = new Set(documentos.map(cp => cp.protocolo).filter(Boolean));
    const anteriores = historico.filter(cp => historicoValido(cp.confirmadoEm) && !protocolos.has(cp.protocolo));
    for (const cp of [...documentos, ...anteriores.map(cp => ({ ...cp, id: cp.protocolo, estado: 'confirmado', anterior: true }))]) {
        const card = elemento('article', '', 'cp-draft');
        const cabecalho = elemento('div', '', 'cp-draft-header');
        const titulo = elemento('div');
        titulo.append(elemento('h3', cp.anterior ? cp.colaborador : nomeDocumento(cp)));
        titulo.append(elemento('p', cp.liderNome ||
            'Complete os dados, revise e assine.', 'cp-draft-subtitle'));
        const situacoes = {
            rascunho: 'Com pendências', pronto: 'Pronto para envio', enviando: 'Enviando…',
            falha: 'Falha no envio', incerto: 'Aguardando confirmação', conflito: 'Conflito no envio',
            confirmado: 'C.P. enviado com sucesso'
        };
        cabecalho.append(titulo, elemento('span', verificando.has(cp.id) ? 'Verificando o envio…' : situacoes[cp.estado],
            'cp-state cp-state-' + cp.estado));
        card.append(cabecalho);
        if (cp.anterior) card.append(elemento('p', 'Enviado em ' +
            CP.formatarData(CP.dataSaoPaulo(new Date(cp.confirmadoEm))), 'cp-draft-subtitle'));
        if (cp.protocolo) card.append(elemento('p', 'Protocolo ' + cp.protocolo, 'cp-protocolo'));
        if (cp.erro) card.append(elemento('p', cp.erro, 'cp-feedback'));
        const acoes = elemento('div', '', 'cp-draft-actions');
        if (cp.estado === 'confirmado') {
            const visualizar = botao('Visualizar C.P.', () => visualizarCP(cp));
            visualizar.dataset.foco = cp.id + ':pdf';
            acoes.append(visualizar, botao('Copiar protocolo', async () => {
                try {
                    await navigator.clipboard.writeText(cp.protocolo);
                    obter('feedback-envio').textContent = 'Protocolo copiado.';
                } catch {
                    obter('feedback-envio').textContent = 'Selecione o protocolo exibido para copiá-lo.';
                }
            }));
        } else if (['pronto', 'falha', 'incerto', 'conflito'].includes(cp.estado)) {
            if (sessao.modo === 'varios' && cp.estado !== 'conflito') {
                const label = elemento('label', '', 'cp-check');
                const checkbox = elemento('input');
                checkbox.type = 'checkbox';
                checkbox.checked = cp.selecionado;
                checkbox.disabled = processando;
                checkbox.dataset.foco = cp.id + ':check';
                checkbox.addEventListener('change', () => {
                    cp.selecionado = checkbox.checked;
                    salvarSessao();
                    atualizarBotaoEnvio();
                });
                label.append(checkbox, document.createTextNode('Incluir no envio'));
                label.setAttribute('aria-label', 'Incluir ' + nomeDocumento(cp) + ' no envio');
                acoes.append(label);
            }
            if (['incerto', 'conflito'].includes(cp.estado)) {
                const detalhes = elemento('details', '', 'cp-draft-review');
                detalhes.append(elemento('summary', 'Ver comunicado'), resumoCP(cp));
                card.append(detalhes);
            } else {
                const editar = botao('Abrir e revisar', () => abrirEditor(cp, cp.assinaturaColaborador));
                editar.disabled = processando;
                editar.dataset.foco = cp.id + ':editar';
                acoes.append(editar);
            }
        } else if (cp.estado === 'rascunho') {
            const editar = botao('Continuar preenchimento', () => abrirEditor(cp));
            editar.disabled = processando;
            editar.dataset.foco = cp.id + ':editar';
            acoes.append(editar);
        }
        if (sessao.modo === 'varios' && ['rascunho', 'pronto', 'falha'].includes(cp.estado)) {
            const remover = botao('Remover C.P.', () => {
                if (!confirm('Remover este C.P. da lista?')) return;
                sessao.documentos = sessao.documentos.filter(doc => doc !== cp);
                salvarSessao();
                atualizaLista(true);
            });
            remover.disabled = processando;
            acoes.append(remover);
        }
        if (acoes.childElementCount) card.append(acoes);
        lista.append(card);
    }
    if (!lista.childElementCount) lista.append(elemento('p', 'Adicione um C.P. para começar.'));
    obter('adicionar-cp').disabled = processando;
    obter('encerrar-cp').disabled = processando;
    obter('lembrete-envio').hidden = processando || !documentos.some(cp => cp.estado === 'pronto');
    atualizarBotaoEnvio();
    if (focar) mostrar('sessao-cp', 'titulo-sessao');
    else if (focoAnterior) [...lista.querySelectorAll('[data-foco]')]
        .find(node => node.dataset.foco === focoAnterior)?.focus();
}

function selecionados() {
    return sessao.documentos.filter(cp => ['pronto', 'falha', 'incerto'].includes(cp.estado) &&
        (sessao.modo === 'unico' || cp.selecionado));
}

function atualizarBotaoEnvio() {
    const envio = obter('enviar-cp');
    const itens = selecionados();
    const retry = itens.some(cp => cp.estado !== 'pronto');
    envio.hidden = !processando && sessao.documentos.length > 0 &&
        sessao.documentos.every(cp => cp.estado === 'confirmado');
    envio.disabled = processando || !itens.length;
    if (verificando.size) envio.textContent = 'Verificando o envio…';
    else if (processando) envio.textContent = 'Enviando…';
    else if (retry) envio.textContent = 'Tentar novamente' +
        (sessao.modo === 'varios' ? ' (' + itens.length + ')' : '');
    else envio.textContent = sessao.modo === 'varios' && itens.length ? 'Enviar ' + itens.length +
        (itens.length === 1 ? ' C.P.' : ' C.P.s') : 'Enviar';
}

function movimentoVazio() {
    return { data: '', entrada: '', saida: '', motivo: '', modalidade: 'ajuste_ponto' };
}

function adicionarDocumento() {
    if (sessao.documentos.length) sessao.modo = 'varios';
    const cp = {
        id: crypto.randomUUID(), estado: 'rascunho', selecionado: true,
        colaborador: sessao.colaborador, liderUid: '', liderNome: '',
        movimentacoes: [movimentoVazio()]
    };
    sessao.documentos.push(cp);
    salvarSessao();
    abrirEditor(cp);
}

function mostrarLideres() {
    const select = obter('lider');
    select.replaceChildren(new Option(lideres ? 'Selecione o líder' : 'Líderes indisponíveis', ''));
    for (const lider of lideres ?? []) select.add(new Option(lider.nome, lider.uid));
    if (atual?.liderUid && !(lideres ?? []).some(lider => lider.uid === atual.liderUid)) {
        const anterior = new Option(atual.liderNome, atual.liderUid);
        anterior.disabled = true;
        select.add(anterior);
    }
    select.value = atual?.liderUid ?? '';
}

function carregarConfiguracao() {
    if (configurando) return configurando;
    obter('feedback-config').textContent = 'Carregando líderes…';
    obter('recarregar-config').hidden = true;
    configurando = (async () => {
        try {
            await auth.authStateReady();
            const dados = await chamar('configuracaoCP', {}, 12000);
            lideres = dados.lideres;
            if (!sessao.colaborador && dados.colaborador) sessao.colaborador = dados.colaborador;
            if (atual && !atual.colaborador && dados.colaborador) {
                atual.colaborador = dados.colaborador;
                obter('colaborador').value = dados.colaborador;
            }
            mostrarLideres();
            obter('feedback-config').textContent = lideres.length ? '' : emuladores
                ? 'Cadastre os líderes de teste no emulador para continuar.'
                : 'Nenhum líder ativo está disponível.';
            obter('recarregar-config').hidden = Boolean(lideres.length);
            salvarSessao();
        } catch {
            obter('feedback-config').textContent = emuladores
                ? 'Confira se os emuladores do Firebase estão rodando. Depois, use Recarregar líderes.'
                : 'Não foi possível carregar os líderes. Use Recarregar líderes para tentar novamente.';
            obter('recarregar-config').hidden = false;
        } finally {
            configurando = null;
        }
    })();
    return configurando;
}

function abrirEditor(cp, revisar = false) {
    atual = cp;
    obter('titulo-editor').textContent = nomeDocumento(cp);
    obter('colaborador').value = cp.colaborador;
    obter('feedback-editor').textContent = '';
    mostrarLideres();
    renderizarMovimentacoes();
    obter('form-cp').hidden = false;
    obter('revisao-cp').hidden = true;
    mostrar('editor-cp', 'titulo-editor');
    if (revisar) abrirRevisao();
    if (!lideres) carregarConfiguracao();
}

function renderizarMovimentacoes() {
    const lista = obter('movimentacoes');
    lista.replaceChildren();
    atual.movimentacoes.forEach((item, indice) => {
        const bloco = obter('movimentacao-template').content.firstElementChild.cloneNode(true);
        bloco.querySelector('legend').textContent = 'Movimentação ' + (indice + 1);
        const modalidade = bloco.querySelector('[data-campo="modalidade"]');
        const precisaAtualizar = item.homeOffice === true || item.modalidade === 'banco_parcial';
        if (precisaAtualizar) {
            const escolha = new Option('Selecione a modalidade atual', '');
            escolha.disabled = true;
            modalidade.add(escolha);
            modalidade.required = true;
        }
        Object.entries(CP.modalidades).forEach(([valor, nome]) => modalidade.add(new Option(nome, valor)));
        const motivo = bloco.querySelector('[data-campo="motivo"]');
        const entrada = bloco.querySelector('[data-campo="entrada"]');
        const saida = bloco.querySelector('[data-campo="saida"]');
        const avisoHorario = bloco.querySelector('.cp-horario-erro');
        avisoHorario.id = 'horario-erro-' + indice;
        saida.setAttribute('aria-describedby', avisoHorario.id);
        const validarHorario = () => {
            const integral = CP.diaInteiro(item);
            motivo.placeholder = exemplosJustificativa[modalidade.value] ?? exemplosJustificativa.ajuste_ponto;
            for (const campo of [entrada, saida]) {
                campo.closest('label').hidden = integral;
                campo.disabled = integral;
                campo.required = !integral && (item.modalidade !== 'home_office' || Boolean(item.entrada || item.saida));
            }
            bloco.querySelector('.cp-dia-inteiro').hidden = !integral;
            const erro = !integral && item.entrada && item.saida ? CP.erroHorario(item) : '';
            saida.setCustomValidity(erro);
            saida.setAttribute('aria-invalid', Boolean(erro));
            avisoHorario.textContent = erro;
        };
        bloco.querySelectorAll('[data-campo]').forEach(input => {
            const campo = input.dataset.campo;
            input.value = campo === 'data' ? item.dataEditada ?? (item.data ? CP.formatarData(item.data) : '')
                : campo === 'modalidade' && precisaAtualizar ? '' : item[campo] ?? 'ajuste_ponto';
            if (campo === 'motivo') input.maxLength = CP.limiteMotivo;
            input.addEventListener('input', () => {
                if (campo === 'data') {
                    item.dataEditada = mascarar(input.value, [2, 2, 4], '/');
                    input.value = item.dataEditada;
                    item.data = CP.lerDataBR(input.value) ?? '';
                } else if (campo === 'entrada' || campo === 'saida') {
                    item[campo] = mascarar(input.value, [2, 2], ':');
                    input.value = item[campo];
                } else {
                    item[campo] = input.value;
                    if (campo === 'modalidade') {
                        delete item.homeOffice;
                        if (CP.diaInteiro(item)) item.entrada = item.saida = entrada.value = saida.value = '';
                    }
                }
                invalidarAssinatura();
                validarHorario();
            });
        });
        validarHorario();
        const duplicar = bloco.querySelector('.cp-duplicar-mov');
        duplicar.disabled = atual.movimentacoes.length >= CP.limiteMovimentacoes;
        duplicar.addEventListener('click', () => {
            atual.movimentacoes.splice(indice + 1, 0, { ...item, data: '', dataEditada: '' });
            invalidarAssinatura();
            renderizarMovimentacoes();
            lista.children[indice + 1].querySelector('input').focus();
        });
        const remover = bloco.querySelector('.cp-remover-mov');
        remover.hidden = atual.movimentacoes.length === 1;
        remover.addEventListener('click', () => {
            atual.movimentacoes.splice(indice, 1);
            invalidarAssinatura();
            renderizarMovimentacoes();
            const proximo = lista.children[Math.min(indice, lista.children.length - 1)];
            proximo.querySelector('input').focus();
        });
        lista.append(bloco);
    });
    obter('adicionar-mov').disabled = atual.movimentacoes.length >= CP.limiteMovimentacoes;
    const total = atual.movimentacoes.length;
    obter('limite-movimentacoes').textContent = total + ' de ' + CP.limiteMovimentacoes + ' movimentações.' +
        (total >= CP.limiteMovimentacoes ? ' Se precisar de mais linhas, crie um C.P. separado.' : '');
}

function mascarar(valor, tamanhos, separador) {
    let digitos = valor.replace(/\D/g, '');
    return tamanhos.map(tamanho => {
        const parte = digitos.slice(0, tamanho);
        digitos = digitos.slice(tamanho);
        return parte;
    }).filter(Boolean).join(separador);
}

function sobrepostos(itens) {
    return itens.some((a, i) => itens.slice(i + 1).some(b => a.data === b.data &&
        (CP.diaInteiro(a) || CP.diaInteiro(b) || (a.entrada < b.saida && b.entrada < a.saida))));
}

function invalidarAssinatura() {
    atual.assinaturaColaborador = '';
    delete atual.dataAssinaturaColaborador;
    delete atual.horaAssinaturaColaborador;
    delete atual.tipoComunicado;
    atual.estado = 'rascunho';
    atual.erro = '';
    delete atual.chave;
    delete atual.uid;
    delete atual.segredoEnvio;
    obter('feedback-editor').textContent = '';
    salvarSessao();
}

function ajustarCanvas() {
    const canvas = obter('signature-pad');
    const largura = canvas.clientWidth;
    const altura = canvas.clientHeight;
    if (!pad || !largura || !altura || (largura === tamanhoCanvas.largura && altura === tamanhoCanvas.altura)) return;
    const tracos = pad.toData();
    for (const traco of tracos) {
        for (const ponto of traco.points) {
            ponto.x *= largura / tamanhoCanvas.largura;
            ponto.y *= altura / tamanhoCanvas.altura;
        }
    }
    tamanhoCanvas = { largura, altura };
    const proporcao = CP.proporcaoAssinatura(window.devicePixelRatio);
    canvas.width = largura * proporcao;
    canvas.height = altura * proporcao;
    canvas.getContext('2d').scale(proporcao, proporcao);
    pad.clear();
    if (tracos.length) pad.fromData(tracos);
}

function abrirRevisao() {
    obter('form-cp').hidden = true;
    obter('revisao-cp').hidden = false;
    obter('resumo-cp').replaceChildren(resumoCP(atual, true));
    obter('data-assinatura-colaborador').textContent = dataDaAssinatura(atual);
    obter('feedback-assinatura').textContent = '';
    const imagem = obter('assinatura-salva');
    const canvas = obter('signature-pad');
    imagem.hidden = !atual.assinaturaColaborador;
    if (!imagem.hidden) imagem.src = atual.assinaturaColaborador;
    canvas.hidden = !imagem.hidden;
    const temPad = typeof SignaturePad !== 'undefined';
    obter('concluir-cp').disabled = imagem.hidden && !temPad;
    obter('limpar-assinatura').disabled = !temPad;
    if (temPad) {
        pad ??= new SignaturePad(canvas, CP.canetaAssinatura);
        pad.clear();
        ajustarCanvas();
    } else if (imagem.hidden) {
        obter('feedback-assinatura').textContent = 'A área de assinatura não carregou. Atualize a página para tentar novamente.';
    }
    obter('titulo-editor').focus();
}

async function consultarRecibo(cp) {
    verificando.add(cp.id);
    atualizarBotaoEnvio();
    obter('feedback-envio').textContent = 'Verificando o envio…';
    try {
        return await chamar('confirmarEnvioCP', identificacaoEnvio(cp), 8000);
    } finally {
        verificando.delete(cp.id);
        atualizarBotaoEnvio();
    }
}

async function confirmar(cp, recibo) {
    cp.protocolo = recibo.protocolo;
    cp.estado = 'confirmado';
    cp.confirmadoEm = recibo.registradoEm ?? Date.now();
    cp.erro = '';
    cp.selecionado = false;
    const conta = contaHistorico(cp.uid);
    try {
        await guardarNoHistorico(conta, cp);
        if (contaAtiva === conta) await atualizarHistorico(conta);
    } catch {
        obter('feedback-historico').textContent = 'O envio foi confirmado, mas o navegador não conseguiu guardá-lo no histórico.';
    }
    agendarExpiracao();
}

function identificacaoEnvio(cp) {
    const { chave, segredoEnvio } = cp;
    return segredoEnvio ? { chave, segredoEnvio } : { chave };
}

async function enviarDocumento(cp, uid) {
    const estadoAnterior = cp.estado;
    const iniciado = Boolean(cp.chave);
    cp.estado = 'enviando';
    cp.erro = '';
    if (!iniciado) {
        cp.chave = crypto.randomUUID();
        if (uid) cp.uid = uid;
        else cp.segredoEnvio = crypto.randomUUID();
    }
    salvarSessao();
    atualizaLista();
    if (!cp.segredoEnvio && cp.uid !== uid) {
        cp.estado = estadoAnterior === 'falha' ? 'falha' : 'incerto';
        cp.erro = 'Volte à conta usada no envio para consultar este C.P.';
        return;
    }

    let tentouRegistrar = false;
    try {
        if (iniciado) {
            const recibo = await consultarRecibo(cp);
            if (recibo.protocolo) return confirmar(cp, recibo);
        }
        const { colaborador, liderUid, tipoComunicado, movimentacoes, assinaturaColaborador,
            dataAssinaturaColaborador, horaAssinaturaColaborador } = cp;
        tentouRegistrar = true;
        const resposta = await chamar('registrarCP', {
            ...identificacaoEnvio(cp), comunicado: { colaborador, liderUid,
                ...(tipoComunicado ? { tipoComunicado } : {}), movimentacoes,
                assinaturaColaborador, ...(dataAssinaturaColaborador ? { dataAssinaturaColaborador } : {}),
                ...(horaAssinaturaColaborador ? { horaAssinaturaColaborador } : {}) }
        }, 12000);
        return confirmar(cp, resposta);
    } catch (erro) {
        if (tentouRegistrar && ['functions/invalid-argument', 'functions/failed-precondition'].includes(erro.code)) {
            cp.estado = 'falha';
            cp.erro = erro.message;
            return;
        }
        if (tentouRegistrar && erro.code === 'functions/already-exists') {
            cp.estado = 'conflito';
            cp.erro = 'A identificação já foi usada para outro conteúdo. Consulte a gestão para resolver este C.P.';
            return;
        }
        if (tentouRegistrar) {
            try {
                const recibo = await consultarRecibo(cp);
                if (recibo.protocolo) return confirmar(cp, recibo);
            } catch {
                // A nova tentativa continuará usando a mesma chave.
            }
        }
        cp.estado = 'incerto';
        cp.erro = 'Ainda não foi possível confirmar o envio. Tente novamente para consultar o registro.';
    }
}

async function enviarSelecionados() {
    const itens = selecionados();
    if (processando || !itens.length) return;
    processando = true;
    const feedback = obter('feedback-envio');
    feedback.textContent = 'Enviando…';
    atualizaLista();
    try {
        await auth.authStateReady();
        const uid = auth.currentUser?.uid;
        // Limita requisições concorrentes, mas mantém o resultado independente por C.P.
        const fila = [...itens];
        const trabalhador = async () => {
            while (fila.length) {
                await enviarDocumento(fila.shift(), uid);
                salvarSessao();
                atualizaLista();
            }
        };
        await Promise.all(Array.from({ length: Math.min(3, itens.length) }, trabalhador));
        const enviados = itens.filter(cp => cp.estado === 'confirmado').length;
        if (sessao.modo === 'unico') {
            feedback.textContent = enviados ? 'C.P. enviado com sucesso.' : 'Confira a situação do comunicado acima.';
        } else {
            const pendentes = itens.length - enviados;
            feedback.textContent = enviados + (enviados === 1 ? ' C.P. confirmado.' : ' C.P.s confirmados.') +
                (pendentes ? ' ' + pendentes + (pendentes === 1 ? ' ainda pendente.' : ' ainda pendentes.') : '');
        }
    } catch {
        feedback.textContent = 'Não foi possível conectar. Os dados e as assinaturas foram preservados.';
        for (const cp of itens.filter(item => item.estado === 'pronto')) {
            cp.estado = 'falha';
            cp.erro = 'A sessão está indisponível. Tente novamente.';
        }
    } finally {
        processando = false;
        salvarSessao();
        atualizaLista();
    }
}

function visualizarCP(cp) {
    if (!historicoValido(cp.confirmadoEm)) {
        atualizaLista();
        return;
    }
    const assinatura = elemento('div', '', 'cp-signature');
    const imagem = elemento('img');
    imagem.alt = 'Assinatura do funcionário';
    imagem.src = cp.assinaturaColaborador;
    assinatura.append(elemento('h3', 'Assinatura do Funcionário'), imagem);
    if (cp.dataAssinaturaColaborador) assinatura.append(elemento('p', dataDaAssinatura(cp)));
    obter('conteudo-previa').replaceChildren(resumoCP(cp), assinatura);
    obter('previa-cp').dataset.expira = validadeHistorico(cp.confirmadoEm);
    obter('previa-cp').showModal();
}

function dataDaAssinatura(cp) {
    if (!cp.dataAssinaturaColaborador) return '';
    return 'Assinado em ' + CP.formatarData(cp.dataAssinaturaColaborador) +
        (cp.horaAssinaturaColaborador ? ' às ' + cp.horaAssinaturaColaborador : '');
}

obter('adicionar-cp').addEventListener('click', adicionarDocumento);
obter('separar-editor').addEventListener('click', adicionarDocumento);
obter('encerrar-cp').addEventListener('click', () => {
    if (sessao.documentos.some(cp => cp.estado !== 'confirmado') &&
        !confirm('Encerrar esta sessão e descartar a lista de comunicados?')) return;
    sessao = novaSessao('unico');
    atual = null;
    lideres = null;
    obter('feedback-envio').textContent = '';
    salvarSessao();
    adicionarDocumento();
});
obter('voltar-lista').addEventListener('click', () => {
    atual = null;
    atualizaLista(true);
    if (contaAtiva) void atualizarHistorico(contaAtiva);
});
obter('recarregar-config').addEventListener('click', carregarConfiguracao);
obter('colaborador').addEventListener('input', evento => {
    atual.colaborador = evento.target.value;
    sessao.colaborador = atual.colaborador;
    invalidarAssinatura();
});
obter('lider').addEventListener('change', evento => {
    atual.liderUid = evento.target.value;
    atual.liderNome = lideres?.find(lider => lider.uid === atual.liderUid)?.nome ?? '';
    invalidarAssinatura();
});
obter('adicionar-mov').addEventListener('click', () => {
    if (atual.movimentacoes.length >= CP.limiteMovimentacoes) return;
    atual.movimentacoes.push(movimentoVazio());
    invalidarAssinatura();
    renderizarMovimentacoes();
    obter('movimentacoes').lastElementChild.querySelector('input').focus();
});
obter('form-cp').addEventListener('submit', evento => {
    evento.preventDefault();
    const feedback = obter('feedback-editor');
    if (atual.movimentacoes.length > CP.limiteMovimentacoes) {
        feedback.textContent = 'Reduza este C.P. a ' + CP.limiteMovimentacoes +
            ' movimentações e crie um C.P. separado para as demais.';
        return;
    }
    if (!atual.colaborador.trim()) {
        feedback.textContent = 'Informe seu nome.';
        obter('colaborador').focus();
        return;
    }
    if (!lideres?.some(lider => lider.uid === atual.liderUid)) {
        feedback.textContent = 'Selecione um líder ativo.';
        obter('lider').focus();
        return;
    }
    const minimo = CP.dataMinima();
    for (const [indice, movimento] of atual.movimentacoes.entries()) {
        const erro = CP.erroMovimentacao(movimento, minimo);
        if (erro) {
            feedback.textContent = 'Movimentação ' + (indice + 1) + '. ' + erro;
            obter('movimentacoes').children[indice].querySelector('input').focus();
            return;
        }
    }
    atual.colaborador = atual.colaborador.trim();
    sessao.colaborador = atual.colaborador;
    atual.movimentacoes.forEach(item => {
        item.motivo = item.motivo.trim();
        delete item.dataEditada;
    });
    atual.movimentacoes = CP.ordenar(atual.movimentacoes);
    salvarSessao();
    abrirRevisao();
});
obter('editar-cp').addEventListener('click', () => abrirEditor(atual));
obter('limpar-assinatura').addEventListener('click', () => {
    invalidarAssinatura();
    abrirRevisao();
});
obter('concluir-cp').addEventListener('click', () => {
    const feedback = obter('feedback-assinatura');
    if (!atual.assinaturaColaborador && pad?.isEmpty()) {
        feedback.textContent = 'Assine antes de salvar.';
        return;
    }
    const assinatura = atual.assinaturaColaborador || CP.assinaturaPNG(pad);
    if (assinatura.length > CP.limiteAssinatura) {
        feedback.textContent = 'A assinatura ficou grande demais. Limpe e assine novamente.';
        return;
    }
    if (!atual.assinaturaColaborador) {
        const agora = new Date();
        atual.dataAssinaturaColaborador = CP.dataSaoPaulo(agora);
        atual.horaAssinaturaColaborador = CP.horaSaoPaulo(agora);
    }
    atual.assinaturaColaborador = assinatura;
    if (atual.estado === 'rascunho') atual.estado = 'pronto';
    atual.selecionado = true;
    salvarSessao();
    atual = null;
    atualizaLista(true);
});
obter('enviar-cp').addEventListener('click', enviarSelecionados);
obter('previa-cp').addEventListener('close', () => obter('conteudo-previa').replaceChildren());
window.addEventListener('resize', ajustarCanvas);
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && contaAtiva) void atualizarHistorico(contaAtiva);
});
if (sessao.modo) {
    salvarSessao();
    const rascunhos = sessao.documentos.filter(cp => cp.estado === 'rascunho');
    if (sessao.documentos.length === 1 && rascunhos.length === 1) abrirEditor(rascunhos[0]);
    else atualizaLista(true);
} else {
    sessao = novaSessao('unico');
    adicionarDocumento();
}

auth.onAuthStateChanged(async usuario => {
    const conta = contaHistorico(usuario?.uid);
    if (contaAtiva && contaAtiva !== conta && obter('previa-cp').open) obter('previa-cp').close();
    contaAtiva = conta;
    historico = [];
    atualizaLista();
    const enviadas = sessao.documentos.filter(cp => cp.estado === 'confirmado' && contaHistorico(cp.uid) === conta);
    try {
        await Promise.all(enviadas.map(cp => guardarNoHistorico(conta, cp)));
        await atualizarHistorico(conta);
    } catch {
        if (contaAtiva === conta) obter('feedback-historico').textContent = 'O navegador não disponibilizou o histórico local.';
    }
});
