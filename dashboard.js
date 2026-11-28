let unsub = null;
let nomesDoLider = [];
let selectedDocId = null;
let selecionadoV2 = false;
let signaturePadLider = null;
let aberturaAssinatura = 0;
let salvandoAssinatura = false;
let aberturaCompartilhamento = 0;
let tamanhoCanvasLider = { largura: 0, altura: 0 };
let abaGestao = 'pendente';
let buscaGestaoAtiva = false;
let pararAvisosGestao;
const encaminhamentosEmCurso = new Set();
CP.preencherModalidadesBusca(document.getElementById('modalidade-gestao'));

document.getElementById('buscar-protocolo').addEventListener('submit', evento => {
    evento.preventDefault();
    window.filtrar(abaGestao);
});
document.getElementById('buscar-protocolo').addEventListener('reset', () => {
    setTimeout(() => window.filtrar(abaGestao), 0);
});
document.querySelectorAll('[data-aba]').forEach(botao => {
    botao.addEventListener('click', () => {
        const aba = botao.dataset.aba;
        if (buscaGestaoAtiva) document.getElementById('situacao-gestao').value = aba;
        window.filtrar(aba);
    });
});
for (const [id, aba] of [['ver-pendentes-aviso', 'pendente'], ['ver-devolvidos-aviso', 'devolvido']]) {
    document.getElementById(id).onclick = () => {
        abaGestao = aba;
        document.getElementById('buscar-protocolo').reset();
    };
}

const classificacaoGestao = document.getElementById('classificacao-gestao');
Object.entries(CP.classificacoes).forEach(([valor, rotulo]) => classificacaoGestao.add(new Option(rotulo, valor)));

// --- INICIALIZAÇÃO ---
window.addEventListener('firebaseReady', async () => {
    const user = window.auth.currentUser;
    if (!user) return;
    const lista = document.getElementById('cp-list');
    const saudacao = document.getElementById('nome-lider-exibicao');
    const filtros = document.querySelectorAll('.filter-btn');
    unsub?.();
    pararAvisosGestao?.();
    document.getElementById('avisos-gestao').hidden = true;
    unsub = null;
    nomesDoLider = [];
    filtros.forEach(botao => { botao.disabled = true; });
    saudacao.textContent = 'Verificando cadastro…';
    lista.textContent = 'Carregando perfil da gestão…';

    let perfil;
    try {
        const [cadastro, perfilRH] = await Promise.all([
            window.getDoc(window.doc(window.db, 'lideres', user.uid)),
            window.getDoc(window.doc(window.db, 'rh', user.uid)).catch(erro => {
                if (erro.code !== 'permission-denied') throw erro;
                return null;
            })
        ]);
        if (perfilRH?.get('ativo') === true) {
            location.href = window.paginaFirebase('rh.html');
            return;
        }
        perfil = cadastro.data();
    } catch (erro) {
        if (window.auth.currentUser?.uid !== user.uid) return;
        console.error(erro);
        saudacao.textContent = 'Cadastro indisponível';
        lista.textContent = 'Não foi possível consultar seu cadastro. Atualize a página e tente novamente.';
        return;
    }
    if (window.auth.currentUser?.uid !== user.uid) return;
    if (typeof perfil?.nome !== 'string' || !perfil.nome.trim()) {
        lista.textContent = 'Esta conta não está cadastrada como líder. Procure o RH.';
        saudacao.textContent = 'Acesso restrito';
        return;
    }

    const nomesAnteriores = perfil.nomesAnteriores ?? [];
    if (!Array.isArray(nomesAnteriores) || nomesAnteriores.length > 9 ||
        nomesAnteriores.some(nome => typeof nome !== 'string' || !nome.trim())) {
        saudacao.textContent = 'Cadastro inválido';
        lista.textContent = 'Peça ao RH para conferir os nomes anteriores do seu cadastro.';
        return;
    }
    nomesDoLider = [...new Set([perfil.nome, ...nomesAnteriores])];
    const nomeCurto = perfil.nome.split(' ').slice(0, 2).join(' ');
    saudacao.textContent = `Olá, ${nomeCurto}`;

    const canvas = document.getElementById('canvas-lider');
    if (canvas && !signaturePadLider) {
        signaturePadLider = new SignaturePad(canvas, CP.canetaAssinatura);
    }

    filtros.forEach(botao => { botao.disabled = false; });
    escutarAvisosGestao(user.uid);
    window.filtrar('pendente');
});

