import { collection, doc, getDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-firestore.js';
import { onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-auth.js';
import { auth, db, chamar, paginaFirebase } from './firebase-client.js';

const el = id => document.getElementById(id);
const filtros = el('filtros-rh');
const detalhe = el('detalhe-rh');
const devolucao = el('devolucao-rh');
const periodoLixeira = el('periodo-lixeira-rh');
let registros = [];
let parar;
let devolver;
let naLixeira = false;
let completandoBusca = false;
let excluindoLixeira = false;
const buscasAnteriores = new Map();
const organizando = new Set();
CP.preencherModalidadesBusca(el('modalidade-rh'));

function texto(tag, conteudo) {
    const node = document.createElement(tag);
    node.textContent = conteudo;
    return node;
}

function botao(nome, acao) {
    const node = texto('button', nome);
    node.type = 'button';
    node.className = 'cp-secondary';
    node.onclick = acao;
    return node;
}

function dataHora(millis) {
    if (!millis) return '—';
    return new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23'
    }).format(millis);
}

function dataEnvio(cp) {
    return (cp.encaminhadoEm ?? cp.primeiroEncaminhamento)?.toMillis() ?? 0;
}

function mostrarPasta(lixeira) {
    naLixeira = lixeira;
    el('recebidos-rh').setAttribute('aria-pressed', String(!lixeira));
    el('lixeira-rh').setAttribute('aria-pressed', String(lixeira));
    el('organizacao-rh').value = '';
    el('acoes-lixeira-rh').hidden = !lixeira;
    el('feedback-acao-rh').textContent = '';
    renderizar();
}

function atualizarAvisos() {
    const recebidos = registros.filter(cp => !cp.controleRH?.lixeira);
    const faltamVer = recebidos.filter(cp => !cp.controleRH?.visto).length;
    const faltamImprimir = recebidos.filter(cp => !cp.controleRH?.impresso).length;
    el('avisos-rh').hidden = naLixeira || !recebidos.length;
    el('resumo-rh').textContent = faltamVer + (faltamVer === 1 ? ' não visto' : ' não vistos') + ' · ' +
        faltamImprimir + (faltamImprimir === 1 ? ' não impresso' : ' não impressos');
    el('mostrar-nao-vistos-rh').hidden = !faltamVer;
}

