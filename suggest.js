// Motor de sugestões. Cada regra detecta uma métrica fora do alvo (na base que
// vai à sorveteira), monta um "movimento" (troca, adição ou redução de
// ingrediente) e resolve numericamente os gramas exatos para levar a métrica ao
// centro da faixa-alvo. Toda sugestão é simulada antes de ser exibida: o card
// mostra o efeito real em todas as métricas, inclusive efeitos colaterais.

function solidsFrac(ing) {
  return 1 - ing.agua;
}

// Despensa: ingrediente sem o campo conta como disponível (padrão).
function estaDisponivel(ingredients, nome) {
  const ing = ingredientByName(ingredients, nome);
  return !!ing && ing.disponivel !== false;
}

function cloneItens(itens) {
  return itens.map((it) => ({ ...it }));
}

// Aplica um movimento e devolve a nova lista de itens (sem mutar a original).
function applyMove(itens, move) {
  const out = cloneItens(itens);
  const findBase = (nome) => out.find((it) => it.etapa !== 'Variegato' && it.nome === nome);
  if (move.type === 'swap') {
    const from = findBase(move.from);
    if (!from) return out;
    from.g = Math.max(0, from.g - move.x);
    let to = findBase(move.to);
    if (to) to.g += move.y;
    else out.push({ etapa: 'Base', nome: move.to, g: move.y });
    return out;
  }
  if (move.type === 'add') {
    let it = findBase(move.nome);
    if (it) it.g += move.x;
    else out.push({ etapa: 'Base', nome: move.nome, g: move.x });
    return out;
  }
  if (move.type === 'reduce') {
    const it = findBase(move.nome);
    if (it) it.g = Math.max(0, it.g - move.x);
    return out;
  }
  if (move.type === 'multi') {
    for (const ch of move.changes) {
      const it = findBase(ch.nome);
      if (it) it.g = Math.max(0, it.g + ch.delta);
      else if (ch.delta > 0) out.push({ etapa: 'Base', nome: ch.nome, g: ch.delta });
    }
    return out;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Correção combinada: otimizador que ajusta várias alavancas de uma vez
// (açúcares, sólidos neutros, lácteo em pó, água) buscando deixar TODAS as
// métricas dentro do alvo, mexendo o mínimo possível. Busca por descida de
// coordenadas com passo decrescente — determinística e rápida.
// ---------------------------------------------------------------------------
// opts (para os assistentes): levers = alavancas customizadas;
// ignorePantry = ignora a despensa; skipKeys = métricas fora da otimização.
function optimizeRecipe(recipe, ingredients, targets, opts = {}) {
  const target = targets.find((t) => t.tipo === recipe.tipo);
  const before = judgedMetrics(recipe.itens, ingredients);
  if (!target || !before) return null;

  const isSorbet = /sorbet/i.test(recipe.tipo);
  // Alavancas neutras de sabor: não mexem no perfil da receita, só no balanço.
  let levers = (opts.levers || (isSorbet
    ? ['Sacarose', 'Dextrose monohidratada', 'Frutose', 'Glicose em pó DE40', 'Maltodextrina', 'Água']
    : ['Sacarose', 'Dextrose monohidratada', 'Frutose', 'Glicose em pó DE40', 'Maltodextrina', 'Leite em pó desnatado', 'Whey protein isolado', 'Eritritol', 'Água'])
  ).filter((n) => ingredientByName(ingredients, n));
  if (!opts.ignorePantry) {
    // despensa: alavanca só entra se o ingrediente está disponível OU já na receita (para reduzir)
    levers = levers.filter((n) => estaDisponivel(ingredients, n) || baseGrams(recipe.itens, n) > 0);
  }

  const lo = {};
  const hi = {};
  for (const n of levers) {
    lo[n] = -baseGrams(recipe.itens, n); // pode reduzir até zerar o que existe
    // sem na despensa: só reduzir (não pode adicionar o que não se tem)
    hi[n] = opts.ignorePantry || estaDisponivel(ingredients, n) ? before.peso * 0.25 : 0;
  }

  const skip = new Set(opts.skipKeys || []);
  const METR = METRIC_DEFS.filter((d) => d.alvo && target[d.alvo[0]] != null && target[d.alvo[1]] != null && !skip.has(d.key));
  const toMove = (d) => ({
    type: 'multi',
    changes: levers.filter((n) => Math.abs(d[n]) > 1e-9).map((n) => ({ nome: n, delta: d[n] })),
  });
  const loss = (d) => {
    const m = judgedMetrics(applyMove(recipe.itens, toMove(d)), ingredients);
    if (!m) return 1e9;
    let L = 0;
    for (const def of METR) {
      const min = target[def.alvo[0]];
      const max = target[def.alvo[1]];
      const span = max - min || 1;
      const v = m[def.key];
      const viol = v < min ? (min - v) / span : v > max ? (v - max) / span : 0;
      L += 100 * viol * viol;                                // violações dominam
      L += 0.3 * Math.pow((v - (min + max) / 2) / span, 2);  // puxão ao centro (folga p/ arredondar)
    }
    for (const n of levers) L += 1e-5 * Math.abs(d[n]);       // parcimônia
    return L;
  };

  const clamp = (n, v) => Math.min(hi[n], Math.max(lo[n], v));
  let cur = Object.fromEntries(levers.map((n) => [n, 0]));
  let curLoss = loss(cur);
  let evals = 0;
  const descend = (stepInicial, stepMin) => {
    let step = stepInicial;
    while (step >= stepMin && evals < 12000) {
      let improved = false;
      // alavancas isoladas
      for (const n of levers) {
        for (const s of [step, -step]) {
          const nv = clamp(n, cur[n] + s);
          if (nv === cur[n]) continue;
          const trial = { ...cur, [n]: nv };
          const L = loss(trial);
          evals++;
          if (L < curLoss - 1e-12) { cur = trial; curLoss = L; improved = true; }
        }
      }
      // pares opostos (ex.: −dextrose +sacarose) — escapam de mínimos locais
      for (let i = 0; i < levers.length; i++) {
        for (let j = 0; j < levers.length; j++) {
          if (i === j) continue;
          const a = levers[i];
          const b = levers[j];
          const na = clamp(a, cur[a] + step);
          const nb = clamp(b, cur[b] - step);
          if (na === cur[a] && nb === cur[b]) continue;
          const trial = { ...cur, [a]: na, [b]: nb };
          const L = loss(trial);
          evals++;
          if (L < curLoss - 1e-12) { cur = trial; curLoss = L; improved = true; }
        }
      }
      if (!improved) step /= 2;
    }
  };
  descend(Math.max(8, before.peso * 0.02), 0.5);
  // arredonda e faz um polimento fino em gramas inteiros
  for (const n of levers) cur[n] = clamp(n, Math.round(cur[n]));
  curLoss = loss(cur);
  descend(2, 1);
  for (const n of levers) cur[n] = clamp(n, Math.round(cur[n]));

  let changes = levers
    .map((n) => ({ nome: n, delta: Math.round(cur[n]) }))
    .filter((c) => c.delta !== 0);
  if (!changes.length) return null;

  // Poda: remove mudanças pequenas que não fazem falta (menos coisas pra pesar).
  const allOk = (chs) => {
    const m = computeMetrics(applyMove(recipe.itens, { type: 'multi', changes: chs }), ingredients, 'base');
    return m && METR.every((def) => metricStatus(m[def.key], def, target) === 'ok');
  };
  if (allOk(changes)) {
    for (const c of [...changes].sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))) {
      if (Math.abs(c.delta) > 10 || changes.length <= 1) continue;
      const sem = changes.filter((x) => x !== c);
      if (allOk(sem)) changes = sem;
    }
  }

  const move = { type: 'multi', changes };
  const after = judgedMetrics(applyMove(recipe.itens, move), ingredients);
  if (!after) return null;
  const effects = [];
  let foraDepois = 0;
  for (const def of METR) {
    const stBefore = metricStatus(before[def.key], def, target);
    const stAfter = metricStatus(after[def.key], def, target);
    if (stAfter !== 'ok') foraDepois++;
    effects.push({ def, before: before[def.key], after: after[def.key], stBefore, stAfter });
  }
  return { move, changes, effects, foraDepois };
}

