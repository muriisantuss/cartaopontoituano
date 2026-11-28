const prazo = 7 * 24 * 60 * 60 * 1000;
const tabela = 'enviados';
let banco;

export function historicoValido(confirmadoEm, agora = Date.now()) {
    return Number.isFinite(confirmadoEm) && confirmadoEm + prazo > agora;
}

export function validadeHistorico(confirmadoEm) {
    return confirmadoEm + prazo;
}

function abrirBanco() {
    if (!banco) banco = new Promise((resolve, reject) => {
        const abertura = indexedDB.open('ituano-cp-historico', 1);
        abertura.onupgradeneeded = () => abertura.result.createObjectStore(tabela, { keyPath: ['conta', 'protocolo'] });
        abertura.onsuccess = () => resolve(abertura.result);
        abertura.onerror = () => reject(abertura.error);
    }).catch(erro => {
        banco = null;
        throw erro;
    });
    return banco;
}

async function atualizarBanco(operacao) {
    const db = await abrirBanco();
    const transacao = db.transaction(tabela, 'readwrite');
    return new Promise((resolve, reject) => {
        let resultado;
        transacao.oncomplete = () => resolve(resultado);
        transacao.onabort = () => reject(transacao.error ?? new Error('Histórico indisponível.'));
        operacao(transacao.objectStore(tabela), dados => { resultado = dados; });
    });
}

export function lerHistorico(conta) {
    return atualizarBanco((registros, concluir) => {
        const leitura = registros.getAll();
        leitura.onsuccess = () => {
            const disponiveis = [];
            for (const cp of leitura.result) {
                if (!historicoValido(cp.confirmadoEm)) registros.delete([cp.conta, cp.protocolo]);
                else if (cp.conta === conta) disponiveis.push(cp);
            }
            concluir(disponiveis.sort((a, b) => b.confirmadoEm - a.confirmadoEm));
        };
    });
}

export function guardarNoHistorico(conta, cp) {
    if (!historicoValido(cp.confirmadoEm)) return Promise.resolve();
    const { protocolo, colaborador, liderNome, movimentacoes, assinaturaColaborador,
        dataAssinaturaColaborador, horaAssinaturaColaborador, confirmadoEm } = cp;
    return atualizarBanco(registros => {
        const anterior = registros.get([conta, protocolo]);
        anterior.onsuccess = () => {
            if (!anterior.result || anterior.result.confirmadoEm > confirmadoEm) {
                registros.put({ conta, protocolo, colaborador, liderNome, movimentacoes, assinaturaColaborador,
                    dataAssinaturaColaborador, horaAssinaturaColaborador, confirmadoEm });
            }
        };
    });
}
