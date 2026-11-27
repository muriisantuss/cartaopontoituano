const canvas = document.getElementById('signature-pad');
let signaturePad;
let comunicadoRevisado;
let enviando = false;

if (canvas) {
    signaturePad = new SignaturePad(canvas);
}

function resizeCanvas() {
    if (!signaturePad) return;
    const tracos = signaturePad.toData();
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    canvas.getContext("2d").scale(ratio, ratio);
    signaturePad.fromData(tracos);
}
window.onresize = resizeCanvas;
window.addEventListener("orientationchange", resizeCanvas);
resizeCanvas();

function formatarData(dataISO) {
    if (!dataISO) return "";
    const partes = dataISO.split("-");
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

// --- LIMITE DE LINHAS (OPÇÃO B) ---
const areaTexto = document.getElementById('multi_ajustes');
const contador = document.getElementById('contador-linhas');

areaTexto.addEventListener('input', function() {
    const linhas = this.value.split('\n');
    
    // Se passar de 10 linhas, corta o excesso imediatamente
    if (linhas.length > 10) {
        this.value = linhas.slice(0, 10).join('\n');
        alert("Limite máximo atingido! O PDF comporta apenas 10 linhas.");
    }
    
    const linhasAtuais = this.value.split('\n').length;
    contador.innerText = `${linhasAtuais}/10 Linhas`;
});

// --- VALIDAÇÕES E MODAL ---
window.abrirModalRevisao = function() {
    const colab = document.getElementById('colaborador').value.trim();
    const lider = document.getElementById('lider').value;
    
    if (colab.trim() === "") return alert("Preencha seu nome.");
    if (lider === "") return alert("Selecione seu líder.");
    
    const dataA = document.getElementById('data_single').value;
    const entradaA = document.getElementById('ent_single').value;
    const saidaA = document.getElementById('sai_single').value;
    const justA = document.getElementById('just_single').value.trim();
    const multiB = document.getElementById('multi_ajustes').value.trim();

    const usouOpcaoA = dataA || entradaA || saidaA;
    
    if (usouOpcaoA) {
        if (!justA) return alert("Ao preencher Data ou Horários, a Justificativa é obrigatória!");
        if (!dataA) return alert("Preencha a Data na Opção A.");
        
        const hoje = new Date();
        const mes = new Date(hoje.getFullYear(), hoje.getMonth() - 3, 1);
        const ultimoDia = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
        const dataLimite = [
            mes.getFullYear(),
            String(mes.getMonth() + 1).padStart(2, '0'),
            String(Math.min(hoje.getDate(), ultimoDia)).padStart(2, '0')
        ].join('-');

        if (dataA < dataLimite) {
            return alert("A data não pode ser anterior a 3 meses.");
        }

        if (entradaA && saidaA && entradaA >= saidaA) {
            return alert("A hora de Entrada não pode ser maior ou igual à Saída.");
        }
    }

    if (!usouOpcaoA && !multiB) {
        return alert("Preencha pelo menos a Opção A ou a Opção B.");
    }

    if (signaturePad.isEmpty()) return alert("Faça sua assinatura.");

    comunicadoRevisado = {
        colaborador: colab,
        lider,
        opcaoA: { data: dataA, entrada: entradaA, saida: saidaA, justificativa: justA },
        opcaoB: multiB,
        assinaturaColaborador: signaturePad.toDataURL()
    };

    const resumo = [`Nome: ${colab}`, `Líder: ${lider}`];
    if (usouOpcaoA) {
        resumo.push('', 'Opção A · Dia único', `Data: ${formatarData(dataA)}`,
            `Entrada: ${entradaA || '—'} · Saída: ${saidaA || '—'}`, `Justificativa: ${justA}`);
    }
    if (multiB) resumo.push('', 'Opção B · Múltiplos dias', multiB);

    document.getElementById('feedback-envio').textContent = '';
    document.getElementById('resumo-dados').textContent = resumo.join('\n');
    document.getElementById('modal-revisao').style.display = 'flex';
    document.querySelector('#modal-revisao button').focus();
};

window.fecharModal = (id) => {
    document.getElementById(id).style.display = 'none';
};

// --- ENVIO DEFINITIVO ---
window.enviarDefinitivo = async function() {
    if (enviando || !comunicadoRevisado) return;
    const feedback = document.getElementById('feedback-envio');
    if (!window.db || !window.addDoc) {
        feedback.textContent = 'A conexão ainda não está disponível. Aguarde e tente novamente.';
        return;
    }

    enviando = true;
    const botoes = document.querySelectorAll('#modal-revisao button');
    botoes.forEach(botao => { botao.disabled = true; });
    feedback.textContent = 'Enviando comunicado…';
    try {
        await window.addDoc(window.collection(window.db, 'comunicados'), {
            ...comunicadoRevisado,
            status: 'pendente',
            criadoEm: window.serverTimestamp()
        });

        window.fecharModal('modal-revisao');
        document.getElementById('modal-sucesso').style.display = 'flex';
        document.querySelector('#modal-sucesso button').focus();
    } catch (erro) {
        console.error(erro);
        feedback.textContent = erro.code === 'permission-denied'
            ? 'O sistema recusou o envio. Seus dados continuam preenchidos. Entre em contato com o RH.'
            : 'Não foi possível enviar. Verifique a conexão e tente novamente.';
    } finally {
        enviando = false;
        botoes.forEach(botao => { botao.disabled = false; });
    }
};

// --- BAIXAR CÓPIA (Layout Ajustado com Espaçamento) ---
window.baixarCopiaPDF = function() {
    if (!comunicadoRevisado) return;
    try {
        const pdf = criarDocumentoPDF(comunicadoRevisado, true);
        const nome = comunicadoRevisado.colaborador.split(' ').slice(0, 2).join('');
        pdf.save(`CP_Copia_${nome}.pdf`);
    } catch (erro) {
        console.error(erro);
        alert('Não foi possível baixar a cópia. Tente novamente.');
    }
};