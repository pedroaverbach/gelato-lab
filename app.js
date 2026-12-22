// Gelato Lab — estado, navegação e telas.
// Dados persistidos em localStorage; semente vem de data.js na primeira abertura.

const STORE_KEY = 'gelatolab:v1';

let db = loadDb();
let route = { view: 'recipes' };
let editorScope = 'base';
let ingSearch = '';

function loadDb() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return migrateDb(JSON.parse(raw));
  } catch (e) { /* dados corrompidos → recomeça da semente */ }
  return seedDb();
}

// Quando o app é atualizado com ingredientes/alvos novos na semente, eles são
// acrescentados aos dados salvos — sem tocar no que o usuário editou ou criou.
function migrateDb(stored) {
  const have = new Set(stored.ingredients.map((i) => i.nome));
  for (const ing of SEED_INGREDIENTS) {
    if (!have.has(ing.nome)) stored.ingredients.push(JSON.parse(JSON.stringify(ing)));
  }
  const haveT = new Set(stored.targets.map((t) => t.tipo));
  for (const t of SEED_TARGETS) {
    if (!haveT.has(t.tipo)) stored.targets.push(JSON.parse(JSON.stringify(t)));
  }
  // migração 2 (v10): POD passou a ser avaliado no produto final e as faixas
  // desceram (preferência por menos doce). Só mexe se o usuário não tinha editado.
  if (!stored._mig || stored._mig < 2) {
    const antigos = {
      'Gelato iogurte': [150, 185], 'Gelato leite/creme': [155, 190], 'Sorbet fruta': [180, 230],
      'Gelato fruta com leite': [160, 205], 'Gelato chocolate': [160, 205],
    };
    for (const t of stored.targets) {
      const old = antigos[t.tipo];
      const novo = SEED_TARGETS.find((s) => s.tipo === t.tipo);
      if (old && novo && t.podMin === old[0] && t.podMax === old[1]) {
        t.podMin = novo.podMin;
        t.podMax = novo.podMax;
      }
    }
    stored._mig = 2;
  }
  // migração 3 (v12): receitas-modelo novas (FIT e bebê) entram se ainda não existem
  if (!stored._mig || stored._mig < 3) {
    const haveR = new Set(stored.recipes.map((r) => r.id));
    for (const r of SEED_RECIPES) {
      if (!haveR.has(r.id)) stored.recipes.push(JSON.parse(JSON.stringify(r)));
    }
    stored._mig = 3;
  }
  return stored;
}

function seedDb() {
  return {
    ingredients: JSON.parse(JSON.stringify(SEED_INGREDIENTS)),
    targets: JSON.parse(JSON.stringify(SEED_TARGETS)),
    recipes: JSON.parse(JSON.stringify(SEED_RECIPES)),
    logs: JSON.parse(JSON.stringify(SEED_LOGS)),
  };
}

function saveDb() {
  localStorage.setItem(STORE_KEY, JSON.stringify(db));
}

function uid() {
  return 'id' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
}

// ---------- utilidades ----------
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function parseNum(v) {
  const n = parseFloat(String(v).replace(',', '.'));
  return isNaN(n) ? 0 : n;
}
function fmt(n, dec) {
  return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtMetric(value, def) {
  if (def.kind === 'pct') return fmt(value * 100, 1) + '%';
  if (def.kind === 'idx') return fmt(value, 0);
  if (def.kind === 'kcal') return fmt(value, 0) + ' kcal/100g';
  return fmt(value, 0) + ' g';
}
function fmtRange(target, def) {
  if (!def.alvo || !target) return '';
  const a = target[def.alvo[0]];
  const b = target[def.alvo[1]];
  if (a == null || b == null) return '';
  if (def.kind === 'pct') return `alvo ${fmt(a * 100, 0)}–${fmt(b * 100, 0)}%`;
  return `alvo ${fmt(a, 0)}–${fmt(b, 0)}`;
}
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}
function fmtDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 1800);
}

function currentRecipe() {
  return db.recipes.find((r) => r.id === route.id) || null;
}

// ---------- navegação ----------
let cookRecipeId = null;
function go(view, id) {
  if (route.view === 'cook' && view !== 'cook') releaseWakeLock();
  if (view === 'cook') {
    if (cookRecipeId !== id) cookChecks = new Set();
    cookRecipeId = id;
    acquireWakeLock();
  }
  route = { view, id };
  render();
  window.scrollTo(0, 0);
}

document.querySelector('nav.tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-nav]');
  if (btn) go(btn.dataset.nav);
});

function syncTabs() {
  const map = { editor: 'recipes', cook: 'recipes', sorbet: 'recipes', ingEdit: 'ingredients', logEdit: 'logs' };
  const active = map[route.view] || route.view;
  document.querySelectorAll('nav.tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.nav === active);
  });
}

// ---------- render principal ----------
const app = document.getElementById('app');

function render() {
  syncTabs();
  if (route.view === 'recipes') return renderRecipes();
  if (route.view === 'editor') return renderEditor();
  if (route.view === 'cook') return renderCook();
  if (route.view === 'sorbet') return renderSorbet();
  if (route.view === 'ingredients') return renderIngredients();
  if (route.view === 'ingEdit') return renderIngEdit();
  if (route.view === 'targets') return renderTargets();
  if (route.view === 'logs') return renderLogs();
  if (route.view === 'logEdit') return renderLogEdit();
  if (route.view === 'more') return renderMore();
}

// ---------- tela: receitas ----------
function renderRecipes() {
  const sorted = [...db.recipes].sort((a, b) =>
    a.familia.localeCompare(b.familia) || String(b.versao).localeCompare(String(a.versao), undefined, { numeric: true })
  );
  let html = `
    <div class="screen-head">
      <div>
        <div class="brand"><img src="icon-192.png?v=14" alt="" /><span class="eyebrow">Gelato Lab</span></div>
        <h1>Receitas</h1>
      </div>
      <button class="btn primary" data-action="new-recipe">+ Nova</button>
    </div>`;
  html += `
    <button class="card recipe-card" data-action="open-sorbet">
      <div class="fam"><h3>Assistentes de receita</h3><span class="ver">✨</span></div>
      <div class="meta">Sorbet de fruta, gelato FIT proteico ou fruta pura para bebê — escolha o sabor e o app monta a fórmula balanceada.</div>
    </button>`;
  if (!sorted.length) {
    html += `<div class="empty"><h3>Nenhuma receita ainda</h3><p>Toque em “+ Nova” para formular a primeira.</p></div>`;
  }
  for (const r of sorted) {
    const m = judgedMetrics(r.itens, db.ingredients);
    const target = db.targets.find((t) => t.tipo === r.tipo);
    let badges = '';
    if (m && target) {
      for (const key of ['solidos', 'pac', 'pod']) {
        const def = METRIC_DEFS.find((d) => d.key === key);
        const st = metricStatus(m[key], def, target);
        badges += `<span class="badge ${st === 'ok' ? 'ok' : 'fora'} num">${def.label === 'Sólidos totais' ? 'ST' : def.label} ${fmtMetric(m[key], def)}</span>`;
      }
      const foraCount = METRIC_DEFS.filter((d) => d.alvo && metricStatus(m[d.key], d, target) !== 'ok').length;
      badges += foraCount === 0
        ? `<span class="badge ok">tudo no alvo</span>`
        : `<span class="badge fora">${foraCount} ajuste${foraCount > 1 ? 's' : ''}</span>`;
    }
    html += `
      <button class="card recipe-card" data-action="open-recipe" data-id="${r.id}">
        <div class="fam"><h3>${esc(r.familia)}</h3><span class="ver num">v${esc(r.versao)}</span></div>
        <div class="meta">${esc(r.tipo)} · ${fmtDate(r.data)}</div>
        <div class="badges">${badges}</div>
      </button>`;
  }
  app.innerHTML = html;
}