function escutarAvisosGestao(uid) {
    const comunicados = window.collection(window.db, 'comunicados');
    const consultas = [
        window.query(comunicados, window.where('lider', 'in', nomesDoLider), window.where('status', '==', 'pendente')),
        window.query(comunicados, window.where('liderUid', '==', uid), window.where('status', 'in', ['pendente', 'devolvido']))
    ];
    const resultados = [[], []];
    function atualizar() {
        const unicos = new Map(resultados.flat().map(doc => [doc.id, doc.get('status')]));
        const estados = [...unicos.values()];
        const pendentes = estados.filter(status => status === 'pendente').length;
        const devolvidos = estados.filter(status => status === 'devolvido').length;
        document.getElementById('avisos-gestao').hidden = !estados.length;
        document.getElementById('resumo-fila-gestao').textContent = [
            pendentes ? pendentes + (pendentes === 1 ? ' C.P. para revisar' : ' C.P.s para revisar') : '',
            devolvidos ? devolvidos + (devolvidos === 1 ? ' C.P. devolvido pelo RH' : ' C.P.s devolvidos pelo RH') : ''
        ].filter(Boolean).join(' · ');
        document.getElementById('ver-pendentes-aviso').hidden = !pendentes;
        document.getElementById('ver-devolvidos-aviso').hidden = !devolvidos;
    }
    const parar = consultas.map((consulta, indice) => window.onSnapshot(consulta, snapshot => {
        resultados[indice] = snapshot.docs;
        atualizar();
    }, () => {
        resultados[indice] = [];
        atualizar();
    }));
    pararAvisosGestao = () => parar.forEach(cancelar => cancelar());
}

// --- FUNÇÃO PARA CORRIGIR O CURSOR TORTO E USAR CACHE ---
function resizeCanvasLider() {
    const canvas = document.getElementById('canvas-lider');
    const largura = canvas.clientWidth;
    const altura = canvas.clientHeight;
    if (!signaturePadLider || !largura || !altura ||
        (largura === tamanhoCanvasLider.largura && altura === tamanhoCanvasLider.altura)) return;
    const traços = signaturePadLider.toData();
    if (tamanhoCanvasLider.largura) for (const traco of traços) for (const ponto of traco.points) {
        ponto.x *= largura / tamanhoCanvasLider.largura;
        ponto.y *= altura / tamanhoCanvasLider.altura;
    }
    tamanhoCanvasLider = { largura, altura };
    const ratio = CP.proporcaoAssinatura(window.devicePixelRatio);
    canvas.width = largura * ratio;
    canvas.height = altura * ratio;
    canvas.getContext("2d").scale(ratio, ratio);
    signaturePadLider.clear();
    if (traços.length) signaturePadLider.fromData(traços);
}

window.addEventListener('resize', resizeCanvasLider);
window.addEventListener('orientationchange', resizeCanvasLider);

// Escapa valores usados em texto dentro dos templates HTML.
function textoHTML(valor) {
    const elemento = document.createElement('span');
    elemento.textContent = valor ?? '';
    return elemento.innerHTML;
}

function liderResponsavel(dados) {
    return dados?.versaoSchema === 2
        ? dados.liderUid === window.auth.currentUser?.uid
        : nomesDoLider.includes(dados?.lider);
}

