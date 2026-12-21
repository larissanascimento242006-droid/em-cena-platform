// EM CENA — Configuração do Supabase (frontend)
// COPIE este arquivo para `supabase.config.js` e preencha com os valores
// do painel do Supabase (Project Settings → API).
//
// SEGREDOS E SEGURANÇA:
// - Use SOMENTE a "anon public key". Ela é destinada ao frontend.
// - NUNCA use a "service_role" key aqui — ela bypassa o RLS e dá acesso total.
// - Não commite `supabase.config.js` com valores reais se o repositório for público;
//   prefira injetar os valores em tempo de deploy (GitHub Actions → Pages) ou
//   mantenha o repositório privado para esta configuração.
//
// Quando `supabase.config.js` estiver presente e preenchido, o app inicializa
// a integração Supabase. Sem ele, o app roda em modo local (dados no navegador).

window.EM_CENA_SUPABASE = {
  url: 'COLE_AQUI_A_PROJECT_URL',      // ex.: https://xxxx.supabase.co
  anonKey: 'COLE_AQUI_A_ANON_PUBLIC_KEY'
};
