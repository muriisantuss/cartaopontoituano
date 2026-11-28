const { getApp, getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

function conectarFirestore() {
    const projectId = process.env.GCP_PROJECT_ID || process.env.GCLOUD_PROJECT;
    const app = getApps().length ? getApp() : initializeApp(projectId ? { projectId } : undefined);
    if (process.env.VERCEL !== '1') return getFirestore(app);

    const { Firestore } = require('@google-cloud/firestore');
    const { GoogleAuth, ExternalAccountClient } = require('google-auth-library');
    const { getVercelOidcToken } = require('@vercel/oidc');
    const { GCP_PROJECT_NUMBER, GCP_WORKLOAD_IDENTITY_POOL_ID, GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID,
        GCP_SERVICE_ACCOUNT_EMAIL } = process.env;
    if (!projectId || !GCP_PROJECT_NUMBER || !GCP_WORKLOAD_IDENTITY_POOL_ID ||
        !GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID || !GCP_SERVICE_ACCOUNT_EMAIL) {
        throw new Error('Configure a identidade da Vercel para acessar o Firestore.');
    }
    const provedor = '//iam.googleapis.com/projects/' + GCP_PROJECT_NUMBER + '/locations/global/workloadIdentityPools/' +
        GCP_WORKLOAD_IDENTITY_POOL_ID + '/providers/' + GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID;
    const authClient = ExternalAccountClient.fromJSON({
        type: 'external_account',
        audience: provedor,
        subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
        token_url: 'https://sts.googleapis.com/v1/token',
        service_account_impersonation_url: 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
            GCP_SERVICE_ACCOUNT_EMAIL + ':generateAccessToken',
        subject_token_supplier: { getSubjectToken: () => getVercelOidcToken() }
    });
    return new Firestore({ projectId, preferRest: true, auth: new GoogleAuth({ projectId, authClient }) });
}

module.exports = { conectarFirestore };
