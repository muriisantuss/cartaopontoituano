const { getAuth } = require('firebase-admin/auth');
const { HttpsError } = require('firebase-functions/v2/https');

module.exports = async function executarCP(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: { status: 'INVALID_ARGUMENT', message: 'Use POST.' } });
    }
    try {
        const servicos = require('./index');
        const acao = req.query.acao;
        if (typeof acao !== 'string' || !Object.hasOwn(servicos, acao)) {
            throw new HttpsError('not-found', 'Operação do C.P. indisponível.');
        }
        const corpo = req.body;
        if (req.headers['content-type']?.split(';')[0] !== 'application/json' || !corpo ||
            !Object.hasOwn(corpo, 'data') || Object.keys(corpo).length !== 1) {
            throw new HttpsError('invalid-argument', 'Envie os dados do C.P. em JSON.');
        }
        let auth;
        if (req.headers.authorization !== undefined) {
            const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization)?.[1];
            if (!token) throw new HttpsError('unauthenticated', 'Entre novamente para continuar.');
            try {
                const verificado = await getAuth().verifyIdToken(token);
                auth = { uid: verificado.uid, token: verificado };
            } catch {
                throw new HttpsError('unauthenticated', 'Entre novamente para continuar.');
            }
        }
        const result = await servicos[acao].run({ data: corpo.data, auth });
        return res.status(200).json({ result });
    } catch (erro) {
        if (erro instanceof HttpsError) return res.status(erro.httpErrorCode.status).json({ error: erro.toJSON() });
        if (Number(erro.code) === 8) {
            const quota = new HttpsError('resource-exhausted', 'O limite de uso do banco foi atingido. Tente novamente mais tarde.');
            return res.status(quota.httpErrorCode.status).json({ error: quota.toJSON() });
        }
        console.error('Falha na operação do C.P.', erro.code || erro.name);
        const interno = new HttpsError('internal', 'Não foi possível concluir a operação.');
        return res.status(500).json({ error: interno.toJSON() });
    }
};
