const CP = (() => {
    const classificacoes = Object.freeze({
        abonar: 'Abonar Horas',
        compensar: 'Compensar',
        extra: 'Hora Extra',
        descontar: 'Descontar Horas',
        descontar_dsr: 'Descontar Horas + DSR',
        banco: 'Banco de Horas'
    });
    const modalidades = Object.freeze({
        ajuste_ponto: 'Ajuste de ponto',
        banco_integral: 'Banco de horas (integral)',
        home_office: 'Home Office'
    });
    const limiteMovimentacoes = 10;
    const limiteMotivo = 1000;
    const limiteObservacoes = 1000;
    const limiteAssinatura = 300000;
    const resolucaoAssinatura = Object.freeze({ largura: 1680, altura: 520 });
    const canetaAssinatura = Object.freeze({ minWidth: 0.85, maxWidth: 2.65, penColor: '#161616' });
    const proporcaoAssinatura = proporcaoTela => Math.min(Math.max(proporcaoTela || 1, 3), 3.5);
    const horarioValido = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    const horaValida = valor => typeof valor === 'string' && horarioValido.test(valor);

    function formatarData(data) {
        return data ? data.split('-').reverse().join('/') : '—';
    }

    function dataSaoPaulo(agora = new Date()) {
        return new Intl.DateTimeFormat('sv-SE', {
            timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(agora);
    }

    function horaSaoPaulo(agora = new Date()) {
        return new Intl.DateTimeFormat('pt-BR', {
            timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).format(agora);
    }

    function dataMinima(agora = new Date()) {
        const [ano, mes, dia] = dataSaoPaulo(agora).split('-').map(Number);
        const limite = new Date(Date.UTC(ano, mes - 4, 1));
        const ultimoDia = new Date(Date.UTC(limite.getUTCFullYear(), limite.getUTCMonth() + 1, 0)).getUTCDate();
        limite.setUTCDate(Math.min(dia, ultimoDia));
        return limite.toISOString().slice(0, 10);
    }

    function dataValida(data) {
        const instante = typeof data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data)
            ? new Date(data + 'T00:00:00Z') : null;
        return Boolean(instante && Number.isFinite(+instante) && instante.toISOString().slice(0, 10) === data);
    }

    function erroMovimentacao(item, minimo) {
        const data = item?.data;
        if (!dataValida(data)) return 'Informe uma data válida.';
        if (minimo && data < minimo) return 'A data não pode ser anterior a três meses.';
        const erro = erroModalidade(item);
        if (erro) return erro;
        const { motivo } = item;
        if (typeof motivo !== 'string' || !motivo.trim() || motivo.length > limiteMotivo) {
            return 'Informe um motivo com até ' + limiteMotivo + ' caracteres.';
        }
        return '';
    }

    function erroHorario({ entrada, saida }) {
        if (![entrada, saida].every(valor => typeof valor === 'string' && horarioValido.test(valor))) {
            return 'Preencha os horários de entrada e saída.';
        }
        if (entrada >= saida) return 'A saída deve ser posterior à entrada.';
        return '';
    }

    function diaInteiro(item) { return item.modalidade === 'banco_integral'; }

    function ordenar(itens) {
        return [...itens].sort((a, b) => a.data.localeCompare(b.data) ||
            Number(diaInteiro(b)) - Number(diaInteiro(a)) || a.entrada.localeCompare(b.entrada));
    }

    function modalidadeDe(item) {
        const rotulo = item.modalidade === 'banco_parcial'
            ? 'Banco de horas (parcial)' : modalidades[item.modalidade ?? 'ajuste_ponto'];
        return rotulo + (item.homeOffice && item.modalidade !== 'home_office' ? ' · Home Office' : '');
    }

    function classificacaoAutomatica(itens) {
        return itens.length && itens.every(item => ['banco_integral', 'banco_parcial'].includes(item.modalidade))
            ? 'banco' : '';
    }

    function erroModalidade(item) {
        if (!Object.hasOwn(modalidades, item.modalidade ?? 'ajuste_ponto') || item.homeOffice === true) {
            return 'Selecione uma modalidade atual para esta movimentação.';
        }
        if (diaInteiro(item)) return item.entrada || item.saida ? 'Dia inteiro dispensa horários.' : '';
        if (item.modalidade === 'home_office' && !item.entrada && !item.saida) return '';
        return erroHorario(item);
    }

    function dadosBusca(dados) {
        return {
            linhas: movimentacoesDo(dados).map(item => ({
                data: item.data, modalidade: item.modalidade ?? 'ajuste_ponto',
                homeOffice: Boolean(item.homeOffice), motivo: item.motivo ?? ''
            })),
            justificativaLivre: dados.opcaoB ?? ''
        };
    }

    function combinaBusca(cp, { termo = '', inicio = '', fim = '', modalidade = '', dataBase = '', usarDataBase = false }) {
        const { linhas, justificativaLivre } = cp.busca ?? dadosBusca(cp);
        const noPeriodo = data => (!inicio && !fim) || (Boolean(data) && (!inicio || data >= inicio) && (!fim || data <= fim));
        if (usarDataBase && !noPeriodo(dataBase)) return false;
        const elegiveis = linhas.filter(item =>
            (usarDataBase || noPeriodo(item.data)) &&
            (!modalidade || item.modalidade === modalidade || (modalidade === 'home_office' && item.homeOffice)));
        if ((modalidade || (!usarDataBase && (inicio || fim))) &&
            !(linhas.length ? elegiveis.length : !modalidade && noPeriodo(dataBase))) return false;
        const busca = termo.trim();
        if (/^cp-\d{4}-[a-z0-9]{20}$/i.test(busca)) return cp.protocolo?.toLowerCase() === busca.toLowerCase();
        const normalizar = texto => texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
        const conteudo = normalizar([cp.colaborador, justificativaLivre, ...elegiveis.map(item => item.motivo)].join(' '));
        return !busca || normalizar(busca).split(/\s+/).every(palavra => conteudo.includes(palavra));
    }

    function preencherModalidadesBusca(select) {
        for (const [valor, label] of Object.entries(modalidades)) select.add(new Option(label, valor));
        select.add(new Option('Banco de horas (parcial) · histórico', 'banco_parcial'));
    }

    function lerDataBR(valor) {
        if (!/^\d{2}\/\d{2}\/\d{4}$/.test(valor)) return null;
        const iso = valor.split('/').reverse().join('-');
        return dataValida(iso) ? iso : null;
    }

    function movimentacoesDo(dados) {
        if (dados.versaoSchema === 2) return ordenar(dados.movimentacoes ?? []);
        return dados.opcaoA?.data ? [{
            data: dados.opcaoA.data,
            entrada: dados.opcaoA.entrada,
            saida: dados.opcaoA.saida,
            motivo: dados.opcaoA.justificativa
        }] : [];
    }

    function limitesAssinatura(pixels, width, height) {
        let xMin = width, yMin = height, xMax = -1, yMax = -1;
        for (let i = 3; i < pixels.length; i += 4) {
            if (!pixels[i]) continue;
            const ponto = (i - 3) / 4;
            const x = ponto % width;
            const y = Math.floor(ponto / width);
            xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
            yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
        }
        return xMax < 0 ? null : { x: xMin, y: yMin, w: xMax - xMin + 1, h: yMax - yMin + 1 };
    }

    function assinaturaPNG(pad) {
        const original = pad.canvas;
        const { width, height } = original;
        const pixels = original.getContext('2d').getImageData(0, 0, width, height).data;
        const limites = limitesAssinatura(pixels, width, height);
        if (!limites) return original.toDataURL('image/png');
        const { x, y, w, h } = limites;
        const proporcao = Math.min(1, resolucaoAssinatura.largura / w, resolucaoAssinatura.altura / h);
        const imagem = document.createElement('canvas');
        imagem.width = Math.ceil(w * proporcao);
        imagem.height = Math.ceil(h * proporcao);
        imagem.getContext('2d').drawImage(original, x, y, w, h, 0, 0, imagem.width, imagem.height);
        return imagem.toDataURL('image/png');
    }

    return { classificacoes, modalidades, limiteMovimentacoes, limiteMotivo, limiteObservacoes, limiteAssinatura,
        resolucaoAssinatura, canetaAssinatura, proporcaoAssinatura,
        formatarData, dataValida, dataSaoPaulo, horaSaoPaulo, horaValida, dataMinima, erroMovimentacao, erroHorario,
        diaInteiro, ordenar, modalidadeDe, classificacaoAutomatica, combinaBusca, dadosBusca, preencherModalidadesBusca,
        lerDataBR, movimentacoesDo,
        limitesAssinatura, assinaturaPNG };
})();

if (typeof module !== 'undefined') module.exports = CP;
