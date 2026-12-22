'use strict';

// ---------- Utilidades ----------
function escapeHtml(valor){
  return String(valor ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}
function toISODate(d){
  const y=d.getFullYear(), m=String(d.getMonth()+1).padStart(2,'0'), day=String(d.getDate()).padStart(2,'0');
  return y+'-'+m+'-'+day;
}

// ---------- Supabase: inicialização ----------
const supabaseCfg = window.EM_CENA_SUPABASE || null;
let supabaseClient = null;
let modoRemoto = false;

async function initSupabase(){
  if (!supabaseCfg || !supabaseCfg.url || !supabaseCfg.anonKey) return null;
  if (!window.supabase) throw new Error('Biblioteca do Supabase não foi inicializada.');
  supabaseClient = window.supabase.createClient(supabaseCfg.url, supabaseCfg.anonKey);
  return supabaseClient;
}

// ---------- Estado ----------
const STORAGE_KEY = 'emcena:v2';
// tasks: {id, titulo, responsavel_nome, concluida}
// posts (demandas/content_items): {id, titulo, formato, data, status, prazo, descricao, observacoes, evento, arquivo_url, responsavel_id}
// members: {id, nome, funcao, areas, disponibilidade, papel, ativo, status}
let state = { tasks: [], posts: [], members: [], imports: [], conhecimento: [], meuId: null, meuPapel: 'integrante' };
let importAtual = null; // dados da importação em revisão
let conhecimentoEditandoId = null;
let membroEditandoId = null;
let demandaEditandoId = null;
let calendarView = 'month';
let calendarCursor = new Date();
calendarCursor.setDate(1);

function carregarLocal(){
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { tasks: [], posts: [], members: [], imports: [], conhecimento: [], meuId: null, meuPapel: 'integrante' };
    const d = JSON.parse(raw);
    return {
      tasks: Array.isArray(d.tasks) ? d.tasks : [],
      posts: Array.isArray(d.posts) ? d.posts : [],
      members: Array.isArray(d.members) ? d.members : [],
      imports: Array.isArray(d.imports) ? d.imports : [],
      conhecimento: Array.isArray(d.conhecimento) ? d.conhecimento : [],
      meuId: d.meuId || null,
      meuPapel: d.meuPapel || 'integrante'
    };
  } catch (e) { return { tasks: [], posts: [], members: [], imports: [], conhecimento: [], meuId: null, meuPapel: 'integrante' }; }
}
function salvarLocal(){
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) { console.warn('Falha ao salvar localmente:', e); }
}
state = carregarLocal();

// ---------- Datas ----------
const days = ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
function inicioDaSemana(){
  const hoje = new Date();
  const offset = (hoje.getDay() + 6) % 7;
  const base = new Date(hoje);
  base.setDate(hoje.getDate() - offset);
  return base;
}
function formatarData(d){
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
}
function rotuloSemana(){
  const base = inicioDaSemana();
  const fim = new Date(base); fim.setDate(base.getDate() + 6);
  return 'Semana de ' + formatarData(base) + ' a ' + formatarData(fim);
}
function dataDoDia(idx){
  const base = inicioDaSemana();
  const d = new Date(base); d.setDate(base.getDate() + idx);
  return d;
}
function rotuloMes(d){
  const texto = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
function formatarDataISO(iso){
  if (!iso) return '';
  const partes = String(iso).split('-');
  return partes.length === 3 ? partes[2] + '/' + partes[1] + '/' + partes[0] : String(iso);
}
function ordenarPorData(itens, campo){
  return itens.slice().sort((a, b) => {
    const da = a[campo] || '9999-12-31';
    const db = b[campo] || '9999-12-31';
    return da.localeCompare(db) || String(a.titulo || '').localeCompare(String(b.titulo || ''), 'pt-BR');
  });
}

// ---------- Gate de entrada e controle de acesso ----------
function mostrarGate(htmlContent){
  document.getElementById('gate-content').innerHTML = htmlContent;
  document.getElementById('gate').classList.remove('gate-hidden');
  document.getElementById('app').classList.add('gate-hidden');
}
function mostrarApp(){
  document.getElementById('gate').classList.add('gate-hidden');
  document.getElementById('app').classList.remove('gate-hidden');
}
function telaEntrada(){
  mostrarGate(
    '<p class="sub" style="margin-bottom:18px">Acesso restrito à equipe de mídia.</p>' +
    '<input id="gate-email" type="email" placeholder="seu@email.com" aria-label="Seu e-mail">' +
    '<button class="btn-primary" id="gate-enviar">Enviar link de acesso</button>' +
    '<div class="note" id="gate-msg"></div>'
  );
  document.getElementById('gate-enviar').addEventListener('click', enviarMagicLinkGate);
}
async function enviarMagicLinkGate(){
  const email = document.getElementById('gate-email').value.trim();
  const msg = document.getElementById('gate-msg');
  if (!email) { document.getElementById('gate-email').focus(); return; }
  msg.textContent = 'Enviando link para ' + email + '…';
  const { error } = await supabaseClient.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: location.origin + location.pathname }
  });
  if (error) { msg.textContent = 'Erro: ' + error.message; return; }
  msg.textContent = 'Link enviado! Verifique seu e-mail.';
}
async function sair(){
  await supabaseClient.auth.signOut();
}
async function verificarAcesso(userId){
  const { data, error } = await supabaseClient.from('members').select('status,nome,papel').eq('id', userId).maybeSingle();
  if (error) console.warn('members:', error.message);
  const status = data ? data.status : 'pendente';
  state.meuId = userId;
  state.meuPapel = data ? data.papel : 'integrante';
  if (status === 'ativo') {
    mostrarApp();
    await carregarRemoto();
  } else if (status === 'bloqueado') {
    mostrarGate('<div class="gate-status">Seu acesso está <strong>bloqueado</strong>. Fale com a administração da equipe.</div>' +
      '<button class="btn-az" id="gate-sair" style="margin-top:14px">Sair</button>');
    document.getElementById('gate-sair').addEventListener('click', sair);
  } else {
    mostrarGate('<div class="gate-status">Seu e-mail foi confirmado, mas seu acesso está <strong>pendente de aprovação</strong> pela administração. Você terá acesso assim que for aprovado.</div>' +
      '<button class="btn-az" id="gate-sair" style="margin-top:14px">Sair</button>');
    document.getElementById('gate-sair').addEventListener('click', sair);
  }
}

// ---------- Dados remotos (Supabase) ----------
async function carregarRemoto(){
  const [t, p, m, u, im, kc] = await Promise.all([
    supabaseClient.from('tasks').select('*').order('criado_em'),
    supabaseClient.from('content_items').select('*').order('data_publicacao'),
    supabaseClient.from('members').select('*'),
    supabaseClient.auth.getUser(),
    supabaseClient.from('imports').select('*').order('criado_em'),
    supabaseClient.from('knowledge_posts').select('*').order('atualizado_em')
  ]);
  if (t.error) console.warn('tasks:', t.error.message);
  if (p.error) console.warn('content_items:', p.error.message);
  if (m.error) console.warn('members:', m.error.message);
  state.tasks = (t.data || []).map(r => ({ id: r.id, titulo: r.titulo, responsavel_nome: r.responsavel_nome, concluida: r.concluida }));
  state.posts = (p.data || []).map(r => ({
    id: r.id, titulo: r.titulo, formato: r.formato, data: r.data_publicacao,
    status: r.status, prazo: r.prazo, descricao: r.descricao, observacoes: r.observacoes,
    evento: r.evento, arquivo_url: r.arquivo_url, responsavel_id: r.responsavel_id
  }));
  state.members = m.data || [];
  state.imports = im.data || [];
  state.conhecimento = kc.data || [];
  const user = u.data ? u.data.user : null;
  state.meuId = user ? user.id : null;
  const eu = state.members.find(mm => mm.id === state.meuId);
  state.meuPapel = eu ? eu.papel : 'integrante';
  modoRemoto = true;
  renderAll();
}
async function recarregar(){
  if (modoRemoto && supabaseClient) { await carregarRemoto(); }
  else { renderAll(); }
}