// Resolve x (gramas) por bissecção para levar metricKey até targetVal.
function solveMove(itens, ingredients, makeMove, metricKey, targetVal, xMax) {
  const f = (x) => {
    const m = judgedMetrics(applyMove(itens, makeMove(x)), ingredients);
    return m ? m[metricKey] : NaN;
  };
  const f0 = f(0);
  const fMax = f(xMax);
  if (isNaN(f0) || isNaN(fMax)) return null;
  const rising = fMax > f0;
  // alvo fora do alcance do movimento → usa o máximo possível (parcial)
  if (rising ? fMax < targetVal : fMax > targetVal) {
    return { x: xMax, parcial: true };
  }
  if (rising ? f0 > targetVal : f0 < targetVal) return null; // já passou do alvo em x=0
  let lo = 0;
  let hi = xMax;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    const v = f(mid);
    if (rising === v < targetVal) lo = mid;
    else hi = mid;
  }
  return { x: (lo + hi) / 2, parcial: false };
}

function baseGrams(itens, nome) {
  const it = itens.find((i) => i.etapa !== 'Variegato' && i.nome === nome);
  return it ? Number(it.g) || 0 : 0;
}

function targetMid(target, defAlvo) {
  return (target[defAlvo[0]] + target[defAlvo[1]]) / 2;
}

