const { createHash, randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { jsPDF } = require('jspdf');
const { PNG } = require('pngjs');
const CP = require('./cp-model');
const criarPDF = require('./cp-pdf');

initializeApp();
const db = getFirestore();
const comunicados = db.collection('comunicados');
const lideres = db.collection('lideres');
const recibos = db.collection('recibosComunicados');
const entregas = db.collection('entregasRH');
const perfisRH = db.collection('rh');
const exclusoes = db.collection('exclusoesComunicados');
const escudo = new Uint8Array(readFileSync(join(__dirname, 'ituano-escudo.png')));
const formatoChave = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const limiteMovimentacoesAnterior = 50;
const opcoes = { region: 'us-central1', maxInstances: 10 };

function exigirUID(requisicao) {
    if (!requisicao.auth?.uid) throw new HttpsError('unauthenticated', 'Sua sessão expirou.');
    return requisicao.auth.uid;
}

function perfilValido(perfil) {
    return typeof perfil?.nome === 'string' && perfil.nome.trim().length > 0 &&
        perfil.nome.length <= 200 && perfil.ativo !== false;
}

function hash(valor) {
    return createHash('sha256').update(valor).digest('hex');
}

function referenciaRecibo(requisicao) {
    const { chave, segredoEnvio } = requisicao.data ?? {};
    if (typeof chave !== 'string' || !formatoChave.test(chave)) {
        throw new HttpsError('invalid-argument', 'Identificação de envio inválida.');
    }
    if (segredoEnvio !== undefined) {
        if (typeof segredoEnvio !== 'string' || !formatoChave.test(segredoEnvio) || segredoEnvio === chave) {
            throw new HttpsError('invalid-argument', 'Identificação de envio inválida.');
        }
        return recibos.doc(hash(JSON.stringify(['manual', segredoEnvio, chave])));
    }
    return recibos.doc(hash(JSON.stringify([exigirUID(requisicao), chave])));
}

function documentoCP(id) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9]{20}$/.test(id)) {
        throw new HttpsError('invalid-argument', 'Identificação do C.P. inválida.');
    }
    return comunicados.doc(id);
}

function validarAssinatura(imagem) {
    const prefixo = 'data:image/png;base64,';
    try {
        if (typeof imagem !== 'string' || imagem.length > CP.limiteAssinatura || !imagem.startsWith(prefixo)) {
            throw new Error();
        }
        const bytes = Buffer.from(imagem.slice(prefixo.length), 'base64');
        if (bytes.length < 33 || bytes.toString('base64') !== imagem.slice(prefixo.length) ||
            bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
            bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR' ||
            bytes.readUInt32BE(16) > CP.resolucaoAssinatura.largura ||
            bytes.readUInt32BE(20) > CP.resolucaoAssinatura.altura) {
            throw new Error();
        }
        const { data } = PNG.sync.read(bytes);
        if (!data.some((valor, indice) => indice % 4 === 3 && valor > 0 && data[indice - 3] < 230)) {
            throw new Error();
        }
    } catch {
        throw new HttpsError('invalid-argument', 'Refaça a assinatura e tente novamente.');
    }
    return imagem;
}