// ---------- Navegação ----------
function mostrarPagina(nome){
  document.querySelectorAll('.nav-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.page === nome));
  document.querySelectorAll('.page').forEach(p =>
    p.classList.toggle('active', p.id === 'page-' + nome));
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => mostrarPagina(btn.dataset.page));
});
document.getElementById('dash-importar').addEventListener('click', () => mostrarPagina('importacao'));
document.getElementById('dash-exportar').addEventListener('click', () => {
  mostrarPagina('pauta');
  document.getElementById('export-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
});

// ---------- Tarefas ----------
function taskHtml(t){
  return '<div class="task ' + (t.concluida ? 'done' : '') + '">' +
    '<button class="check" data-id="' + escapeHtml(t.id) + '" aria-label="' + (t.concluida ? 'Reabrir tarefa' : 'Concluir tarefa') + '">✓</button>' +
    '<span class="t-title">' + escapeHtml(t.titulo) + '</span>' +
    (t.responsavel_nome ? '<span class="t-who">' + escapeHtml(t.responsavel_nome) + '</span>' : '') +
  '</div>';
}
function renderTasks(){
  const pendentes = state.tasks.filter(t => !t.concluida);
  document.getElementById('dash-tasks').innerHTML = pendentes.length
    ? pendentes.map(taskHtml).join('')
    : '<div class="empty">Nenhuma tarefa pendente. Adicione a primeira na aba Equipe &amp; tarefas.</div>';
  document.getElementById('team-tasks').innerHTML = state.tasks.length
    ? state.tasks.map(taskHtml).join('')
    : '<div class="empty">Nenhuma tarefa cadastrada ainda.</div>';
}
async function toggleTask(id){
  const t = state.tasks.find(x => String(x.id) === String(id));
  if (!t) return;
  if (modoRemoto && supabaseClient) {
    await supabaseClient.from('tasks').update({ concluida: !t.concluida }).eq('id', t.id);
  } else {
    t.concluida = !t.concluida;
    salvarLocal();
  }
  await recarregar();
}
async function addTask(){
  const inputTitulo = document.getElementById('t-title');
  const inputQuem = document.getElementById('t-who');
  const titulo = inputTitulo.value.trim();
  if (!titulo) { inputTitulo.focus(); return; }
  const quem = inputQuem.value.trim();
  if (modoRemoto && supabaseClient) {
    const { data: { user } } = await supabaseClient.auth.getUser();
    await supabaseClient.from('tasks').insert({ titulo, responsavel_nome: quem || null, criado_por: user ? user.id : null });
  } else {
    state.tasks.push({ id: Date.now().toString(), titulo, responsavel_nome: quem, concluida: false });
    salvarLocal();
  }
  inputTitulo.value = ''; inputQuem.value = '';
  await recarregar();
}
['dash-tasks', 'team-tasks'].forEach(id => {
  document.getElementById(id).addEventListener('click', e => {
    const btn = e.target.closest('.check');
    if (btn) toggleTask(btn.dataset.id);
  });
});

// ---------- EQUIPE: membros ----------
function isAdmin(){ return state.meuPapel === 'admin'; }
function renderMembers(){
  const el = document.getElementById('members-list');
  const admin = isAdmin();
  document.getElementById('mb-novo').style.display = admin ? '' : 'none';
  if (!admin) { document.getElementById('member-form-card').style.display = 'none'; }
  el.innerHTML = state.members.length
    ? state.members.map(m => {
        const inativo = m.ativo === false;
        const info = [m.areas, m.funcao].filter(Boolean).join(' · ');
        return '<div class="task" style="' + (inativo ? 'opacity:.55' : '') + '">' +
          '<span class="t-title">' + escapeHtml(m.nome) + (inativo ? ' <span class="tag az60">inativo</span>' : '') + '</span>' +
          (info ? '<span class="t-who">' + escapeHtml(info) + '</span>' : '') +
          (admin ? '<button class="btn-az" data-edit-member="' + escapeHtml(m.id) + '" style="padding:4px 10px;font-size:12px">Editar</button>' : '') +
        '</div>';
      }).join('')
    : '<div class="empty">Nenhum integrante cadastrado ainda.' + (admin ? ' Use o botão abaixo para cadastrar.' : ' A administração irá cadastrar.') + '</div>';
  // Event delegation para editar
  el.querySelectorAll('[data-edit-member]').forEach(btn => {
    btn.addEventListener('click', () => editarMember(btn.dataset.editMember));
  });
}
function editarMember(id){
  const m = state.members.find(x => x.id === id);
  if (!m) return;
  membroEditandoId = id;
  document.getElementById('member-form-title').textContent = 'Editar integrante';
  document.getElementById('mb-nome').value = m.nome || '';
  document.getElementById('mb-areas').value = m.areas || '';
  document.getElementById('mb-funcao').value = m.funcao || '';
  document.getElementById('mb-disponibilidade').value = m.disponibilidade || '';
  document.getElementById('member-form-card').style.display = '';
  document.getElementById('mb-cancelar').style.display = '';
}
function limparFormMember(){
  membroEditandoId = null;
  document.getElementById('member-form-title').textContent = '＋ Novo integrante';
  ['mb-nome','mb-areas','mb-funcao','mb-disponibilidade'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('member-form-card').style.display = 'none';
  document.getElementById('mb-cancelar').style.display = 'none';
  document.getElementById('mb-msg').textContent = '';
}
async function salvarMember(){
  if (!isAdmin()) return;
  const nome = document.getElementById('mb-nome').value.trim();
  if (!nome) { document.getElementById('mb-nome').focus(); return; }
  const dados = {
    nome,
    areas: document.getElementById('mb-areas').value.trim() || null,
    funcao: document.getElementById('mb-funcao').value.trim() || null,
    disponibilidade: document.getElementById('mb-disponibilidade').value.trim() || null
  };
  const msg = document.getElementById('mb-msg');
  if (modoRemoto && supabaseClient) {
    let res;
    if (membroEditandoId) {
      res = await supabaseClient.from('members').update(dados).eq('id', membroEditandoId);
    } else {
      // Novo membro cadastrado pela admin: crea como ativo diretamente
      const { data: { user } } = await supabaseClient.auth.getUser();
      res = await supabaseClient.from('members').insert({ ...dados, papel: 'integrante', status: 'ativo', ativo: true });
    }
    if (res.error) { msg.textContent = 'Erro: ' + res.error.message; return; }
  } else {
    if (membroEditandoId) {
      const m = state.members.find(x => x.id === membroEditandoId);
      if (m) Object.assign(m, dados);
    } else {
      state.members.push({ id: Date.now().toString(), ...dados, papel: 'integrante', status: 'ativo', ativo: true });
    }
    salvarLocal();
  }
  limparFormMember();
  await recarregar();
}
async function toggleMemberAtivo(id){
  if (!isAdmin()) return;
  const m = state.members.find(x => x.id === id);
  if (!m) return;
  const novoAtivo = m.ativo === false;
  if (modoRemoto && supabaseClient) {
    await supabaseClient.from('members').update({ ativo: novoAtivo }).eq('id', id);
  } else {
    m.ativo = novoAtivo; salvarLocal();
  }
  await recarregar();
}
document.getElementById('mb-novo').addEventListener('click', () => {
  limparFormMember();
  document.getElementById('member-form-card').style.display = '';
});
document.getElementById('mb-cancelar').addEventListener('click', limparFormMember);
document.getElementById('mb-salvar').addEventListener('click', salvarMember);

// ---------- PRODUÇÃO: demandas ----------
const STATUS_LABELS = {
  nao_iniciada: 'Não iniciada', em_andamento: 'Em andamento', aguardando_revisao: 'Aguardando revisão',
  ajustes_solicitados: 'Ajustes solicitados', aprovada: 'Aprovada', concluida: 'Concluida'
};
function statusTag(status){
  const cls = status === 'concluida' || status === 'aprovada' ? 'tag' : status === 'ajustes_solicitados' ? 'tag az60' : 'tag marfim';
  return '<span class="' + cls + '">' + escapeHtml(STATUS_LABELS[status] || status) + '</span>';
}
function membroNome(id){
  const m = state.members.find(x => x.id === id);
  return m ? m.nome : '';
}
function demandaHtml(d){
  const resp = membroNome(d.responsavel_id);
  const atrasada = d.prazo && d.prazo < toISODate(new Date()) && d.status !== 'concluida';
  const podeEditar = isAdmin() || d.responsavel_id === state.meuId;
  return '<div class="task" style="flex-direction:column;align-items:stretch;gap:6px">' +
    '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
      '<span class="t-title" style="flex:1">' + escapeHtml(d.titulo) + '</span>' +
      statusTag(d.status) +
    '</div>' +
    (d.descricao ? '<div class="note">' + escapeHtml(d.descricao) + '</div>' : '') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px;opacity:.8">' +
      (d.formato ? '<span class="tag">' + escapeHtml(d.formato) + '</span>' : '') +
      (resp ? '<span>👤 ' + escapeHtml(resp) + '</span>' : '') +
      (d.prazo ? '<span>📌 Prazo: ' + escapeHtml(d.prazo.split('-').reverse().join('/')) + (atrasada ? ' <strong style="color:#b00">(atrasada)</strong>' : '') + '</span>' : '') +
      (d.data ? '<span>📅 Publicação: ' + escapeHtml(d.data.split('-').reverse().join('/')) + '</span>' : '') +
      (d.evento ? '<span>⛪ ' + escapeHtml(d.evento) + '</span>' : '') +
    '</div>' +
    (d.observacoes ? '<div class="note">📝 ' + escapeHtml(d.observacoes) + '</div>' : '') +
    (podeEditar ? '<div class="row mt" style="gap:6px">' +
      '<select data-status-for="' + escapeHtml(d.id) + '" style="width:auto;padding:6px 10px;font-size:13px">' +
        Object.entries(STATUS_LABELS).map(([v,l]) => '<option value="' + v + '"' + (d.status === v ? ' selected' : '') + '>' + l + '</option>').join('') +
      '</select>' +
      (isAdmin() ? '<button class="btn-az" data-edit-demand="' + escapeHtml(d.id) + '" style="padding:6px 12px;font-size:13px">Editar</button>' : '') +
    '</div>' : '') +
  '</div>';
}
function statCard(label, num, az){
  return '<div class="card stat' + (az ? ' az' : '') + '"><span class="label">' + label + '</span><div class="num">' + num + '</div></div>';
}
function renderProducao(){
  const demands = state.posts;
  const emAndamento = demands.filter(d => d.status === 'em_andamento').length;
  const emRevisao = demands.filter(d => d.status === 'aguardando_revisao' || d.status === 'ajustes_solicitados').length;
  const concluidas = demands.filter(d => d.status === 'concluida').length;
  const atrasadas = demands.filter(d => d.prazo && d.prazo < toISODate(new Date()) && d.status !== 'concluida').length;
  document.getElementById('prod-stats').innerHTML =
    statCard('Em andamento', emAndamento) +
    statCard('Em revisão', emRevisao, true) +
    statCard('Concluídas', concluidas) +
    statCard('Atrasadas', atrasadas, true);

  document.getElementById('prod-list').innerHTML = demands.length
    ? demands.map(demandaHtml).join('')
    : '<div class="empty">Nenhuma demanda cadastrada ainda.</div>';

  // Select de responsáveis no formulário
  const sel = document.getElementById('pr-responsavel');
  const atual = sel.value;
  sel.innerHTML = '<option value="">Sem responsável</option>' +
    state.members.filter(m => m.ativo !== false).map(m =>
      '<option value="' + escapeHtml(m.id) + '">' + escapeHtml(m.nome) + '</option>').join('');
  if (atual) sel.value = atual;

  // Event delegation: mudança de status e edição
  document.getElementById('prod-list').querySelectorAll('[data-status-for]').forEach(sel2 => {
    sel2.addEventListener('change', () => updateDemandStatus(sel2.dataset.statusFor, sel2.value));
  });
  document.getElementById('prod-list').querySelectorAll('[data-edit-demand]').forEach(btn => {
    btn.addEventListener('click', () => editarDemanda(btn.dataset.editDemand));
  });
}
async function updateDemandStatus(id, novoStatus){
  if (modoRemoto && supabaseClient) {
    const { error } = await supabaseClient.from('content_items').update({ status: novoStatus }).eq('id', id);
    if (error) { console.warn('status:', error.message); return; }
  } else {
    const d = state.posts.find(x => x.id === id);
    if (d) { d.status = novoStatus; salvarLocal(); }
  }
  await recarregar();
}
function editarDemanda(id){
  const d = state.posts.find(x => x.id === id);
  if (!d) return;
  demandaEditandoId = id;
  document.getElementById('prod-form-title').textContent = 'Editar demanda';
  document.getElementById('pr-titulo').value = d.titulo || '';
  document.getElementById('pr-descricao').value = d.descricao || '';
  document.getElementById('pr-formato').value = d.formato || 'POST';
  document.getElementById('pr-status').value = d.status || 'nao_iniciada';
  document.getElementById('pr-responsavel').value = d.responsavel_id || '';
  document.getElementById('pr-prazo').value = d.prazo || '';
  document.getElementById('pr-data').value = d.data || '';
  document.getElementById('pr-evento').value = d.evento || '';
  document.getElementById('pr-obs').value = d.observacoes || '';
  document.getElementById('pr-cancelar').style.display = '';
  document.getElementById('prod-form-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function limparFormDemanda(){
  demandaEditandoId = null;
  document.getElementById('prod-form-title').textContent = '＋ Nova demanda';
  ['pr-titulo','pr-descricao','pr-prazo','pr-data','pr-evento','pr-obs'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('pr-formato').value = 'POST';
  document.getElementById('pr-status').value = 'nao_iniciada';
  document.getElementById('pr-responsavel').value = '';
  document.getElementById('pr-cancelar').style.display = 'none';
  document.getElementById('pr-msg').textContent = '';
}
async function salvarDemanda(){
  const titulo = document.getElementById('pr-titulo').value.trim();
  if (!titulo) { document.getElementById('pr-titulo').focus(); return; }
  const dados = {
    titulo,
    descricao: document.getElementById('pr-descricao').value.trim() || null,
    formato: document.getElementById('pr-formato').value,
    status: document.getElementById('pr-status').value,
    responsavel_id: document.getElementById('pr-responsavel').value || null,
    prazo: document.getElementById('pr-prazo').value || null,
    data_publicacao: document.getElementById('pr-data').value || null,
    evento: document.getElementById('pr-evento').value.trim() || null,
    observacoes: document.getElementById('pr-obs').value.trim() || null
  };
  const msg = document.getElementById('pr-msg');
  if (modoRemoto && supabaseClient) {
    let res;
    if (demandaEditandoId) {
      res = await supabaseClient.from('content_items').update(dados).eq('id', demandaEditandoId);
    } else {
      res = await supabaseClient.from('content_items').insert(dados);
    }
    if (res.error) { msg.textContent = 'Erro: ' + res.error.message; return; }
  } else {
    if (demandaEditandoId) {
      const d = state.posts.find(x => x.id === demandaEditandoId);
      if (d) Object.assign(d, { ...dados, data: dados.data_publicacao });
    } else {
      state.posts.push({ id: Date.now().toString(), ...dados, data: dados.data_publicacao });
    }
    salvarLocal();
  }
  limparFormDemanda();
  await recarregar();
}
document.getElementById('pr-salvar').addEventListener('click', salvarDemanda);
document.getElementById('pr-cancelar').addEventListener('click', limparFormDemanda);

// ---------- PAUTA / CALENDÁRIO ----------
function postChipHtml(p, prazo){
  const icone = p.formato === 'REEL' ? '🎬' : p.formato === 'AO VIVO' ? '🔴' : p.formato === 'STORY' ? '📱' : '⬜';
  const formatoClasse = p.formato === 'REEL' || p.formato === 'AO VIVO' ? 'reel' : p.formato === 'STORY' ? 'story' : 'post';
  return '<div class="post-chip ' + (prazo ? 'prazo' : formatoClasse) + '" data-demand="' + escapeHtml(p.id) + '">' +
    (prazo ? '📌 ' : icone + ' ') + escapeHtml(p.titulo) + '</div>';
}
function abrirDemanda(id){
  if (isAdmin()) { mostrarPagina('producao'); editarDemanda(id); }
  else { mostrarPagina('producao'); }
}
function bindCalendarChips(containerId){
  document.getElementById(containerId).querySelectorAll('[data-demand]').forEach(chip => {
    chip.addEventListener('click', e => {
      e.stopPropagation();
      abrirDemanda(chip.dataset.demand);
    });
  });
}
function renderWeek(){
  const hoje = new Date();
  const hojeIdx = (hoje.getDay() + 6) % 7;
  const base = inicioDaSemana();
  document.getElementById('week-grid').innerHTML = days.map((d, i) => {
    const data = new Date(base); data.setDate(base.getDate() + i);
    const iso = toISODate(data);
    const posts = state.posts.filter(p => p.data === iso).map(p => postChipHtml(p, false)).join('');
    const prazos = state.posts.filter(p => p.prazo === iso).map(p => postChipHtml(p, true)).join('');
    return '<div class="day ' + (i === hojeIdx ? 'today' : '') + '" data-day="' + i +
      '" role="button" tabindex="0" aria-label="Dia ' + d + ' ' + data.getDate() + '">' +
      '<span class="d-name">' + d + '</span>' +
      '<span class="d-num">' + data.getDate() + '</span>' + posts + prazos + '</div>';
  }).join('');
  document.getElementById('calendar-week-title').textContent = rotuloSemana();
  document.getElementById('week-label').textContent = rotuloSemana();
  bindCalendarChips('week-grid');
}
function renderMonth(){
  const ano = calendarCursor.getFullYear();
  const mes = calendarCursor.getMonth();
  const primeiro = new Date(ano, mes, 1);
  const offset = (primeiro.getDay() + 6) % 7;
  const inicio = new Date(ano, mes, 1 - offset);
  const hojeISO = toISODate(new Date());
  let html = '';
  let temConteudo = false;
  for (let i = 0; i < 42; i++) {
    const data = new Date(inicio);
    data.setDate(inicio.getDate() + i);
    const iso = toISODate(data);
    const posts = state.posts.filter(p => p.data === iso);
    const prazos = state.posts.filter(p => p.prazo === iso);
    if (data.getMonth() === mes && (posts.length || prazos.length)) temConteudo = true;
    const classes = 'month-day' + (data.getMonth() !== mes ? ' outside' : '') +
      (iso === hojeISO ? ' today' : '') + (!posts.length && !prazos.length ? ' empty' : '');
    html += '<div class="' + classes + '" data-date="' + iso + '" role="button" tabindex="0" aria-label="' +
      formatarDataISO(iso) + '">' +
      '<div class="month-day-head"><span class="d-name">' + days[(data.getDay() + 6) % 7] + '</span>' +
      '<span class="d-num">' + data.getDate() + '</span></div>' +
      posts.map(p => postChipHtml(p, false)).join('') +
      prazos.map(p => postChipHtml(p, true)).join('') + '</div>';
  }
  if (!temConteudo) html += '<div class="empty month-empty">Nenhum conteúdo neste mês.</div>';
  document.getElementById('month-grid').innerHTML = html;
  document.getElementById('month-label').textContent = rotuloMes(calendarCursor);
  bindCalendarChips('month-grid');
}
function selecionarData(iso){
  if (!iso) return;
  document.getElementById('np-data').value = iso;
  document.getElementById('np-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('np-title').focus({ preventScroll: true });
}
function selecionarDia(idx){
  selecionarData(toISODate(dataDoDia(idx)));
}
function aplicarVisualizacaoCalendario(){
  const mes = calendarView === 'month';
  document.getElementById('month-grid').style.display = mes ? 'grid' : 'none';
  document.getElementById('month-weekdays').style.display = mes ? 'grid' : 'none';
  document.getElementById('month-nav').style.display = mes ? 'flex' : 'none';
  document.getElementById('calendar-week-title').style.display = mes ? 'none' : 'block';
  document.getElementById('week-grid').style.display = mes ? 'none' : 'grid';
  document.getElementById('cal-view-mes').classList.toggle('active', mes);
  document.getElementById('cal-view-semana').classList.toggle('active', !mes);
}
function definirVisualizacaoCalendario(view){
  calendarView = view;
  aplicarVisualizacaoCalendario();
  if (view === 'month') renderMonth(); else renderWeek();
}
function mudarMes(delta){
  calendarCursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + delta, 1);
  renderMonth();
}
document.getElementById('week-grid').addEventListener('click', e => {
  const dia = e.target.closest('.day');
  if (dia && !e.target.closest('[data-demand]')) selecionarDia(dia.dataset.day);
});
document.getElementById('week-grid').addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const dia = e.target.closest('.day');
  if (dia) { e.preventDefault(); selecionarDia(dia.dataset.day); }
});
document.getElementById('month-grid').addEventListener('click', e => {
  const dia = e.target.closest('.month-day');
  if (dia && !e.target.closest('[data-demand]')) selecionarData(dia.dataset.date);
});
document.getElementById('month-grid').addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const dia = e.target.closest('.month-day');
  if (dia) { e.preventDefault(); selecionarData(dia.dataset.date); }
});
document.getElementById('cal-anterior').addEventListener('click', () => mudarMes(-1));
document.getElementById('cal-proximo').addEventListener('click', () => mudarMes(1));
document.getElementById('cal-view-mes').addEventListener('click', () => definirVisualizacaoCalendario('month'));
document.getElementById('cal-view-semana').addEventListener('click', () => definirVisualizacaoCalendario('week'));
async function addPost(){
  const inputData = document.getElementById('np-data');
  const dataISO = inputData.value;
  const formato = document.getElementById('np-type').value;
  const inputTitulo = document.getElementById('np-title');
  const msg = document.getElementById('np-msg');
  const titulo = inputTitulo.value.trim();
  msg.textContent = '';
  if (!titulo) { inputTitulo.focus(); msg.textContent = 'Informe o que será publicado.'; return; }
  if (!dataISO) { inputData.focus(); msg.textContent = 'Escolha a data de publicação.'; return; }
  if (modoRemoto && supabaseClient) {
    const { error } = await supabaseClient.from('content_items').insert({ titulo, formato, data_publicacao: dataISO, status: 'nao_iniciada' });
    if (error) { msg.textContent = 'Erro ao salvar: ' + error.message; return; }
  } else {
    state.posts.push({ id: Date.now().toString(), titulo, formato, data: dataISO, status: 'nao_iniciada' });
    salvarLocal();
  }
  inputTitulo.value = '';
  const [ano, mes] = dataISO.split('-').map(Number);
  calendarCursor = new Date(ano, mes - 1, 1);
  calendarView = 'month';
  msg.textContent = 'Publicação adicionada à pauta.';
  await recarregar();
}