// ---------- tela: editor de receita ----------
function renderEditor() {
  const r = currentRecipe();
  if (!r) return go('recipes');
  let html = `
    <div class="topbar">
      <button class="icon-btn" data-action="back-recipes" aria-label="Voltar">←</button>
      <h2>${esc(r.familia)} <span style="color:var(--terra)">v${esc(r.versao)}</span></h2>
      <button class="icon-btn" data-action="open-cook" title="Modo cozinha" aria-label="Modo cozinha">🍳</button>
    </div>

    <div class="card">
      <div class="grid-2">
        <label class="field"><span class="lbl">Nome da receita</span>
          <input data-field="familia" value="${esc(r.familia)}" /></label>
        <label class="field"><span class="lbl">Versão</span>
          <input data-field="versao" value="${esc(r.versao)}" /></label>
      </div>
      <div class="grid-2">
        <label class="field"><span class="lbl">Tipo-alvo</span>
          <select data-field="tipo">${db.targets.map((t) => `<option ${t.tipo === r.tipo ? 'selected' : ''}>${esc(t.tipo)}</option>`).join('')}</select></label>
        <label class="field"><span class="lbl">Data</span>
          <input type="date" data-field="data" value="${esc(r.data)}" /></label>
      </div>
      <label class="field" style="margin-bottom:0"><span class="lbl">Observação</span>
        <textarea data-field="obs">${esc(r.obs)}</textarea></label>
    </div>

    <div class="section-title"><h2>Ingredientes</h2><span class="hint">gramas · toque na etiqueta para alternar Base/Variegato</span></div>
    <div class="card" id="ing-list">`;
  r.itens.forEach((it, idx) => {
    html += `
      <div class="ing-row" data-idx="${idx}">
        <div>
          <button class="ing-select" data-action="pick-ing" data-idx="${idx}"><span class="nm">${esc(it.nome)}</span><span class="chev">▾</span></button>
          <button class="etapa-chip ${it.etapa === 'Variegato' ? 'variegato' : ''}" data-action="toggle-etapa" data-idx="${idx}">${esc(it.etapa)}</button>
        </div>
        <input class="g-input num" inputmode="decimal" data-action="item-g" data-idx="${idx}" value="${fmt(it.g, it.g % 1 ? 1 : 0)}" aria-label="gramas" />
        <button class="row-x" data-action="item-del" data-idx="${idx}" aria-label="Remover">×</button>
      </div>`;
  });
  html += `
      <div style="padding-top:10px"><button class="btn small" data-action="item-add">+ Adicionar ingrediente</button></div>
    </div>

    <div class="section-title"><h2>Índices</h2></div>
    <div class="card">
      <div class="seg">
        <button data-action="scope-base" class="${editorScope === 'base' ? 'active' : ''}">Base na sorveteira</button>
        <button data-action="scope-final" class="${editorScope === 'final' ? 'active' : ''}">Final com variegato</button>
      </div>
      <div id="metrics-panel"></div>
      <p class="note" style="margin:10px 0 0">${editorScope === 'base'
        ? 'Os alvos valem para a base que vai à sorveteira — exceto o POD, avaliado no pote completo: doçura é do produto que se come.'
        : 'Visão do pote completo. O POD é avaliado aqui; as demais métricas são informativas (a física do congelamento é da base).'}</p>
    </div>

    <div class="section-title"><h2>Sugestões</h2><span class="hint">calculadas sobre a base</span></div>
    <div id="sug-panel"></div>

    <div class="section-title"><h2>Modo de preparo</h2></div>
    <div class="card" id="steps">`;
  r.preparo.forEach((p, idx) => {
    html += `
      <div class="step-row">
        <div class="n num">${idx + 1}</div>
        <textarea data-action="step-text" data-idx="${idx}">${esc(p)}</textarea>
        <button class="row-x" data-action="step-del" data-idx="${idx}" aria-label="Remover passo">×</button>
      </div>`;
  });
  html += `
      <div style="padding-top:6px"><button class="btn small" data-action="step-add">+ Adicionar passo</button></div>
    </div>

    <div class="card" style="display:flex; gap:10px; flex-wrap:wrap">
      <button class="btn primary" data-action="duplicate">Duplicar como nova versão</button>
      <button class="btn" data-action="open-cook">🍳 Modo cozinha</button>
      <button class="btn danger" data-action="delete-recipe">Excluir</button>
    </div>
    <div style="height:56px"></div>
    <button class="sticky-metrics" id="sticky-metrics" data-action="goto-metrics" aria-label="Ver índices"></button>`;
  app.innerHTML = html;
  renderMetricsPanel();
  renderSuggestions();
}

// Barra fixa: os números vitais da base, sempre à vista enquanto se edita.
function renderStickyBar() {
  const bar = document.getElementById('sticky-metrics');
  const r = currentRecipe();
  if (!bar || !r) return;
  const m = judgedMetrics(r.itens, db.ingredients);
  const target = db.targets.find((t) => t.tipo === r.tipo);
  if (!m || !target) { bar.innerHTML = '<span class="chip">sem ingredientes</span>'; return; }
  let fora = 0;
  const chip = (key, label) => {
    const def = METRIC_DEFS.find((d) => d.key === key);
    const st = metricStatus(m[key], def, target);
    return `<span class="chip ${st === 'ok' ? 'ok' : 'fora'}">${label} ${fmtMetric(m[key], def)}</span>`;
  };
  for (const def of METRIC_DEFS) {
    if (def.alvo && metricStatus(m[def.key], def, target) !== 'ok') fora++;
  }
  bar.innerHTML =
    chip('solidos', 'ST') + chip('pac', 'PAC') + chip('pod', 'POD') +
    `<span class="chip ${fora ? 'fora' : 'ok'}">${fora ? fora + ' ajuste' + (fora > 1 ? 's' : '') : 'no alvo ✓'}</span>`;
}