// --- FILTRO ---
window.filtrar = function (statusAlvo) {
    if (!nomesDoLider.length || !['pendente', 'devolvido', 'assinado', 'enviado'].includes(statusAlvo)) return;
    const lista = document.getElementById('cp-list');
    abaGestao = statusAlvo;
    const termo = document.getElementById('busca-gestao').value.trim();
    const dataInformada = document.getElementById('data-gestao').value.trim();
    const fimInformado = document.getElementById('fim-gestao').value.trim();
    const inicio = dataInformada ? CP.lerDataBR(dataInformada) : '';
    const fim = fimInformado ? CP.lerDataBR(fimInformado) : inicio;
    const modalidade = document.getElementById('modalidade-gestao').value;
    const situacao = document.getElementById('situacao-gestao').value;
    const usarDataBase = document.getElementById('referencia-data-gestao').value === 'registro';
    const buscando = Boolean(termo || dataInformada || fimInformado || modalidade || situacao);
    const feedback = document.getElementById('feedback-gestao');
    const erroPeriodo = 'Confira o período em DD/MM/AAAA.';
    if (inicio === null || fim === null || (inicio && fim && inicio > fim)) {
        feedback.textContent = erroPeriodo;
        document.getElementById(inicio === null ? 'data-gestao' : 'fim-gestao').focus();
        return;
    }
    if (feedback.textContent === erroPeriodo) feedback.textContent = '';
    lista.textContent = 'Carregando comunicados…';
    const botoes = document.querySelectorAll('.filter-btn');
    buscaGestaoAtiva = buscando;
    const abaAtiva = buscando ? situacao : statusAlvo;
    const escopo = document.getElementById('escopo-busca-gestao');
    escopo.hidden = !buscando;
    escopo.textContent = abaAtiva
        ? 'Resultados em ' + [...botoes].find(botao => botao.dataset.aba === abaAtiva)?.textContent + '.'
        : 'Resultados em todas as abas. Selecione uma aba para restringir a busca.';
    botoes.forEach(b => {
        const selecionada = b.dataset.aba === abaAtiva;
        b.classList.toggle('active', selecionada);
        b.setAttribute('aria-pressed', selecionada);
    });

    if (unsub) unsub();

    const filtroLider = nomesDoLider.length === 1
        ? window.where("lider", "==", nomesDoLider[0])
        : window.where("lider", "in", nomesDoLider);
    const filtros = [];
    if (buscando && situacao !== 'devolvido') filtros.push(situacao
        ? [filtroLider, window.where('status', '==', situacao)] : [filtroLider]);
    else if (statusAlvo !== 'devolvido') filtros.push([filtroLider, window.where('status', '==', statusAlvo)]);
    const filtrosNovos = [window.where('liderUid', '==', window.auth.currentUser.uid)];
    const estadoConsulta = buscando ? situacao : statusAlvo;
    if (estadoConsulta) filtrosNovos.push(estadoConsulta === 'enviado'
        ? window.where('status', 'in', ['enviado', 'encaminhado']) : window.where('status', '==', estadoConsulta));
    filtros.push(filtrosNovos);
    const resultados = filtros.map(() => null);
    const falhas = new Set();

    function renderizar() {
        if (resultados.includes(null)) return;
        const unicos = new Map(resultados.flat().map(doc => [doc.id, doc]));
        const registros = [...unicos.values()].filter(doc => {
            const dados = doc.data();
            if (dados.status === 'excluido') return false;
            const statusBusca = dados.status === 'encaminhado' ? 'enviado' : dados.status;
            const dataBase = dados.criadoEm?.toDate ? CP.dataSaoPaulo(dados.criadoEm.toDate()) : '';
            return (!situacao || statusBusca === situacao) &&
                CP.combinaBusca(dados, { termo, inicio, fim, modalidade, dataBase, usarDataBase });
        })
            .sort((a, b) => (b.get('criadoEm')?.toMillis?.() ?? 0) - (a.get('criadoEm')?.toMillis?.() ?? 0));
        if (!registros.length && !falhas.size) {
            lista.textContent = buscando ? 'Nenhum comunicado corresponde à busca.' : 'Nenhum comunicado nesta aba.';
            return;
        }

        const cards = [];
        registros.forEach(doc => {
            const data = doc.data();

            const itens = CP.movimentacoesDo(data);
            let resumo = data.opcaoB ? data.opcaoB.substring(0, 40) : 'Sem movimentações';
            if (itens.length === 1) resumo = CP.formatarData(itens[0].data);
            if (itens.length > 1) {
                const primeira = CP.formatarData(itens[0].data);
                const ultima = CP.formatarData(itens.at(-1).data);
                resumo = itens.length + ' movimentações · ' + (primeira === ultima ? primeira : primeira + ' a ' + ultima);
            }
            if (data.versaoSchema === 2) resumo += ' · ' + data.protocolo;
            if (data.versaoSchema === 2) resumo += ' · ' + (CP.classificacoes[data.classificacao] || 'Sem classificação');

            cards.push(`
                <div class="cp-card${data.status === 'assinado' ? ' cp-card-assinado' : ''}">
                    <div class="card-info">
                        <strong>${textoHTML(data.colaborador)}</strong>
                        <span>${textoHTML(resumo)}</span>
                        ${buscando && data.status !== 'devolvido' ? `<span>${textoHTML({
                            pendente: 'Pendente', assinado: 'Assinado', enviado: 'Enviado', encaminhado: 'Encaminhado ao RH'
                        }[data.status])}</span>` : ''}
                        ${data.status === 'devolvido' ? `<strong>Devolvido pelo RH</strong>
                            <span>${textoHTML(data.ultimaDevolucao?.motivo)}</span>` : ''}
                    </div>
                    <div class="card-actions${data.status === 'assinado' ? ' card-actions-assinados' : ''}">
                        ${renderBotoes(doc.id, data)}
                    </div>
                </div>`);
        });
        lista.innerHTML = (falhas.size ? '<p>Parte da lista está indisponível. Selecione a aba para tentar novamente.</p>' : '') +
            cards.join('');
        lista.querySelectorAll('[data-acao]').forEach(botao => {
            botao.addEventListener('click', () => {
                const { acao, id } = botao.dataset;
                const documentoId = decodeURIComponent(id);
                if (acao === 'gerarPDF') window.gerarPDF(documentoId, true);
                else window[acao](documentoId, botao.dataset.status, botao);
            });
        });
    }

    const ouvintes = filtros.map((condicoes, indice) => {
        const consulta = window.query(window.collection(window.db, 'comunicados'), ...condicoes);
        return window.onSnapshot(consulta, snapshot => {
            resultados[indice] = snapshot.docs;
            renderizar();
        }, erro => {
            console.error(erro);
            falhas.add(indice);
            resultados[indice] = [];
            renderizar();
        });
    });
    unsub = () => ouvintes.forEach(parar => parar());
};