// ---------- Dashboard ----------
function dashboardItemHtml(p, campoData){
  const iso = p[campoData];
  const responsavel = membroNome(p.responsavel_id);
  return '<div class="dash-item">' +
    '<span class="dash-date">' + escapeHtml(iso ? formatarDataISO(iso) : 'Sem data') + '</span>' +
    '<div class="dash-item-body">' +
      '<div class="dash-item-title">' + escapeHtml(p.titulo) + '</div>' +
      '<div class="dash-item-meta">' +
        (p.formato ? '<span class="tag marfim">' + escapeHtml(p.formato) + '</span>' : '') +
        (p.status ? statusTag(p.status) : '') +
        (responsavel ? '<span class="dash-who">' + escapeHtml(responsavel) + '</span>' : '') +
      '</div>' +
    '</div>' +
  '</div>';
}
function renderDashboard(){
  const hojeISO = toISODate(new Date());
  const abertas = state.tasks.filter(t => !t.concluida).length;
  const concluidas = state.tasks.filter(t => t.concluida).length;
  const base = inicioDaSemana();
  const fim = new Date(base); fim.setDate(base.getDate() + 6);
  const isoBase = toISODate(base), isoFim = toISODate(fim);
  const postsSemana = state.posts.filter(p => p.data && p.data >= isoBase && p.data <= isoFim);
  const atrasadas = state.posts.filter(p => p.prazo && p.prazo < hojeISO && p.status !== 'concluida').length;
  document.getElementById('stat-open').textContent = abertas;
  document.getElementById('stat-done').textContent = concluidas;
  document.getElementById('stat-posts').textContent = postsSemana.length;
  document.getElementById('stat-atrasadas').textContent = atrasadas;

  const proximas = ordenarPorData(state.posts.filter(p => p.data && p.data >= isoBase), 'data').slice(0, 6);
  document.getElementById('dash-posts').innerHTML = proximas.length
    ? proximas.map(p => dashboardItemHtml(p, 'data')).join('')
    : '<div class="empty">Nenhuma publicação na semana ou nos próximos dias.</div>';

  const prazos = ordenarPorData(state.posts.filter(p => p.prazo && p.status !== 'concluida'), 'prazo').slice(0, 6);
  document.getElementById('dash-prazos').innerHTML = prazos.length
    ? prazos.map(p => dashboardItemHtml(p, 'prazo')).join('')
    : '<div class="empty">Nenhum prazo de produção pendente.</div>';
}

