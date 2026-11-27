let unsub = null;
let nomesDoLider = [];
let selectedDocId = null;
let signaturePadLider = null;
let aberturaAssinatura = 0;
let salvandoAssinatura = false;
let aberturaCompartilhamento = 0;

// --- INICIALIZAÇÃO ---
window.addEventListener('firebaseReady', async () => {
    const user = window.auth.currentUser;
    if (!user) return;
    const lista = document.getElementById('cp-list');
    const saudacao = document.getElementById('nome-lider-exibicao');
    const filtros = document.querySelectorAll('.filter-btn');
    unsub?.();
    unsub = null;
    nomesDoLider = [];
    filtros.forEach(botao => { botao.disabled = true; });
    saudacao.textContent = 'Verificando cadastro…';
    lista.textContent = 'Carregando perfil da gestão…';

    let perfil;
    try {
        const cadastro = await window.getDoc(window.doc(window.db, 'lideres', user.uid));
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
        signaturePadLider = new SignaturePad(canvas);
    }

    filtros.forEach(botao => { botao.disabled = false; });
    window.filtrar('pendente');
});

// --- FUNÇÃO PARA CORRIGIR O CURSOR TORTO E USAR CACHE ---
function resizeCanvasLider() {
    const canvas = document.getElementById('canvas-lider');
    if (!signaturePadLider || !canvas.offsetWidth || !canvas.offsetHeight) return;
    const traços = signaturePadLider.toData();
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    canvas.getContext("2d").scale(ratio, ratio);

    signaturePadLider.fromData(traços);
}

window.addEventListener('resize', resizeCanvasLider);
window.addEventListener('orientationchange', resizeCanvasLider);

// Escapa valores usados em texto dentro dos templates HTML.
function textoHTML(valor) {
    const elemento = document.createElement('span');
    elemento.textContent = valor ?? '';
    return elemento.innerHTML;
}

// --- FILTRO ---
window.filtrar = function (statusAlvo) {
    if (!nomesDoLider.length || !['pendente', 'assinado', 'enviado'].includes(statusAlvo)) return;
    const lista = document.getElementById('cp-list');
    lista.textContent = 'Carregando comunicados…';
    const botoes = document.querySelectorAll('.filter-btn');

    botoes.forEach(b => {
        b.classList.remove('active');
        if (b.innerText.toLowerCase().includes(statusAlvo)) b.classList.add('active');
    });

    if (unsub) unsub();

    const filtroLider = nomesDoLider.length === 1
        ? window.where("lider", "==", nomesDoLider[0])
        : window.where("lider", "in", nomesDoLider);
    const q = window.query(
        window.collection(window.db, "comunicados"),
        filtroLider,
        window.where("status", "==", statusAlvo)
    );

    unsub = window.onSnapshot(q, (snapshot) => {
        lista.innerHTML = "";

        if (snapshot.empty) {
            lista.innerHTML = `<p style="text-align:center; color:#999; margin-top:20px;">Nenhum documento na aba "${statusAlvo}".</p>`;
            return;
        }

        const cards = [];
        snapshot.forEach(doc => {
            const data = doc.data();

            // Lógica de exibição do card (Opção A ou B)
            let resumo = "Sem dados";
            let icone = "📅";

            if (data.opcaoA && data.opcaoA.data) {
                const dataF = data.opcaoA.data.split('-').reverse().join('/');
                resumo = `Dia Único: ${dataF}`;
            }
            else if (data.opcaoB) {
                icone = "📝";
                resumo = `Múltiplos: ${data.opcaoB.substring(0, 40)}...`;
            }

            cards.push(`
                <div class="cp-card">
                    <div class="card-info">
                        <strong>${textoHTML(data.colaborador)}</strong>
                        <span>${icone} ${textoHTML(resumo)}</span>
                    </div>
                    <div class="card-actions">
                        ${renderBotoes(doc.id, statusAlvo)}
                    </div>
                </div>`);
        });
        lista.innerHTML = cards.join('');
        lista.querySelectorAll('[data-acao]').forEach(botao => {
            botao.addEventListener('click', () => {
                const { acao, id } = botao.dataset;
                const documentoId = decodeURIComponent(id);
                if (acao === 'gerarPDF') window.gerarPDF(documentoId, true);
                else window[acao](documentoId, botao.dataset.status);
            });
        });
    }, (erro) => {
        console.error(erro);
        lista.textContent = 'Não foi possível carregar os comunicados. Selecione a aba para tentar novamente.';
    });
};