function renderizar() {
    atualizarAvisos();
    const lista = el('lista-rh');
    const termo = el('busca-rh').value.trim();
    const lider = el('lider-rh').value;
    const estado = el('situacao-rh').value;
    const modalidade = el('modalidade-rh').value;
    const organizacao = el('organizacao-rh').value;
    const ordem = el('ordem-rh').value === 'antigo' ? 1 : -1;
    const usarDataBase = el('referencia-data-rh').value === 'encaminhamento';
    const inicio = el('inicio-rh').value.trim() ? CP.lerDataBR(el('inicio-rh').value.trim()) : '';
    const fim = el('fim-rh').value.trim() ? CP.lerDataBR(el('fim-rh').value.trim()) : usarDataBase ? '' : inicio;
    if (inicio === null || fim === null || (inicio && fim && inicio > fim)) {
        el('feedback-rh').textContent = 'Confira o período em DD/MM/AAAA.';
        return;
    }
    const candidatos = registros.filter(cp => {
        const controle = cp.controleRH ?? {};
        const situacoes = { 'nao-visto': !controle.visto, visto: Boolean(controle.visto),
            impresso: Boolean(controle.impresso), 'nao-impresso': !controle.impresso };
        return Boolean(controle.lixeira) === naLixeira && (!lider || cp.liderUid === lider) &&
            (!estado || cp.status === estado) && (!organizacao || situacoes[organizacao]);
    });
    if (termo || modalidade || (!usarDataBase && (inicio || fim))) {
        const faltantes = candidatos.filter(cp => !cp.busca && !buscasAnteriores.has(cp.aprovacaoId));
        if (faltantes.length) {
            lista.replaceChildren();
            el('feedback-rh').textContent = 'Buscando comunicados anteriores…';
            if (!completandoBusca) completarBusca(faltantes);
            return;
        }
    }
    lista.replaceChildren();
    const visiveis = candidatos.filter(cp => {
        const dia = cp.primeiroEncaminhamento ? CP.dataSaoPaulo(cp.primeiroEncaminhamento.toDate()) : '';
        const busca = cp.busca ?? buscasAnteriores.get(cp.aprovacaoId);
        return CP.combinaBusca({ ...cp, busca }, { termo, modalidade, inicio, fim, dataBase: dia, usarDataBase });
    }).sort((a, b) => ordem * (dataEnvio(a) - dataEnvio(b)));
    el('feedback-rh').textContent = visiveis.length ? '' : naLixeira ? 'Nenhum comunicado encontrado na lixeira.' : 'Nenhum comunicado encontrado.';
    for (const cp of visiveis) {
        const card = texto('article', '');
        card.className = 'cp-draft';
        const controle = cp.controleRH ?? {};
        const situacoes = { encaminhado: 'Recebido', devolvido: 'Devolvido ao líder', excluido: 'Excluído na gestão' };
        card.append(texto('h3', cp.colaborador),
            texto('p', cp.liderNome + ' · ' + cp.protocolo),
            texto('p', (situacoes[cp.status] ?? cp.status) + ' · ' +
                (CP.classificacoes[cp.classificacao] || 'Sem classificação')),
            texto('p', 'Encaminhado em ' + dataHora(dataEnvio(cp)) +
                ' · Última atualização ' + dataHora(cp.atualizadoEm?.toMillis())));
        if (cp.primeiroEncaminhamento && cp.primeiroEncaminhamento.toMillis() !== dataEnvio(cp)) {
            card.append(texto('p', 'Primeiro encaminhamento ' + dataHora(cp.primeiroEncaminhamento.toMillis())));
        }
        const marcadores = texto('div', '');
        marcadores.className = 'cp-marcadores-rh';
        const visto = texto('span', controle.visto ? 'Já visto' : 'Não visto');
        visto.className = 'cp-state ' + (controle.visto ? 'cp-state-confirmado' : 'cp-state-incerto');
        marcadores.append(visto);
        if (controle.impresso) {
            const impresso = texto('span', 'Já impresso');
            impresso.className = 'cp-state cp-state-confirmado';
            marcadores.append(impresso);
        }
        card.append(marcadores);
        if (controle.lixeira) card.append(texto('p', 'Movido para a lixeira por ' +
            controle.lixeira.nome + ' em ' + dataHora(controle.lixeira.em?.toMillis())));
        if (cp.ultimaDevolucao) card.append(texto('p', 'Última devolução · ' + cp.ultimaDevolucao.motivo));
        if (cp.exclusaoGestao) card.append(texto('p', 'Excluído por ' + cp.exclusaoGestao.nome +
            ' em ' + dataHora(cp.exclusaoGestao.em?.toMillis())));
        const acoes = texto('div', '');
        acoes.className = 'cp-draft-actions';
        acoes.append(botao('Visualizar C.P.', () => abrirPDF(cp, cp.aprovacaoId, !controle.lixeira && !controle.visto)),
            botao('Histórico', () => abrirHistorico(cp)));
        if (controle.lixeira) {
            const excluir = botao('Excluir da lixeira', evento => excluirIndividual(cp, evento.currentTarget));
            excluir.classList.add('cp-perigo');
            acoes.append(botao('Restaurar', evento => organizar(cp, 'restaurar', evento.currentTarget)), excluir);
        } else {
            const menu = texto('details', '');
            menu.className = 'cp-organizar-rh';
            const opcoes = texto('div', '');
            opcoes.append(
                botao('Baixar PDF', () => baixarPDF(cp, cp.aprovacaoId)),
                botao(controle.visto ? 'Marcar como não visto' : 'Marcar como visto', evento =>
                    organizar(cp, controle.visto ? 'nao-visto' : 'visto', evento.currentTarget)),
                botao(controle.impresso ? 'Desmarcar impressão' : 'Marcar como impresso', evento =>
                    organizar(cp, controle.impresso ? 'desmarcar-impresso' : 'impresso', evento.currentTarget))
            );
            if (cp.status === 'encaminhado') opcoes.append(botao('Devolver ao líder', () => abrirDevolucao(cp)));
            opcoes.append(botao('Mover para a lixeira', evento => {
                if (confirm('Mover este C.P. para a lixeira do RH? Você poderá restaurá-lo depois.')) {
                    void organizar(cp, 'lixeira', evento.currentTarget);
                }
            }));
            menu.append(texto('summary', 'Organizar'), opcoes);
            acoes.append(menu);
        }
        card.append(acoes);
        lista.append(card);
    }
}