// ---------- Render geral ----------
function renderAll(){
  renderTasks();
  renderMembers();
  renderProducao();
  renderMonth();
  renderWeek();
  aplicarVisualizacaoCalendario();
  renderDashboard();
  renderConhecimento();
  const inputData = document.getElementById('np-data');
  if (inputData && !inputData.value) inputData.value = toISODate(new Date());
  document.getElementById('mode-note').textContent = modoRemoto
    ? 'Modo equipe: dados sincronizados com o Supabase.'
    : 'Modo local: os dados ficam salvos neste navegador/dispositivo. Entre para sincronizar com a equipe.';
}

// ---------- IMPORTAÇÃO DE MATERIAIS ----------
// Fluxo simples e automático: ao selecionar o arquivo, o conteúdo é
// processado e importado para a produção, pulando duplicados.

function sanitizarNomeArquivo(nome){
  return String(nome)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .toLowerCase();
}

function detectarTipoArquivo(nome){
  const ext = nome.split('.').pop().toLowerCase();
  if (ext === 'csv') return 'csv';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'xlsx' || ext === 'xls') return 'excel';
  return null;
}

function parseCSV(texto){
  const conteudo = String(texto || '').replace(/^\uFEFF/, '');
  if (!conteudo.trim()) return [];
  const primeiraLinha = conteudo.split(/\r?\n/, 1)[0];
  const delimitador = (primeiraLinha.match(/;/g) || []).length > (primeiraLinha.match(/,/g) || []).length ? ';' : ',';
  const linhas = [];
  let linha = [], campo = '', aspas = false;
  for (let i = 0; i < conteudo.length; i++) {
    const c = conteudo[i];
    if (aspas) {
      if (c === '"') {
        if (conteudo[i + 1] === '"') { campo += '"'; i++; }
        else aspas = false;
      } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === delimitador) { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && conteudo[i + 1] === '\n') i++;
      linha.push(campo); campo = ''; linhas.push(linha); linha = [];
    } else campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  const preenchidas = linhas.filter(l => l.some(c => String(c).trim()));
  if (preenchidas.length < 2) return [];
  const headers = preenchidas[0].map(h => h.trim());
  return preenchidas.slice(1).map(cols => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = String(cols[i] ?? '').trim(); });
    return obj;
  });
}