function renderBotoes(id, dados) {
    const aba = dados.status;
    const idSeguro = encodeURIComponent(id);
    if (aba === 'devolvido') return `<button class="btn-small" data-acao="prepararAssinatura"
        data-id="${idSeguro}">Corrigir e assinar</button>`;
    if (aba === 'pendente') {
        return `
            <button class="btn-small" data-acao="prepararAssinatura" data-id="${idSeguro}">Ver e Assinar</button>
            <button class="btn-small" style="background:#d32f2f;" data-acao="excluirCP" data-id="${idSeguro}" data-status="${aba}">Recusar</button>
        `;
    }
    if (aba === 'assinado') {
        return `
            <button class="btn-small cp-assinado-visualizar" data-acao="gerarPDF" data-id="${idSeguro}">Visualizar</button>
            ${dados.versaoSchema === 2 ? `<button class="btn-small cp-assinado-enviar" data-acao="enviarAoRH" data-id="${idSeguro}">Enviar ao RH</button>`
                : `<button class="btn-small cp-assinado-enviar" data-acao="compartilharNativo" data-id="${idSeguro}">Enviar</button>`}
            <button class="btn-small cp-assinado-remover" data-acao="removerAssinatura" data-id="${idSeguro}">Remover assinatura</button>
        `;
    }
    return `
        <button class="btn-small" data-acao="gerarPDF" data-id="${idSeguro}">Visualizar</button>
        <button class="btn-small" style="background:#d32f2f;" data-acao="excluirCP"
            data-id="${idSeguro}" data-status="${aba}" data-aprovacao="${encodeURIComponent(dados.aprovacaoId ?? '')}">Excluir</button>
    `;
}

