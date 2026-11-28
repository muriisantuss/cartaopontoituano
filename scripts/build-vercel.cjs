const { copyFileSync, lstatSync, mkdirSync, realpathSync, rmSync } = require('node:fs');
const { dirname, join } = require('node:path');

const raiz = realpathSync(join(__dirname, '..'));
const destino = join(raiz, 'dist');
const anterior = lstatSync(destino, { throwIfNoEntry: false });
if (anterior) {
    if (!anterior.isDirectory() || anterior.isSymbolicLink() || dirname(realpathSync(destino)) !== raiz) {
        throw new Error('O diretório dist deve ficar dentro do repositório.');
    }
    rmSync(destino, { recursive: true });
}

const arquivos = [
    'index.html', 'login.html', 'dashboard.html', 'rh.html', 'style.css', 'Ituano_logo.svg',
    'script.js', 'dashboard.js', 'rh.js', 'firebase-client.js', 'cp-historico.js', 'pdf.js',
    'functions/cp-model.js'
];
for (const arquivo of arquivos) {
    const publico = join(destino, arquivo);
    mkdirSync(dirname(publico), { recursive: true });
    copyFileSync(join(raiz, arquivo), publico);
}