function parseMarkdown(texto){
  const registros = [];
  const conhecidos = ['data','data de publicação','publicação','formato','tipo','prazo','prazo de entrega','prazo de revisão e aprovação','responsável','evento','culto','objetivo','abordagem','legenda','legendas','direção de arte','direcao de arte','gancho','roteiro','observações','observacoes'];
  let atual = null;
  function finalizar(){ if (atual) { registros.push(atual); atual = null; } }
  function adicionarDescricao(texto){ atual.descricao = (atual.descricao ? atual.descricao + ' ' : '') + texto; }
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const h = linha.match(/^#{1,4}\s+(.*)/);
    if (h) {
      finalizar();
      atual = { titulo: h[1].trim(), tipo: 'markdown', descricao: '' };
      continue;
    }
    if (!atual || !linha.trim()) continue;
    const campo = linha.match(/^\s*(?:\*\*)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ ]{0,40}?)(?:\*\*)?\s*:\s*(.+)$/);
    const chave = campo ? campo[1].trim() : '';
    const normalizada = chave.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const conhecida = conhecidos.some(k => k.normalize('NFD').replace(/[\u0300-\u036f]/g, '') === normalizada);
    if (campo && conhecida) atual[chave] = campo[2].trim().replace(/\*\*$/, '');
    else adicionarDescricao(linha.trim().replace(/^[-*]\s+/, ''));
  }
  finalizar();
  return registros;
}

function parseExcel(buffer){
  if (!window.XLSX) throw new Error('Biblioteca de Excel não carregada.');
  const wb = window.XLSX.read(buffer, { type: 'array', cellDates: true });
  const registros = [];
  for (const nome of wb.SheetNames) {
    const linhas = window.XLSX.utils.sheet_to_json(wb.Sheets[nome], { defval: '', cellDates: true });
    linhas.forEach(r => registros.push({ ...r, _planilha: nome }));
  }
  return registros;
}

