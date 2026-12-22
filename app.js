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
function renderWeek(){
  const hoje = new Date();
  const hojeIdx = (hoje.getDay() + 6) % 7;
  const base = inicioDaSemana();
  document.getElementById('week-grid').innerHTML = days.map((d, i) => {
    const data = new Date(base); data.setDate(base.getDate() + i);
    const iso = toISODate(data);
    // Publicações e prazos de produção no dia
    const posts = state.posts.filter(p => p.data === iso).map(p =>
      '<div class="post-chip ' + (p.formato === 'REEL' || p.formato === 'AO VIVO' ? 'reel' : '') + '" data-demand="' + escapeHtml(p.id) + '" style="cursor:pointer">' +
        (p.formato === 'REEL' ? '🎬' : p.formato === 'AO VIVO' ? '🔴' : p.formato === 'STORY' ? '📱' : '⬜') +
        ' ' + escapeHtml(p.titulo) + '</div>'
    ).join('');
    const prazos = state.posts.filter(p => p.prazo === iso).map(p =>
      '<div class="post-chip" data-demand="' + escapeHtml(p.id) + '" style="cursor:pointer;background:var(--az10)">📌 Prazo: ' + escapeHtml(p.titulo) + '</div>'
    ).join('');
    return '<div class="day ' + (i === hojeIdx ? 'today' : '') + '" data-day="' + i +
      '" role="button" tabindex="0" aria-label="Dia ' + d + ' ' + data.getDate() + '">' +
      '<span class="d-name">' + d + '</span>' +
      '<span class="d-num">' + data.getDate() + '</span>' + posts + prazos + '</div>';
  }).join('');
  document.getElementById('np-day').innerHTML = days
    .map((d, i) => '<option value="' + i + '">' + d + '</option>').join('');
  document.getElementById('week-label').textContent = rotuloSemana();
  // Clique em uma demanda no calendário abre a edição (admin) ou a produção
  document.getElementById('week-grid').querySelectorAll('[data-demand]').forEach(chip => {
    chip.addEventListener('click', e => {
      e.stopPropagation();
      const id = chip.dataset.demand;
      if (isAdmin()) { mostrarPagina('producao'); editarDemanda(id); }
      else { mostrarPagina('producao'); }
    });
  });
}
function selecionarDia(idx){
  document.getElementById('np-day').value = String(idx);
  document.getElementById('np-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('np-title').focus({ preventScroll: true });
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
async function addPost(){
  const dia = Number(document.getElementById('np-day').value);
  const formato = document.getElementById('np-type').value;
  const inputTitulo = document.getElementById('np-title');
  const titulo = inputTitulo.value.trim();
  if (!titulo) { inputTitulo.focus(); return; }
  const dataISO = toISODate(dataDoDia(dia));
  if (modoRemoto && supabaseClient) {
    await supabaseClient.from('content_items').insert({ titulo, formato, data_publicacao: dataISO, status: 'nao_iniciada' });
  } else {
    state.posts.push({ id: Date.now().toString(), titulo, formato, data: dataISO, status: 'nao_iniciada' });
    salvarLocal();
  }
  inputTitulo.value = '';
  await recarregar();
}

// ---------- Dashboard ----------
function renderDashboard(){
  const abertas = state.tasks.filter(t => !t.concluida).length;
  const concluidas = state.tasks.filter(t => t.concluida).length;
  const base = inicioDaSemana();
  const fim = new Date(base); fim.setDate(base.getDate() + 6);
  const isoBase = toISODate(base), isoFim = toISODate(fim);
  const postsSemana = state.posts.filter(p => p.data && p.data >= isoBase && p.data <= isoFim);
  document.getElementById('stat-open').textContent = abertas;
  document.getElementById('stat-done').textContent = concluidas;
  document.getElementById('stat-posts').textContent = postsSemana.length;
  document.getElementById('dash-posts').innerHTML = postsSemana.length
    ? '<div class="card">' + postsSemana.map(p => {
        const idx = days.findIndex((_, i) => toISODate(dataDoDia(i)) === p.data);
        return '<div class="task" style="background:var(--az10)">' +
          '<span class="tag">' + escapeHtml(p.formato) + '</span>' +
          '<span class="t-title">' + escapeHtml(p.titulo) + '</span>' +
          '<span class="t-who">' + escapeHtml(idx >= 0 ? days[idx] : p.data) + '</span>' +
        '</div>';
      }).join('') + '</div>'
    : '<div class="empty">Nenhuma publicação na pauta desta semana.</div>';
}

// ---------- Render geral ----------
function renderAll(){
  renderTasks();
  renderMembers();
  renderProducao();
  renderWeek();
  renderDashboard();
  renderConhecimento();
  document.getElementById('mode-note').textContent = modoRemoto
    ? 'Modo equipe: dados sincronizados com o Supabase.'
    : 'Modo local: os dados ficam salvos neste navegador/dispositivo. Entre para sincronizar com a equipe.';
}

// ---------- IMPORTAÇÃO DE MATERIAIS ----------
let importArquivoFile = null;

function detectarTipoArquivo(nome){
  const ext = nome.split('.').pop().toLowerCase();
  if (ext === 'csv') return 'csv';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'xlsx' || ext === 'xls') return 'excel';
  return null;
}

function parseCSV(texto){
  const linhas = texto.split(/\r?\n/).filter(l => l.trim());
  if (linhas.length < 2) return [];
  const headers = linhas[0].split(',').map(h => h.trim().replace(/^"|"$/g,''));
  return linhas.slice(1).map(l => {
    const cols = l.split(',').map(c => c.trim().replace(/^"|"$/g,''));
    const obj = {};
    headers.forEach((h, i) => { obj[h] = cols[i] || ''; });
    return obj;
  });
}

function parseMarkdown(texto){
  // Extrai headings e linhas de texto como registros simples
  const linhas = texto.split(/\r?\n/);
  const registros = [];
  let atual = null;
  for (const linha of linhas) {
    const h = linha.match(/^#{1,3}\s+(.*)/);
    if (h) {
      if (atual) registros.push(atual);
      atual = { titulo: h[1].trim(), tipo: 'markdown' };
    } else if (atual && linha.trim()) {
      atual.descricao = (atual.descricao ? atual.descricao + ' ' : '') + linha.trim();
    }
  }
  if (atual) registros.push(atual);
  return registros;
}

function parseExcel(buffer){
  if (!window.XLSX) throw new Error('Biblioteca de Excel não carregada.');
  const wb = window.XLSX.read(buffer, { type: 'array' });
  const primeira = wb.Sheets[wb.SheetNames[0]];
  const dados = window.XLSX.utils.sheet_to_json(primeira, { defval: '' });
  return dados;
}

async function processarArquivoImportacao(){
  const input = document.getElementById('imp-arquivo');
  const msg = document.getElementById('imp-msg');
  const file = input.files[0];
  if (!file) { msg.textContent = 'Selecione um arquivo primeiro.'; return; }
  const tipo = detectarTipoArquivo(file.name);
  if (!tipo) { msg.textContent = 'Formato não suportado. Use .md, .xlsx, .xls ou .csv.'; return; }
  msg.textContent = 'Processando ' + file.name + '...';
  try {
    let registros = [];
    if (tipo === 'csv' || tipo === 'markdown') {
      const texto = await file.text();
      registros = tipo === 'csv' ? parseCSV(texto) : parseMarkdown(texto);
    } else {
      const buffer = await file.arrayBuffer();
      registros = parseExcel(buffer);
    }
    if (!registros.length) { msg.textContent = 'Nenhum registro encontrado no arquivo.'; return; }
    importArquivoFile = file;
    importAtual = { tipo, nome: file.name, registros, duplicados: [] };
    detectarDuplicacoes();
    renderPreviaImportacao();
    msg.textContent = registros.length + ' registro(s) encontrado(s). Revise a prévia abaixo.';
  } catch (e) {
    msg.textContent = 'Erro ao processar: ' + e.message;
  }
}

function detectarDuplicacoes(){
  if (!importAtual) return;
  const titulosExistentes = new Set(state.posts.map(p => (p.titulo || '').toLowerCase().trim()));
  importAtual.duplicados = importAtual.registros
    .map((r, i) => ({ i, titulo: (r.titulo || r.Title || r.título || r.nome || '').toString() }))
    .filter(r => r.titulo && titulosExistentes.has(r.titulo.toLowerCase().trim()));
}

function renderPreviaImportacao(){
  const container = document.getElementById('imp-previa');
  if (!importAtual) { container.style.display = 'none'; return; }
  container.style.display = '';
  const regs = importAtual.registros;
  // Coleta todas as chaves para as colunas da tabela
  const colunas = [...new Set(regs.flatMap(r => Object.keys(r)))];
  const dupSet = new Set(importAtual.duplicados.map(d => d.i));
  let html = '<div class="card"><h3 style="margin-bottom:10px">Prévia da importação (' + regs.length + ' registro(s))</h3>';
  if (importAtual.duplicados.length) {
    html += '<div class="note" style="color:#b00;margin-bottom:10px">⚠ ' + importAtual.duplicados.length + ' registro(s) podem estar duplicados (título já existente na produção).</div>';
  }
  html += '<div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%;font-size:13px"><thead><tr>' +
    '<th style="text-align:left;padding:6px">#</th>' +
    colunas.map(c => '<th style="text-align:left;padding:6px">' + escapeHtml(c) + '</th>').join('') +
    '</tr></thead><tbody>';
  regs.forEach((r, i) => {
    html += '<tr style="' + (dupSet.has(i) ? 'background:#fff3cd' : '') + '">' +
      '<td style="padding:6px">' + (i + 1) + (dupSet.has(i) ? ' ⚠' : '') + '</td>' +
      colunas.map(c => '<td style="padding:6px;border-top:1px solid var(--az10)">' + escapeHtml(r[c]) + '</td>').join('') +
      '</tr>';
  });
  html += '</tbody></table></div>';
  html += '<div class="note mt">Campos ausentes devem ser preenchidos manualmente após a importação, se necessário. Nada será criado automaticamente a partir de roteiros ou orientações.</div>';
  html += '<div class="row mt">' +
    '<button class="btn-primary" id="imp-aprovar">Aprovar importação</button>' +
    '<button class="btn-az" id="imp-cancelar">Cancelar</button>' +
    '</div><div class="note mt" id="imp-aprovar-msg"></div></div>';
  container.innerHTML = html;
  document.getElementById('imp-aprovar').addEventListener('click', aprovarImportacao);
  document.getElementById('imp-cancelar').addEventListener('click', cancelarImportacao);
}

// Sanitiza nome de arquivo para uso seguro em keys do Storage
// (remove acentos, espaços e caracteres especiais que invalidam a key)
function sanitizarNomeArquivo(nome){
  return String(nome)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .toLowerCase();
}

async function aprovarImportacao(){
  if (!importAtual || !importArquivoFile) return;
  const msg = document.getElementById('imp-aprovar-msg');
  msg.textContent = 'Importando...';
  try {
    // 1. Upload do arquivo original para o bucket privado 'imports'
    const { data: { user } } = await supabaseClient.auth.getUser();
    const nomeSeguro = sanitizarNomeArquivo(importArquivoFile.name);
    const path = 'imports/' + (user ? user.id : 'anon') + '/' + Date.now() + '-' + nomeSeguro;
    const { error: upError } = await supabaseClient.storage.from('imports').upload(path, importArquivoFile);
    if (upError) throw new Error('Falha no upload: ' + upError.message);
    // 2. Registra a importação
    const { data: imp, error: impError } = await supabaseClient.from('imports').insert({
      arquivo_nome: importArquivoFile.name,
      arquivo_path: path,
      tipo: importAtual.tipo,
      enviado_por: user ? user.id : null,
      status: 'aprovado',
      dados_json: importAtual.registros,
      itens_criados: 0
    }).select().single();
    if (impError) throw new Error('Falha ao registrar importação: ' + impError.message);
    // 3. Cria content_items para registros NÃO duplicados
    const dupSet = new Set(importAtual.duplicados.map(d => d.i));
    let criados = 0;
    for (let i = 0; i < importAtual.registros.length; i++) {
      if (dupSet.has(i)) continue; // pula duplicados
      const r = importAtual.registros[i];
      const titulo = (r.titulo || r.Title || r.título || r.nome || '').toString().trim();
      if (!titulo) continue; // sem título, pula e sinaliza
      const { error } = await supabaseClient.from('content_items').insert({
        titulo,
        descricao: (r.descricao || r.Description || r.descrição || '').toString() || null,
        formato: 'POST',
        status: 'nao_iniciada',
        origem: 'importacao:' + importAtual.tipo
      });
      if (!error) criados++;
    }
    // 4. Atualiza itens_criados
    await supabaseClient.from('imports').update({ itens_criados: criados }).eq('id', imp.id);
    msg.textContent = 'Importação concluída: ' + criados + ' item(ns) criado(s) na produção. Duplicados foram ignorados.';
    importAtual = null; importArquivoFile = null;
    document.getElementById('imp-previa').style.display = 'none';
    document.getElementById('imp-arquivo').value = '';
    await recarregar();
  } catch (e) {
    msg.textContent = 'Erro: ' + e.message;
  }
}

function cancelarImportacao(){
  importAtual = null; importArquivoFile = null;
  document.getElementById('imp-previa').style.display = 'none';
  document.getElementById('imp-arquivo').value = '';
  document.getElementById('imp-msg').textContent = 'Importação cancelada.';
}

document.getElementById('imp-processar').addEventListener('click', processarArquivoImportacao);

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