function selecionarPeriodoLixeira() {
    const inicio = CP.lerDataBR(el('excluir-inicio-rh').value.trim());
    const fim = CP.lerDataBR(el('excluir-fim-rh').value.trim());
    if (!inicio || !fim || inicio > fim) return null;
    return registros.filter(cp => {
        const data = cp.controleRH?.lixeira?.em?.toDate();
        if (!data) return false;
        const dia = CP.dataSaoPaulo(data);
        return dia >= inicio && dia <= fim;
    });
}

function atualizarSelecaoLixeira() {
    if (excluindoLixeira) return;
    const selecionados = selecionarPeriodoLixeira();
    el('form-periodo-rh').querySelector('[type="submit"]').disabled = !selecionados?.length;
    el('feedback-periodo-rh').textContent = selecionados ?
        selecionados.length + (selecionados.length === 1 ? ' C.P. na lixeira no período.' : ' C.P.s na lixeira no período.') :
        'Informe as duas datas em DD/MM/AAAA.';
}

async function excluirDaLixeira(selecionados, feedback) {
    let excluidos = 0;
    const itens = selecionados.map(cp => {
        const { seconds, nanoseconds } = cp.controleRH.lixeira.em;
        return { id: cp.id, aprovacaoId: cp.aprovacaoId, lixeiraEm: { segundos: seconds, nanos: nanoseconds } };
    });
    excluindoLixeira = true;
    try {
        for (let i = 0; i < itens.length; i += 25) {
            feedback.textContent = 'Excluindo da lixeira… ' + excluidos + ' de ' + itens.length;
            const resultado = await chamar('excluirDaLixeiraRH', { itens: itens.slice(i, i + 25) });
            excluidos += resultado.excluidos;
        }
        return excluidos;
    } catch {
        feedback.textContent = excluidos ?
            excluidos + ' C.P.s excluídos. Confira a lixeira atualizada antes de repetir a operação.' :
            'Não foi possível confirmar a exclusão. Confira a lixeira antes de tentar novamente.';
        return null;
    } finally {
        excluindoLixeira = false;
    }
}

function mensagemExclusao(total) {
    return total === 1 ? '1 C.P. excluído da lixeira.' : total + ' C.P.s excluídos da lixeira.';
}

async function excluirIndividual(cp, controle) {
    if (excluindoLixeira || organizando.has(cp.id) ||
        !confirm('Excluir este C.P. da lixeira do RH? Ele sairá da caixa do RH e o histórico de encaminhamento será preservado.')) return;
    controle.disabled = true;
    const feedback = el('feedback-acao-rh');
    try {
        const total = await excluirDaLixeira([cp], feedback);
        if (total !== null) feedback.textContent = mensagemExclusao(total);
    } finally {
        controle.disabled = false;
    }
}

el('excluir-periodo-rh').onclick = () => {
    if (excluindoLixeira) return;
    el('form-periodo-rh').reset();
    atualizarSelecaoLixeira();
    periodoLixeira.showModal();
};
for (const id of ['excluir-inicio-rh', 'excluir-fim-rh']) el(id).addEventListener('input', atualizarSelecaoLixeira);
el('cancelar-periodo-rh').onclick = () => periodoLixeira.close();
periodoLixeira.addEventListener('cancel', evento => {
    if (excluindoLixeira) evento.preventDefault();
});
el('form-periodo-rh').onsubmit = async evento => {
    evento.preventDefault();
    if (excluindoLixeira) return;
    const selecionados = selecionarPeriodoLixeira();
    if (!selecionados?.length || !confirm('Excluir ' + selecionados.length +
        (selecionados.length === 1 ? ' C.P. da lixeira do RH? ' : ' C.P.s da lixeira do RH? ') +
        'O histórico de encaminhamento será preservado.')) return;
    const formulario = evento.currentTarget;
    const enviar = formulario.querySelector('[type="submit"]');
    const controles = [...formulario.elements];
    controles.forEach(controle => { controle.disabled = true; });
    try {
        const total = await excluirDaLixeira(selecionados, el('feedback-periodo-rh'));
        if (total !== null) {
            periodoLixeira.close();
            el('feedback-acao-rh').textContent = mensagemExclusao(total);
        }
    } finally {
        controles.forEach(controle => { controle.disabled = false; });
        enviar.disabled = !selecionarPeriodoLixeira()?.length;
    }
};