// Gera as sugestões para uma receita.
function buildSuggestions(recipe, ingredients, targets) {
  const target = targets.find((t) => t.tipo === recipe.tipo);
  const before = judgedMetrics(recipe.itens, ingredients);
  if (!target || !before) return [];

  const status = {};
  for (const def of METRIC_DEFS) {
    if (def.alvo) status[def.key] = metricStatus(before[def.key], def, target);
  }

  const defs = Object.fromEntries(METRIC_DEFS.map((d) => [d.key, d]));
  const suggestions = [];

  const pushSwap = (metricKey, from, to, reason) => {
    if (!estaDisponivel(ingredients, to)) return; // sem na despensa, sem sugestão
    const gFrom = baseGrams(recipe.itens, from);
    if (gFrom <= 0) return;
    const ingFrom = ingredientByName(ingredients, from);
    const ingTo = ingredientByName(ingredients, to);
    if (!ingFrom || !ingTo || solidsFrac(ingTo) <= 0) return;
    const ratio = solidsFrac(ingFrom) / solidsFrac(ingTo); // troca neutra em sólidos
    const makeMove = (x) => ({ type: 'swap', from, to, x, y: x * ratio });
    const mid = targetMid(target, defs[metricKey].alvo);
    const sol = solveMove(recipe.itens, ingredients, makeMove, metricKey, mid, gFrom);
    if (!sol || sol.x < 0.5) return;
    const x = Math.round(sol.x);
    const y = Math.round(x * ratio);
    suggestions.push({
      sig: `swap:${from}>${to}`,
      title: `Trocar ${x} g de ${from} por ${y} g de ${to}`,
      reason,
      parcial: sol.parcial,
      move: { type: 'swap', from, to, x, y },
    });
  };

  const pushAdd = (metricKey, nome, reason) => {
    if (!estaDisponivel(ingredients, nome)) return;
    const mid = targetMid(target, defs[metricKey].alvo);
    const makeMove = (x) => ({ type: 'add', nome, x });
    const sol = solveMove(recipe.itens, ingredients, makeMove, metricKey, mid, before.peso * 0.5);
    if (!sol || sol.x < 0.5) return;
    const x = Math.round(sol.x);
    suggestions.push({
      sig: `add:${nome}`,
      title: `Adicionar ${x} g de ${nome}`,
      reason,
      parcial: sol.parcial,
      move: { type: 'add', nome, x },
    });
  };

  const pushReduce = (metricKey, nome, reason) => {
    const gAtual = baseGrams(recipe.itens, nome);
    if (gAtual <= 0) return;
    const mid = targetMid(target, defs[metricKey].alvo);
    const makeMove = (x) => ({ type: 'reduce', nome, x });
    const sol = solveMove(recipe.itens, ingredients, makeMove, metricKey, mid, gAtual);
    if (!sol || sol.x < 0.5) return;
    const x = Math.round(sol.x);
    suggestions.push({
      sig: `reduce:${nome}`,
      title: `Reduzir ${nome} em ${x} g`,
      reason,
      parcial: sol.parcial,
      move: { type: 'reduce', nome, x },
    });
  };

  // ---- Regras (a direção vem da matemática, não de palpite) ----
  if (status.pac === 'baixo') {
    pushSwap('pac', 'Sacarose', 'Dextrose monohidratada',
      'PAC abaixo do alvo: o gelato tende a sair duro demais no freezer. A dextrose abaixa mais o ponto de congelamento que a sacarose (e reduz a doçura percebida).');
    pushAdd('pac', 'Dextrose monohidratada',
      'PAC abaixo do alvo: alternativa sem mexer na sacarose — adicionar dextrose (sobe açúcares e sólidos junto; confira o efeito abaixo).');
  }
  if (status.pac === 'alto') {
    pushSwap('pac', 'Dextrose monohidratada', 'Sacarose',
      'PAC acima do alvo: o gelato tende a ficar mole demais. Trocar dextrose por sacarose sobe menos o ponto de congelamento (atenção: aumenta a doçura).');
  }
  if (status.pod === 'alto') {
    pushSwap('pod', 'Sacarose', 'Dextrose monohidratada',
      'POD acima do alvo: doce demais. A dextrose adoça ~30% menos que a sacarose por grama de sólido (e de quebra sobe o PAC).');
    pushSwap('pod', 'Sacarose', 'Glicose em pó DE40',
      'POD acima do alvo: a glicose DE40 adoça muito pouco e quase não mexe no PAC — boa opção se o PAC já está no lugar.');
  }
  if (status.pod === 'baixo') {
    pushSwap('pod', 'Dextrose monohidratada', 'Sacarose',
      'POD abaixo do alvo: pouco doce. Trocar dextrose por sacarose devolve doçura (atenção: baixa o PAC).');
    pushSwap('pod', 'Sacarose', 'Frutose',
      'POD abaixo do alvo: a frutose adoça ~70% mais que a sacarose — pequenas trocas resolvem sem inflar os açúcares (também sobe o PAC).');
  }
  if (status.acucares === 'baixo') {
    pushAdd('acucares', 'Sacarose', 'Açúcares totais abaixo do alvo.');
  }
  if (status.acucares === 'alto') {
    pushReduce('acucares', 'Sacarose', 'Açúcares totais acima do alvo (atenção: reduzir açúcar também derruba sólidos, PAC e POD).');
    pushReduce('acucares', 'Dextrose monohidratada', 'Açúcares totais acima do alvo — alternativa reduzindo a dextrose (derruba mais o PAC que o POD).');
  }
  if (status.solidos === 'baixo') {
    if (/sorbet/i.test(recipe.tipo)) {
      pushAdd('solidos', 'Maltodextrina',
        'Sólidos totais abaixo do alvo: em sorbet (sem lácteos), a maltodextrina sobe sólidos sem adoçar e quase sem mexer no PAC.');
    } else {
      pushAdd('solidos', 'Maltodextrina',
        'Sólidos totais abaixo do alvo: a maltodextrina sobe sólidos sem doçura, sem lactose (zero risco de arenosidade) e quase sem mexer no PAC.');
      // Leite em pó é o clássico, mas a dose respeita o teto de MSNF: acima
      // dele a lactose cristaliza (arenosidade). Se estourar, limita.
      const midST = targetMid(target, defs.solidos.alvo);
      const makeMilk = (x) => ({ type: 'add', nome: 'Leite em pó desnatado', x });
      const sol = estaDisponivel(ingredients, 'Leite em pó desnatado')
        ? solveMove(recipe.itens, ingredients, makeMilk, 'solidos', midST, before.peso * 0.5)
        : null;
      if (sol && sol.x >= 0.5) {
        let x = sol.x;
        let capped = false;
        const after = judgedMetrics(applyMove(recipe.itens, makeMilk(x)), ingredients);
        if (after && target.msnfMax != null && after.msnf > target.msnfMax) {
          // mira 99,5% do teto para o arredondamento não deixar a métrica no limite
          const cap = solveMove(recipe.itens, ingredients, makeMilk, 'msnf', target.msnfMax * 0.995, x);
          x = cap && cap.x >= 0.5 ? cap.x : 0;
          capped = true;
        }
        if (x >= 0.5) {
          suggestions.push({
            sig: 'add:Leite em pó desnatado',
            title: `Adicionar ${Math.round(x)} g de Leite em pó desnatado`,
            reason: capped
              ? 'Sólidos totais abaixo do alvo: o leite em pó ajuda, mas limitei a dose para o MSNF não passar do teto (lactose demais cristaliza e dá arenosidade). Se ainda faltar sólido, complete com maltodextrina.'
              : 'Sólidos totais abaixo do alvo: leite em pó desnatado é o jeito clássico de subir sólidos sem gordura.',
            parcial: capped || sol.parcial,
            move: makeMilk(Math.round(x)),
          });
        }
      }
    }
  }
  if (status.solidos === 'alto') {
    pushAdd('solidos', 'Leite integral (médio)',
      'Sólidos totais acima do alvo: diluir com leite integral traz os sólidos de volta à faixa.');
  }
  if (status.msnf === 'alto') {
    const poName = baseGrams(recipe.itens, 'Leite em pó integral Itambé') > 0 ? 'Leite em pó integral Itambé' : 'Leite em pó desnatado';
    pushReduce('msnf', poName,
      'MSNF acima do alvo: excesso de lactose pode cristalizar e dar arenosidade na boca.');
  }
  if (status.msnf === 'baixo') {
    pushAdd('msnf', 'Leite em pó desnatado', 'MSNF abaixo do alvo: falta "corpo" lácteo na base.');
  }
  if (status.gordura === 'baixo') {
    const cremeName = baseGrams(recipe.itens, 'Creme de leite fresco 35% Só Minas') > 0 ? 'Creme de leite fresco 35% Só Minas' : 'Creme de leite 35%';
    pushAdd('gordura', cremeName, 'Gordura abaixo do alvo: falta cremosidade.');
  }
  if (status.gordura === 'alto') {
    pushAdd('gordura', 'Leite desnatado (médio)', 'Gordura acima do alvo: diluir com leite desnatado.');
  }
  if (status.proteina === 'baixo') {
    pushAdd('proteina', 'Whey protein isolado',
      'Proteína abaixo do alvo: whey isolado sobe proteína quase sem gordura nem açúcar — entra frio, e excesso deixa borrachudo.');
  }
  if (status.proteina === 'alto') {
    pushReduce('proteina', 'Whey protein isolado',
      'Proteína acima do alvo: proteína demais liga água demais e a textura fica borrachuda.');
  }

  // Mescla sugestões com o mesmo movimento (ex.: a mesma troca corrige PAC e POD)
  const merged = [];
  for (const s of suggestions) {
    const dup = merged.find((m) => m.sig === s.sig);
    if (dup) dup.reason += ' ' + s.reason;
    else merged.push(s);
  }

  // Simula cada sugestão e anexa o antes/depois
  for (const s of merged) {
    const after = judgedMetrics(applyMove(recipe.itens, s.move), ingredients);
    s.effects = [];
    for (const def of METRIC_DEFS) {
      if (!def.alvo) continue;
      const stBefore = metricStatus(before[def.key], def, target);
      const stAfter = metricStatus(after[def.key], def, target);
      const changed = Math.abs(after[def.key] - before[def.key]) > (def.kind === 'idx' ? 0.5 : 0.0005);
      if (changed || stBefore !== stAfter) {
        s.effects.push({ def, before: before[def.key], after: after[def.key], stBefore, stAfter });
      }
    }
    // penaliza sugestões que tiram outra métrica do alvo
    s.breaks = s.effects.filter((e) => e.stBefore === 'ok' && e.stAfter !== 'ok').length;
    s.fixes = s.effects.filter((e) => e.stBefore !== 'ok' && e.stAfter === 'ok').length;
  }

  // Ordena pela segurança: corrigir muito, quebrar nada; soluções parciais por último.
  const score = (s) => s.fixes * 2 - s.breaks * 3 - (s.parcial ? 1 : 0);
  merged.sort((a, b) => score(b) - score(a));
  return merged;
}