function renderMetricsPanel() {
  const r = currentRecipe();
  const panel = document.getElementById('metrics-panel');
  if (!r || !panel) return;
  const m = computeMetrics(r.itens, db.ingredients, editorScope);
  const targetObj = db.targets.find((t) => t.tipo === r.tipo) || null;
  const target = editorScope === 'base' ? targetObj : null;
  const mFinal = computeMetrics(r.itens, db.ingredients, 'final');
  if (!m) {
    panel.innerHTML = `<p class="note">Adicione ingredientes para ver os índices.</p>`;
    return;
  }
  let html = '';
  for (const def of METRIC_DEFS) {
    // Álcool só aparece quando a receita tem álcool
    if (def.key === 'alcool' && m.alcool < 0.0005) continue;
    // POD é julgado no produto final (doçura do que se come), nas duas visões
    const isPod = def.key === 'pod';
    const v = isPod ? (mFinal || m).pod : m[def.key];
    const rowTarget = isPod ? targetObj : target;
    const label = isPod ? 'POD — final c/ variegato' : def.label;
    const st = metricStatus(v, def, rowTarget);
    const cls = st === 'ok' ? 'ok' : st === 'info' ? 'info' : 'fora';
    let track = '';
    if (def.alvo && rowTarget) {
      const min = rowTarget[def.alvo[0]];
      const max = rowTarget[def.alvo[1]];
      const pad = Math.max((max - min) * 0.7, def.kind === 'idx' ? 10 : 0.01);
      const lo = Math.max(0, min - pad);
      const hi = max + pad;
      const pos = Math.min(0.98, Math.max(0.02, (v - lo) / (hi - lo)));
      const bLeft = ((min - lo) / (hi - lo)) * 100;
      const bWidth = ((max - min) / (hi - lo)) * 100;
      track = `
        <div class="track">
          <div class="band" style="left:${bLeft}%; width:${bWidth}%"></div>
          <div class="dot ${st === 'ok' ? '' : 'fora'}" style="left:${pos * 100}%"></div>
        </div>`;
    }
    html += `
      <div class="gauge ${def.alvo && rowTarget ? '' : 'info-only'}">
        <div class="top">
          <span class="name">${label}</span>
          <span class="range num">${rowTarget ? fmtRange(rowTarget, def) : ''}</span>
          <span class="val num ${cls}">${fmtMetric(v, def)}</span>
        </div>
        ${track}
      </div>`;
  }

  if (editorScope === 'base') {
    // Estabilizantes: diretriz 0,10–0,30% da mistura (Underbelly/Dream Scoops)
    let gomas = 0;
    for (const it of r.itens) {
      if (it.etapa === 'Variegato') continue;
      const ing = ingredientByName(db.ingredients, it.nome);
      if (ing && ing.cat === 'Estabilizantes') gomas += Number(it.g) || 0;
    }
    const gPct = gomas / m.peso;
    const gSt = gPct < 0.001 ? 'baixo' : gPct > 0.003 ? 'alto' : 'ok';
    const gLo = 0, gHi = 0.004;
    const gPos = Math.min(0.98, Math.max(0.02, (gPct - gLo) / (gHi - gLo)));
    html += `
      <div class="gauge">
        <div class="top">
          <span class="name">Estabilizantes</span>
          <span class="range num">diretriz 0,10–0,30%</span>
          <span class="val num ${gSt === 'ok' ? 'ok' : 'fora'}">${fmt(gPct * 100, 2)}%</span>
        </div>
        <div class="track">
          <div class="band" style="left:${(0.001 / gHi) * 100}%; width:${(0.002 / gHi) * 100}%"></div>
          <div class="dot ${gSt === 'ok' ? '' : 'fora'}" style="left:${gPos * 100}%"></div>
        </div>
      </div>`;

    // Estimativas de dureza (modelo simplificado de depressão do ponto de
    // congelamento: ΔTf = 1,86 · molalidade sacarose-equivalente; Leighton)
    if (m.agua > 0.3) {
      const tf = (1.86 * (m.pac / 342.3)) / m.agua;
      const frozen12 = Math.max(0, Math.min(1, 1 - tf / 12));
      const pacAbs = m.pac / m.agua;
      html += `
        <div class="gauge info-only"><div class="top">
          <span class="name">Congela a (estim.)</span>
          <span class="val num info">−${fmt(tf, 1)} °C</span>
        </div></div>
        <div class="gauge info-only"><div class="top">
          <span class="name">Água congelada a −12 °C</span>
          <span class="range num">gelato de vitrine ~65–80%</span>
          <span class="val num info">${fmt(frozen12 * 100, 0)}%</span>
        </div></div>
        <div class="gauge info-only"><div class="top">
          <span class="name">PAC absoluto (PAC ÷ água)</span>
          <span class="range num">compare entre versões</span>
          <span class="val num info">${fmt(pacAbs, 0)}</span>
        </div></div>
        <p class="note" style="margin:8px 0 0">Estimativas de modelo simplificado — use para comparar versões, não como valor absoluto.</p>`;
    }
  }
  panel.innerHTML = html;
  renderStickyBar();
}

function renderSuggestions() {
  const r = currentRecipe();
  const panel = document.getElementById('sug-panel');
  if (!r || !panel) return;
  const target = db.targets.find((t) => t.tipo === r.tipo);
  const m = judgedMetrics(r.itens, db.ingredients);
  if (!m || !target) {
    panel.innerHTML = `<div class="card"><p class="note" style="margin:0">Defina um tipo-alvo e adicione ingredientes para receber sugestões.</p></div>`;
    return;
  }
  const fora = METRIC_DEFS.filter((d) => d.alvo && metricStatus(m[d.key], d, target) !== 'ok');
  if (!fora.length) {
    panel.innerHTML = `<div class="card"><div class="all-ok"><span class="dot-ok"></span>Todos os índices estão dentro do alvo. Boa fórmula — anota no log depois do teste.</div></div>`;
    return;
  }
  const effectsChips = (effects) => effects.map((e) => {
    const toCls = e.stAfter === 'ok' ? (e.stBefore !== 'ok' ? 'to-ok' : '') : 'to-fora';
    return `<span class="eff ${toCls}">${e.def.label} ${fmtMetric(e.before, e.def)} → ${fmtMetric(e.after, e.def)}</span>`;
  }).join('');

  let html = '';

  // Correção combinada: um único ajuste, várias alavancas, tudo no alvo.
  const combo = optimizeRecipe(r, db.ingredients, db.targets);
  if (combo) {
    const changesHtml = combo.changes.map((c) => `
      <span class="change ${c.delta > 0 ? 'add' : 'sub'} num">${c.delta > 0 ? '+' : '−'}${fmt(Math.abs(c.delta), 0)} g ${esc(c.nome)}</span>`).join('');
    html += `
      <div class="card combo-card">
        <h3>${combo.foraDepois === 0 ? 'Correção combinada — deixa tudo no alvo' : 'Correção combinada — melhor ajuste encontrado'}</h3>
        <p class="reason">${combo.foraDepois === 0
          ? 'Um único ajuste, calculado em conjunto: as mudanças abaixo se compensam entre si para nenhuma métrica sair da faixa.'
          : `Não existe combinação destas alavancas que feche tudo — este é o ajuste que chega mais perto (${combo.foraDepois} métrica${combo.foraDepois > 1 ? 's' : ''} ainda fora).`}</p>
        <div class="changes">${changesHtml}</div>
        <div class="sug-effects">${effectsChips(combo.effects)}</div>
        <button class="btn small primary" data-action="apply-combo">Aplicar correção completa</button>
      </div>`;
  }

  // Ajustes pontuais (uma alavanca só) ficam recolhidos, para estudo.
  const sugs = buildSuggestions(r, db.ingredients, db.targets);
  if (sugs.length) {
    let singles = '';
    sugs.slice(0, 4).forEach((s, i) => {
      singles += `
        <div class="card sug-card">
          <h3>${esc(s.title)}${s.parcial ? ' <span class="note">(chega perto, não alcança o centro do alvo)</span>' : ''}</h3>
          <p class="reason">${esc(s.reason)}</p>
          <div class="sug-effects">${effectsChips(s.effects)}</div>
          <button class="btn small" data-action="apply-sug" data-sug="${i}">Aplicar só este ajuste</button>
        </div>`;
    });
    html += `
      <details class="singles">
        <summary>Ajustes pontuais — mexem numa alavanca só (podem desequilibrar outra métrica)</summary>
        ${singles}
      </details>`;
  }

  if (!html) {
    html = `<div class="card"><p class="note" style="margin:0">Há índices fora do alvo (${fora.map((d) => d.label).join(', ')}), mas nenhum ajuste automático se aplica aos ingredientes atuais. Ajuste manualmente observando as réguas.</p></div>`;
  }
  panel.innerHTML = html;
  panel._sugs = sugs;
  panel._combo = combo;
}

