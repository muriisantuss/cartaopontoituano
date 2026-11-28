const modeloCP = typeof module !== 'undefined' ? require('./cp-model') : CP;

function criarPDFInstitucional(jsPDF, escudo, dados, copia = false) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const margem = 16;
    const largura = 178;
    const colunas = [28, 23, 23, 104];
    const limite = 274;
    const alturaLinha = 4.4;
    const vermelho = [184, 25, 42];
    let y;

    function paragrafo(rotulo, valor) {
        const linhas = doc.splitTextToSize(rotulo + ' ' + valor, largura);
        doc.text(linhas, margem, y);
        y += linhas.length * 4.7 + 1;
    }

    function nomeIdentificado(rotulo, nome) {
        const prefixo = rotulo + ':';
        const recuo = doc.getTextWidth(prefixo + ' ');
        doc.text(prefixo, margem, y);
        doc.setFont('helvetica', 'bold');
        const linhas = doc.splitTextToSize((nome ?? '').toLocaleUpperCase('pt-BR'), largura - recuo);
        doc.text(linhas, margem + recuo, y);
        doc.setFont('helvetica', 'normal');
        y += linhas.length * 4.7 + 1;
    }

    function cabecalho(primeiraPagina) {
        doc.addImage(escudo, 'PNG', 16, 12, 15, 16, 'escudo-ituano');
        doc.setTextColor(24);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(18);
        doc.text('C.P. - Comunicado Pessoal', 37, 19);
        doc.setFontSize(10);
        doc.setTextColor(...vermelho);
        doc.text('ITUANO FC', 37, 25);
        doc.setDrawColor(...vermelho);
        doc.setLineWidth(0.7);
        doc.line(margem, 32, margem + largura, 32);
        doc.setTextColor(24);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        y = 40;
        paragrafo('Protocolo', dados.protocolo);
        if (primeiraPagina) {
            nomeIdentificado('Colaborador', dados.colaborador);
            nomeIdentificado('Líder responsável', dados.liderNome ?? dados.lider);
        }
        if (copia) paragrafo('Cópia do colaborador', '• Aguardando assinatura da gestão');
        y += 3;
    }

    function cabecalhoTabela() {
        doc.setFillColor(35, 35, 35);
        doc.rect(margem, y, largura, 8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(255);
        let x = margem;
        ['Data', 'Entrada', 'Saída', 'Justificativa'].forEach((titulo, indice) => {
            doc.text(titulo, x + 3, y + 5.2);
            x += colunas[indice];
        });
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(24);
        y += 8;
    }

    function novaPagina(tabela) {
        doc.addPage();
        cabecalho(false);
        if (tabela) cabecalhoTabela();
    }

    function linhasJustificativa(motivo, modalidade) {
        const larguraTexto = colunas[3] - 6;
        doc.setFontSize(7);
        const larguraModalidade = doc.getTextWidth(modalidade);
        doc.setFontSize(10);
        const [inicio, ...paragrafos] = motivo.trimStart().split(/\r?\n/);
        const primeira = doc.splitTextToSize(inicio, larguraTexto - larguraModalidade - 4)[0] ?? '';
        const sobra = inicio.slice(primeira.length).trimStart();
        if (sobra) paragrafos.unshift(sobra);
        return paragrafos.length ? [primeira, ...doc.splitTextToSize(paragrafos.join('\n'), larguraTexto)] : [primeira];
    }

    cabecalho(true);
    cabecalhoTabela();
    modeloCP.ordenar(dados.movimentacoes).forEach((item, indice) => {
        const modalidade = modeloCP.modalidadeDe(item);
        const linhas = linhasJustificativa(item.motivo, modalidade);
        const altura = linhas.length * alturaLinha + 5;
        const alturaPaginaSeguinte = copia ? 209 : 217;
        if (y + altura > limite && (altura <= alturaPaginaSeguinte || y + 10 > limite - 18)) novaPagina(true);
        const valores = [modeloCP.formatarData(item.data), modeloCP.diaInteiro(item) ? 'Dia inteiro' : item.entrada || '—',
            modeloCP.diaInteiro(item) ? '' : item.saida || '—'];
        let restante = linhas;
        let continuacao = false;
        while (restante.length) {
            const espaco = 5;
            const total = Math.floor((limite - y - espaco) / alturaLinha);
            if (total < 1) {
                novaPagina(true);
                continue;
            }
            const trecho = restante.slice(0, total);
            const alturaTrecho = trecho.length * alturaLinha + espaco;
            doc.setFillColor(indice % 2 ? 247 : 255);
            doc.setDrawColor(216);
            doc.setLineWidth(0.2);
            doc.rect(margem, y, largura, alturaTrecho, 'FD');
            let x = margem;
            valores.forEach((valor, coluna) => {
                doc.text(continuacao && coluna === 0 ? 'Continuação' : valor, x + 3, y + 5);
                x += colunas[coluna];
                doc.line(x, y, x, y + alturaTrecho);
            });
            if (!continuacao) {
                doc.setFontSize(7);
                doc.setTextColor(85);
                doc.text(modalidade, margem + largura - 3, y + 4.5, { align: 'right' });
                doc.setFontSize(10);
                doc.setTextColor(24);
            }
            trecho.forEach((linha, linhaIndice) => doc.text(linha, x + 3, y + espaco + linhaIndice * alturaLinha));
            y += alturaTrecho;
            restante = restante.slice(total);
            continuacao = true;
        }
    });

    const observacoes = !copia && dados.observacoesLideranca?.trim();
    if (observacoes) {
        doc.setFontSize(9);
        const linhas = doc.splitTextToSize(observacoes, largura);
        for (let indice = 0; indice < linhas.length;) {
            if (y + 17 > limite) novaPagina(false);
            doc.setFontSize(9);
            doc.setFont('helvetica', 'bold');
            doc.text(indice ? 'Observações da Liderança (continuação)' : 'Observações da Liderança', margem, y + 9);
            y += 14;
            doc.setFont('helvetica', 'normal');
            while (indice < linhas.length && y <= limite) {
                doc.text(linhas[indice++], margem, y);
                y += alturaLinha;
            }
        }
    }

    if (y + 71 > limite) novaPagina(false);
    doc.setFontSize(10);
    y += 10;
    doc.setFont('helvetica', 'bold');
    doc.text('Classificação', margem, y);
    doc.setFont('helvetica', 'normal');
    Object.entries(modeloCP.classificacoes).forEach(([valor, rotulo], indice) => {
        const x = margem + Math.floor(indice / 3) * 89;
        const linha = y + 8 + (indice % 3) * 6;
        doc.setDrawColor(75);
        doc.rect(x, linha - 3, 3.2, 3.2);
        if (valor === dados.classificacao) doc.text('X', x + 0.4, linha - 0.35);
        doc.text(rotulo, x + 6, linha);
    });

    const linhaAssinatura = y + 52;
    function assinatura(x, imagem, rotulo) {
        if (imagem) {
            const { width, height } = doc.getImageProperties(imagem);
            const escala = Math.min(64 / width, 23 / height);
            const w = width * escala;
            const h = height * escala;
            doc.addImage(imagem, 'PNG', x + (80 - w) / 2, linhaAssinatura - h - 1, w, h);
        }
        doc.line(x, linhaAssinatura, x + 80, linhaAssinatura);
        doc.text(rotulo, x + 40, linhaAssinatura + 5, { align: 'center' });
    }
    doc.setFont('helvetica', 'bold');
    assinatura(margem, copia ? null : dados.assinaturaLider, 'Assinatura da Gestão');
    assinatura(114, dados.assinaturaColaborador, 'Assinatura do Funcionário (a)');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    if (dados.dataAssinaturaLider && !copia) {
        const hora = dados.horaAssinaturaLider ? ' às ' + dados.horaAssinaturaLider : '';
        doc.text('Assinado em ' + dados.dataAssinaturaLider + hora, margem + 40, linhaAssinatura + 10, { align: 'center' });
    }
    if (dados.dataAssinaturaColaborador) {
        const hora = dados.horaAssinaturaColaborador ? ' às ' + dados.horaAssinaturaColaborador : '';
        doc.text('Assinado em ' + modeloCP.formatarData(dados.dataAssinaturaColaborador) + hora,
            154, linhaAssinatura + 10, { align: 'center' });
    }

    const paginas = doc.getNumberOfPages();
    for (let pagina = 1; pagina <= paginas; pagina++) {
        doc.setPage(pagina);
        doc.setFontSize(9);
        doc.setTextColor(80);
        doc.text(dados.protocolo, margem, 286);
        doc.text('Página ' + pagina + ' de ' + paginas, 194, 286, { align: 'right' });
    }
    return doc;
}

if (typeof module !== 'undefined') module.exports = criarPDFInstitucional;