// --- MODAL ---
window.prepararAssinatura = async (id) => {
    if (salvandoAssinatura) return;
    window.fecharModal();
    const abertura = aberturaAssinatura;
    try {
        const docRef = window.doc(window.db, "comunicados", id);
        const docSnap = await window.getDoc(docRef);

        if (abertura !== aberturaAssinatura) return;
        const dados = docSnap.data();
        if (['pendente', 'devolvido'].includes(dados?.status) && liderResponsavel(dados)) {
            selectedDocId = id;
            selecionadoV2 = dados.versaoSchema === 2;
            document.getElementById('classificacao-cp').hidden = !selecionadoV2;
            const automatica = selecionadoV2 ? CP.classificacaoAutomatica(dados.movimentacoes) : '';
            classificacaoGestao.value = automatica || dados.classificacao || '';
            classificacaoGestao.disabled = Boolean(automatica);
            document.getElementById('observacoes-gestao').value = dados.observacoesLideranca ?? '';
            signaturePadLider.clear();
            const divDetalhes = document.getElementById('detalhes-cp');

            divDetalhes.style.maxHeight = "none";
            divDetalhes.style.overflowY = "visible";

            let html = `
                <div style="text-align: left; font-family: 'Poppins', sans-serif;">
                    <div style="margin-bottom: 15px; border-bottom: 1px solid #eee; padding-bottom: 10px;">
                        <span style="font-size: 11px; color: #666; text-transform: uppercase; letter-spacing: 1px;">Colaborador</span><br>
                        <strong style="font-size: 18px; color: #1a1a1a;">${textoHTML(dados.colaborador)}</strong>
                    </div>
            `;

            if (selecionadoV2) {
                html += `<p>${textoHTML(dados.protocolo)}</p>`;
            }
            if (dados.status === 'devolvido') html += `<p><strong>Devolvido pelo RH</strong> ·
                ${textoHTML(dados.ultimaDevolucao?.motivo)}</p>`;
            if (dados.dataAssinaturaColaborador) html += `<p>Colaborador assinado em
                ${textoHTML(CP.formatarData(dados.dataAssinaturaColaborador))}</p>`;
            const itens = CP.movimentacoesDo(dados);
            if (itens.length) {
                const linhas = itens.map(item =>
                    `<tr><td>${textoHTML(CP.formatarData(item.data))}</td><td>${textoHTML(CP.diaInteiro(item) ? 'Dia inteiro' : item.entrada || '—')}</td>
                    <td>${textoHTML(item.saida || '—')}</td><td>${textoHTML(CP.modalidadeDe(item))}<br>${textoHTML(item.motivo)}</td></tr>`).join('');
                html += `<div class="cp-table-wrap" tabindex="0" role="region" aria-label="Tabela de movimentações"><table class="cp-table">
                    <thead><tr><th scope="col">Data</th><th scope="col">Entrada</th><th scope="col">Saída</th>
                    <th scope="col">Motivo</th></tr></thead><tbody>${linhas}</tbody></table></div>`;
            }

            if (dados.opcaoB) {
                html += `
                    <div style="background: #fff8f8; border-left: 4px solid #d32f2f; padding: 12px; border-radius: 4px; margin-bottom: 10px;">
                        <strong style="color: #d32f2f; font-size: 12px; display: block; margin-bottom: 5px;">Justificativa livre</strong>
                        <div style="white-space: pre-wrap; font-size: 13px; line-height: 1.5; color: #333;">${textoHTML(dados.opcaoB)}</div>
                    </div>
                `;
            }

            html += `</div>`;

            divDetalhes.innerHTML = html;
            document.getElementById('modal-assinatura').style.display = 'flex';

            resizeCanvasLider();
        } else {
            alert('Este comunicado não está mais pendente.');
        }
    } catch (erro) {
        console.error(erro);
        if (abertura === aberturaAssinatura) alert('Não foi possível abrir o comunicado.');
    }
};

window.fecharModal = () => {
    if (salvandoAssinatura) return;
    aberturaAssinatura++;
    selectedDocId = null;
    document.getElementById('modal-assinatura').style.display = 'none';
};

