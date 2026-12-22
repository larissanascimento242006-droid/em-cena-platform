'use strict';

if (!Array.isArray(state.materiais)) state.materiais = [];
let mcDetalheId = null;
let mcLocalId = 0;
const mcRenderAllBase = renderAll;
const mcCarregarRemotoBase = carregarRemoto;
const mcAbrirDemandaBase = abrirDemanda;

if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js?v=5';

function mcNormalizar(valor){
  return String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
function mcCampo(registro, chaves){
  const entradas = Object.entries(registro || {});
  for (const chave of chaves) {
    const alvo = mcNormalizar(chave);
    const encontrada = entradas.find(([k]) => mcNormalizar(k) === alvo);
    if (encontrada && encontrada[1] !== null && encontrada[1] !== undefined && String(encontrada[1]).trim()) return encontrada[1];
  }
  for (const chave of chaves) {
    const alvo = mcNormalizar(chave);
    const encontrada = entradas.find(([k]) => mcNormalizar(k).includes(alvo));
    if (encontrada && encontrada[1] !== null && encontrada[1] !== undefined && String(encontrada[1]).trim()) return encontrada[1];
  }
  return null;
}
function mcId(registro){
  const valor = mcCampo(registro, ['ID', 'ID do conteúdo', 'ID do conteudo', 'Content ID', 'Referência do conteúdo', 'Referencia do conteudo', 'referencia_externa']);
  return valor ? String(valor).trim() : null;
}
function mcTitulo(registro){
  const valor = mcCampo(registro, ['Tema', 'Título do conteúdo', 'Titulo do conteudo', 'Título', 'Title', 'Nome']);
  return valor ? String(valor).trim() : '';
}
function mcHtmlTexto(valor){
  return escapeHtml(valor).replace(/\n/g, '<br>');
}
function mcLimparTexto(valor){
  return String(valor || '')
    .replace(/\*\*/g, '')
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/gm, '')
    .trim();
}
function mcStatusProducao(valor){
  const texto = mcNormalizar(valor);
  if (texto.includes('aprovad')) return 'aprovada';
  if (texto.includes('conclu')) return 'concluida';
  if (texto.includes('andamento')) return 'em_andamento';
  if (texto.includes('revis')) return 'aguardando_revisao';
  if (texto.includes('ajust')) return 'ajustes_solicitados';
  return 'nao_iniciada';
}
function mcFormatoProducao(valor){
  const texto = mcNormalizar(valor);
  if (texto.includes('reel') || texto.includes('video')) return 'REEL';
  if (texto.includes('story') || texto.includes('stories')) return 'STORY';
  if (texto.includes('ao vivo') || texto.includes('live')) return 'AO VIVO';
  return 'POST';
}
function mcStatusMaterial(registro){
  const status = mcCampo(registro, ['Status', 'Status do material']);
  const recomendacao = mcCampo(registro, ['Recomendação', 'Recomendacao']);
  const texto = mcNormalizar([status, recomendacao].filter(Boolean).join(' '));
  if (texto.includes('aprovad')) return 'aprovado';
  if (texto.includes('recomendad')) return 'recomendado';
  return status ? String(status) : null;
}
function mcMapearCalendario(registro){
  const id = mcId(registro);
  const titulo = mcTitulo(registro) || id;
  if (!titulo) return null;
  const prazoRaw = mcCampo(registro, ['Prazo de entrega', 'Prazo', 'Data de entrega']);
  const prazo = converterDataBR(prazoRaw);
  const statusOriginal = mcCampo(registro, ['Status', 'Status do conteúdo', 'Status do conteudo']);
  const objetivo = mcCampo(registro, ['Objetivo', 'Objetivo da publicação']);
  const abordagem = mcCampo(registro, ['Abordagem', 'Abordagem editorial']);
  const formatoOriginal = mcCampo(registro, ['Formato', 'Formato do conteúdo', 'Formato do conteudo']);
  const observacoes = mcCampo(registro, ['Observações', 'Observacoes']);
  const dados = {
    titulo,
    status: mcStatusProducao(statusOriginal),
    data_publicacao: converterDataBR(mcCampo(registro, ['Data', 'Data de publicação', 'Data de Publicação', 'Publicação'])),
    prazo,
    formato: mcFormatoProducao(formatoOriginal),
    evento: mcCampo(registro, ['Evento', 'Culto']),
    descricao: [objetivo, abordagem].filter(Boolean).join('\n') || mcCampo(registro, ['Descrição', 'Descricao'])
  };
  const campos = {
    referencia_externa: id,
    formato_original: formatoOriginal,
    pilar: mcCampo(registro, ['Pilar']),
    objetivo,
    abordagem,
    canal: mcCampo(registro, ['Canal']),
    cta: mcCampo(registro, ['CTA', 'Chamada para ação', 'Chamada para acao']),
    captacao: mcCampo(registro, ['Captação necessária', 'Captacao necessaria', 'Captação']),
    responsavel_producao: mcCampo(registro, ['Responsável pela produção', 'Responsavel pela producao']),
    proxima_skill: mcCampo(registro, ['Próxima Skill', 'Proxima Skill']),
    status_original: statusOriginal,
    prazo_revisao: mcCampo(registro, ['Prazo de revisão e aprovação', 'Prazo de revisao e aprovacao', 'Revisão e aprovação'])
  };
  Object.entries(campos).forEach(([campo, valor]) => {
    if (valor !== null && valor !== undefined && String(valor).trim()) dados[campo] = String(valor).trim();
  });
  const notas = [];
  if (observacoes) notas.push(String(observacoes));
  if (prazoRaw && !prazo) notas.push('Prazo de entrega original: ' + prazoRaw);
  if (notas.length) dados.observacoes = notas.join('\n');
  return dados;
}
function mcParseMarkdownGenerico(texto){
  const registros = [];
  let atual = null;
  function finalizar(){
    if (atual) { registros.push(atual); atual = null; }
  }
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const heading = linha.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      finalizar();
      const titulo = heading[1].trim();
      const id = titulo.match(/(VIR-\d+)/i);
      atual = { titulo, _texto: '' };
      if (id) atual.ID = id[1].toUpperCase();
      continue;
    }
    if (!atual || !linha.trim()) continue;
    const campo = linha.match(/^\s*(?:\*\*)?([^:*\n]{1,60}?)(?:\*\*)?\s*:\s*(.+)$/);
    if (campo) {
      const chave = campo[1].trim().replace(/\*\*/g, '');
      atual[chave] = campo[2].trim().replace(/\*\*$/, '');
    } else {
      atual._texto = (atual._texto ? atual._texto + '\n' : '') + linha.trim();
    }
  }
  finalizar();
  return registros;
}
function mcRegistrosDeTabelaTexto(texto){
  const linhas = String(texto || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const indice = linhas.findIndex(l => (l.includes('|') || l.includes('\t')) && /ID|Tema|Data|Gancho|Roteiro|Legenda/i.test(l));
  if (indice < 0 || indice >= linhas.length - 1) return [];
  const delimitador = linhas[indice].includes('\t') ? '\t' : '|';
  const headers = linhas[indice].split(delimitador).map(h => h.trim().replace(/^\||\|$/g, '')).filter(Boolean);
  if (headers.length < 2) return [];
  const normalizados = headers.map(mcNormalizar);
  const temId = normalizados.some(h => ['id', 'id do conteudo', 'content id', 'referencia do conteudo'].includes(h));
  const temTemaEData = normalizados.includes('tema') && normalizados.includes('data');
  if (!temId && !temTemaEData) return [];
  return linhas.slice(indice + 1).filter(l => !/^\s*\|?\s*:?-{3,}/.test(l)).map(l => {
    const cols = l.split(delimitador).map(c => c.trim().replace(/^\||\|$/g, ''));
    const registro = {};
    headers.forEach((h, i) => { if (cols[i]) registro[h] = cols[i]; });
    return registro;
  }).filter(r => Object.keys(r).length);
}
function mcSecoesPorID(texto){
  const preambulo = [];
  const secoes = [];
  let atual = null;
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const heading = linha.match(/^\s*(?:#{1,4}\s+)?(VIR-\d+)\s+(?:—|–|-)\s+(.+?)\s*$/i);
    if (heading) {
      if (atual) secoes.push(atual);
      atual = { id: heading[1].toUpperCase(), titulo: heading[2].trim(), linhas: [linha] };
    } else if (atual) atual.linhas.push(linha);
    else preambulo.push(linha);
  }
  if (atual) secoes.push(atual);
  return { preambulo: preambulo.join('\n'), secoes: secoes.map(s => ({ ...s, texto: s.linhas.join('\n') })) };
}
function mcCampoSecao(texto, nome){
  const match = String(texto || '').match(new RegExp('(?:\\*\\*)?' + nome + '(?:\\*\\*)?\\s*:\\s*([^\\n]+)', 'i'));
  return match ? match[1].trim().replace(/^["“]|["”]$/g, '') : null;
}
function mcCelulasTabela(linha){
  const cols = String(linha || '').split('|').map(c => c.trim());
  if (String(linha || '').trim().startsWith('|')) cols.shift();
  if (String(linha || '').trim().endsWith('|')) cols.pop();
  return cols;
}
function mcEstruturarRoteiroMarkdown(texto){
  const linhas = String(texto || '').split(/\r?\n/);
  const indice = linhas.findIndex(linha => {
    if (!linha.includes('|')) return false;
    const celulas = mcCelulasTabela(linha);
    return celulas.length >= 2 && /^(tela|cena|slide|bloco|numero|Número)(\s*\/\s*bloco)?$/i.test(celulas[0].replace(/\*{2}/g, '').trim());
  });
  if (indice < 0) return { cenas: [] };
  const headers = mcCelulasTabela(linhas[indice]);
  if (headers.length < 2) return { cenas: [] };
  const tipo = mcNormalizar(headers[0]).includes('cena') ? 'cena' : mcNormalizar(headers[0]).includes('slide') ? 'slide' : mcNormalizar(headers[0]).includes('bloco') ? 'bloco' : 'tela';
  const cenas = [];
  for (const linha of linhas.slice(indice + 1)) {
    if (!linha.includes('|') || /^\s*\|?\s*:?-{3,}/.test(linha)) continue;
    const cols = mcCelulasTabela(linha);
    if (cols.length < 2) continue;
    const cena = { numero: '', tipo, objetivo: '', acao: '', fala: '', texto: '', cta: '', observacoes: '', extras: [] };
    headers.forEach((header, i) => {
      const campo = mcCampoColuna(header, i);
      const valor = (cols[i] || '').trim();
      if (!valor) return;
      if (campo === 'numero') cena.numero = valor;
      else if (campo.startsWith('extra_')) cena.extras.push(header + ': ' + valor);
      else cena[campo] = (cena[campo] ? cena[campo] + ' ' : '') + valor;
    });
    if (cena.numero || cena.fala || cena.texto || cena.acao || cena.objetivo) cenas.push(cena);
  }
  return {
    cenas,
    Objetivo: mcValorMetadata(texto, 'Objetivo'),
    Formato: mcValorMetadata(texto, 'Formato'),
    Duracao: mcValorMetadata(texto, 'Duração proposta'),
    Material: mcValorMetadata(texto, 'Material'),
    Gancho: mcValorMetadata(texto, 'Gancho aprovado'),
    Proposta: mcValorMetadata(texto, 'Proposta'),
    Pendências: mcPendenciasRoteiro(texto),
    Notas: mcNotasRoteiro(texto)
  };
}
function mcCenaDeRegistro(registro){
  const tela = mcCampo(registro, ['Tela']);
  const cena = mcCampo(registro, ['Cena']);
  const slide = mcCampo(registro, ['Slide']);
  const bloco = mcCampo(registro, ['Bloco']);
  const numero = mcCampo(registro, ['Número', 'Numero']);
  const temBloco = Boolean(tela || cena || slide || bloco || numero);
  return {
    numero: String(numero || tela || cena || slide || bloco || ''),
    tipo: slide ? 'slide' : cena ? 'cena' : bloco ? 'bloco' : 'tela',
    objetivo: mcCampo(registro, ['Objetivo da tela', 'Função do slide']) || (temBloco ? mcCampo(registro, ['Objetivo']) : ''),
    acao: mcCampo(registro, ['Ação', 'Ação / acontecimento']),
    fala: mcCampo(registro, ['Fala', 'Narração', 'Fala / narração']),
    texto: mcCampo(registro, ['Texto na tela', 'Texto do slide', 'Texto / chamada', 'Texto']),
    cta: mcCampo(registro, ['Interação ou CTA', 'CTA', 'Interação']),
    observacoes: mcCampo(registro, ['Observações', 'Observações funcionais']),
    extras: []
  };
}
function mcAgruparRoteiros(registros){
  const grupos = new Map();
  for (const registro of registros) {
    const chave = mcId(registro) || mcNormalizar(mcTitulo(registro)) || 'sem-id';
    if (!grupos.has(chave)) grupos.set(chave, { ...registro, ID: mcId(registro) || registro.ID, Tema: mcTitulo(registro) || registro.Tema, cenas: [] });
    const grupo = grupos.get(chave);
    if (Array.isArray(registro.cenas) && registro.cenas.length) grupo.cenas.push(...registro.cenas);
    else {
      const cena = mcCenaDeRegistro(registro);
      if (cena.numero || cena.fala || cena.texto || cena.acao || cena.objetivo || cena.cta || cena.observacoes) grupo.cenas.push(cena);
      else {
        const texto = registro.Roteiro || registro._texto_completo;
        if (texto) {
          const estruturado = mcEstruturarRoteiroMarkdown(texto);
          if (estruturado.cenas.length) grupo.cenas.push(...estruturado.cenas);
          else if (!grupo.Roteiro) grupo.Roteiro = texto;
        }
      }
    }
    for (const campo of ['Objetivo', 'Formato', 'Duracao', 'Material', 'Gancho', 'Proposta', 'Pendências', 'Notas']) {
      if (!grupo[campo] && registro[campo]) grupo[campo] = registro[campo];
    }
  }
  return [...grupos.values()].map(grupo => {
    if (!grupo.Roteiro && grupo.cenas.length) grupo.Roteiro = grupo.cenas.map(cena => [cena.tipo, cena.numero, cena.objetivo, cena.acao, cena.fala, cena.texto, cena.cta, cena.observacoes].filter(Boolean).join(' | ')).join('\n');
    return grupo;
  });
}
function mcParseRoteiros(texto){
  const { secoes } = mcSecoesPorID(texto);
  return secoes.map(s => ({
    ID: s.id,
    Tema: s.titulo,
    Roteiro: mcLimparTexto(s.texto),
    ...mcEstruturarRoteiroMarkdown(s.texto),
    _texto_completo: s.texto
  }));
}
function mcParseLegendas(texto){
  const { secoes } = mcSecoesPorID(texto);
  return secoes.map(s => {
    const legenda = s.texto.match(/LEGENDA PRONTA PARA PUBLICAÇÃO\s*([\s\S]*?)(?=(?:\*\*)?CTA:(?:\*\*)?|$)/i);
    const cta = s.texto.match(/(?:\*\*)?CTA:(?:\*\*)?\s*["“]([^"”]+)["”]/i);
    const hashtags = mcCampoSecao(s.texto, 'HASHTAGS');
    const observacoes = mcCampoSecao(s.texto, 'OBSERVAÇÕES INTERNAS');
    return {
      ID: s.id,
      Tema: s.titulo,
      Legenda: mcLimparTexto(legenda ? legenda[1] : ''),
      CTA: cta ? cta[1] : mcCampoSecao(s.texto, 'CTA'),
      HASHTAGS: hashtags,
      Observações: observacoes,
      Formato: mcCampoSecao(s.texto, 'Formato'),
      Objetivo: mcCampoSecao(s.texto, 'Objetivo'),
      _texto_completo: s.texto
    };
  }).filter(r => r.Legenda);
}
function mcParseDirecaoArte(texto){
  const { preambulo, secoes } = mcSecoesPorID(texto);
  const registros = secoes.map(s => ({
    ID: s.id,
    Tema: s.titulo,
    Direção: mcLimparTexto(s.texto),
    _texto_completo: s.texto
  }));
  if (preambulo.trim()) registros.unshift({
    ID: null,
    Tema: 'Direção de arte da campanha',
    Direção: mcLimparTexto(preambulo),
    _geral: true,
    _texto_completo: preambulo
  });
  return registros;
}
function mcParseGanchosTexto(texto){
  const { secoes } = mcSecoesPorID(texto);
  if (!secoes.length) return mcParseMarkdownGenerico(texto);
  return secoes.map(s => ({
    ID: s.id,
    Tema: s.titulo,
    Alternativa: mcCampoSecao(s.texto, 'Alternativa'),
    'Gancho proposto': mcCampoSecao(s.texto, 'Gancho proposto') || mcLimparTexto(s.texto),
    Recomendação: mcCampoSecao(s.texto, 'Recomendação'),
    Observações: mcCampoSecao(s.texto, 'Observações'),
    _texto_completo: s.texto
  }));
}
function mcRegistrosDeTexto(texto, categoria){
  if (categoria === 'roteiro') {
    const roteiros = mcParseRoteiros(texto);
    if (roteiros.length) return roteiros;
  }
  if (categoria === 'legenda') {
    const legendas = mcParseLegendas(texto);
    if (legendas.length) return legendas;
  }
  if (categoria === 'direcao_arte' && mcSecoesPorID(texto).secoes.length) return mcParseDirecaoArte(texto);
  const tabela = mcRegistrosDeTabelaTexto(texto);
  if (tabela.length) return tabela;
  if (categoria === 'gancho') return mcParseGanchosTexto(texto);
  if (categoria === 'roteiro') return mcParseRoteiros(texto);
  if (categoria === 'legenda') return mcParseLegendas(texto);
  if (categoria === 'direcao_arte') return mcParseDirecaoArte(texto);
  const { secoes } = mcSecoesPorID(texto);
  if (secoes.length) return secoes.map(s => ({ ID: s.id, Tema: s.titulo, _texto_completo: s.texto }));
  return mcParseMarkdownGenerico(texto);
}
async function mcExtrairPaginasPDF(buffer){
  if (!window.pdfjsLib) throw new Error('Biblioteca PDF não carregada.');
  const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  const paginas = [];
  for (let numero = 1; numero <= pdf.numPages; numero++) {
    const pagina = await pdf.getPage(numero);
    const conteudo = await pagina.getTextContent();
    const items = conteudo.items.filter(item => item.str && item.str.trim()).map(item => ({
      x: item.transform[4],
      y: item.transform[5],
      texto: item.str
    }));
    paginas.push({ numero, items });
  }
  return paginas;
}
function mcTextoDePaginas(paginas){
  return paginas.map(pagina => {
    const itens = pagina.items.slice().sort((a, b) => b.y - a.y || a.x - b.x);
    const linhas = [];
    let linha = [];
    let yAnterior = null;
    for (const item of itens) {
      if (yAnterior !== null && Math.abs(yAnterior - item.y) > 2 && linha.length) {
        linhas.push(linha.join(' '));
        linha = [];
      }
      linha.push(item.texto);
      yAnterior = item.y;
    }
    if (linha.length) linhas.push(linha.join(' '));
    return linhas.join('\n');
  }).join('\n');
}
async function mcExtrairTextoPDF(buffer){
  return mcTextoDePaginas(await mcExtrairPaginasPDF(buffer));
}
function mcSecoesPaginas(paginas){
  const secoes = [];
  let atual = null;
  for (const pagina of paginas) {
    for (const item of pagina.items) {
      const heading = item.texto.match(/^\s*(?:#{1,4}\s+)?(VIR-\d+)\s+(?:—|–|-)\s+(.+?)\s*$/i);
      if (heading) {
        atual = { id: heading[1].toUpperCase(), titulo: heading[2].trim(), paginas: [] };
        secoes.push(atual);
      }
      if (!atual) continue;
      let destino = atual.paginas.find(p => p.numero === pagina.numero);
      if (!destino) {
        destino = { numero: pagina.numero, items: [] };
        atual.paginas.push(destino);
      }
      destino.items.push(item);
    }
  }
  return secoes;
}
function mcColunasTabela(itens){
  const header = itens.find(item => /^(Tela|Cena|Slide|Bloco)$/i.test(item.texto.trim()));
  if (!header) return null;
  const labels = itens.filter(item =>
    Math.abs(item.y - header.y) <= 16 &&
    item.x >= header.x - 5 &&
    !/^\d{1,2}$/.test(item.texto.trim())
  );
  const grupos = [];
  for (const item of labels.sort((a, b) => a.x - b.x || b.y - a.y)) {
    let grupo = grupos.find(g => Math.abs(g.x - item.x) < 20);
    if (!grupo) {
      grupo = { x: item.x, itens: [] };
      grupos.push(grupo);
    }
    grupo.itens.push(item);
  }
  grupos.sort((a, b) => a.x - b.x);
  return {
    header,
    tipo: header.texto.trim().toLowerCase(),
    colunas: grupos.map(grupo => ({
      x: grupo.x,
      rotulo: grupo.itens.sort((a, b) => b.y - a.y).map(item => item.texto).join(' ')
    }))
  };
}
function mcCampoColuna(rotulo, indice){
  const texto = mcNormalizar(rotulo);
  if (['tela', 'cena', 'slide', 'bloco', 'numero', 'slide / bloco', 'slide/bloco'].includes(texto)) return 'numero';
  if (texto.includes('fala') || texto.includes('narracao')) return 'fala';
  if (texto.includes('interacao') || texto.includes('cta')) return 'cta';
  if (texto.includes('observa')) return 'observacoes';
  if (texto.includes('momento do culto')) return 'objetivo';
  if (texto.includes('texto')) return 'texto';
  if (texto.includes('acao')) return 'acao';
  if (texto.includes('objetivo') || texto.includes('funcao')) return 'objetivo';
  return 'extra_' + indice;
}
function mcCenasDaPagina(itens, estado){
  const tabela = mcColunasTabela(itens);
  const colunas = tabela ? tabela.colunas : estado.colunas;
  if (!colunas || !colunas.length) return { cenas: [], estado };
  const sceneX = tabela ? tabela.header.x : colunas[0].x;
  const tipo = tabela ? tabela.tipo : estado.tipo;
  const rotulosIgnorados = ['momento do culto', 'slide / bloco', 'elemento', 'tela', 'cena', 'slide', 'bloco'];
  const corte = itens.find(item =>
    /^(Pendências|Handoff|Observações funcionais|Plano B)\b/i.test(item.texto.trim()) && item.x < sceneX
  );
  const numeros = itens.filter(item =>
    item.x >= sceneX - 2 && item.x <= sceneX + 5 &&
    item.y < (tabela ? tabela.header.y - 15 : Infinity) &&
    (!corte || item.y > corte.y) &&
    !rotulosIgnorados.includes(mcNormalizar(item.texto)) &&
    item.texto.trim() !== '•'
  ).sort((a, b) => b.y - a.y);
  if (!numeros.length) return { cenas: [], estado: { colunas, tipo } };
  const limite = corte || itens.find(item => /^Pendências:/i.test(item.texto.trim()));
  const cenas = numeros.map((numero, indice) => {
    const upper = indice === 0
      ? (tabela ? tabela.header.y - 15 : numero.y + 25)
      : (numeros[indice - 1].y + numero.y) / 2;
    const lower = indice < numeros.length - 1
      ? (numero.y + numeros[indice + 1].y) / 2
      : (limite ? limite.y : -Infinity);
    const cena = {
      numero: numero.texto.trim(),
      tipo,
      objetivo: '',
      acao: '',
      fala: '',
      texto: '',
      cta: '',
      observacoes: '',
      extras: []
    };
    const linha = itens.filter(item => item.y < upper && item.y > lower && item.x >= sceneX - 2);
    for (const item of linha) {
      if (item === numero || /^Pendências:/i.test(item.texto)) continue;
      let coluna = null;
      let menorDistancia = Infinity;
      for (const candidata of colunas) {
        const distancia = Math.abs(candidata.x - item.x);
        if (distancia < menorDistancia) { menorDistancia = distancia; coluna = candidata; }
      }
      if (!coluna) continue;
      const indiceColuna = colunas.indexOf(coluna);
      const campo = mcCampoColuna(coluna.rotulo, indiceColuna);
      const texto = item.texto.trim();
      if (campo === 'numero') continue;
      if (campo.startsWith('extra_')) cena.extras.push(coluna.rotulo + ': ' + texto);
      else cena[campo] = (cena[campo] ? cena[campo] + ' ' : '') + texto;
    }
    return cena;
  });
  return { cenas, estado: { colunas, tipo } };
}
function mcPendenciasRoteiro(texto){
  const linhas = String(texto || '').split(/\r?\n/);
  const indice = linhas.findIndex(linha => /^Pendências:/i.test(linha.trim()));
  if (indice < 0) return null;
  const partes = [linhas[indice].trim().replace(/^Pendências:\s*/i, '')];
  for (let i = indice + 1; i < linhas.length; i++) {
    const linha = linhas[i].trim();
    if (/^(Handoff\b|Status:\s*|Próxima ação:)/i.test(linha)) break;
    partes.push(linha);
  }
  return mcLimparTexto(partes.join('\n')) || null;
}
function mcNotasRoteiro(texto){
  const notas = [];
  let atual = null;
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const textoLinha = linha.trim();
    const inicio = textoLinha.match(/^(Observações funcionais|Plano B \(foto\)):\s*(.*)$/i);
    if (inicio) {
      atual = { titulo: inicio[1], texto: inicio[2] };
      notas.push(atual);
      continue;
    }
    if (/^(Pendências:|Handoff\b|VIR-\d+\b)/i.test(textoLinha)) {
      atual = null;
      continue;
    }
    if (atual && textoLinha) atual.texto += (atual.texto ? ' ' : '') + textoLinha;
  }
  return notas.map(nota => nota.titulo + ': ' + nota.texto).join('\n\n') || null;
}
function mcValorMetadata(texto, nome){
  const linhas = String(texto || '').split(/\r?\n/);
  const escapeRegex = valor => String(valor).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rotulo = new RegExp('(?:^|\\|)\\s*(?:\\*\\*)?' + escapeRegex(nome) + '(?:\\*\\*)?\\s*:\\s*', 'i');
  const outroCampo = new RegExp('(?:^|\\|)\\s*(?:\\*\\*)?(Tema|Objetivo|Formato|Duração proposta|Material|Gancho aprovado|Proposta|Versão)(?:\\*\\*)?\\s*:', 'i');
  const inicioBloco = /^(?:VIR-\d+|#{1,4}\s|Tela\b|Cena\b|Slide\b|Bloco\b|Objetivo da|tela$|Fala \/|narração$|Ação\b|Texto\b|Observações\b|Momento do culto\b|Função\b|Interação\b|Pendências\s*:|Handoff\b|Observações funksionis\s*:|Plano B\b|Roteiro mínimo\b)/i;
  for (let i = 0; i < linhas.length; i++) {
    const match = linhas[i].match(rotulo);
    if (!match) continue;
    const resto = linhas[i].slice((match.index || 0) + match[0].length);
    const temSeparador = resto.includes('|');
    let valor = resto.split('|')[0].trim().replace(/\*{2}$/, '').trim();
    if (!temSeparador) {
      for (let j = i + 1; j < linhas.length; j++) {
        const linha = linhas[j].trim();
        if (!linha || inicioBloco.test(linha)) break;
        const separador = linha.indexOf('|');
        const antesDoSeparador = separador >= 0 ? linha.slice(0, separador).trim() : linha;
        if (separador >= 0 && antesDoSeparador && !outroCampo.test(antesDoSeparador)) {
          valor += (valor ? ' ' : '') + antesDoSeparador;
          break;
        }
        if (outroCampo.test(linha)) break;
        const continuacao = linha.split('|')[0].trim();
        if (!continuacao) break;
        valor += (valor ? ' ' : '') + continuacao;
        if (linha.includes('|')) break;
      }
    }
    return valor || null;
  }
  return null;
}
function mcParseRoteirosPaginas(paginas){
  return mcSecoesPaginas(paginas).map(secao => {
    const texto = mcTextoDePaginas(secao.paginas);
    let estado = { colunas: null, tipo: 'tela' };
    const cenas = [];
    for (const pagina of secao.paginas) {
      const resultado = mcCenasDaPagina(pagina.items, estado);
      cenas.push(...resultado.cenas);
      estado = resultado.estado;
    }
    return {
      ID: secao.id,
      Tema: secao.titulo,
      Roteiro: mcLimparTexto(texto),
      Objetivo: mcValorMetadata(texto, 'Objetivo'),
      Formato: mcValorMetadata(texto, 'Formato'),
      Duracao: mcValorMetadata(texto, 'Duração proposta'),
      Material: mcValorMetadata(texto, 'Material'),
      Gancho: mcValorMetadata(texto, 'Gancho aprovado'),
      Proposta: mcValorMetadata(texto, 'Proposta'),
      Pendências: mcPendenciasRoteiro(texto),
      Notas: mcNotasRoteiro(texto),
      cenas,
      _texto_completo: texto
    };
  });
}
function mcDetectarTipo(nome){
  if (String(nome).toLowerCase().endsWith('.pdf')) return 'pdf';
  return detectarTipoArquivo(nome);
}
async function mcRegistrosDoArquivo(file, tipo, categoria){
  let registros;
  if (tipo === 'csv') registros = parseCSV(await file.text());
  else if (tipo === 'excel') registros = parseExcel(await file.arrayBuffer());
  else if (tipo === 'pdf') {
    const buffer = await file.arrayBuffer();
    registros = categoria === 'roteiro'
      ? mcParseRoteirosPaginas(await mcExtrairPaginasPDF(buffer))
      : mcRegistrosDeTexto(mcTextoDePaginas(await mcExtrairPaginasPDF(buffer)), categoria);
  } else registros = mcRegistrosDeTexto(await file.text(), categoria);
  return categoria === 'roteiro' ? mcAgruparRoteiros(registros) : registros;
}
function mcTextoMaterial(registro, categoria){
  const campos = {
    gancho: ['Gancho proposto', 'Gancho', 'Hook'],
    roteiro: ['Roteiro', 'Roteiro completo', 'Texto do roteiro', 'Conteúdo'],
    legenda: ['Legenda', 'Legenda pronta para publicação', 'Texto da legenda'],
    direcao_arte: ['Direção de arte', 'Direção visual', 'Orientação de arte', 'Direção']
  };
  return mcCampo(registro, [...(campos[categoria] || []), '_texto_completo']);
}
function mcEncontrarConteudo(registro){
  const id = mcId(registro);
  const titulo = mcNormalizar(mcTitulo(registro));
  let encontrados = [];
  if (id) encontrados = state.posts.filter(p => mcNormalizar(p.referencia_externa) === mcNormalizar(id));
  if (!encontrados.length && titulo) encontrados = state.posts.filter(p => mcNormalizar(p.titulo) === titulo);
  if (!encontrados.length && titulo) encontrados = state.posts.filter(p => mcNormalizar(p.titulo).includes(titulo) || titulo.includes(mcNormalizar(p.titulo)));
  return encontrados.length === 1 ? encontrados[0] : null;
}
async function mcRegistrarImport(file, tipo, categoria, registros, user){
  const path = 'imports/' + user.id + '/' + Date.now() + '-' + mcLocalId++ + '-' + sanitizarNomeArquivo(file.name);
  const { error: uploadError } = await supabaseClient.storage.from('imports').upload(path, file);
  if (uploadError) throw new Error('falha no upload: ' + uploadError.message);
  const { data: importacao, error } = await supabaseClient.from('imports').insert({
    arquivo_nome: file.name,
    arquivo_path: path,
    tipo,
    categoria,
    enviado_por: user.id,
    status: 'aprovado',
    dados_json: registros,
    itens_criados: 0
  }).select().single();
  if (error) throw new Error('falha ao registrar importação: ' + error.message);
  return importacao;
}
async function mcImportarCalendario(registros, importacao){
  const resultado = { criados: 0, atualizados: 0, erros: [] };
  for (const registro of registros) {
    const item = mcMapearCalendario(registro);
    if (!item) { resultado.erros.push('registro sem título ou ID'); continue; }
    const existente = state.posts.find(p =>
      (item.referencia_externa && mcNormalizar(p.referencia_externa) === mcNormalizar(item.referencia_externa)) ||
      mcNormalizar(p.titulo) === mcNormalizar(item.titulo)
    );
    try {
      if (existente) {
        const { error } = await supabaseClient.from('content_items').update(item).eq('id', existente.id);
        if (error) throw error;
        Object.assign(existente, item, { data: item.data_publicacao || existente.data });
        resultado.atualizados++;
      } else {
        const { data, error } = await supabaseClient.from('content_items').insert(item).select().single();
        if (error) throw error;
        const salvo = data || { ...item, id: 'local-' + (++mcLocalId) };
        salvo.data = salvo.data_publicacao || salvo.data;
        state.posts.push(salvo);
        resultado.criados++;
      }
    } catch (e) {
      resultado.erros.push((item.referencia_externa || item.titulo) + ': ' + e.message);
    }
  }
  return resultado;
}
async function mcImportarMateriais(registros, importacao, categoria){
  const resultado = { criados: 0, atualizados: 0, semVinculo: [], semConteudo: 0, erros: [] };
  for (const registro of registros) {
    const conteudo = mcTextoMaterial(registro, categoria);
    if (!conteudo) { resultado.semConteudo++; continue; }
    const global = categoria === 'direcao_arte' && (!mcId(registro) || registro._geral);
    const item = global ? null : mcEncontrarConteudo(registro);
    if (!global && !item) {
      resultado.semVinculo.push(mcId(registro) || mcTitulo(registro) || 'sem referência');
      continue;
    }
    const contentId = global ? null : item.id;
    const alternativa = mcCampo(registro, ['Alternativa', 'Versão']) || (global ? 'geral' : null);
    const dados = {
      content_id: contentId,
      tipo: categoria,
      alternativa: alternativa ? String(alternativa) : null,
      titulo: mcTitulo(registro) || (global ? 'Direção de arte da campanha' : null),
      conteudo: String(conteudo),
      dados_json: registro,
      status: mcStatusMaterial(registro),
      import_id: importacao.id,
      atualizado_em: new Date().toISOString()
    };
    const existente = (state.materiais || []).find(m =>
      m.tipo === categoria &&
      String(m.content_id || '') === String(contentId || '') &&
      (alternativa ? mcNormalizar(m.alternativa) === mcNormalizar(alternativa) : !m.alternativa)
    );
    try {
      if (existente) {
        const { error } = await supabaseClient.from('content_materials').update(dados).eq('id', existente.id);
        if (error) throw error;
        Object.assign(existente, dados);
        resultado.atualizados++;
      } else {
        const { data, error } = await supabaseClient.from('content_materials').insert(dados).select().single();
        if (error) throw error;
        (state.materiais || (state.materiais = [])).push(data || { ...dados, id: 'local-' + (++mcLocalId) });
        resultado.criados++;
      }
    } catch (e) {
      resultado.erros.push((mcId(registro) || mcTitulo(registro) || 'material') + ': ' + e.message);
    }
  }
  return resultado;
}
async function processarImportacaoEstruturada(){
  const input = document.getElementById('imp-arquivo');
  const msg = document.getElementById('imp-msg');
  const categoria = document.getElementById('imp-categoria').value;
  const arquivos = Array.from(input.files || []);
  if (!arquivos.length) return;
  if (!modoRemoto || !supabaseClient) {
    msg.textContent = 'Entre na plataforma para importar os arquivos para a equipe.';
    input.value = '';
    return;
  }
  const resumo = { criados: 0, atualizados: 0, semVinculo: [], semConteudo: 0, semRegistro: 0, erros: [] };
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
    const tipo = mcDetectarTipo(file.name);
    if (!tipo) { resumo.erros.push(file.name + ': formato não suportado'); continue; }
    try {
      msg.textContent = 'Processando ' + (i + 1) + ' de ' + arquivos.length + ': ' + file.name + '...';
      const registros = await mcRegistrosDoArquivo(file, tipo, categoria);
      if (!registros.length) { resumo.semRegistro++; continue; }
      const importacao = await mcRegistrarImport(file, tipo, categoria, registros, user);
      const resultado = categoria === 'calendario'
        ? await mcImportarCalendario(registros, importacao)
        : await mcImportarMateriais(registros, importacao, categoria);
      resumo.criados += resultado.criados;
      resumo.atualizados += resultado.atualizados;
      resumo.semConteudo += resultado.semConteudo || 0;
      if (resultado.erros) resumo.erros.push(...resultado.erros);
      if (resultado.semVinculo) resumo.semVinculo.push(...resultado.semVinculo);
      await supabaseClient.from('imports').update({ itens_criados: resultado.criados + resultado.atualizados }).eq('id', importacao.id);
    } catch (e) {
      resumo.erros.push(file.name + ': ' + e.message);
    }
  }
  input.value = '';
  let mensagem = 'Importação finalizada: ' + resumo.criados + ' novo(s) e ' + resumo.atualizados + ' atualizado(s).';
  if (resumo.semVinculo.length) mensagem += ' Sem vínculo com o calendário: ' + [...new Set(resumo.semVinculo)].join(', ') + '. Importe o calendário primeiro.';
  if (resumo.semConteudo) mensagem += ' ' + resumo.semConteudo + ' registro(s) sem texto.';
  if (resumo.semRegistro) mensagem += ' ' + resumo.semRegistro + ' arquivo(s) sem registros organizados. Confira se há IDs como VIR-001; PDFs escaneados precisam de Excel, CSV ou Markdown.';
  if (resumo.erros.length) mensagem += ' Falhas: ' + resumo.erros.join(' | ');
  msg.textContent = mensagem;
  await recarregar();
}
function mcConteudoDoMaterial(material){
  return state.posts.find(p => String(p.id) === String(material.content_id));
}
function mcRotuloMaterial(material){
  const conteudo = mcConteudoDoMaterial(material);
  const id = conteudo && conteudo.referencia_externa ? conteudo.referencia_externa + ' · ' : '';
  return id + (conteudo ? conteudo.titulo : material.titulo || 'Orientação geral');
}
function mcRoteiroHtml(material){
  const dados = material.dados_json || {};
  let cenas = Array.isArray(dados.cenas) ? dados.cenas : [];
  if (!cenas.length && (dados._texto_completo || material.conteudo)) cenas = mcEstruturarRoteiroMarkdown(dados._texto_completo || material.conteudo).cenas;
  const metadata = [
    ['Objetivo', dados.Objetivo],
    ['Formato', dados.Formato],
    ['Duração', dados.Duracao],
    ['Gancho', dados.Gancho],
    ['Material', dados.Material]
  ].filter(([, valor]) => valor);
  let html = metadata.length
    ? '<div class="script-meta">' + metadata.map(([rotulo, valor]) => '<div><span class="label">' + escapeHtml(rotulo) + '</span><p>' + mcHtmlTexto(valor) + '</p></div>').join('') + '</div>'
    : '';
  if (cenas.length) {
    html += '<div class="script-scenes">' + cenas.map(cena => {
      const campos = [
        ['objetivo', cena.tipo === 'slide' ? 'Função do slide' : 'Objetivo'],
        ['acao', 'Ação'],
        ['fala', 'Fala / narração'],
        ['texto', 'Texto na tela'],
        ['cta', 'Interação / CTA'],
        ['observacoes', 'Observações']
      ].filter(([campo]) => cena[campo]);
      return '<article class="script-scene">' +
        '<div class="script-scene-head"><span class="tag">' + escapeHtml(cena.tipo || 'Tela') + ' ' + escapeHtml(cena.numero) + '</span></div>' +
        campos.map(([campo, rotulo]) => '<div class="script-field"><span class="label">' + escapeHtml(rotulo) + '</span><p>' + mcHtmlTexto(cena[campo]) + '</p></div>').join('') +
        (cena.extras && cena.extras.length ? '<div class="script-field"><span class="label">Outros</span><p>' + mcHtmlTexto(cena.extras.join(' | ')) + '</p></div>' : '') +
      '</article>';
    }).join('') + '</div>';
  } else {
    html += '<div class="material-text">' + mcHtmlTexto(material.conteudo) + '</div><p class="material-note">Reimporte o arquivo para separar as cenas automaticamente.</p>';
  }
  if (dados.Pendências) html += '<div class="script-pendencias"><strong>Pendências:</strong> ' + mcHtmlTexto(dados.Pendências) + '</div>';
  if (dados.Notas) html += '<div class="script-pendencias"><strong>Orientações complementares:</strong> ' + mcHtmlTexto(dados.Notas) + '</div>';
  return html;
}
function mcCardMaterial(material, tipo){
  const conteudo = mcConteudoDoMaterial(material);
  const dados = material.dados_json || {};
  const data = conteudo && (conteudo.data || conteudo.data_publicacao);
  const formato = conteudo && (conteudo.formato_original || conteudo.formato);
  const alternativa = material.alternativa || mcCampo(dados, ['Alternativa', 'Versão']);
  const recomendacao = mcCampo(dados, ['Recomendação', 'Recomendacao']);
  const observacoes = mcCampo(dados, ['Observações', 'Observacoes']);
  let corpo = '';
  if (tipo === 'gancho') {
    corpo = '<div class="material-text">' + mcHtmlTexto(material.conteudo) + '</div>' +
      (recomendacao ? '<p class="material-note"><strong>Recomendação:</strong> ' + mcHtmlTexto(recomendacao) + '</p>' : '') +
      (observacoes ? '<p class="material-note">' + mcHtmlTexto(observacoes) + '</p>' : '');
  } else if (tipo === 'roteiro') {
    corpo = mcRoteiroHtml(material);
  } else if (tipo === 'legenda') {
    const cta = mcCampo(dados, ['CTA']);
    const hashtags = mcCampo(dados, ['HASHTAGS', 'Hashtags']);
    corpo = '<div class="caption-box">' + mcHtmlTexto(material.conteudo) + '</div>' +
      (cta ? '<p class="material-note"><strong>CTA:</strong> ' + mcHtmlTexto(cta) + '</p>' : '') +
      (hashtags ? '<p class="material-note"><strong>Hashtags:</strong> ' + mcHtmlTexto(hashtags) + '</p>' : '') +
      '<button class="btn-az mt" data-mc-copy="' + escapeHtml(material.id) + '">Copiar legenda</button>';
  }
  return '<article class="material-card">' +
    '<div class="material-head"><div><span class="tag marfim">' + escapeHtml(tipo === 'gancho' ? 'Gancho' : tipo === 'roteiro' ? 'Roteiro' : 'Legenda') + '</span>' +
    (alternativa ? '<span class="tag az60">' + escapeHtml(alternativa) + '</span>' : '') +
    (material.status ? '<span class="tag verde">' + escapeHtml(material.status) + '</span>' : '') + '</div>' +
    (data ? '<span class="material-date">' + escapeHtml(formatarDataISO(data)) + '</span>' : '') + '</div>' +
    '<h3>' + escapeHtml(mcRotuloMaterial(material)) + '</h3>' +
    (formato ? '<p class="material-note">' + escapeHtml(formato) + '</p>' : '') + corpo +
  '</article>';
}
function mcRenderLista(tipo){
  const configuracao = {
    gancho: { lista: 'ganchos-list', busca: 'ganchos-busca', vazio: 'Nenhum gancho importado.' },
    roteiro: { lista: 'roteiros-list', busca: 'roteiros-busca', vazio: 'Nenhum roteiro importado.' },
    legenda: { lista: 'legendas-list', busca: 'legendas-busca', vazio: 'Nenhuma legenda importada.' }
  }[tipo];
  const termo = mcNormalizar(document.getElementById(configuracao.busca).value || '');
  const materiais = (state.materiais || []).filter(m => {
    if (m.tipo !== tipo) return false;
    if (!termo) return true;
    return mcNormalizar(mcRotuloMaterial(m) + ' ' + m.conteudo).includes(termo);
  });
  document.getElementById(configuracao.lista).innerHTML = materiais.length
    ? materiais.map(m => mcCardMaterial(m, tipo)).join('')
    : '<div class="empty">' + configuracao.vazio + '</div>';
}
function mcBlocoDetalhe(titulo, materiais){
  if (!materiais.length) return '<div class="empty">Nenhum ' + escapeHtml(titulo.toLowerCase()) + ' vinculado.</div>';
  return materiais.map(m => {
    if (m.tipo === 'roteiro') return '<div class="detail-material detail-script">' + mcRoteiroHtml(m) + '</div>';
    return '<div class="detail-material">' +
      (m.alternativa ? '<span class="tag az60">' + escapeHtml(m.alternativa) + '</span>' : '') +
      '<div class="material-text">' + mcHtmlTexto(m.conteudo) + '</div></div>';
  }).join('');
}
function mcPreencherDetalhe(id, rolar){
  const conteudo = state.posts.find(p => String(p.id) === String(id));
  if (!conteudo) return;
  mcDetalheId = id;
  const materiais = (state.materiais || []).filter(m => String(m.content_id) === String(id));
  const gerais = (state.materiais || []).filter(m => m.tipo === 'direcao_arte' && !m.content_id);
  const campos = [
    ['Data de publicação', conteudo.data ? formatarDataISO(conteudo.data) : ''],
    ['Formato', conteudo.formato_original || conteudo.formato || ''],
    ['Pilar', conteudo.pilar || ''],
    ['Objetivo', conteudo.objetivo || ''],
    ['CTA', conteudo.cta || ''],
    ['Prazo de entrega', conteudo.prazo ? formatarDataISO(conteudo.prazo) : (conteudo.observacoes || '')],
    ['Revisão e aprovação', conteudo.prazo_revisao || ''],
    ['Captação', conteudo.captacao || ''],
    ['Responsável pela produção', conteudo.responsavel_producao || '']
  ].filter(([, valor]) => valor);
  const card = document.getElementById('detalhe-conteudo');
  card.innerHTML = '<div class="card-title-row"><div><span class="label label-az">' + escapeHtml(conteudo.referencia_externa || 'Conteúdo') + '</span><h2>' + escapeHtml(conteudo.titulo) + '</h2></div>' +
    '<button class="btn-az" data-mc-editar="' + escapeHtml(conteudo.id) + '">Editar dados gerais</button></div>' +
    '<div class="detail-meta">' + campos.map(([rotulo, valor]) => '<div><span class="label">' + escapeHtml(rotulo) + '</span><p>' + mcHtmlTexto(valor) + '</p></div>').join('') + '</div>' +
    '<div class="detail-grid">' +
      '<div><h3>Ganchos</h3>' + mcBlocoDetalhe('Ganchos', materiais.filter(m => m.tipo === 'gancho')) + '</div>' +
      '<div><h3>Roteiro</h3>' + mcBlocoDetalhe('Roteiro', materiais.filter(m => m.tipo === 'roteiro')) + '</div>' +
      '<div><h3>Legenda</h3>' + mcBlocoDetalhe('Legendas', materiais.filter(m => m.tipo === 'legenda')) + '</div>' +
      '<div><h3>Orientação de arte</h3>' + mcBlocoDetalhe('Direção de arte', materiais.filter(m => m.tipo === 'direcao_arte').concat(gerais)) + '</div>' +
    '</div>';
  card.style.display = 'block';
  if (rolar) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function mostrarDetalheConteudo(id){
  mcPreencherDetalhe(id, true);
}
function renderModulosConteudo(){
  mcRenderLista('gancho');
  mcRenderLista('roteiro');
  mcRenderLista('legenda');
  const gerais = (state.materiais || []).filter(m => m.tipo === 'direcao_arte' && !m.content_id);
  document.getElementById('arte-geral').innerHTML = gerais.length
    ? gerais.map(m => '<div class="material-text">' + mcHtmlTexto(m.conteudo) + '</div>').join('')
    : '<div class="empty">Nenhuma orientação geral de arte importada.</div>';
  if (mcDetalheId) mcPreencherDetalhe(mcDetalheId, false);
}
renderAll = function(){
  mcRenderAllBase();
  renderModulosConteudo();
};
carregarRemoto = async function(){
  await mcCarregarRemotoBase();
  if (!supabaseClient) return;
  const [conteudos, materiais] = await Promise.all([
    supabaseClient.from('content_items').select('*'),
    supabaseClient.from('content_materials').select('*')
  ]);
  if (conteudos.error) console.warn('content_items:', conteudos.error.message);
  else state.posts = (conteudos.data || []).map(r => ({ ...r, data: r.data_publicacao }));
  if (materiais.error) console.warn('content_materials:', materiais.error.message);
  else state.materiais = materiais.data || [];
  renderAll();
};
abrirDemanda = function(id){
  mostrarDetalheConteudo(id);
};

function mcAbrirImportacao(categoria){
  document.getElementById('imp-categoria').value = categoria;
  mostrarPagina('importacao');
}
['gancho', 'roteiro', 'legenda'].forEach(tipo => {
  const botao = document.getElementById(tipo + 's-importar');
  if (botao) botao.addEventListener('click', () => mcAbrirImportacao(tipo));
});
['ganchos', 'roteiros', 'legendas'].forEach(nome => {
  const busca = document.getElementById(nome + '-busca');
  if (busca) busca.addEventListener('input', () => mcRenderLista(nome === 'ganchos' ? 'gancho' : nome === 'roteiros' ? 'roteiro' : 'legenda'));
});
document.getElementById('detalhe-conteudo').addEventListener('click', e => {
  const botao = e.target.closest('[data-mc-editar]');
  if (botao) mcAbrirDemandaBase(botao.dataset.mcEditar);
});
document.getElementById('legendas-list').addEventListener('click', async e => {
  const botao = e.target.closest('[data-mc-copy]');
  if (!botao) return;
  const material = (state.materiais || []).find(m => String(m.id) === String(botao.dataset.mcCopy));
  if (!material) return;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) await navigator.clipboard.writeText(material.conteudo);
    else {
      const area = document.createElement('textarea');
      area.value = material.conteudo;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    document.getElementById('legendas-msg').textContent = 'Legenda copiada.';
  } catch (e) {
    document.getElementById('legendas-msg').textContent = 'Não foi possível copiar. Selecione o texto manualmente.';
  }
});
renderAll();