// Extrai o título de um registro importado (tenta várias chaves comuns)
function extrairTitulo(r){
  for (const k of ['titulo','Title','título','Tema','nome','Nome','title']) {
    if (r[k]) return String(r[k]).trim();
  }
  for (const k of ['titulo','tema','title']) {
    for (const rk of Object.keys(r)) {
      if (rk.toLowerCase().includes(k) && r[rk]) return String(r[rk]).trim();
    }
  }
  return '';
}

// Converte data no formato BR (DD/MM/YYYY), ISO ou serial do Excel para ISO (YYYY-MM-DD)
function converterDataBR(valor){
  if (!valor) return null;
  if (valor instanceof Date && !isNaN(valor)) return toISODate(valor);
  const s = String(valor).trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const d = m[1].padStart(2,'0'), mo = m[2].padStart(2,'0'), a = m[3];
    return a + '-' + mo + '-' + d;
  }
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  if ((typeof valor === 'number' || /^\d+(\.\d+)?$/.test(s)) && Number(s) > 20000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
    if (!isNaN(d)) return d.toISOString().slice(0, 10);
  }
  const d = new Date(s);
  if (!isNaN(d)) return toISODate(d);
  return null;
}

// Encontra o valor bruto de um campo em um registro (tenta chaves exatas e parciais)
function campoDeRaw(r, chaves){
  for (const k of chaves) {
    if (r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== '') return r[k];
  }
  for (const k of chaves) {
    for (const rk of Object.keys(r)) {
      if (rk.toLowerCase().includes(k.toLowerCase()) && r[rk] !== null && String(r[rk]).trim() !== '') return r[rk];
    }
  }
  return null;
}
function campoDe(r, chaves){
  const valor = campoDeRaw(r, chaves);
  return valor === null ? null : String(valor).trim();
}

// Mapeia um registro importado para o formato de content_item,
// ORGANIZANDO por data para aparecer no calendário
function mapearParaContentItem(r){
  const titulo = extrairTitulo(r);
  if (!titulo) return null;
  const dataPub = converterDataBR(campoDeRaw(r, ['Data','data','Data de publicação','data_publicacao','Data de Publicação','Publicação']));
  const prazo = converterDataBR(campoDeRaw(r, ['Prazo de entrega','Prazo','prazo','Data de entrega']));
  const formatoRaw = campoDe(r, ['Formato','formato','Tipo','tipo']);
  let formato = 'POST';
  if (formatoRaw) {
    const f = formatoRaw.toUpperCase();
    if (f.includes('REEL') || f.includes('VÍDEO') || f.includes('VIDEO')) formato = 'REEL';
    else if (f.includes('STORY')) formato = 'STORY';
    else if (f.includes('AO VIVO') || f.includes('LIVE')) formato = 'AO VIVO';
  }
  const objetivo = campoDe(r, ['Objetivo','Objetivo da publicação']);
  const abordagem = campoDe(r, ['Abordagem']);
  const observacoes = [
    ['Observações', campoDe(r, ['Observações','Observacoes'])],
    ['Legendas', campoDe(r, ['Legendas','Legenda','Copy'])],
    ['Direção de arte', campoDe(r, ['Direção de arte','Direcao de arte'])],
    ['Gancho', campoDe(r, ['Gancho','Hook'])],
    ['Roteiro', campoDe(r, ['Roteiro'])]
  ].filter(([, valor]) => valor).map(([rotulo, valor]) => rotulo + ': ' + valor).join('\n') || null;
  return {
    titulo,
    descricao: [objetivo, abordagem].filter(Boolean).join('\n') || campoDe(r, ['descricao','Descrição']) || null,
    formato,
    data_publicacao: dataPub,
    prazo,
    evento: campoDe(r, ['Evento','evento','Culto','culto']) || null,
    observacoes,
    status: 'nao_iniciada',
    origem: 'importacao' + (r._planilha ? ':' + r._planilha : '')
  };
}

async function lerRegistrosDoArquivo(file, tipo){
  if (tipo === 'csv' || tipo === 'markdown') {
    const texto = await file.text();
    return tipo === 'csv' ? parseCSV(texto) : parseMarkdown(texto);
  }
  const buffer = await file.arrayBuffer();
  return parseExcel(buffer);
}
async function processarEImportar(){
  const input = document.getElementById('imp-arquivo');
  const msg = document.getElementById('imp-msg');
  const arquivos = Array.from(input.files || []);
  if (!arquivos.length) return;
  if (!modoRemoto || !supabaseClient) {
    msg.textContent = 'Entre na plataforma para importar os arquivos para a equipe.';
    input.value = '';
    return;
  }

  const resumo = { criados: 0, duplicados: 0, semTitulo: 0, semRegistro: 0, erros: [] };
  let primeiraDataImportada = null;
  const titulosExistentes = new Set(state.posts.map(p => (p.titulo || '').toLocaleLowerCase('pt-BR').trim()));
  let user = null;
  try {
    const resposta = await supabaseClient.auth.getUser();
    user = resposta.data ? resposta.data.user : null;
    if (!user) throw new Error('Sua sessão expirou. Entre novamente.');
  } catch (e) {
    msg.textContent = 'Erro: ' + e.message;
    return;
  }

  for (let i = 0; i < arquivos.length; i++) {
    const file = arquivos[i];
    const tipo = detectarTipoArquivo(file.name);
    if (!tipo) { resumo.erros.push(file.name + ': formato não suportado'); continue; }
    try {
      msg.textContent = 'Processando ' + (i + 1) + ' de ' + arquivos.length + ': ' + file.name + '...';
      const registros = await lerRegistrosDoArquivo(file, tipo);
      if (!registros.length) { resumo.semRegistro++; continue; }

      const nomeSeguro = sanitizarNomeArquivo(file.name);
      const path = 'imports/' + user.id + '/' + Date.now() + '-' + i + '-' + nomeSeguro;
      msg.textContent = 'Enviando ' + file.name + '...';
      const { error: upError } = await supabaseClient.storage.from('imports').upload(path, file);
      if (upError) throw new Error('falha no upload: ' + upError.message);

      const { data: imp, error: impError } = await supabaseClient.from('imports').insert({
        arquivo_nome: file.name,
        arquivo_path: path,
        tipo,
        enviado_por: user.id,
        status: 'aprovado',
        dados_json: registros,
        itens_criados: 0
      }).select().single();
      if (impError) throw new Error('falha ao registrar importação: ' + impError.message);

      let criadosArquivo = 0;
      for (const r of registros) {
        const item = mapearParaContentItem(r);
        if (!item) { resumo.semTitulo++; continue; }
        if (item.data_publicacao && (!primeiraDataImportada || item.data_publicacao < primeiraDataImportada)) primeiraDataImportada = item.data_publicacao;
        const chave = item.titulo.toLocaleLowerCase('pt-BR').trim();
        if (titulosExistentes.has(chave)) { resumo.duplicados++; continue; }
        const { error } = await supabaseClient.from('content_items').insert(item);
        if (error) throw new Error('falha ao gravar ' + item.titulo + ': ' + error.message);
        titulosExistentes.add(chave);
        criadosArquivo++;
        resumo.criados++;
      }
      const { error: updateError } = await supabaseClient.from('imports').update({ itens_criados: criadosArquivo }).eq('id', imp.id);
      if (updateError) console.warn('importações:', updateError.message);
    } catch (e) {
      resumo.erros.push(file.name + ': ' + e.message);
    }
  }

  if (primeiraDataImportada) {
    const [ano, mes] = primeiraDataImportada.split('-').map(Number);
    calendarCursor = new Date(ano, mes - 1, 1);
    calendarView = 'month';
  }
  input.value = '';
  let mensagem = resumo.criados
    ? 'Importação concluída: ' + resumo.criados + ' item(ns) adicionado(s) à produção.'
    : 'Importação finalizada sem novos itens.';
  if (resumo.duplicados) mensagem += ' ' + resumo.duplicados + ' duplicado(s) ignorado(s).';
  if (resumo.semTitulo) mensagem += ' ' + resumo.semTitulo + ' registro(s) sem título.';
  if (resumo.semRegistro) mensagem += ' ' + resumo.semRegistro + ' arquivo(s) sem registros.';
  if (primeiraDataImportada) mensagem += ' Calendário aberto em ' + rotuloMes(calendarCursor) + '.';
  if (resumo.erros.length) mensagem += ' Falhas: ' + resumo.erros.join(' | ');
  msg.textContent = mensagem;
  await recarregar();
}

