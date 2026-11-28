import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-app.js';
import { connectAuthEmulator, getAuth } from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-auth.js';
import { connectFirestoreEmulator, getFirestore } from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-firestore.js';
import { connectFunctionsEmulator, getFunctions, httpsCallable, httpsCallableFromURL } from 'https://www.gstatic.com/firebasejs/12.9.0/firebase-functions.js';

const ambienteLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
const emuladores = ambienteLocal && new URLSearchParams(location.search).get('emuladores') !== '0';
const app = initializeApp(emuladores ? {
    apiKey: 'demo-ituano-cp', projectId: 'demo-ituano-cp', authDomain: 'localhost'
} : {
    apiKey: 'AIzaSyDNAbGdw3dEcMKwhVpmuHFQRDRcNzUukt4',
    authDomain: 'cp-digital-ituano.firebaseapp.com',
    projectId: 'cp-digital-ituano',
    messagingSenderId: '55279662139',
    appId: '1:55279662139:web:d20a99e015631a45e0d81e'
});

export const auth = getAuth(app);
export const db = getFirestore(app);
const functions = getFunctions(app, 'us-central1');
if (emuladores) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

export function paginaFirebase(destino) {
    return ambienteLocal && !emuladores ? destino + '?emuladores=0' : destino;
}

export { emuladores };

export async function chamar(nome, dados = {}, timeout = 20000) {
    const operacao = emuladores ? httpsCallable(functions, nome, { timeout }) :
        httpsCallableFromURL(functions, new URL('/api/cp/' + nome, location.origin).href, { timeout });
    const resposta = await operacao(dados);
    return resposta.data;
}