function prepararComunicado(dados) {
    const { colaborador, liderUid, tipoComunicado, movimentacoes, assinaturaColaborador,
        dataAssinaturaColaborador, horaAssinaturaColaborador } = dados ?? {};
    if (typeof colaborador !== 'string' || !colaborador.trim() || colaborador.length > 200 ||
        typeof liderUid !== 'string' || !liderUid || liderUid.length > 128 || liderUid.includes('/') ||
        (tipoComunicado !== undefined && !['ajuste_ponto', 'outro'].includes(tipoComunicado)) ||
        !Array.isArray(movimentacoes) || !movimentacoes.length || movimentacoes.length > limiteMovimentacoesAnterior) {
        throw new HttpsError('invalid-argument', 'Confira o colaborador, o líder e as movimentações.');
    }
    if (typeof assinaturaColaborador !== 'string' || assinaturaColaborador.length > CP.limiteAssinatura) {
        throw new HttpsError('invalid-argument', 'Refaça a assinatura e tente novamente.');
    }
    const itens = movimentacoes.map((item, indice) => {
        const { data, entrada, saida, motivo, modalidade, homeOffice } = item ?? {};
        if (typeof data !== 'string' || data.length > 10 || typeof entrada !== 'string' || entrada.length > 5 ||
            typeof saida !== 'string' || saida.length > 5 || typeof motivo !== 'string' || motivo.length > CP.limiteMotivo) {
            throw new HttpsError('invalid-argument', 'Confira os dados da movimentação ' + (indice + 1) + '.');
        }
        if ((modalidade !== undefined && modalidade !== 'banco_parcial' && !Object.hasOwn(CP.modalidades, modalidade)) ||
            (homeOffice !== undefined && typeof homeOffice !== 'boolean')) {
            throw new HttpsError('invalid-argument', 'Confira a modalidade da movimentação ' + (indice + 1) + '.');
        }
        return { data, entrada, saida, motivo: motivo.trim(),
            ...(modalidade !== undefined ? { modalidade } : {}),
            ...(homeOffice !== undefined ? { homeOffice } : {}) };
    });
    return { colaborador: colaborador.trim(), liderUid,
        ...(tipoComunicado !== undefined ? { tipoComunicado } : {}),
        movimentacoes: itens, assinaturaColaborador,
        ...(dataAssinaturaColaborador !== undefined ? { dataAssinaturaColaborador } : {}),
        ...(horaAssinaturaColaborador !== undefined ? { horaAssinaturaColaborador } : {}) };
}