window.limparAssinaturaLider = () => {
    if (signaturePadLider) signaturePadLider.clear();
};

window.confirmarAssinatura = async () => {
    if (salvandoAssinatura || !selectedDocId || !signaturePadLider) return;
    if (signaturePadLider.isEmpty()) return alert("Assine antes de confirmar!");
    salvandoAssinatura = true;
    const id = selectedDocId;
    const observacoesLideranca = document.getElementById('observacoes-gestao').value.trim();
    let aprovacaoId;
    try {
        if (selecionadoV2) {
            const resultado = await window.chamarCP('gerirCP', {
                id, acao: 'assinar', assinatura: CP.assinaturaPNG(signaturePadLider),
                classificacao: classificacaoGestao.value, observacoesLideranca
            });
            aprovacaoId = resultado.aprovacaoId;
        } else {
            const agora = new Date();
            await alterarComunicado(id, 'pendente', {
                status: 'assinado',
                assinaturaLider: CP.assinaturaPNG(signaturePadLider),
                dataAssinaturaLider: CP.formatarData(CP.dataSaoPaulo(agora)),
                horaAssinaturaLider: CP.horaSaoPaulo(agora),
                ...(observacoesLideranca ? { observacoesLideranca } : {})
            });
        }
    } catch (erro) {
        console.error(erro);
        alert('Não foi possível assinar. Verifique a conexão e se o comunicado ainda está pendente.');
        return;
    } finally {
        salvandoAssinatura = false;
    }
    window.fecharModal();
    if (aprovacaoId) {
        try {
            await window.chamarCP('obterPdfCP', { id, aprovacaoId, somentePreparar: true }, 30000);
        } catch (erro) {
            console.error(erro);
            return alert('C.P. assinado. O PDF pode ser gerado novamente pela opção Visualizar.');
        }
    }
    document.getElementById('feedback-gestao').textContent = 'C.P. assinado. Acesse a aba Assinados para continuar.';
};

function alterarComunicado(id, status, alteracoes, assinatura) {
    const ref = window.doc(window.db, 'comunicados', id);
    return window.runTransaction(window.db, async transacao => {
        const documento = await transacao.get(ref);
        const dados = documento.data();
        if (!dados || !nomesDoLider.includes(dados.lider) || dados.status !== status ||
            (assinatura !== undefined && dados.assinaturaLider !== assinatura)) {
            throw new Error('O comunicado mudou de estado.');
        }
        if (alteracoes) transacao.update(ref, alteracoes);
        else transacao.delete(ref);
    });
}

// --- GERAÇÃO DE PDF E COMPARTILHAMENTO ---
function nomePDFGestao(dados) {
    if (dados.versaoSchema === 2) return dados.protocolo + '.pdf';
    const nomeDois = dados.colaborador.split(' ').slice(0, 2).join('');
    const liderDois = dados.lider.split(' ').slice(0, 2).join('');
    let dataFile = "Multi";
    if (dados.opcaoA && dados.opcaoA.data) {
        const partes = dados.opcaoA.data.split('-');
        dataFile = `${partes[2]}-${partes[1]}`;
    }
    return `CP_Ituano_${nomeDois}_${dataFile}_${liderDois}.pdf`;
}

async function obterBlobPDF(id, dados) {
    if (dados.versaoSchema !== 2) return criarDocumentoPDF(dados).output('blob');
    const { arquivo } = await window.chamarCP('obterPdfCP', { id, aprovacaoId: dados.aprovacaoId }, 30000);
    return new Blob([Uint8Array.from(atob(arquivo), caractere => caractere.charCodeAt(0))], { type: 'application/pdf' });
}

