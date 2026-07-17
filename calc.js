// Motor de cálculo — fórmulas da planilha, com uma correção científica (2026-07-16):
//   PAC contrib = lactose·1,0 + sacarose·1,0 + dextrose·1,9 + outrosAçúcares·pacOutros
//   POD contrib = lactose·0,16 + sacarose·1,0 + dextrose·0,7 + outrosAçúcares·podOutros
// A planilha original usava 0,16 para a lactose também no PAC; 0,16 é o POD da
// lactose (adoça pouco). No PAC ela vale 1,0 — mesma massa molar da sacarose
// (Corvitto, Underbelly, icecreamcalc). Índices: Σcontrib ÷ peso × 1000;
// MSNF = (proteína+lactose+cinzas) ÷ peso.
const PAC_LACTOSE = 1.0;
const POD_LACTOSE = 0.16;

function ingredientByName(ingredients, nome) {
  return ingredients.find((i) => i.nome === nome) || null;
}

function itemComposition(item, ingredients) {
  const ing = ingredientByName(ingredients, item.nome);
  const g = Number(item.g) || 0;
  if (!ing || g <= 0) {
    return { g: 0, agua: 0, gordura: 0, proteina: 0, lactose: 0, sacarose: 0, dextrose: 0, outrosAcucares: 0, outrosSolidos: 0, cinzas: 0, solidos: 0, pac: 0, pod: 0 };
  }
  const agua = g * ing.agua;
  const lactose = g * ing.lactose;
  const sacarose = g * ing.sacarose;
  const dextrose = g * ing.dextrose;
  const outrosAcucares = g * ing.outrosAcucares;
  return {
    g,
    agua,
    gordura: g * ing.gordura,
    proteina: g * ing.proteina,
    lactose,
    sacarose,
    dextrose,
    outrosAcucares,
    outrosSolidos: g * ing.outrosSolidos,
    cinzas: g * ing.cinzas,
    solidos: g - agua,
    pac: lactose * PAC_LACTOSE + sacarose * 1 + dextrose * 1.9 + outrosAcucares * ing.pacOutros,
    pod: lactose * POD_LACTOSE + sacarose * 1 + dextrose * 0.7 + outrosAcucares * ing.podOutros,
  };
}

// scope: 'base' (exclui Variegato — o que vai à sorveteira) ou 'final' (tudo)
function computeMetrics(itens, ingredients, scope) {
  const rows = itens.filter((it) => (scope === 'base' ? it.etapa !== 'Variegato' : true));
  const t = { g: 0, agua: 0, gordura: 0, proteina: 0, lactose: 0, sacarose: 0, dextrose: 0, outrosAcucares: 0, outrosSolidos: 0, cinzas: 0, solidos: 0, pac: 0, pod: 0 };
  for (const it of rows) {
    const c = itemComposition(it, ingredients);
    for (const k of Object.keys(t)) t[k] += c[k];
  }
  if (t.g <= 0) return null;
  return {
    peso: t.g,
    agua: t.agua / t.g,
    gordura: t.gordura / t.g,
    proteina: t.proteina / t.g,
    msnf: (t.proteina + t.lactose + t.cinzas) / t.g,
    acucares: (t.lactose + t.sacarose + t.dextrose + t.outrosAcucares) / t.g,
    solidos: t.solidos / t.g,
    pac: (t.pac / t.g) * 1000,
    pod: (t.pod / t.g) * 1000,
  };
}

// Definição das métricas exibidas. 'alvo' aponta para o par min/máx na tabela de alvos.
const METRIC_DEFS = [
  { key: 'peso', label: 'Peso total', unit: 'g', kind: 'peso' },
  { key: 'agua', label: 'Água', unit: '%', kind: 'pct' },
  { key: 'gordura', label: 'Gordura', unit: '%', kind: 'pct', alvo: ['gorduraMin', 'gorduraMax'] },
  { key: 'proteina', label: 'Proteína', unit: '%', kind: 'pct' },
  { key: 'msnf', label: 'MSNF aprox.', unit: '%', kind: 'pct', alvo: ['msnfMin', 'msnfMax'] },
  { key: 'acucares', label: 'Açúcares totais', unit: '%', kind: 'pct', alvo: ['acucaresMin', 'acucaresMax'] },
  { key: 'solidos', label: 'Sólidos totais', unit: '%', kind: 'pct', alvo: ['solidosMin', 'solidosMax'] },
  { key: 'pac', label: 'PAC', unit: 'índice', kind: 'idx', alvo: ['pacMin', 'pacMax'] },
  { key: 'pod', label: 'POD', unit: 'índice', kind: 'idx', alvo: ['podMin', 'podMax'] },
];

// Métricas julgadas contra o alvo: tudo na base (é ela que congela na máquina),
// EXCETO o POD, avaliado no produto final com variegato — doçura é do que se come.
function judgedMetrics(itens, ingredients) {
  const base = computeMetrics(itens, ingredients, 'base');
  if (!base) return null;
  const fin = computeMetrics(itens, ingredients, 'final');
  return { ...base, pod: fin ? fin.pod : base.pod };
}

function metricStatus(value, def, target) {
  if (!def.alvo || !target) return 'info';
  const min = target[def.alvo[0]];
  const max = target[def.alvo[1]];
  if (min == null || max == null) return 'info';
  if (value < min) return 'baixo';
  if (value > max) return 'alto';
  return 'ok';
}