async function completarBusca(faltantes) {
    completandoBusca = true;
    try {
        for (let i = 0; i < faltantes.length; i += 25) {
            const lote = faltantes.slice(i, i + 25);
            const resultados = await chamar('buscaEncaminhamentosRH', { ids: lote.map(cp => cp.id) });
            for (const item of resultados) buscasAnteriores.set(item.aprovacaoId, item.dados);
            for (const cp of lote) {
                if (!resultados.some(item => item.id === cp.id) && registros.some(item => item.id === cp.id)) {
                    throw new Error('Encaminhamento indisponível.');
                }
            }
        }
    } catch {
        el('feedback-rh').textContent = 'Não foi possível pesquisar todos os comunicados anteriores. Tente novamente.';
        return;
    } finally {
        completandoBusca = false;
    }
    renderizar();
}

async function obterPDF(cp, aprovacaoId) {
    const { arquivo } = await chamar('pdfEncaminhadoCP', { id: cp.id, aprovacaoId }, 30000);
    return new Blob([Uint8Array.from(atob(arquivo), c => c.charCodeAt(0))], { type: 'application/pdf' });
}

async function baixarPDF(cp, aprovacaoId, encaminhadoEm) {
    const feedback = detalhe.open ? el('feedback-detalhe-rh') : el('feedback-acao-rh');
    feedback.textContent = 'Preparando PDF…';
    try {
        const url = URL.createObjectURL(await obterPDF(cp, aprovacaoId));
        const link = document.createElement('a');
        const data = encaminhadoEm ? '-' + CP.dataSaoPaulo(new Date(encaminhadoEm)) + '-' +
            CP.horaSaoPaulo(new Date(encaminhadoEm)).replace(':', 'h') : '';
        link.href = url;
        link.download = cp.protocolo + data + '.pdf';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        feedback.textContent = 'PDF disponibilizado para download.';
    } catch {
        feedback.textContent = 'Não foi possível baixar este PDF.';
    }
}

async function abrirPDF(cp, aprovacaoId, marcarVisto = false) {
    const feedback = detalhe.open ? el('feedback-detalhe-rh') : el('feedback-acao-rh');
    const janela = window.open('', '_blank');
    if (!janela) {
        feedback.textContent = 'Permita novas abas para visualizar o PDF.';
        return;
    }
    janela.opener = null;
    janela.document.title = cp.protocolo;
    janela.document.body.textContent = 'Carregando PDF…';
    feedback.textContent = 'Carregando PDF…';
    try {
        const blob = await obterPDF(cp, aprovacaoId);
        if (janela.closed) {
            feedback.textContent = '';
            return;
        }
        const url = URL.createObjectURL(blob);
        janela.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 300000);
        feedback.textContent = '';
        if (marcarVisto) void organizar(cp, 'visto');
    } catch (erro) {
        console.error(erro);
        janela.close();
        feedback.textContent = 'Não foi possível carregar este PDF.';
    }
}

async function organizar(cp, acao, controle) {
    const feedback = el('feedback-acao-rh');
    if (organizando.has(cp.id)) {
        feedback.textContent = 'Aguarde a atualização deste C.P.';
        return;
    }
    organizando.add(cp.id);
    if (controle) controle.disabled = true;
    const mensagens = { visto: 'C.P. marcado como visto.', 'nao-visto': 'C.P. marcado como não visto.',
        impresso: 'C.P. marcado como impresso.', 'desmarcar-impresso': 'Marcação de impressão removida.',
        lixeira: 'C.P. movido para a lixeira do RH.', restaurar: 'C.P. restaurado aos recebidos.' };
    try {
        await chamar('organizarEncaminhamentoRH', { id: cp.id, aprovacaoId: cp.aprovacaoId, acao });
        feedback.textContent = mensagens[acao];
    } catch {
        feedback.textContent = 'Não foi possível atualizar a organização do C.P. Tente novamente.';
    } finally {
        organizando.delete(cp.id);
        if (controle) controle.disabled = false;
    }
}