window.enviarAoRH = async (id, _status, controle) => {
    if (encaminhamentosEmCurso.has(id)) return;
    encaminhamentosEmCurso.add(id);
    if (controle) controle.disabled = true;
    const feedback = document.getElementById('feedback-gestao');
    feedback.textContent = 'Encaminhando ao RH…';
    try {
        const dados = (await window.getDoc(window.doc(window.db, 'comunicados', id))).data();
        const parametros = { id, aprovacaoId: dados.aprovacaoId };
        let resultado;
        try {
            resultado = await window.chamarCP('encaminharCP', parametros, 30000);
        } catch (erro) {
            if (!['functions/deadline-exceeded', 'functions/unavailable', 'functions/internal'].includes(erro.code)) throw erro;
            feedback.textContent = 'Confirmando encaminhamento…';
            resultado = await window.chamarCP('encaminharCP', parametros, 30000);
        }
        feedback.textContent = resultado.protocolo + ' encaminhado ao RH.';
    } catch (erro) {
        feedback.textContent = 'Não foi possível confirmar o encaminhamento. Atualize a aba ou tente novamente.';
    } finally {
        encaminhamentosEmCurso.delete(id);
        if (controle) controle.disabled = false;
    }
};

function baixarPDF(blob, nome) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = nome;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

window.gerarPDF = async (id, apenasVisualizar = false) => {
    let novaJanela = null;
    if (apenasVisualizar) {
        novaJanela = window.open('', '_blank');

        if (novaJanela) {
            novaJanela.document.write(`
                <html>
                    <head><title>Carregando...</title></head>
                    <body style="display:flex; justify-content:center; align-items:center; height:100vh; font-family:sans-serif; background:#333; color:#fff;">
                        <div style="text-align:center;">
                            <h3>Visualizando documento...</h3>
                            <p>Aguarde um instante.</p>
                        </div>
                    </body>
                </html>
            `);
        }
    }

    try {
        const docRef = window.doc(window.db, "comunicados", id);
        const docSnap = await window.getDoc(docRef);
        const dados = docSnap.data();
        if (!liderResponsavel(dados) || !['assinado', 'enviado', 'encaminhado'].includes(dados.status)) {
            throw new Error('PDF definitivo indisponível para este comunicado.');
        }
        const blob = await obterBlobPDF(id, dados);

        const nomeFinal = nomePDFGestao(dados);

        if (apenasVisualizar) {
            const url = URL.createObjectURL(blob);

            if (novaJanela) {
                // 2. Redireciona a janela que já abrimos para o PDF final
                novaJanela.location.href = url;
                setTimeout(() => URL.revokeObjectURL(url), 60000);
            } else {
                // Fallback para navegadores que bloquearam o primeiro popup (raro)
                URL.revokeObjectURL(url);
                alert('A janela foi bloqueada. Permita pop-ups para visualizar o PDF.');
            }
        } else {
            baixarPDF(blob, nomeFinal);
        }
    } catch (e) {
        console.error(e);
        if (novaJanela) novaJanela.close(); // Fecha a janela se der erro
        alert("Erro ao gerar PDF. Verifique sua conexão.");
    }
};

