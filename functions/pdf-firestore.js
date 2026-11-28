const { HttpsError } = require('firebase-functions/v2/https');

const tamanhoParte = 768 * 1024;
const maximoPartes = 4;

function partesPDF(ref, quantidade) {
    return Array.from({ length: quantidade }, (_, indice) => ref.collection('partesPDF').doc(String(indice)));
}

function gravarPDF(transacao, ref, bytes) {
    if (bytes.length > tamanhoParte * maximoPartes) {
        throw new HttpsError('resource-exhausted', 'O PDF excedeu o limite de tamanho.');
    }
    if (bytes.length <= tamanhoParte) {
        transacao.create(ref, { bytes, quantidade: 0 });
        return;
    }
    const quantidade = Math.ceil(bytes.length / tamanhoParte);
    transacao.create(ref, { quantidade });
    partesPDF(ref, quantidade).forEach((parte, indice) => {
        transacao.create(parte, { bytes: bytes.subarray(indice * tamanhoParte, (indice + 1) * tamanhoParte) });
    });
}

async function lerPDF(ref) {
    const pdf = (await ref.get()).data();
    if (!pdf) throw new HttpsError('not-found', 'PDF arquivado indisponível.');
    if (!pdf.quantidade) return pdf.bytes;
    const partes = await ref.firestore.getAll(...partesPDF(ref, pdf.quantidade));
    if (partes.some(parte => !parte.exists)) throw new HttpsError('not-found', 'PDF arquivado incompleto.');
    return Buffer.concat(partes.map(parte => parte.get('bytes')));
}

async function excluirPDF(transacao, ref) {
    const pdf = (await transacao.get(ref)).data();
    if (!pdf) return;
    for (const parte of partesPDF(ref, pdf.quantidade)) transacao.delete(parte);
    transacao.delete(ref);
}

module.exports = { gravarPDF, lerPDF, excluirPDF };