// ---------- seletor de ingrediente com busca (folha inferior) ----------
function openIngPicker(onPick) {
  const el = document.createElement('div');
  el.id = 'picker';
  el.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <div class="sheet" role="dialog" aria-label="Escolher ingrediente">
      <div class="sheet-head"><input id="picker-q" placeholder="Buscar ingrediente…" autocomplete="off" /></div>
      <div class="sheet-list" id="picker-list"></div>
    </div>`;
  document.body.appendChild(el);
  const list = el.querySelector('#picker-list');
  const draw = (q) => {
    q = q.trim().toLowerCase();
    const hits = db.ingredients.filter((i) => !q || i.nome.toLowerCase().includes(q) || i.cat.toLowerCase().includes(q));
    const cats = [...new Set(hits.map((i) => i.cat))];
    list.innerHTML = cats.map((cat) => `
      <div class="cat-head eyebrow">${esc(cat)}</div>
      ${hits.filter((i) => i.cat === cat).map((i) => `
        <button class="pick-row ${i.disponivel === false ? 'unavail' : ''}" data-pick="${esc(i.nome)}">
          <div class="t">${esc(i.nome)}${i.disponivel === false ? ' <span class="tag-falta">não tenho</span>' : ''}</div>
          <div class="s">água ${fmt(i.agua * 100, 0)}% · gord. ${fmt(i.gordura * 100, 1)}% · sólidos ${fmt((1 - i.agua) * 100, 0)}%</div>
        </button>`).join('')}`).join('') || '<p class="note" style="padding:14px 4px">Nada encontrado.</p>';
  };
  draw('');
  const close = () => el.remove();
  el.querySelector('#picker-q').addEventListener('input', (e) => draw(e.target.value));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (b) { close(); onPick(b.dataset.pick); return; }
    if (e.target.closest('[data-close]')) close();
  });
  el.querySelector('#picker-q').focus();
}

// ---------- tela: modo cozinha ----------
let wakeLock = null;
async function acquireWakeLock() {
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { wakeLock = null; }
}
function releaseWakeLock() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (route.view === 'cook' && document.visibilityState === 'visible') acquireWakeLock();
});

let cookChecks = new Set();

function renderCook() {
  const r = currentRecipe();
  if (!r) return go('recipes');
  const row = (k, inner) => `
    <button class="cook-row ${cookChecks.has(k) ? 'checked' : ''}" data-action="cook-check" data-k="${k}">
      <span class="box">✓</span>${inner}
    </button>`;
  const itens = (etapa) => r.itens
    .map((it, i) => ({ it, i }))
    .filter(({ it }) => (etapa === 'Base' ? it.etapa !== 'Variegato' : it.etapa === 'Variegato'))
    .map(({ it, i }) => row('i' + i, `<span class="nm">${esc(it.nome)}</span><span class="g">${fmt(it.g, it.g % 1 ? 1 : 0)} g</span>`))
    .join('');
  const varieg = itens('Variegato');
  app.innerHTML = `
    <div class="cook">
      <div class="topbar">
        <button class="icon-btn" data-action="exit-cook" aria-label="Sair do modo cozinha">←</button>
        <h2>${esc(r.familia)} v${esc(r.versao)}</h2>
        <span class="awake-chip">tela acesa</span>
      </div>
      <p class="note note-top">Toque em cada item conforme pesa. A tela não apaga enquanto você estiver aqui.</p>
      <div class="section-title"><h2>Pesagem — base</h2></div>
      <div class="card">${itens('Base') || '<p class="note">Sem ingredientes.</p>'}</div>
      ${varieg ? `<div class="section-title"><h2>Pesagem — variegato</h2></div><div class="card">${varieg}</div>` : ''}
      <div class="section-title"><h2>Preparo</h2></div>
      <div class="card">${r.preparo.map((p, i) => row('p' + i, `<span class="step-txt">${esc(p)}</span>`)).join('') || '<p class="note">Sem passos cadastrados.</p>'}</div>
      <button class="btn block" data-action="cook-clear">Limpar marcações</button>
      <div style="height:16px"></div>
    </div>`;
}

// ---------- tela: assistentes de receita ----------
let assistTipo = 'sorbet';

function renderSorbet() {
  const frutas = db.ingredients.filter((i) => i.cat === 'Frutas');
  const notas = {
    sorbet: 'Método Corvitto adaptado + correção combinada: ~50% de fruta, água e açúcares calculados para os alvos de “Sorbet fruta”. Frutas muito ácidas (limão, maracujá) “desativam” parte do estabilizante — vale subir um pouco a goma.',
    fit: 'Estilo Halo Top (~75 kcal/100 g): leite desnatado + whey + eritritol + inulina, stevia ajustada por último para a doçura. Lista de compras se faltar: eritritol, whey isolado, inulina e stevia. Atenção ao limite laxativo do eritritol (~0,5 g/kg de peso/dia).',
    bebe: 'Só fruta — sem açúcar adicionado e SEM adoçantes (recomendação SBP/OMS para menores de 2 anos). A banana entra como base cremosa. Bater congelado e servir na hora. Confirme com a pediatra.',
  };
  const fitExtra = assistTipo === 'fit' ? '<option value="__baunilha__">Baunilha (sem fruta)</option>' : '';
  app.innerHTML = `
    <div class="topbar">
      <button class="icon-btn" data-action="back-recipes" aria-label="Voltar">←</button>
      <h2>Assistentes de receita</h2>
    </div>
    <div class="card">
      <label class="field"><span class="lbl">Tipo</span>
        <select id="assist-tipo">
          <option value="sorbet" ${assistTipo === 'sorbet' ? 'selected' : ''}>Sorbet de fruta</option>
          <option value="fit" ${assistTipo === 'fit' ? 'selected' : ''}>Gelato FIT proteico</option>
          <option value="bebe" ${assistTipo === 'bebe' ? 'selected' : ''}>Fruta pura (bebê, sem açúcar)</option>
        </select></label>
      <label class="field"><span class="lbl">${assistTipo === 'fit' ? 'Sabor' : 'Fruta'}</span>
        <select id="sorbet-fruta">${fitExtra}${frutas.map((f) => `<option>${esc(f.nome)}</option>`).join('')}</select></label>
      <label class="field"><span class="lbl">Peso total (g)</span>
        <input id="sorbet-total" inputmode="numeric" class="num" value="${assistTipo === 'bebe' ? 700 : 1000}" /></label>
      <p class="note" style="margin:0 0 12px">${notas[assistTipo]}</p>
      <button class="btn primary block" data-action="gen-sorbet">Gerar receita</button>
    </div>`;
}

// FIT: monta o esqueleto e otimiza com as alavancas da linha FIT;
// a stevia entra por último, analiticamente (décimos de grama, só mexe no POD).
function buildFitRecipe(frutaNome, total) {
  const t = db.targets.find((x) => x.tipo === 'Gelato FIT proteico');
  if (!t) return null;
  const s = total / 1000;
  const itens = [];
  const add = (nome, g, casas = 1) => {
    const v = Math.round(g * Math.pow(10, casas)) / Math.pow(10, casas);
    if (v > 0) itens.push({ etapa: 'Base', nome, g: v });
  };
  if (frutaNome) {
    add(frutaNome, 200 * s);
    add('Leite desnatado (médio)', 470 * s);
  } else {
    add('Leite desnatado (médio)', 650 * s);
    add('Pasta de baunilha', 6 * s);
  }
  add('Creme de leite 35%', 45 * s);
  add('Whey protein isolado', 42 * s);
  add('Eritritol', 70 * s);
  add('Inulina', 45 * s);
  add('Goma guar', 2.5 * s);
  add('Sal', 0.5 * s);
  let final = itens;
  const combo = optimizeRecipe({ tipo: 'Gelato FIT proteico', itens }, db.ingredients, db.targets, {
    ignorePantry: true,
    skipKeys: ['pod'],
    levers: ['Leite desnatado (médio)', 'Creme de leite 35%', 'Whey protein isolado', 'Eritritol', 'Inulina', 'Água'],
  });
  if (combo) final = applyMove(itens, combo.move);
  const mkStevia = (x) => ({ type: 'add', nome: 'Stevia em pó (glicosídeos)', x });
  const sol = solveMove(final, db.ingredients, mkStevia, 'pod', (t.podMin + t.podMax) / 2, 3 * s);
  if (sol && sol.x >= 0.05) final = applyMove(final, mkStevia(Math.round(sol.x * 10) / 10));
  // reescala ao peso pedido (proporção não muda nenhum índice)
  const peso = final.reduce((acc, it) => acc + it.g, 0);
  const fator = peso > 0 ? total / peso : 1;
  final = final
    .filter((it) => it.g > 0.04)
    .map((it) => ({ ...it, g: Math.round(it.g * fator * 10) / 10 }));
  const sabor = frutaNome ? frutaNome.toLowerCase().replace(' (polpa)', '') : 'baunilha';
  return {
    id: uid(),
    familia: `FIT de ${sabor}`,
    versao: '1.0',
    tipo: 'Gelato FIT proteico',
    data: todayISO(),
    obs: 'Gerado pelo assistente FIT. Whey entra FRIO (desnatura acima de ~70 °C); acerte a stevia provando, em décimos de grama. Eritritol tem limite laxativo (~0,5 g/kg de peso/dia).',
    itens: final,
    preparo: [
      'Misturar os secos SEM o whey e sem a stevia: eritritol, inulina, goma guar e sal.',
      frutaNome ? 'Aquecer o leite com o creme e os secos a 70–75 °C, mexendo.' : 'Aquecer o leite com o creme e os secos a 70–75 °C, mexendo.',
      'Resfriar rápido em banho de gelo até ficar bem frio.',
      'Bater o whey e a stevia na base fria com mixer, sem espumar demais; provar e acertar a doçura.',
      frutaNome ? 'Misturar a fruta (polpa fria) e homogeneizar.' : 'Adicionar a pasta de baunilha e homogeneizar.',
      'Maturar 4–12 h na geladeira e bater na sorveteira.',
      'FIT endurece mais rápido no freezer: temperar 5–10 min fora antes de servir.',
    ],
  };
}

// Bebê: só fruta — banana como base cremosa + fruta escolhida + limão.
function buildBebeRecipe(frutaNome, total) {
  const parceira = frutaNome === 'Banana' ? 'Manga' : 'Banana';
  const itens = [
    { etapa: 'Base', nome: parceira, g: Math.round(total * 0.49) },
    { etapa: 'Base', nome: frutaNome, g: Math.round(total * 0.49) },
    { etapa: 'Base', nome: 'Limão suco', g: Math.round(total * 0.02) },
  ];
  const sabor = frutaNome.toLowerCase().replace(' (polpa)', '');
  return {
    id: uid(),
    familia: `Fruta pura — ${sabor} (bebê)`,
    versao: '1.0',
    tipo: 'Fruta pura (bebê)',
    data: todayISO(),
    obs: 'Só fruta, sem açúcar e sem NENHUM adoçante (recomendação para <2 anos). A banana dá a cremosidade. Servir logo após bater. Confirme com a pediatra.',
    itens,
    preparo: [
      'Congelar as frutas em cubos por 4 h ou mais (quanto mais madura a banana, mais cremoso e doce natural).',
      'Bater os cubos congelados com o limão no processador, raspando as laterais, até virar um creme liso (2–4 min).',
      'Servir na hora. Se quiser mais firme, 20–30 min de freezer — não mais.',
      'Sobras: congelar em porções pequenas e rebater antes de servir.',
    ],
  };
}

function buildSorbetRecipe(frutaNome, total) {
  const t = db.targets.find((x) => x.tipo === 'Sorbet fruta');
  if (!t) return null;
  const acucaresMid = (t.acucaresMin + t.acucaresMax) / 2;
  const pacMid = (t.pacMin + t.pacMax) / 2;
  const fruta = Math.round(total * 0.5);
  const guar = Math.round(total * 0.0025 * 10) / 10;
  let S = total * 0.2;
  let share = 0.2; // parcela do açúcar que entra como dextrose
  const montar = (sac, dex) => [
    { etapa: 'Base', nome: frutaNome, g: fruta },
    { etapa: 'Base', nome: 'Água', g: Math.max(0, total - fruta - guar - sac - dex) },
    { etapa: 'Base', nome: 'Sacarose', g: sac },
    { etapa: 'Base', nome: 'Dextrose monohidratada', g: dex },
    { etapa: 'Base', nome: 'Goma guar', g: guar },
  ];
  for (let i = 0; i < 80; i++) {
    const m = computeMetrics(montar(S * (1 - share), S * share), db.ingredients, 'base');
    if (!m) return null;
    S = Math.max(0, S + (acucaresMid - m.acucares) * total);
    share = Math.min(0.9, Math.max(0, share + (pacMid - m.pac) / 800));
  }
  const sac = Math.round(S * (1 - share));
  const dex = Math.round(S * share);
  let itens = montar(sac, dex).map((it) => ({ ...it, g: Math.round(it.g * 10) / 10 }));
  // passa o otimizador por cima: fecha também POD e sólidos, não só açúcares/PAC
  const combo = optimizeRecipe({ tipo: 'Sorbet fruta', itens }, db.ingredients, db.targets);
  if (combo) itens = applyMove(itens, combo.move);
  itens = itens.filter((it) => it.g > 0.05).map((it) => ({ ...it, g: Math.round(it.g * 10) / 10 }));
  return {
    id: uid(),
    familia: `Sorbet de ${frutaNome.toLowerCase().replace(' (polpa)', '')}`,
    versao: '1.0',
    tipo: 'Sorbet fruta',
    data: todayISO(),
    obs: 'Gerado pelo assistente de sorbet (método Corvitto adaptado + correção combinada). Prove a fruta antes: se estiver pouco doce ou muito ácida, ajuste açúcar e limão no editor.',
    itens,
    preparo: [
      'Misturar os secos: sacarose, dextrose e goma guar (a goma dispersa nos açúcares não empelota).',
      'Aquecer a água a 45–50 °C e dissolver os secos mexendo bem (para pasteurizar, levar a 70–75 °C).',
      'Resfriar rápido em banho de gelo.',
      'Misturar a polpa de fruta fria e homogeneizar com mixer.',
      'Maturar 4–12 h na geladeira.',
      'Bater na sorveteira; endurecer no freezer em camada não muito alta.',
    ],
  };
}

// ---------- tela: ingredientes ----------
function renderIngredients() {
  const q = ingSearch.trim().toLowerCase();
  const list = db.ingredients.filter((i) => !q || i.nome.toLowerCase().includes(q) || i.cat.toLowerCase().includes(q));
  const cats = [...new Set(list.map((i) => i.cat))];
  let html = `
    <div class="screen-head">
      <div>
        <div class="eyebrow">Banco de composição</div>
        <h1>Ingredientes</h1>
      </div>
      <button class="btn primary" data-action="new-ing">+ Novo</button>
    </div>
    <div class="search"><input placeholder="Buscar ingrediente…" data-action="ing-search" value="${esc(ingSearch)}" /></div>`;
  for (const cat of cats) {
    html += `<div class="cat-head eyebrow">${esc(cat)}</div>`;
    for (const ing of list.filter((i) => i.cat === cat)) {
      const idx = db.ingredients.indexOf(ing);
      const tem = ing.disponivel !== false;
      html += `
        <div class="li-row ${tem ? '' : 'unavail'}">
          <button class="grow li-open" data-action="open-ing" data-idx="${idx}">
            <div class="t">${esc(ing.nome)}</div>
            <div class="s num">água ${fmt(ing.agua * 100, 0)}% · gord. ${fmt(ing.gordura * 100, 1)}% · sólidos ${fmt((1 - ing.agua) * 100, 0)}%</div>
          </button>
          <button class="avail-toggle ${tem ? 'on' : ''}" data-action="toggle-avail" data-idx="${idx}" aria-label="${tem ? 'Marcar como não tenho' : 'Marcar como tenho'}">${tem ? 'tenho' : 'não tenho'}</button>
        </div>`;
    }
  }
  app.innerHTML = html;
  if (q) {
    const inp = app.querySelector('[data-action="ing-search"]');
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
}

const ING_FIELDS = [
  ['agua', 'Água'], ['alcool', 'Álcool (massa)'], ['gordura', 'Gordura'], ['proteina', 'Proteína'],
  ['lactose', 'Lactose'], ['sacarose', 'Sacarose'], ['dextrose', 'Dextrose'],
  ['outrosAcucares', 'Outros açúcares'], ['outrosSolidos', 'Outros sólidos'], ['cinzas', 'Cinzas/minerais'],
];

function renderIngEdit() {
  const isNew = route.id == null;
  const ing = isNew
    ? { cat: 'Outros', nome: '', agua: 0, alcool: 0, gordura: 0, proteina: 0, lactose: 0, sacarose: 0, dextrose: 0, outrosAcucares: 0, outrosSolidos: 0, cinzas: 0, pacOutros: 1.7, podOutros: 1.2, densidade: 1, nota: '', disponivel: true }
    : db.ingredients[route.id];
  if (!ing) return go('ingredients');
  const cats = [...new Set(db.ingredients.map((i) => i.cat))];
  const tem = ing.disponivel !== false;
  let html = `
    <div class="topbar">
      <button class="icon-btn" data-action="back-ings" aria-label="Voltar">←</button>
      <h2>${isNew ? 'Novo ingrediente' : esc(ing.nome)}</h2>
    </div>
    <div class="card">
      <label class="field"><span class="lbl">Nome</span><input data-ing="nome" value="${esc(ing.nome)}" /></label>
      <label class="field"><span class="lbl">Categoria</span>
        <select data-ing="cat">${cats.map((c) => `<option ${c === ing.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <label class="field"><span class="lbl">Despensa</span>
        <select data-ing="disponivel">
          <option value="sim" ${tem ? 'selected' : ''}>Tenho em casa — pode entrar nas sugestões</option>
          <option value="nao" ${tem ? '' : 'selected'}>Não tenho — sugestões não vão usar</option>
        </select></label>
      <p class="note">Composição em gramas por 100 g do ingrediente (como no rótulo).</p>
      <div class="grid-3">
        ${ING_FIELDS.map(([k, lbl]) => `
          <label class="field"><span class="lbl">${lbl} g</span>
            <input inputmode="decimal" class="num" data-ing="${k}" value="${fmt((ing[k] || 0) * 100, 1)}" /></label>`).join('')}
      </div>
      <div class="divider"></div>
      <p class="note">Coeficientes aplicados só à parcela “outros açúcares” (sacarose = 1,0).</p>
      <div class="grid-3">
        <label class="field"><span class="lbl">PAC outros</span><input inputmode="decimal" class="num" data-ing="pacOutros" value="${fmt(ing.pacOutros, 1)}" /></label>
        <label class="field"><span class="lbl">POD outros</span><input inputmode="decimal" class="num" data-ing="podOutros" value="${fmt(ing.podOutros, 1)}" /></label>
        <label class="field"><span class="lbl">Densidade g/ml</span><input inputmode="decimal" class="num" data-ing="densidade" value="${fmt(ing.densidade, 2)}" /></label>
      </div>
      <label class="field" style="margin-bottom:0"><span class="lbl">Fonte / nota</span><textarea data-ing="nota">${esc(ing.nota)}</textarea></label>
    </div>
    <div class="card" style="display:flex; gap:10px">
      <button class="btn primary" data-action="save-ing">${isNew ? 'Criar ingrediente' : 'Salvar alterações'}</button>
      ${isNew ? '' : '<button class="btn danger" data-action="del-ing">Excluir</button>'}
    </div>`;
  app.innerHTML = html;
  app._ingDraft = { ...ing, _isNew: isNew, _oldNome: ing.nome };
}

// ---------- tela: alvos ----------
const TARGET_FIELDS = [
  ['proteinaMin', 'proteinaMax', 'Proteína', 'pct'],
  ['gorduraMin', 'gorduraMax', 'Gordura', 'pct'],
  ['solidosMin', 'solidosMax', 'Sólidos totais', 'pct'],
  ['acucaresMin', 'acucaresMax', 'Açúcares', 'pct'],
  ['msnfMin', 'msnfMax', 'MSNF', 'pct'],
  ['pacMin', 'pacMax', 'PAC', 'idx'],
  ['podMin', 'podMax', 'POD', 'idx'],
];

function renderTargets() {
  let html = `
    <div class="screen-head">
      <div>
        <div class="eyebrow">Faixas por tipo de gelato</div>
        <h1>Alvos</h1>
      </div>
    </div>
    <p class="note" style="margin:0 2px 14px">Os valores editados aqui passam a valer imediatamente nas réguas e sugestões de todas as receitas.</p>`;
  db.targets.forEach((t, ti) => {
    html += `<div class="card"><h3 style="margin-bottom:10px">${esc(t.tipo)}</h3>`;
    for (const [kMin, kMax, lbl, kind] of TARGET_FIELDS) {
      if (t[kMin] == null || t[kMax] == null) continue; // alvo não usado neste tipo
      const mult = kind === 'pct' ? 100 : 1;
      html += `
        <div class="grid-3" style="align-items:center; margin-bottom:6px">
          <span style="font-size:13px; font-weight:600">${lbl}${kind === 'pct' ? ' %' : ''}</span>
          <input inputmode="decimal" class="num" data-target="${ti}:${kMin}:${kind}" value="${fmt(t[kMin] * mult, kind === 'pct' ? 1 : 0)}" aria-label="${lbl} mínimo" />
          <input inputmode="decimal" class="num" data-target="${ti}:${kMax}:${kind}" value="${fmt(t[kMax] * mult, kind === 'pct' ? 1 : 0)}" aria-label="${lbl} máximo" />
        </div>`;
    }
    html += `<p class="note" style="margin:8px 0 0">${esc(t.nota)}</p></div>`;
  });
  app.innerHTML = html;
}

// ---------- tela: log de testes ----------
function renderLogs() {
  const sorted = [...db.logs].sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  let html = `
    <div class="screen-head">
      <div>
        <div class="eyebrow">Degustações</div>
        <h1>Log de testes</h1>
      </div>
      <button class="btn primary" data-action="new-log">+ Novo</button>
    </div>`;
  if (!sorted.length) html += `<div class="empty"><h3>Nenhum teste registrado</h3><p>Depois de bater e provar, registre aqui o resultado.</p></div>`;
  for (const l of sorted) {
    const idx = db.logs.indexOf(l);
    html += `
      <button class="li-row" data-action="open-log" data-idx="${idx}">
        <div class="grow">
          <div class="t">${esc(l.receita)}</div>
          <div class="s">${fmtDate(l.data)} · textura ${fmt(l.textura ?? 0, 1)} · sabor ${fmt(l.sabor ?? 0, 1)}${l.notaAndrea ? ` · Andrea ${fmt(l.notaAndrea, 1)}` : ''}</div>
        </div>
        <span class="chev">›</span>
      </button>`;
  }
  app.innerHTML = html;
}

function renderLogEdit() {
  const isNew = route.id == null;
  const recipes = [...new Set(db.recipes.map((r) => `${r.familia} ${r.versao}`))];
  const l = isNew
    ? { data: todayISO(), receita: recipes[0] || '', tempoMaquina: '', horasFreezer: '', tempoFora: '', textura: '', sabor: '', docura: '', dureza: '', cristais: '', notaAndrea: '', mudanca: '' }
    : db.logs[route.id];
  if (!l) return go('logs');
  const field = (k, lbl, ph, type) => `
    <label class="field"><span class="lbl">${lbl}</span>
      <input ${type === 'num' ? 'inputmode="decimal" class="num"' : ''} data-log="${k}" value="${esc(l[k])}" placeholder="${ph || ''}" /></label>`;
  let html = `
    <div class="topbar">
      <button class="icon-btn" data-action="back-logs" aria-label="Voltar">←</button>
      <h2>${isNew ? 'Novo teste' : 'Teste — ' + esc(l.receita)}</h2>
    </div>
    <div class="card">
      <div class="grid-2">
        <label class="field"><span class="lbl">Data</span><input type="date" data-log="data" value="${esc(l.data)}" /></label>
        <label class="field"><span class="lbl">Receita / versão</span>
          <input data-log="receita" value="${esc(l.receita)}" list="recipe-names" />
          <datalist id="recipe-names">${recipes.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
          ${isNew ? '<span class="note" style="display:block; margin-top:4px">Ao registrar, a fórmula atual dessa receita fica salva junto com o teste.</span>' : ''}</label>
      </div>
      <div class="grid-3">
        ${field('tempoMaquina', 'Tempo na máquina', 'ex.: 35 min')}
        ${field('horasFreezer', 'Horas no freezer', 'ex.: 6 h')}
        ${field('tempoFora', 'Tempo fora antes de servir', 'ex.: 2–3 min')}
      </div>
      <div class="grid-3">
        ${field('textura', 'Textura (1–5)', '', 'num')}
        ${field('sabor', 'Sabor (1–5)', '', 'num')}
        ${field('notaAndrea', 'Nota Andrea', '', 'num')}
      </div>
      ${field('docura', 'Doçura', 'ex.: levemente doce demais')}
      ${field('dureza', 'Dureza / scoopabilidade', '')}
      ${field('cristais', 'Cristais', 'ex.: imperceptíveis')}
      <label class="field" style="margin-bottom:0"><span class="lbl">Mudança planejada</span><textarea data-log="mudanca">${esc(l.mudanca)}</textarea></label>
    </div>
    <div class="card" style="display:flex; gap:10px">
      <button class="btn primary" data-action="save-log">${isNew ? 'Registrar teste' : 'Salvar alterações'}</button>
      ${isNew ? '' : '<button class="btn danger" data-action="del-log">Excluir</button>'}
    </div>`;

  // Fórmula congelada no momento do registro (a receita pode evoluir depois)
  if (!isNew && l.snapshot) {
    const s = l.snapshot;
    const mets = s.metricas;
    html += `
    <div class="section-title"><h2>Fórmula usada neste teste</h2><span class="hint">congelada no registro</span></div>
    <div class="card">
      ${s.itens.map((it) => `
        <div class="snap-row">
          <span class="etapa-chip ${it.etapa === 'Variegato' ? 'variegato' : ''}" style="margin:0">${esc(it.etapa)}</span>
          <span class="nm">${esc(it.nome)}</span>
          <span class="g num">${fmt(it.g, it.g % 1 ? 1 : 0)} g</span>
        </div>`).join('')}
      ${mets ? `
      <div class="badges" style="margin-top:12px">
        <span class="badge num">Peso ${fmt(mets.peso, 0)} g</span>
        <span class="badge num">ST ${fmt(mets.solidos * 100, 1)}%</span>
        <span class="badge num">Açúc. ${fmt(mets.acucares * 100, 1)}%</span>
        <span class="badge num">MSNF ${fmt(mets.msnf * 100, 1)}%</span>
        <span class="badge num">PAC ${fmt(mets.pac, 0)}</span>
        <span class="badge num">POD final ${fmt(mets.pod, 0)}</span>
      </div>` : ''}
    </div>`;
  } else if (!isNew) {
    html += `
    <div class="section-title"><h2>Fórmula usada neste teste</h2></div>
    <div class="card"><p class="note" style="margin:0">Este teste foi registrado sem foto da fórmula (ou a receita não existia no app na hora do registro).</p></div>`;
  }

  html += `
    <div class="section-title"><h2>Diagnóstico rápido</h2><span class="hint">toque no sintoma</span></div>
    <div class="card">
      ${DEFECTS.map((d) => `
        <details class="defect">
          <summary>${esc(d.s)}</summary>
          <p class="note"><strong>Causa provável:</strong> ${esc(d.causa)}</p>
          <p class="note"><strong>Correção:</strong> ${esc(d.fix)}</p>
        </details>`).join('')}
    </div>`;
  app.innerHTML = html;
  app._logDraft = { ...l, _isNew: isNew };
}

// ---------- tela: mais ----------
function renderMore() {
  app.innerHTML = `
    <div class="screen-head">
      <div>
        <div class="eyebrow">Gelato Lab</div>
        <h1>Mais</h1>
      </div>
    </div>
    <div class="card">
      <h3>Backup</h3>
      <p class="note" style="margin:6px 0 12px">Seus dados vivem só neste aparelho. Exporte um arquivo de vez em quando e guarde onde preferir — é a sua rede de segurança.</p>
      <div style="display:flex; gap:10px; flex-wrap:wrap">
        <button class="btn primary" data-action="export">Exportar backup</button>
        <button class="btn" data-action="import">Importar backup</button>
        <input type="file" id="import-file" accept="application/json" style="display:none" />
      </div>
    </div>
    <div class="card">
      <h3>Instalar no celular</h3>
      <p class="note" style="margin:6px 0 0">No Android, abra este endereço no Chrome, toque no menu ⋮ e escolha “Adicionar à tela inicial”. O app passa a abrir em tela cheia e funciona sem internet.</p>
    </div>
    <div class="card">
      <h3>Dados originais</h3>
      <p class="note" style="margin:6px 0 12px">Volta ingredientes, alvos, receitas e testes ao estado importado da planilha. Tudo que você editou ou criou depois será perdido.</p>
      <button class="btn danger" data-action="reset">Restaurar dados da planilha</button>
    </div>
    <div class="card">
      <h3>Método</h3>
      <p class="note" style="margin:6px 0 0">Cálculos da planilha Gelato Lab Averbach com uma correção científica: no PAC a lactose vale 1,0 (mesma massa molar da sacarose — Corvitto/Underbelly); no POD ela segue 0,16. Demais coeficientes: sacarose 1,0 · dextrose 1,9/0,7 · outros açúcares por ingrediente. MSNF = proteína + lactose + cinzas. O POD é avaliado no produto final (com variegato) — doçura é do que se come; as demais métricas na base — são elas que governam o congelamento na máquina. Faixas de POD calibradas para doçura moderada (entre a escola italiana e a Underbelly). Estimativas de dureza usam depressão do ponto de congelamento (ΔTf = 1,86·molalidade) — modelo simplificado. Calorias são estimadas por macros (9/4/4; polióis com valor próprio) e polióis contam em "açúcares totais" no balanço técnico, não como açúcar nutricional. Linha "Fruta pura (bebê)": sem açúcar e sem adoçantes para menores de 2 anos (SBP/OMS) — confirme com a pediatra. Composições são estimativas técnicas (USDA/TBCA/rótulos).</p>
    </div>`;
}

// ---------- eventos globais (delegação) ----------
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const r = currentRecipe();

  if (a === 'new-recipe') {
    const nr = { id: uid(), familia: 'Nova receita', versao: '1.0', tipo: db.targets[0].tipo, data: todayISO(), obs: '', itens: [], preparo: [] };
    db.recipes.push(nr); saveDb(); go('editor', nr.id);
  }
  if (a === 'open-recipe') go('editor', el.dataset.id);
  if (a === 'back-recipes') go('recipes');
  if (a === 'open-sorbet') go('sorbet');
  if (a === 'gen-sorbet') {
    const fruta = document.getElementById('sorbet-fruta').value;
    const total = Math.max(300, parseNum(document.getElementById('sorbet-total').value) || 1000);
    let nr = null;
    if (assistTipo === 'fit') nr = buildFitRecipe(fruta === '__baunilha__' ? null : fruta, total);
    else if (assistTipo === 'bebe') nr = buildBebeRecipe(fruta, total);
    else nr = buildSorbetRecipe(fruta, total);
    if (!nr) return toast('Não consegui balancear — confira os alvos deste tipo');
    db.recipes.push(nr); saveDb(); go('editor', nr.id);
    toast(assistTipo === 'bebe' ? 'Receita de fruta pura criada' : 'Receita balanceada — refine à vontade');
  }

  if (a === 'toggle-etapa' && r) {
    const it = r.itens[+el.dataset.idx];
    it.etapa = it.etapa === 'Variegato' ? 'Base' : 'Variegato';
    saveDb(); renderEditor();
  }
  if (a === 'item-del' && r) { r.itens.splice(+el.dataset.idx, 1); saveDb(); renderEditor(); }
  if (a === 'item-add' && r) {
    openIngPicker((nome) => { r.itens.push({ etapa: 'Base', nome, g: 0 }); saveDb(); renderEditor(); });
  }
  if (a === 'pick-ing' && r) {
    const idx = +el.dataset.idx;
    openIngPicker((nome) => { r.itens[idx].nome = nome; saveDb(); renderEditor(); });
  }
  if (a === 'scope-base') { editorScope = 'base'; renderEditor(); }
  if (a === 'scope-final') { editorScope = 'final'; renderEditor(); }
  if (a === 'goto-metrics') {
    const p = document.getElementById('metrics-panel');
    if (p) p.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  if (a === 'open-cook' && r) go('cook', r.id);
  if (a === 'exit-cook') go('editor', route.id);
  if (a === 'cook-check') {
    const k = el.dataset.k;
    if (cookChecks.has(k)) cookChecks.delete(k); else cookChecks.add(k);
    el.classList.toggle('checked');
  }
  if (a === 'cook-clear') { cookChecks = new Set(); renderCook(); }

  if (a === 'apply-sug' && r) {
    const sug = document.getElementById('sug-panel')._sugs[+el.dataset.sug];
    r.itens = applyMove(r.itens, sug.move).filter((it) => it.g > 0.01 || it.etapa === 'Variegato');
    saveDb(); renderEditor(); toast('Ajuste aplicado');
  }
  if (a === 'apply-combo' && r) {
    const combo = document.getElementById('sug-panel')._combo;
    if (combo) {
      r.itens = applyMove(r.itens, combo.move).filter((it) => it.g > 0.01 || it.etapa === 'Variegato');
      saveDb(); renderEditor(); toast('Correção completa aplicada');
    }
  }

  if (a === 'step-del' && r) { r.preparo.splice(+el.dataset.idx, 1); saveDb(); renderEditor(); }
  if (a === 'step-add' && r) { r.preparo.push(''); saveDb(); renderEditor(); }

  if (a === 'duplicate' && r) {
    const copy = JSON.parse(JSON.stringify(r));
    copy.id = uid();
    copy.data = todayISO();
    const mVer = String(r.versao).match(/^(\d+)\.(\d+)/);
    copy.versao = mVer ? `${mVer[1]}.${+mVer[2] + 1}` : r.versao + '-b';
    copy.obs = '';
    db.recipes.push(copy); saveDb(); go('editor', copy.id); toast(`Versão ${copy.versao} criada`);
  }
  if (a === 'delete-recipe' && r) {
    if (confirm(`Excluir "${r.familia} v${r.versao}"? Essa versão será perdida.`)) {
      db.recipes = db.recipes.filter((x) => x.id !== r.id); saveDb(); go('recipes');
    }
  }

  if (a === 'new-ing') go('ingEdit', null);
  if (a === 'toggle-avail') {
    const ing = db.ingredients[+el.dataset.idx];
    ing.disponivel = ing.disponivel === false;
    saveDb(); renderIngredients();
    toast(ing.disponivel !== false ? `${ing.nome}: tenho em casa` : `${ing.nome}: fora das sugestões`);
  }
  if (a === 'open-ing') go('ingEdit', +el.dataset.idx);
  if (a === 'back-ings') go('ingredients');
  if (a === 'save-ing') {
    const d = app._ingDraft;
    if (!d.nome.trim()) return toast('Dê um nome ao ingrediente');
    const rename = !d._isNew && d._oldNome !== d.nome;
    const clean = { ...d }; delete clean._isNew; delete clean._oldNome;
    if (d._isNew) db.ingredients.push(clean);
    else db.ingredients[route.id] = clean;
    if (rename) {
      for (const rec of db.recipes) for (const it of rec.itens) if (it.nome === d._oldNome) it.nome = d.nome;
    }
    saveDb(); go('ingredients'); toast(d._isNew ? 'Ingrediente criado' : 'Salvo');
  }
  if (a === 'del-ing') {
    const nome = db.ingredients[route.id].nome;
    const emUso = db.recipes.some((rec) => rec.itens.some((it) => it.nome === nome));
    if (emUso) return toast('Em uso numa receita — remova de lá primeiro');
    if (confirm(`Excluir "${nome}" do banco?`)) {
      db.ingredients.splice(route.id, 1); saveDb(); go('ingredients');
    }
  }

  if (a === 'new-log') go('logEdit', null);
  if (a === 'open-log') go('logEdit', +el.dataset.idx);
  if (a === 'back-logs') go('logs');
  if (a === 'save-log') {
    const d = app._logDraft;
    const clean = { ...d }; delete clean._isNew;
    for (const k of ['textura', 'sabor', 'notaAndrea']) clean[k] = d[k] === '' ? '' : parseNum(d[k]);
    if (d._isNew) {
      // congela a fórmula da receita citada junto com o teste
      const rec = db.recipes.find((rc) => `${rc.familia} ${rc.versao}`.trim() === String(clean.receita).trim());
      if (rec) {
        clean.snapshot = {
          tipo: rec.tipo,
          itens: JSON.parse(JSON.stringify(rec.itens)),
          metricas: judgedMetrics(rec.itens, db.ingredients), // POD já no final
        };
      }
      clean.id = uid(); db.logs.push(clean);
    }
    else db.logs[route.id] = clean;
    saveDb(); go('logs'); toast(d._isNew ? 'Teste registrado' : 'Salvo');
  }
  if (a === 'del-log') {
    if (confirm('Excluir este registro de teste?')) { db.logs.splice(route.id, 1); saveDb(); go('logs'); }
  }

  if (a === 'export') {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const aEl = document.createElement('a');
    aEl.href = URL.createObjectURL(blob);
    aEl.download = `gelato-lab-backup-${todayISO()}.json`;
    aEl.click();
    URL.revokeObjectURL(aEl.href);
    toast('Backup exportado');
  }
  if (a === 'import') document.getElementById('import-file').click();
  if (a === 'reset') {
    if (confirm('Restaurar todos os dados para o estado da planilha? Edições e receitas novas serão perdidas.')) {
      db = seedDb(); saveDb(); go('recipes'); toast('Dados restaurados');
    }
  }
});

app.addEventListener('change', (e) => {
  const el = e.target;
  const r = currentRecipe();
  if (el.id === 'assist-tipo') {
    assistTipo = el.value;
    renderSorbet();
  }
  if (el.dataset.field && r) {
    r[el.dataset.field] = el.value;
    saveDb();
    if (el.dataset.field === 'tipo') renderEditor();
  }
  if (el.id === 'import-file' && el.files[0]) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed.ingredients || !parsed.recipes) throw new Error('formato');
        db = parsed; saveDb(); go('recipes'); toast('Backup importado');
      } catch { toast('Arquivo inválido — exporte um backup do próprio app'); }
    };
    reader.readAsText(el.files[0]);
  }
});