// Processa automaticamente ao selecionar o arquivo
document.getElementById('imp-arquivo').addEventListener('change', () => processarImportacaoEstruturada());

const EXPORT_HEADERS = ['Título', 'Formato', 'Data de publicação', 'Prazo de entrega', 'Status', 'Responsável', 'Evento', 'Descrição', 'Observações'];
function itensParaExportar(){
  return state.posts.slice().sort((a, b) => {
    const da = a.data || a.data_publicacao || '9999-12-31';
    const db = b.data || b.data_publicacao || '9999-12-31';
    return da.localeCompare(db) || String(a.titulo || '').localeCompare(String(b.titulo || ''), 'pt-BR');
  });
}
function linhaExportacao(p){
  return [
    p.titulo || '',
    p.formato || '',
    p.data ? formatarDataISO(p.data) : '',
    p.prazo ? formatarDataISO(p.prazo) : '',
    STATUS_LABELS[p.status] || p.status || '',
    membroNome(p.responsavel_id) || '',
    p.evento || '',
    p.descricao || '',
    p.observacoes || ''
  ];
}
function csvEscape(valor){
  const s = String(valor ?? '');
  return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function gerarCSV(itens){
  const linhas = [EXPORT_HEADERS, ...itens.map(linhaExportacao)];
  return '\uFEFF' + linhas.map(linha => linha.map(csvEscape).join(';')).join('\r\n');
}
function gerarMarkdown(itens){
  const linhas = ['# EM CENA — Pauta de conteúdo', '', 'Gerado em ' + new Date().toLocaleString('pt-BR'), ''];
  for (const p of itens) {
    linhas.push('## ' + (p.data ? formatarDataISO(p.data) : 'Sem data') + ' — ' + (p.titulo || 'Sem título'), '');
    const campos = [
      ['Formato', p.formato],
      ['Prazo de entrega', p.prazo ? formatarDataISO(p.prazo) : ''],
      ['Status', STATUS_LABELS[p.status] || p.status],
      ['Responsável', membroNome(p.responsavel_id)],
      ['Evento', p.evento]
    ];
    campos.filter(([, valor]) => valor).forEach(([rotulo, valor]) => linhas.push('- **' + rotulo + ':** ' + String(valor).replace(/\n/g, ' ')));
    if (p.descricao) linhas.push('', '### Descrição', '', p.descricao);
    if (p.observacoes) linhas.push('', '### Observações', '', p.observacoes);
    linhas.push('');
  }
  return linhas.join('\n');
}
function pdfSafeText(valor){
  return String(valor ?? '')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/•/g, '-')
    .replace(/[^\x20-\xFF]/g, '?')
    .replace(/([\\()])/g, '\\$1');
}
function pdfTextLine(x, y, size, bold, text){
  return 'BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf 1 0 0 1 ' + x + ' ' + y + ' Tm (' + pdfSafeText(text) + ') Tj ET\n';
}
function wrapPdfText(texto, maxChars){
  const palavras = String(texto || '').split(/\s+/).filter(Boolean);
  const linhas = [];
  let linha = '';
  for (const palavra of palavras) {
    if (linha && (linha + ' ' + palavra).length > maxChars) { linhas.push(linha); linha = palavra; }
    else linha = (linha + ' ' + palavra).trim();
  }
  if (linha) linhas.push(linha);
  return linhas.length ? linhas : [''];
}
function criarPDF(itens){
  const paginas = [];
  let comandos = '';
  let y = 800;
  function iniciarPagina(){
    if (comandos) paginas.push(comandos);
    comandos = '';
    y = 800;
    comandos += pdfTextLine(40, y, 18, true, 'EM CENA - Pauta de conteudo');
    y -= 24;
    comandos += pdfTextLine(40, y, 9, false, 'Gerado em ' + new Date().toLocaleString('pt-BR'));
    y -= 30;
  }
  function garantirEspaco(espaco){
    if (y - espaco < 45) iniciarPagina();
  }
  iniciarPagina();
  if (!itens.length) {
    comandos += pdfTextLine(40, y, 11, false, 'Nenhum conteudo cadastrado.');
  }
  for (const p of itens) {
    const meta = [
      p.data ? 'Publicação: ' + formatarDataISO(p.data) : '',
      p.formato ? 'Formato: ' + p.formato : '',
      p.prazo ? 'Prazo: ' + formatarDataISO(p.prazo) : '',
      p.status ? 'Status: ' + (STATUS_LABELS[p.status] || p.status) : '',
      membroNome(p.responsavel_id) ? 'Responsável: ' + membroNome(p.responsavel_id) : '',
      p.evento ? 'Evento: ' + p.evento : ''
    ].filter(Boolean).join(' | ');
    const linhas = wrapPdfText(p.titulo || 'Sem título', 72);
    if (meta) linhas.push(...wrapPdfText(meta, 105));
    const descritivo = [p.descricao, p.observacoes].filter(Boolean).join('\n');
    if (descritivo) linhas.push(...wrapPdfText(descritivo, 105));
    linhas.forEach((linha, i) => {
      garantirEspaco(i === 0 ? 18 : 14);
      comandos += pdfTextLine(40, y, i === 0 ? 11 : 9, i === 0, linha);
      y -= i === 0 ? 16 : 13;
    });
    y -= 10;
  }
  if (comandos) paginas.push(comandos);

  const objetos = [];
  objetos[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objetos[2] = '<< /Type /Pages /Kids [' + paginas.map((_, i) => (5 + i * 2) + ' 0 R').join(' ') + '] /Count ' + paginas.length + ' >>';
  objetos[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objetos[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  paginas.forEach((conteudo, i) => {
    const pagina = 5 + i * 2;
    const stream = pagina + 1;
    objetos[pagina] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + stream + ' 0 R >>';
    objetos[stream] = '<< /Length ' + conteudo.length + ' >>\nstream\n' + conteudo + 'endstream';
  });

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 1; i < objetos.length; i++) {
    offsets[i] = pdf.length;
    pdf += i + ' 0 obj\n' + objetos[i] + '\nendobj\n';
  }
  const xref = pdf.length;
  pdf += 'xref\n0 ' + objetos.length + '\n0000000000 65535 f \n';
  for (let i = 1; i < objetos.length; i++) pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + objetos.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}
function gerarExcel(itens){
  if (!window.XLSX) throw new Error('Biblioteca de Excel não carregada.');
  const dados = [EXPORT_HEADERS, ...itens.map(linhaExportacao)];
  const planilha = window.XLSX.utils.aoa_to_sheet(dados);
  planilha['!cols'] = [{ wch: 42 }, { wch: 14 }, { wch: 20 }, { wch: 18 }, { wch: 22 }, { wch: 20 }, { wch: 24 }, { wch: 50 }, { wch: 50 }];
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, planilha, 'Pauta');
  return window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}
function baixarBlob(conteudo, tipo, nome){
  const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportarPauta(){
  const msg = document.getElementById('export-msg');
  const itens = itensParaExportar();
  if (!itens.length) { msg.textContent = 'Não há conteúdos na pauta para exportar.'; return; }
  const formato = document.getElementById('export-formato').value;
  const base = 'em-cena-pauta-' + toISODate(new Date());
  try {
    msg.textContent = 'Gerando ' + formato.toUpperCase() + '...';
    if (formato === 'pdf') baixarBlob(criarPDF(itens), 'application/pdf', base + '.pdf');
    else if (formato === 'xlsx') baixarBlob(gerarExcel(itens), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', base + '.xlsx');
    else if (formato === 'md') baixarBlob(gerarMarkdown(itens), 'text/markdown;charset=utf-8', base + '.md');
    else baixarBlob(gerarCSV(itens), 'text/csv;charset=utf-8', base + '.csv');
    msg.textContent = 'Arquivo ' + formato.toUpperCase() + ' gerado com ' + itens.length + ' conteúdo(s).';
  } catch (e) {
    msg.textContent = 'Erro ao exportar: ' + e.message;
  }
}
document.getElementById('exportar-pauta').addEventListener('click', exportarPauta);

// ---------- CENTRAL DE CONHECIMENTO ----------
function renderConhecimento(){
  const admin = isAdmin();
  document.getElementById('conc-novo').style.display = admin ? '' : 'none';
  if (!admin) document.getElementById('conc-form-card').style.display = 'none';
  const busca = (document.getElementById('conc-busca').value || '').toLowerCase().trim();
  const itens = state.conhecimento.filter(k =>
    !busca || (k.titulo || '').toLowerCase().includes(busca) || (k.corpo || '').toLowerCase().includes(busca)
  );
  const el = document.getElementById('conc-list');
  el.innerHTML = itens.length ? itens.map(k => {
    const arq = k.arquivado;
    return '<div class="task" style="flex-direction:column;align-items:stretch;gap:4px;' + (arq ? 'opacity:.55' : '') + '">' +
      '<div style="display:flex;align-items:center;gap:8px">' +
        '<span class="t-title" style="flex:1">' + escapeHtml(k.titulo) + (arq ? ' <span class="tag az60">arquivado</span>' : '') + '</span>' +
        (k.categoria ? '<span class="tag marfim">' + escapeHtml(k.categoria) + '</span>' : '') +
      '</div>' +
      (k.area ? '<div class="note">' + escapeHtml(k.area) + '</div>' : '') +
      (admin ? '<div class="row mt" style="gap:6px">' +
        '<button class="btn-az" data-edit-kc="' + escapeHtml(k.id) + '" style="padding:4px 10px;font-size:12px">Editar</button>' +
        '<button class="btn-az" data-arq-kc="' + escapeHtml(k.id) + '" style="padding:4px 10px;font-size:12px">' + (arq ? 'Desarquivar' : 'Arquivar') + '</button>' +
      '</div>' : '') +
    '</div>';
  }).join('') : '<div class="empty">Nenhum material encontrado.' + (admin ? ' Crie o primeiro com o botão abaixo.' : '') + '</div>';
  el.querySelectorAll('[data-edit-kc]').forEach(b => b.addEventListener('click', () => editarConhecimento(b.dataset.editKc)));
  el.querySelectorAll('[data-arq-kc]').forEach(b => b.addEventListener('click', () => alternarArquivar(b.dataset.arqKc)));
}

function editarConhecimento(id){
  const k = state.conhecimento.find(x => x.id === id);
  if (!k) return;
  conhecimentoEditandoId = id;
  document.getElementById('conc-form-title').textContent = 'Editar material';
  document.getElementById('conc-titulo').value = k.titulo || '';
  document.getElementById('conc-categoria').value = k.categoria || 'Manual';
  document.getElementById('conc-area').value = k.area || '';
  document.getElementById('conc-corpo').value = k.corpo || '';
  document.getElementById('conc-form-card').style.display = '';
  document.getElementById('conc-cancelar').style.display = '';
}
function limparFormConhecimento(){
  conhecimentoEditandoId = null;
  document.getElementById('conc-form-title').textContent = '＋ Novo material';
  ['conc-titulo','conc-area','conc-corpo'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('conc-categoria').value = 'Manual';
  document.getElementById('conc-form-card').style.display = 'none';
  document.getElementById('conc-cancelar').style.display = 'none';
  document.getElementById('conc-msg').textContent = '';
}
async function salvarConhecimento(){
  if (!isAdmin()) return;
  const titulo = document.getElementById('conc-titulo').value.trim();
  if (!titulo) { document.getElementById('conc-titulo').focus(); return; }
  const dados = {
    titulo,
    categoria: document.getElementById('conc-categoria').value,
    area: document.getElementById('conc-area').value.trim() || null,
    corpo: document.getElementById('conc-corpo').value || '',
    publicado: true,
    atualizado_em: new Date().toISOString()
  };
  const msg = document.getElementById('conc-msg');
  if (modoRemoto && supabaseClient) {
    let res;
    if (conhecimentoEditandoId) {
      res = await supabaseClient.from('knowledge_posts').update(dados).eq('id', conhecimentoEditandoId);
    } else {
      const { data: { user } } = await supabaseClient.auth.getUser();
      res = await supabaseClient.from('knowledge_posts').insert({ ...dados, autor_id: user ? user.id : null });
    }
    if (res.error) { msg.textContent = 'Erro: ' + res.error.message; return; }
  } else {
    if (conhecimentoEditandoId) {
      const k = state.conhecimento.find(x => x.id === conhecimentoEditandoId);
      if (k) Object.assign(k, dados);
    } else {
      state.conhecimento.push({ id: Date.now().toString(), ...dados, arquivado: false });
    }
    salvarLocal();
  }
  limparFormConhecimento();
  await recarregar();
}
async function alternarArquivar(id){
  if (!isAdmin()) return;
  const k = state.conhecimento.find(x => x.id === id);
  if (!k) return;
  const novo = !k.arquivado;
  if (modoRemoto && supabaseClient) {
    await supabaseClient.from('knowledge_posts').update({ arquivado: novo }).eq('id', id);
  } else {
    k.arquivado = novo; salvarLocal();
  }
  await recarregar();
}
document.getElementById('conc-novo').addEventListener('click', () => { limparFormConhecimento(); document.getElementById('conc-form-card').style.display = ''; });
document.getElementById('conc-cancelar').addEventListener('click', limparFormConhecimento);
document.getElementById('conc-salvar').addEventListener('click', salvarConhecimento);
document.getElementById('conc-busca').addEventListener('input', renderConhecimento);

// ---------- Init ----------
(async function init(){
  renderAll();
  try {
    const client = await initSupabase();
    if (!client) {
      mostrarApp();
      return;
    }
    const { data: { session } } = await client.auth.getSession();
    client.auth.onAuthStateChange(async (event, sess) => {
      if (sess) {
        await verificarAcesso(sess.user.id);
      } else {
        modoRemoto = false;
        state = carregarLocal();
        telaEntrada();
      }
    });
    if (session) {
      await verificarAcesso(session.user.id);
    } else {
      telaEntrada();
    }
  } catch (e) {
    console.warn('Supabase indisponível:', e);
    mostrarGate('<div class="gate-status">Falha ao conectar: ' + escapeHtml((e && e.message) || 'erro desconhecido') + '</div>');
  }
})();