async function abrirHistorico(cp) {
    el('titulo-detalhe-rh').textContent = cp.protocolo;
    const versoes = el('versoes-rh');
    versoes.replaceChildren();
    el('feedback-detalhe-rh').textContent = 'Carregando histórico…';
    detalhe.showModal();
    try {
        const historico = await chamar('historicoCP', { id: cp.id });
        if (!detalhe.open || el('titulo-detalhe-rh').textContent !== cp.protocolo) return;
        el('feedback-detalhe-rh').textContent = '';
        for (const versao of historico) {
            const linha = texto('section', '');
            const envio = dataHora(versao.encaminhadoEm);
            linha.append(texto('p', 'Encaminhado em ' + envio),
                botao('Visualizar PDF', () => abrirPDF(cp, versao.aprovacaoId)),
                botao('Baixar PDF', () => baixarPDF(cp, versao.aprovacaoId, versao.encaminhadoEm)));
            if (versao.devolucao) linha.append(texto('p', 'Devolvido por ' + versao.devolucao.nome + ' em ' +
                dataHora(versao.devolucao.em) + ' · ' + versao.devolucao.motivo));
            versoes.append(linha);
        }
    } catch {
        el('feedback-detalhe-rh').textContent = 'Não foi possível carregar o histórico de encaminhamentos.';
    }
}

el('recebidos-rh').onclick = () => mostrarPasta(false);
el('lixeira-rh').onclick = () => mostrarPasta(true);
el('mostrar-nao-vistos-rh').onclick = () => {
    el('organizacao-rh').value = 'nao-visto';
    renderizar();
};
for (const id of ['ordem-rh', 'organizacao-rh']) {
    el(id).addEventListener('change', renderizar);
}

function abrirDevolucao(cp) {
    devolver = cp;
    el('motivo-devolucao').value = '';
    el('feedback-devolucao').textContent = '';
    devolucao.showModal();
}

el('cancelar-devolucao').onclick = () => devolucao.close();
el('form-devolucao').onsubmit = async evento => {
    evento.preventDefault();
    const submit = evento.submitter;
    const motivo = el('motivo-devolucao').value.trim();
    if (!motivo) {
        el('feedback-devolucao').textContent = 'Informe o motivo da devolução.';
        return;
    }
    submit.disabled = el('cancelar-devolucao').disabled = true;
    try {
        await chamar('devolverCP', { id: devolver.id, aprovacaoId: devolver.aprovacaoId, motivo });
        devolucao.close();
        el('feedback-acao-rh').textContent = 'C.P. devolvido ao líder.';
    } catch {
        el('feedback-devolucao').textContent = 'Não foi possível confirmar a devolução. Tente novamente.';
    } finally {
        submit.disabled = el('cancelar-devolucao').disabled = false;
    }
};
devolucao.addEventListener('cancel', evento => {
    if (el('cancelar-devolucao').disabled) evento.preventDefault();
});

filtros.addEventListener('submit', evento => { evento.preventDefault(); renderizar(); });
filtros.addEventListener('reset', () => setTimeout(renderizar, 0));
el('sair-rh').onclick = () => signOut(auth);

onAuthStateChanged(auth, async atual => {
    parar?.();
    if (!atual || atual.isAnonymous) {
        location.href = paginaFirebase('login.html');
        return;
    }
    try {
        const perfil = await getDoc(doc(db, 'rh', atual.uid));
        if (auth.currentUser?.uid !== atual.uid) return;
        if (perfil.get('ativo') !== true) {
            el('feedback-rh').textContent = 'Acesso reservado ao RH.';
            return;
        }
        filtros.hidden = false;
        el('abas-rh').hidden = false;
        parar = onSnapshot(collection(db, 'entregasRH'), snapshot => {
            registros = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            const select = el('lider-rh');
            const anterior = select.value;
            select.replaceChildren(new Option('Todos', ''));
            const lideres = new Map(registros.map(cp => [cp.liderUid, cp.liderNome]));
            for (const [uid, nome] of [...lideres].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))) select.add(new Option(nome, uid));
            if (lideres.has(anterior)) select.value = anterior;
            renderizar();
            if (periodoLixeira.open) atualizarSelecaoLixeira();
        }, () => {
            el('lista-rh').replaceChildren();
            el('feedback-rh').textContent = 'Não foi possível consultar os comunicados do RH.';
        });
    } catch {
        el('feedback-rh').textContent = 'Não foi possível confirmar o acesso ao RH.';
    }
});