app.addEventListener('input', (e) => {
  const el = e.target;
  const r = currentRecipe();
  if (el.dataset.action === 'item-g' && r) {
    r.itens[+el.dataset.idx].g = parseNum(el.value);
    saveDb(); renderMetricsPanel(); renderSuggestions();
  }
  if (el.dataset.action === 'step-text' && r) {
    r.preparo[+el.dataset.idx] = el.value; saveDb();
  }
  if (el.dataset.action === 'ing-search') {
    ingSearch = el.value; renderIngredients();
  }
  if (el.dataset.ing) {
    const d = app._ingDraft;
    const k = el.dataset.ing;
    if (k === 'nome' || k === 'cat' || k === 'nota') d[k] = el.value;
    else if (k === 'disponivel') d[k] = el.value === 'sim';
    else if (k === 'pacOutros' || k === 'podOutros' || k === 'densidade') d[k] = parseNum(el.value);
    else d[k] = parseNum(el.value) / 100;
  }
  if (el.dataset.log) app._logDraft[el.dataset.log] = el.value;
  if (el.dataset.target) {
    const [ti, key, kind] = el.dataset.target.split(':');
    db.targets[+ti][key] = kind === 'pct' ? parseNum(el.value) / 100 : parseNum(el.value);
    saveDb();
  }
});

// primeira gravação da semente + render inicial
saveDb();
render();