window.compartilharNativo = async (id) => {
    const modal = document.getElementById('modal-compartilhar');
    if (modal.open) return;
    const status = document.getElementById('feedback-compartilhar');
    const compartilhar = document.getElementById('compartilhar-arquivo');
    const visualizar = document.getElementById('visualizar-compartilhamento');
    const marcar = document.getElementById('marcar-enviado');
    compartilhar.disabled = visualizar.disabled = marcar.disabled = true;
    status.textContent = 'Preparando PDF…';
    modal.showModal();
    const abertura = ++aberturaCompartilhamento;
    const modalAtual = () => modal.open && abertura === aberturaCompartilhamento;

    try {
        const ref = window.doc(window.db, 'comunicados', id);
        const registro = await window.getDoc(ref);
        if (!modalAtual()) return;
        const dados = registro.data();
        if (!liderResponsavel(dados) || dados.versaoSchema === 2 || dados.status !== 'assinado') {
            throw new Error('O comunicado não está mais assinado.');
        }
        const pdf = await obterBlobPDF(id, dados);
        if (!modalAtual()) return;
        const nome = nomePDFGestao(dados);
        const arquivo = new File([pdf], nome, { type: 'application/pdf' });
        const podeCompartilhar = navigator.share && navigator.canShare?.({ files: [arquivo] });
        let registrando = false;

        async function registrarEnvio() {
            if (registrando || !modalAtual()) return;
            registrando = true;
            compartilhar.disabled = visualizar.disabled = marcar.disabled = true;
            status.textContent = 'Atualizando status…';
            try {
                await alterarComunicado(id, 'assinado', { status: 'enviado' }, dados.assinaturaLider);
                if (modalAtual()) modal.close();
            } catch (erro) {
                console.error(erro);
                if (!modalAtual()) return;
                status.textContent = 'O status não foi atualizado. Confira se o comunicado ainda está assinado.';
                marcar.disabled = false;
            } finally {
                registrando = false;
            }
        }

        compartilhar.onclick = async () => {
            compartilhar.disabled = visualizar.disabled = true;
            try {
                await navigator.share({ files: [arquivo], title: 'Comunicado pessoal' });
                await registrarEnvio();
            } catch (erro) {
                if (!modalAtual()) return;
                status.textContent = erro.name === 'AbortError'
                    ? 'Compartilhamento cancelado.'
                    : 'Não foi possível compartilhar. Você pode abrir o PDF em Visualizar.';
                compartilhar.disabled = visualizar.disabled = false;
            }
        };
        visualizar.onclick = () => {
            void window.gerarPDF(id, true);
            marcar.disabled = false;
            status.textContent = 'Após compartilhar o PDF com o colaborador, marque como enviado.';
        };
        marcar.onclick = registrarEnvio;
        compartilhar.disabled = !podeCompartilhar;
        visualizar.disabled = false;
        status.textContent = 'Abra Visualizar para acessar o PDF.';
    } catch (erro) {
        console.error(erro);
        if (!modalAtual()) return;
        status.textContent = 'Não foi possível preparar o PDF. Feche esta janela e tente novamente.';
    }
};

window.removerAssinatura = async (id) => {
    if (confirm('Remover sua assinatura e retornar o C.P. à fila de revisão?')) {
        try {
            const dados = (await window.getDoc(window.doc(window.db, 'comunicados', id))).data();
            if (dados?.versaoSchema === 2) {
                await window.chamarCP('gerirCP', { id, acao: 'remover-assinatura', aprovacaoId: dados.aprovacaoId });
                return;
            }
            await alterarComunicado(id, 'assinado', {
                status: 'pendente',
                assinaturaLider: null,
                dataAssinaturaLider: window.deleteField(),
                horaAssinaturaLider: window.deleteField(),
                observacoesLideranca: window.deleteField()
            });
        } catch (erro) {
            console.error(erro);
            alert('Não foi possível remover a assinatura. Atualize a lista e tente novamente.');
        }
    }
};

window.excluirCP = async (id, status, controle) => {
    const enviado = ['enviado', 'encaminhado'].includes(status);
    const mensagem = enviado
        ? 'Excluir este C.P. da lista de Enviados? O registro da exclusão e o histórico serão preservados.'
        : 'Recusar este comunicado? O comunicado pendente será excluído.';
    if (!confirm(mensagem)) return;
    if (controle) controle.disabled = true;
    try {
        if (enviado) {
            await window.chamarCP('excluirEnviadoCP', { id, status,
                aprovacaoId: decodeURIComponent(controle?.dataset.aprovacao ?? '') || null });
            document.getElementById('feedback-gestao').textContent = 'C.P. removido da lista de Enviados.';
            return;
        }
        const dados = (await window.getDoc(window.doc(window.db, 'comunicados', id))).data();
        if (dados?.versaoSchema === 2) {
            await window.chamarCP('gerirCP', { id, acao: 'excluir', status, aprovacaoId: dados.aprovacaoId ?? null });
        } else {
            await alterarComunicado(id, status);
        }
    } catch (erro) {
        console.error(erro);
        alert('Não foi possível excluir o comunicado. Atualize a lista e tente novamente.');
    } finally {
        if (controle) controle.disabled = false;
    }
};

window.deslogar = async () => {
    try {
        await window.signOut(window.auth);
        window.location.href = window.paginaFirebase('index.html');
    } catch (erro) {
        console.error(erro);
        alert('Não foi possível sair. Tente novamente.');
    }
};