exports.configuracaoCP = onCall(opcoes, async requisicao => {
    const uid = requisicao.auth?.uid;
    const temConta = uid && requisicao.auth.token.firebase?.sign_in_provider !== 'anonymous';
    const [diretorio, perfil] = await Promise.all([
        lideres.get(),
        temConta ? db.collection('colaboradores').doc(uid).get() : null
    ]);
    const lideresAtivos = diretorio.docs
        .filter(documento => perfilValido(documento.data()))
        .map(documento => ({ uid: documento.id, nome: documento.get('nome') }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const nome = perfil?.get('nome');
    return { lideres: lideresAtivos, colaborador: typeof nome === 'string' ? nome.trim().slice(0, 200) : '' };
});

exports.registrarCP = onCall(opcoes, async requisicao => {
    const recibo = referenciaRecibo(requisicao);
    const dados = prepararComunicado(requisicao.data?.comunicado);
    const conteudo = hash(JSON.stringify(dados));
    const registro = comunicados.doc();
    const agora = new Date();
    const ano = new Intl.DateTimeFormat('pt-BR', { year: 'numeric', timeZone: 'America/Sao_Paulo' }).format(agora);
    const protocolo = 'CP-' + ano + '-' + registro.id;
    return db.runTransaction(async transacao => {
        const anterior = (await transacao.get(recibo)).data();
        if (anterior) {
            if (anterior.conteudo !== conteudo) {
                throw new HttpsError('already-exists', 'Esta identificação já foi usada para outro conteúdo.');
            }
            return { protocolo: anterior.protocolo, registradoEm: anterior.criadoEm?.toMillis() ?? null };
        }
        if (dados.movimentacoes.length > CP.limiteMovimentacoes) {
            throw new HttpsError('invalid-argument', 'O limite é de ' + CP.limiteMovimentacoes +
                ' movimentações por C.P. Crie um C.P. separado para as demais.');
        }
        const minimo = CP.dataMinima(agora);
        for (const [indice, item] of dados.movimentacoes.entries()) {
            const erro = CP.erroMovimentacao(item, minimo);
            if (erro) throw new HttpsError('invalid-argument', 'Movimentação ' + (indice + 1) + '. ' + erro);
        }
        const formatoAtual = dados.movimentacoes.some(item => item.modalidade !== undefined || item.homeOffice !== undefined);
        if ((formatoAtual || dados.dataAssinaturaColaborador !== undefined) && (!CP.dataValida(dados.dataAssinaturaColaborador) ||
            dados.dataAssinaturaColaborador > CP.dataSaoPaulo(agora))) {
            throw new HttpsError('invalid-argument', 'Confira a data da assinatura do colaborador.');
        }
        if (dados.horaAssinaturaColaborador !== undefined &&
            (!dados.dataAssinaturaColaborador || typeof dados.horaAssinaturaColaborador !== 'string' ||
                !CP.horaValida(dados.horaAssinaturaColaborador))) {
            throw new HttpsError('invalid-argument', 'Confira o horário da assinatura do colaborador.');
        }
        validarAssinatura(dados.assinaturaColaborador);
        const lider = (await transacao.get(lideres.doc(dados.liderUid))).data();
        if (!perfilValido(lider)) throw new HttpsError('failed-precondition', 'Selecione um líder ativo.');
        const movimentacoes = CP.ordenar(dados.movimentacoes);
        // A chave antiga continua no hash dos recibos, mas não integra novos C.P.s.
        const { tipoComunicado, ...campos } = dados;
        transacao.create(registro, {
            ...campos, movimentacoes, liderNome: lider.nome.trim(), colaboradorUid: requisicao.auth?.uid ?? null, versaoSchema: 2,
            status: 'pendente', protocolo, pdfVersao: 2, criadoEm: FieldValue.serverTimestamp()
        });
        transacao.create(recibo, { conteudo, protocolo, criadoEm: FieldValue.serverTimestamp() });
        return { protocolo, registradoEm: agora.getTime() };
    });
});

exports.confirmarEnvioCP = onCall(opcoes, async requisicao => {
    const recibo = referenciaRecibo(requisicao);
    const dados = (await recibo.get()).data();
    return { protocolo: dados?.protocolo ?? null, registradoEm: dados?.criadoEm?.toMillis() ?? null };
});

function verificarResponsavel(dados, uid) {
    if (dados?.versaoSchema !== 2 || dados.liderUid !== uid) {
        throw new HttpsError('permission-denied', 'Este C.P. está fora da sua fila.');
    }
}

function arquivoPDF(caminho) {
    const bucket = process.env.CP_PDF_BUCKET ||
        (process.env.FIREBASE_STORAGE_EMULATOR_HOST && process.env.GCLOUD_PROJECT + '.appspot.com');
    if (!bucket) throw new HttpsError('failed-precondition', 'O armazenamento privado de PDFs precisa ser configurado.');
    return getStorage().bucket(bucket).file(caminho);
}

exports.gerirCP = onCall(opcoes, async requisicao => {
    const uid = exigirUID(requisicao);
    const { id, acao, assinatura, classificacao, aprovacaoId, observacoesLideranca = '' } = requisicao.data ?? {};
    const ref = documentoCP(id);
    const assinadaEm = new Date();
    if (acao === 'assinar') {
        if (typeof classificacao !== 'string' || (classificacao !== '' && !Object.hasOwn(CP.classificacoes, classificacao))) {
            throw new HttpsError('invalid-argument', 'Selecione a classificação.');
        }
        if (typeof observacoesLideranca !== 'string' || observacoesLideranca.length > CP.limiteObservacoes) {
            throw new HttpsError('invalid-argument', 'Use até ' + CP.limiteObservacoes + ' caracteres nas observações.');
        }
        validarAssinatura(assinatura);
    }
    const resultado = await db.runTransaction(async transacao => {
        const dados = (await transacao.get(ref)).data();
        verificarResponsavel(dados, uid);
        if (acao === 'assinar' && ['pendente', 'devolvido'].includes(dados.status)) {
            const novaAprovacao = randomUUID();
            transacao.update(ref, {
                status: 'assinado', assinaturaLider: assinatura,
                classificacao: CP.classificacaoAutomatica(dados.movimentacoes) || classificacao, aprovacaoId: novaAprovacao,
                dataAssinaturaLider: CP.formatarData(CP.dataSaoPaulo(assinadaEm)),
                horaAssinaturaLider: CP.horaSaoPaulo(assinadaEm),
                observacoesLideranca: observacoesLideranca.trim() || FieldValue.delete(),
                pdfReferencia: FieldValue.delete()
            });
            return { aprovacaoId: novaAprovacao };
        }
        if (acao === 'remover-assinatura' && dados.status === 'assinado' && dados.aprovacaoId === aprovacaoId) {
            transacao.update(ref, {
                status: dados.ultimaDevolucao ? 'devolvido' : 'pendente',
                assinaturaLider: FieldValue.delete(), classificacao: FieldValue.delete(),
                dataAssinaturaLider: FieldValue.delete(), horaAssinaturaLider: FieldValue.delete(),
                observacoesLideranca: FieldValue.delete(), aprovacaoId: FieldValue.delete(), pdfReferencia: FieldValue.delete()
            });
            return { remover: dados.pdfReferencia };
        }
        if (acao === 'excluir' && !dados.versaoEncaminhada && dados.status === 'pendente' &&
            dados.status === requisicao.data.status && (dados.aprovacaoId ?? null) === (aprovacaoId ?? null)) {
            transacao.delete(ref);
            return { remover: dados.pdfReferencia };
        }
        throw new HttpsError('failed-precondition', 'O comunicado mudou de estado.');
    });
    if (resultado.remover) {
        try {
            await arquivoPDF(resultado.remover).delete({ ignoreNotFound: true });
        } catch (erro) {
            console.error('Falha ao remover PDF', erro.code);
        }
    }
    return { aprovacaoId: resultado.aprovacaoId ?? null };
});

exports.excluirEnviadoCP = onCall(opcoes, async requisicao => {
    const uid = exigirUID(requisicao);
    const { id, status, aprovacaoId = null } = requisicao.data ?? {};
    if (typeof id !== 'string' || !id || id.length > 1500 || /\/|^\.{1,2}$|^__.*__$/.test(id)) {
        throw new HttpsError('invalid-argument', 'Identificação do C.P. inválida.');
    }
    const ref = comunicados.doc(id);
    const caixa = entregas.doc(id);
    const auditoria = exclusoes.doc(id);
    return db.runTransaction(async t => {
        const [registro, perfilLider, entrega, evento] = await t.getAll(ref, lideres.doc(uid), caixa, auditoria);
        const cp = registro.data();
        const perfil = perfilLider.data();
        if (!cp || (cp.versaoSchema === 2 ? cp.liderUid !== uid :
            typeof perfil?.nome !== 'string' || !perfil.nome.trim() || (cp.lider !== perfil.nome &&
                !(Array.isArray(perfil.nomesAnteriores) && perfil.nomesAnteriores.includes(cp.lider))))) {
            throw new HttpsError('permission-denied', 'Este C.P. está fora da sua fila.');
        }
        if (cp.status === 'excluido' && evento.exists) return { excluido: true };
        if (!['enviado', 'encaminhado'].includes(cp.status) || cp.status !== status ||
            (cp.aprovacaoId ?? null) !== aprovacaoId) {
            throw new HttpsError('failed-precondition', 'O comunicado mudou. Atualize a lista de Enviados.');
        }
        if (cp.status === 'encaminhado' && (!entrega.exists || entrega.get('aprovacaoId') !== cp.aprovacaoId)) {
            const arquivo = await t.get(versaoCP(ref, cp.aprovacaoId));
            if (entrega.exists || !arquivo.get('exclusaoLixeiraRH')) {
                throw new HttpsError('failed-precondition', 'O registro de encaminhamento está indisponível.');
            }
        }
        const agora = FieldValue.serverTimestamp();
        const exclusao = { por: uid, nome: perfil?.nome ?? cp.liderNome ?? cp.lider, em: agora,
            statusAnterior: cp.status, protocolo: cp.protocolo ?? null, aprovacaoId,
            encaminhamento: cp.versaoEncaminhada ?? null };
        t.create(auditoria, { ...exclusao, comunicadoId: id });
        t.update(ref, { status: 'excluido', exclusaoGestao: exclusao });
        if (entrega.exists) t.update(caixa, { status: 'excluido', exclusaoGestao: exclusao, atualizadoEm: agora });
        return { excluido: true };
    });
});

function verificarAprovacao(dados, uid, aprovacaoId) {
    verificarResponsavel(dados, uid);
    if (!['assinado', 'enviado', 'encaminhado'].includes(dados.status) || !dados.aprovacaoId ||
        (aprovacaoId && dados.aprovacaoId !== aprovacaoId)) {
        throw new HttpsError('failed-precondition', 'A aprovação deste C.P. mudou.');
    }
}

exports.obterPdfCP = onCall(opcoes, async requisicao => {
    const uid = exigirUID(requisicao);
    const ref = documentoCP(requisicao.data?.id);
    const dados = (await ref.get()).data();
    verificarAprovacao(dados, uid, requisicao.data?.aprovacaoId);
    const caminho = await prepararPdf(ref, dados, uid);
    if (requisicao.data?.somentePreparar === true) return { pronto: true };
    const [bytes] = await arquivoPDF(caminho).download();
    verificarAprovacao((await ref.get()).data(), uid, dados.aprovacaoId);
    return { arquivo: bytes.toString('base64') };
});

async function prepararPdf(ref, dados, uid) {
    if (dados.pdfReferencia) return dados.pdfReferencia;
    const caminho = 'pdfs-comunicados/' + ref.id + '/' + dados.aprovacaoId + '.pdf';
    const arquivo = arquivoPDF(caminho);
    const pdf = criarPDF(jsPDF, escudo, { ...dados,
        assinaturaColaborador: recortarAssinatura(dados.assinaturaColaborador),
        assinaturaLider: recortarAssinatura(dados.assinaturaLider)
    });
    const bytes = Buffer.from(pdf.output('arraybuffer'));
    try {
        await arquivo.save(bytes, {
            resumable: false, preconditionOpts: { ifGenerationMatch: 0 },
            metadata: { contentType: 'application/pdf', cacheControl: 'private, no-store' }
        });
    } catch (erro) {
        if (Number(erro.code) !== 412) throw erro;
    }
    const publicado = await db.runTransaction(async transacao => {
        const atual = (await transacao.get(ref)).data();
        if (atual?.aprovacaoId !== dados.aprovacaoId || atual.liderUid !== uid) {
            // Uma devolução concorrente pode ter consolidado a versão no histórico.
            return (await transacao.get(ref.collection('encaminhamentos').doc(dados.aprovacaoId))).exists;
        }
        if (!atual.pdfReferencia) transacao.update(ref, { pdfReferencia: caminho });
        return true;
    });
    if (!publicado) {
        await arquivo.delete({ ignoreNotFound: true });
        throw new HttpsError('failed-precondition', 'A aprovação deste C.P. mudou.');
    }
    return caminho;
}

function recortarAssinatura(assinatura) {
    if (!assinatura) return assinatura;
    try {
        const imagem = PNG.sync.read(Buffer.from(assinatura.slice('data:image/png;base64,'.length), 'base64'));
        const limites = CP.limitesAssinatura(imagem.data, imagem.width, imagem.height);
        if (!limites || (limites.w === imagem.width && limites.h === imagem.height)) return assinatura;
        const { x, y, w, h } = limites;
        const recorte = new PNG({ width: w, height: h });
        PNG.bitblt(imagem, recorte, x, y, w, h, 0, 0);
        return 'data:image/png;base64,' + PNG.sync.write(recorte).toString('base64');
    } catch {
        return assinatura;
    }
}

function versaoCP(ref, aprovacaoId) {
    if (typeof aprovacaoId !== 'string' || !formatoChave.test(aprovacaoId)) {
        throw new HttpsError('invalid-argument', 'Versão do C.P. inválida.');
    }
    return ref.collection('encaminhamentos').doc(aprovacaoId);
}

async function exigirRH(requisicao) {
    const uid = exigirUID(requisicao);
    const perfil = (await perfisRH.doc(uid).get()).data();
    if (perfil?.ativo !== true) throw new HttpsError('permission-denied', 'Acesso reservado ao RH.');
    return { uid, nome: typeof perfil.nome === 'string' ? perfil.nome : uid };
}

exports.encaminharCP = onCall(opcoes, async requisicao => {
    const uid = exigirUID(requisicao);
    const { id, aprovacaoId } = requisicao.data ?? {};
    const ref = documentoCP(id);
    const versao = versaoCP(ref, aprovacaoId);
    const caixa = entregas.doc(id);
    const [registro, anterior] = await Promise.all([ref.get(), versao.get()]);
    const dados = registro.data();
    verificarResponsavel(dados, uid);
    if (anterior.exists) return { versao: anterior.get('numero'), protocolo: dados.protocolo };
    verificarAprovacao(dados, uid, aprovacaoId);
    await prepararPdf(ref, dados, uid);

    return db.runTransaction(async t => {
        const [atual, jaEnviado] = await t.getAll(ref, versao);
        const cp = atual.data();
        verificarResponsavel(cp, uid);
        if (jaEnviado.exists) return { versao: jaEnviado.get('numero'), protocolo: cp.protocolo };
        if (cp.status !== 'assinado' || cp.aprovacaoId !== aprovacaoId || !cp.pdfReferencia) {
            throw new HttpsError('failed-precondition', 'A aprovação deste C.P. mudou.');
        }
        const numero = (cp.versaoEncaminhada ?? 0) + 1;
        const agora = FieldValue.serverTimestamp();
        const primeiroEncaminhamento = cp.primeiroEncaminhamento ?? agora;
        t.create(versao, { numero, encaminhadoPor: uid, encaminhadoEm: agora, pdfReferencia: cp.pdfReferencia,
            protocolo: cp.protocolo, classificacao: cp.classificacao ?? '', dados: cp });
        t.update(ref, { status: 'encaminhado', versaoEncaminhada: numero, primeiroEncaminhamento });
        t.set(caixa, { protocolo: cp.protocolo, colaborador: cp.colaborador, liderUid: uid, liderNome: cp.liderNome,
            status: 'encaminhado', aprovacaoId, versao: numero, classificacao: cp.classificacao ?? '',
            primeiroEncaminhamento, encaminhadoEm: agora, atualizadoEm: agora, ultimaDevolucao: cp.ultimaDevolucao ?? null,
            busca: CP.dadosBusca(cp) });
        return { versao: numero, protocolo: cp.protocolo };
    });
});

exports.organizarEncaminhamentoRH = onCall(opcoes, async requisicao => {
    const rh = await exigirRH(requisicao);
    const { id, aprovacaoId, acao } = requisicao.data ?? {};
    const caixa = entregas.doc(documentoCP(id).id);
    const versao = versaoCP(comunicados.doc(id), aprovacaoId);
    const acoes = ['visto', 'nao-visto', 'impresso', 'desmarcar-impresso', 'lixeira', 'restaurar'];
    if (!acoes.includes(acao)) throw new HttpsError('invalid-argument', 'Ação de organização inválida.');
    return db.runTransaction(async t => {
        const [entrega, arquivo, perfil] = await t.getAll(caixa, versao, perfisRH.doc(rh.uid));
        if (perfil.get('ativo') !== true) throw new HttpsError('permission-denied', 'Acesso reservado ao RH.');
        if (!arquivo.exists || entrega.get('aprovacaoId') !== aprovacaoId) {
            throw new HttpsError('failed-precondition', 'O encaminhamento mudou. Atualize a lista.');
        }
        const atual = entrega.get('controleRH') ?? {};
        const registro = { por: rh.uid, nome: rh.nome, em: FieldValue.serverTimestamp() };
        let mudancas = {};
        if (acao === 'lixeira') {
            if (!atual.lixeira) mudancas = { 'controleRH.lixeira': registro };
        } else if (acao === 'restaurar') {
            if (atual.lixeira) mudancas = {
                'controleRH.lixeira': FieldValue.delete(), 'controleRH.ultimaIdaLixeira': atual.lixeira,
                'controleRH.restaurado': registro
            };
        } else {
            if (atual.lixeira) throw new HttpsError('failed-precondition', 'Restaure o C.P. da lixeira antes de organizá-lo.');
            if (acao === 'visto' && !atual.visto) mudancas = { 'controleRH.visto': registro };
            if (acao === 'nao-visto' && atual.visto) mudancas = { 'controleRH.visto': FieldValue.delete() };
            if (acao === 'impresso' && !atual.impresso) mudancas = {
                'controleRH.impresso': registro, ...(!atual.visto ? { 'controleRH.visto': registro } : {})
            };
            if (acao === 'desmarcar-impresso' && atual.impresso) mudancas = { 'controleRH.impresso': FieldValue.delete() };
        }
        if (Object.keys(mudancas).length) {
            t.update(caixa, mudancas);
            t.update(versao, mudancas);
        }
        return { ok: true };
    });
});

exports.excluirDaLixeiraRH = onCall(opcoes, async requisicao => {
    const rh = await exigirRH(requisicao);
    const itens = requisicao.data?.itens;
    if (!Array.isArray(itens) || !itens.length || itens.length > 25) {
        throw new HttpsError('invalid-argument', 'Selecione de 1 a 25 C.P.s por operação.');
    }
    const alvos = itens.map(item => {
        const cp = documentoCP(item?.id);
        const { segundos, nanos } = item.lixeiraEm ?? {};
        if (!Number.isSafeInteger(segundos) || segundos <= 0 ||
            !Number.isInteger(nanos) || nanos < 0 || nanos >= 1e9) {
            throw new HttpsError('invalid-argument', 'A data da lixeira é inválida.');
        }
        return { aprovacaoId: item.aprovacaoId, segundos, nanos, caixa: entregas.doc(cp.id),
            arquivo: versaoCP(cp, item.aprovacaoId) };
    });
    if (new Set(alvos.map(alvo => alvo.caixa.id)).size !== alvos.length) {
        throw new HttpsError('invalid-argument', 'Há C.P.s duplicados na seleção.');
    }
    return db.runTransaction(async t => {
        const [perfil, ...documentos] = await t.getAll(perfisRH.doc(rh.uid),
            ...alvos.flatMap(alvo => [alvo.caixa, alvo.arquivo]));
        if (perfil.get('ativo') !== true) throw new HttpsError('permission-denied', 'Acesso reservado ao RH.');
        const mudancas = alvos.filter(({ aprovacaoId, segundos, nanos }, indice) => {
            const caixa = documentos[indice * 2];
            const arquivo = documentos[indice * 2 + 1];
            if (arquivo.get('exclusaoLixeiraRH')) return false;
            const quando = caixa.get('controleRH.lixeira.em');
            if (!arquivo.exists || caixa.get('aprovacaoId') !== aprovacaoId ||
                quando?.seconds !== segundos || quando.nanoseconds !== nanos) {
                throw new HttpsError('failed-precondition', 'A lixeira mudou. Atualize a seleção antes de excluir.');
            }
            return true;
        });
        const registro = { por: rh.uid, nome: rh.nome, em: FieldValue.serverTimestamp() };
        for (const { caixa, arquivo } of mudancas) {
            t.update(arquivo, { exclusaoLixeiraRH: registro });
            t.delete(caixa);
        }
        return { excluidos: alvos.length };
    });
});

exports.buscaEncaminhamentosRH = onCall(opcoes, async requisicao => {
    await exigirRH(requisicao);
    const ids = requisicao.data?.ids;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 25) {
        throw new HttpsError('invalid-argument', 'Selecione até 25 encaminhamentos.');
    }
    const docs = await db.getAll(...[...new Set(ids)].map(id => entregas.doc(documentoCP(id).id)));
    const buscas = await Promise.all(docs.filter(doc => doc.exists).map(async doc => {
        const dados = doc.get('busca') ?? CP.dadosBusca((await versaoCP(comunicados.doc(doc.id),
            doc.get('aprovacaoId')).get()).get('dados') ?? {});
        return { id: doc.id, aprovacaoId: doc.get('aprovacaoId'), dados };
    }));
    return buscas;
});

exports.devolverCP = onCall(opcoes, async requisicao => {
    const rh = await exigirRH(requisicao);
    const { id, aprovacaoId, motivo } = requisicao.data ?? {};
    if (typeof motivo !== 'string' || !motivo.trim() || motivo.trim().length > 1000) {
        throw new HttpsError('invalid-argument', 'Informe o motivo da devolução (até 1.000 caracteres).');
    }
    const ref = documentoCP(id);
    const versao = versaoCP(ref, aprovacaoId);
    const caixa = entregas.doc(id);
    return db.runTransaction(async t => {
        const [registro, arquivo, entrega, perfil] = await t.getAll(ref, versao, caixa, perfisRH.doc(rh.uid));
        if (perfil.get('ativo') !== true) throw new HttpsError('permission-denied', 'Acesso reservado ao RH.');
        if (!arquivo.exists || !entrega.exists) throw new HttpsError('not-found', 'Encaminhamento não encontrado.');
        if (arquivo.get('devolucao')) return { devolvido: true };
        if (entrega.get('controleRH.lixeira')) throw new HttpsError('failed-precondition', 'Restaure o C.P. da lixeira antes de devolvê-lo.');
        if (registro.get('status') !== 'encaminhado' || entrega.get('aprovacaoId') !== aprovacaoId) {
            throw new HttpsError('failed-precondition', 'O encaminhamento mudou. Atualize a lista.');
        }
        const agora = FieldValue.serverTimestamp();
        const devolucao = { motivo: motivo.trim(), por: rh.uid, nome: rh.nome, em: agora };
        t.update(versao, { devolucao });
        t.update(ref, { status: 'devolvido', ultimaDevolucao: devolucao });
        t.update(caixa, { status: 'devolvido', ultimaDevolucao: devolucao, atualizadoEm: agora });
        return { devolvido: true };
    });
});

async function arquivoEncaminhado(requisicao) {
    const uid = exigirUID(requisicao);
    const ref = documentoCP(requisicao.data?.id);
    const [cp, perfil, caixa] = await Promise.all([ref.get(), perfisRH.doc(uid).get(), entregas.doc(ref.id).get()]);
    const ehLider = cp.get('liderUid') === uid;
    if (!ehLider && (perfil.get('ativo') !== true || !caixa.exists)) {
        throw new HttpsError('permission-denied', 'Acesso restrito ao RH e ao líder responsável.');
    }
    return { ref, ehLider };
}

exports.historicoCP = onCall(opcoes, async requisicao => {
    const { ref, ehLider } = await arquivoEncaminhado(requisicao);
    const registros = await ref.collection('encaminhamentos')
        .select('numero', 'encaminhadoEm', 'devolucao', 'exclusaoLixeiraRH').get();
    return registros.docs.filter(doc => ehLider || !doc.get('exclusaoLixeiraRH')).map(doc => {
        const { numero, encaminhadoEm, devolucao } = doc.data();
        return { aprovacaoId: doc.id, numero, encaminhadoEm: encaminhadoEm.toMillis(),
            devolucao: devolucao ? { motivo: devolucao.motivo, nome: devolucao.nome, em: devolucao.em.toMillis() } : null };
    }).sort((a, b) => b.numero - a.numero);
});

exports.pdfEncaminhadoCP = onCall(opcoes, async requisicao => {
    const { ref, ehLider } = await arquivoEncaminhado(requisicao);
    const versao = (await versaoCP(ref, requisicao.data?.aprovacaoId).get()).data();
    if (!versao || (!ehLider && versao.exclusaoLixeiraRH)) {
        throw new HttpsError('not-found', 'Versão indisponível.');
    }
    const [bytes] = await arquivoPDF(versao.pdfReferencia).download();
    return { arquivo: bytes.toString('base64') };
});