function renderBotoes(id, aba) {
    const idSeguro = encodeURIComponent(id);
    if (aba === 'pendente') {
        return `
            <button class="btn-small" data-acao="prepararAssinatura" data-id="${idSeguro}">Ver e Assinar</button>
            <button class="btn-small" style="background:#d32f2f;" data-acao="excluirCP" data-id="${idSeguro}" data-status="${aba}">Recusar</button>
        `;
    }
    if (aba === 'assinado') {
        return `
            <button class="btn-small" data-acao="gerarPDF" data-id="${idSeguro}">Visualizar</button>
            <button class="btn-small" style="background:#2e7d32;" data-acao="compartilharNativo" data-id="${idSeguro}">Enviar</button>
            <button class="btn-small" style="background:#666;" data-acao="removerAssinatura" data-id="${idSeguro}">Remover Assinatura</button>
        `;
    }
    return `
        <button class="btn-small" data-acao="gerarPDF" data-id="${idSeguro}">Visualizar</button>
        <button class="btn-small" style="background:#d32f2f;" data-acao="excluirCP" data-id="${idSeguro}" data-status="${aba}">Apagar</button>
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
        if (dados?.status === 'pendente' && nomesDoLider.includes(dados.lider)) {
            selectedDocId = id;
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

            if (dados.opcaoA && dados.opcaoA.data) {
                html += `
                    <div style="background: #fff; border: 1px solid #e0e0e0; border-radius: 6px; padding: 12px; margin-bottom: 10px;">
                        <strong style="color: #d32f2f; font-size: 12px; display: block; margin-bottom: 8px;">📍 OPÇÃO A (Dia Único)</strong>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 13px;">
                            <div>📅 <strong>Data:</strong> ${textoHTML(dados.opcaoA.data.split('-').reverse().join('/'))}</div>
                            <div>⏰ <strong>Horário:</strong> ${textoHTML(dados.opcaoA.entrada)} às ${textoHTML(dados.opcaoA.saida)}</div>
                        </div>
                        <div style="margin-top: 8px; font-size: 13px; color: #444; border-top: 1px dashed #eee; padding-top: 5px;">
                            <em>"${textoHTML(dados.opcaoA.justificativa)}"</em>
                        </div>
                    </div>
                `;
            }

            if (dados.opcaoB) {
                html += `
                    <div style="background: #fff8f8; border-left: 4px solid #d32f2f; padding: 12px; border-radius: 4px; margin-bottom: 10px;">
                        <strong style="color: #d32f2f; font-size: 12px; display: block; margin-bottom: 5px;">📝 OPÇÃO B (Múltiplos Dias)</strong>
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
    const assinaturaLider = signaturePadLider.toDataURL();
    try {
        await alterarComunicado(selectedDocId, 'pendente', {
            status: 'assinado',
            assinaturaLider,
            dataAssinaturaLider: new Date().toLocaleDateString('pt-BR')
        });
    } catch (erro) {
        console.error(erro);
        alert('Não foi possível assinar. Verifique a conexão e se o comunicado ainda está pendente.');
        return;
    } finally {
        salvandoAssinatura = false;
    }
    window.fecharModal();
    alert("Assinado com sucesso!");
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
    const nomeDois = dados.colaborador.split(' ').slice(0, 2).join('');
    const liderDois = dados.lider.split(' ').slice(0, 2).join('');
    let dataFile = "Multi";
    if (dados.opcaoA && dados.opcaoA.data) {
        const partes = dados.opcaoA.data.split('-');
        dataFile = `${partes[2]}-${partes[1]}`;
    }
    return `CP_Ituano_${nomeDois}_${dataFile}_${liderDois}.pdf`;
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
        if (!dados || !nomesDoLider.includes(dados.lider) || !['assinado', 'enviado'].includes(dados.status)) {
            throw new Error('PDF definitivo indisponível para este comunicado.');
        }
        const doc = criarDocumentoPDF(dados);

        const nomeFinal = nomePDFGestao(dados);

        if (apenasVisualizar) {
            const blob = doc.output('blob');
            const url = URL.createObjectURL(blob);

            if (novaJanela) {
                // 2. Redireciona a janela que já abrimos para o PDF final
                novaJanela.location.href = url;
            } else {
                // Fallback para navegadores que bloquearam o primeiro popup (raro)
                URL.revokeObjectURL(url);
                alert('A janela foi bloqueada. Permita pop-ups para visualizar o PDF.');
            }
        } else {
            doc.save(nomeFinal);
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
    const baixar = document.getElementById('baixar-arquivo');
    const marcar = document.getElementById('marcar-enviado');
    compartilhar.disabled = baixar.disabled = marcar.disabled = true;
    status.textContent = 'Preparando PDF…';
    modal.showModal();
    const abertura = ++aberturaCompartilhamento;
    const modalAtual = () => modal.open && abertura === aberturaCompartilhamento;

    try {
        const ref = window.doc(window.db, 'comunicados', id);
        const registro = await window.getDoc(ref);
        if (!modalAtual()) return;
        const dados = registro.data();
        if (!dados || dados.status !== 'assinado' || !nomesDoLider.includes(dados.lider)) {
            throw new Error('O comunicado não está mais assinado.');
        }
        const pdf = criarDocumentoPDF(dados);
        const nome = nomePDFGestao(dados);
        const arquivo = new File([pdf.output('blob')], nome, { type: 'application/pdf' });
        const podeCompartilhar = navigator.share && navigator.canShare?.({ files: [arquivo] });
        let registrando = false;

        async function registrarEnvio() {
            if (registrando || !modalAtual()) return;
            registrando = true;
            compartilhar.disabled = baixar.disabled = marcar.disabled = true;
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
            compartilhar.disabled = baixar.disabled = true;
            try {
                await navigator.share({ files: [arquivo], title: 'Comunicado pessoal' });
                await registrarEnvio();
            } catch (erro) {
                if (!modalAtual()) return;
                status.textContent = erro.name === 'AbortError'
                    ? 'Compartilhamento cancelado.'
                    : 'Não foi possível compartilhar. Você pode baixar o PDF.';
                compartilhar.disabled = baixar.disabled = false;
            }
        };
        baixar.onclick = () => {
            try {
                pdf.save(nome);
                marcar.disabled = false;
                status.textContent = 'Após enviar o arquivo ao colaborador, atualize o status.';
            } catch (erro) {
                console.error(erro);
                status.textContent = 'Não foi possível baixar o PDF.';
            }
        };
        marcar.onclick = registrarEnvio;
        compartilhar.disabled = !podeCompartilhar;
        baixar.disabled = false;
        status.textContent = podeCompartilhar ? 'PDF pronto para compartilhar ou baixar.' : 'PDF pronto para baixar.';
    } catch (erro) {
        console.error(erro);
        if (!modalAtual()) return;
        status.textContent = 'Não foi possível preparar o PDF. Feche esta janela e tente novamente.';
    }
};

window.removerAssinatura = async (id) => {
    if (confirm("Remover sua assinatura? O documento voltará para 'Pendentes'.")) {
        try {
            await alterarComunicado(id, 'assinado', {
                status: 'pendente',
                assinaturaLider: null,
                dataAssinaturaLider: window.deleteField()
            });
        } catch (erro) {
            console.error(erro);
            alert('Não foi possível remover a assinatura. Atualize a lista e tente novamente.');
        }
    }
};

window.excluirCP = async (id, status) => {
    if (!confirm('O comunicado será excluído definitivamente. Deseja continuar?')) return;
    try {
        await alterarComunicado(id, status);
    } catch (erro) {
        console.error(erro);
        alert('Não foi possível excluir o comunicado. Atualize a lista e tente novamente.');
    }
};

window.deslogar = async () => {
    try {
        await window.signOut(window.auth);
        window.location.href = 'index.html';
    } catch (erro) {
        console.error(erro);
        alert('Não foi possível sair. Tente novamente.');
    }
};
