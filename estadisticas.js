'use strict';

// ---- Estadísticas -------------------------------------------------------
// Pestaña «Estadísticas» (ADR 0018): apartados General, Fuerza (Barras +
// Gimnasio), Cardio y Otros por periodo (ADR 0027 y 0028).
// Gráficas dibujadas en SVG, sin librerías. Usa de app.js: leer, hoy, $, esc,
// BARRAS, TIPOS, MODALIDADES, modalidad, ejerciciosBarras, fmtTiempo, datosCarrera,
// volumenEjercicio, repsGimnasio y kgGimnasio.

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS_MIN = 3; // días entrenados por semana para que cuente en la racha

// Fechas como texto AAAA-MM-DD; se calcula a mediodía UTC para evitar
// saltos por cambio de hora.
const aFecha = (s) => new Date(s + 'T12:00:00Z');
const aTexto = (d) => d.toISOString().slice(0, 10);
const sumarDias = (s, n) => { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return aTexto(d); };
const lunesDe = (s) => sumarDias(s, -((aFecha(s).getUTCDay() + 6) % 7));
const diaMes = (s) => aFecha(s).getUTCDate();
const mesCorto = (s) => MESES[aFecha(s).getUTCMonth()];
const nf = (n, dec = 0) => n.toLocaleString('es-ES', { maximumFractionDigits: dec, minimumFractionDigits: dec });

const est = { modo: 'mes', ref: null, apartado: 'general', ejProg: null };

// ---- Periodo --------------------------------------------------------------
function rangoPeriodo(regs) {
  const d = aFecha(est.ref), y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (est.modo === 'semana') { const a = lunesDe(est.ref); return [a, sumarDias(a, 6)]; }
  if (est.modo === 'mes') return [aTexto(new Date(Date.UTC(y, m, 1, 12))), aTexto(new Date(Date.UTC(y, m + 1, 0, 12)))];
  if (est.modo === 'anio') return [`${y}-01-01`, `${y}-12-31`];
  const h = hoy();
  return [regs.reduce((a, r) => (r.fecha < a ? r.fecha : a), h), h];
}

function textoPeriodo([a, b]) {
  if (est.modo === 'semana') return `Semana del ${diaMes(a)} ${mesCorto(a)} al ${diaMes(b)} ${mesCorto(b)}`;
  if (est.modo === 'mes') { const t = aFecha(a).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' }); return t[0].toUpperCase() + t.slice(1); }
  if (est.modo === 'anio') return a.slice(0, 4);
  return 'Todo el historial';
}

// Grupos del eje X: semana → días; mes → semanas de lunes a domingo; año y todo → meses.
function gruposPeriodo([a, b]) {
  const out = [];
  if (est.modo === 'semana') {
    for (let f = a; f <= b; f = sumarDias(f, 1)) out.push({ ini: f, fin: f, lab: 'LMXJVSD'[(aFecha(f).getUTCDay() + 6) % 7], txt: `${diaMes(f)} ${mesCorto(f)}` });
  } else if (est.modo === 'mes') {
    for (let w = lunesDe(a); w <= b; w = sumarDias(w, 7)) {
      const ini = w < a ? a : w, fin = sumarDias(w, 6) > b ? b : sumarDias(w, 6);
      out.push({ ini, fin, lab: `${diaMes(ini)}-${diaMes(fin)}`, txt: `Del ${diaMes(ini)} al ${diaMes(fin)} ${mesCorto(fin)}` });
    }
  } else {
    const variosAnios = a.slice(0, 4) !== b.slice(0, 4);
    let d = new Date(Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, 1, 12));
    while (aTexto(d) <= b) {
      const y = d.getUTCFullYear(), m = d.getUTCMonth();
      const ini = aTexto(d), fin = aTexto(new Date(Date.UTC(y, m + 1, 0, 12)));
      out.push({ ini, fin, lab: variosAnios ? `${MESES[m]} ${String(y).slice(2)}` : MESES[m], txt: `${MESES[m]} ${y}` });
      d = new Date(Date.UTC(y, m + 1, 1, 12));
    }
  }
  return out;
}
const unidadGrupo = () => ({ semana: 'día', mes: 'semana', anio: 'mes', todo: 'mes' })[est.modo];

// ---- Gráficas SVG ---------------------------------------------------------
const SVGNS = 'http://www.w3.org/2000/svg';
function nodo(tag, attrs, padre) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (padre) padre.append(e);
  return e;
}
// Eje redondo: paso de 1, 2, 2,5 o 5 × 10ⁿ y unas 3-4 divisiones.
function ejeRedondo(max) {
  if (max <= 0) return { max: 1, pasos: 1 };
  const bruto = max / 4, p = 10 ** Math.floor(Math.log10(bruto)), n = bruto / p;
  const paso = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  const pasos = Math.max(1, Math.ceil(max / paso));
  return { max: paso * pasos, pasos };
}
function verTip(caja, x, y, texto) {
  let t = caja.querySelector('.tip');
  if (!t) { t = document.createElement('div'); t.className = 'tip'; caja.append(t); }
  t.hidden = !texto;
  if (texto) { t.textContent = texto; t.style.left = `${x}px`; t.style.top = `${y}px`; }
}

// Barras verticales. datos: [{ lab, txt, v }]. max: tope fijo del eje (opcional).
// Apiladas: datos [{ lab, txt, vs: [v1, v2…] }] y colores: [c1, c2…] (abajo → arriba);
// nombres pone el nombre de cada parte en el texto al tocar.
function graficaBarras(caja, datos, { color, colores, nombres, fmt, max: maxFijo, enteros }) {
  caja.innerHTML = '';
  if (colores) {
    datos = datos.map((d) => ({ ...d, v: d.vs.reduce((a, b) => a + b, 0) }));
    const txtD = (d) => `${fmt(d.v)}${d.v ? ` (${d.vs.map((v, i) => `${nombres[i]} ${fmt(v)}`).join(', ')})` : ''}`;
    datos.forEach((d) => { d.tip = txtD(d); });
  }
  const W = Math.max(280, caja.clientWidth - 12), H = 190, L = 36, R = 8, T = 10, B = 26;
  let { max, pasos } = maxFijo ? { max: maxFijo, pasos: maxFijo } : ejeRedondo(Math.max(0, ...datos.map((d) => d.v)));
  // Recuentos (sesiones, días): marcas del eje en números enteros.
  if (enteros && !Number.isInteger(max / pasos)) { const paso = Math.max(1, Math.ceil(max / pasos)); pasos = Math.ceil(Math.max(1, ...datos.map((d) => d.v)) / paso); max = paso * pasos; }
  const tipDe = (d) => d.tip || fmt(d.v);
  const svg = nodo('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': datos.map((d) => `${d.txt}: ${tipDe(d)}`).join('; ') }, caja);
  for (let i = 0; i <= pasos; i++) {
    const y = T + (H - T - B) * (1 - i / pasos);
    nodo('line', { x1: L, x2: W - R, y1: y, y2: y, class: i ? 'gl' : 'base' }, svg);
    nodo('text', { x: L - 6, y: y + 4, 'text-anchor': 'end' }, svg).textContent = nf(max * i / pasos, Number.isInteger(max * i / pasos) ? 0 : 1);
  }
  const hueco = (W - L - R) / datos.length, ancho = Math.min(42, hueco * 0.62);
  const salto = Math.ceil(datos.length / Math.floor((W - L - R) / 44)); // evita etiquetas pisadas
  datos.forEach((d, i) => {
    const cx = L + hueco * (i + 0.5), h = (H - T - B) * Math.min(1, d.v / max), y = H - B - h, r = Math.min(4, h, ancho / 2);
    if (d.v > 0 && colores) {
      // Partes de abajo rectas; la de arriba, con las esquinas redondeadas.
      const alto = (v) => (H - T - B) * Math.min(1, v / max);
      const arriba = d.vs.reduce((u, v, i) => (v > 0 ? i : u), -1);
      let base = H - B;
      d.vs.forEach((v, i) => {
        if (v <= 0) return;
        const hh = alto(v), yy = base - hh;
        if (i === arriba) { const rr = Math.min(4, hh, ancho / 2); nodo('path', { d: `M${cx - ancho / 2},${base}V${yy + rr}q0,-${rr} ${rr},-${rr}h${ancho - 2 * rr}q${rr},0 ${rr},${rr}V${base}z`, fill: colores[i] }, svg); }
        else nodo('rect', { x: cx - ancho / 2, y: yy, width: ancho, height: hh, fill: colores[i] }, svg);
        base = yy;
      });
    } else if (d.v > 0) nodo('path', { d: `M${cx - ancho / 2},${H - B}V${y + r}q0,-${r} ${r},-${r}h${ancho - 2 * r}q${r},0 ${r},${r}V${H - B}z`, fill: color }, svg);
    if (i % salto === 0) nodo('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, svg).textContent = d.lab;
    const zona = nodo('rect', { x: cx - hueco / 2, y: T, width: hueco, height: H - T - B, class: 'hit' }, svg);
    const mostrar = () => { const s = caja.getBoundingClientRect().width / W; verTip(caja, cx * s + 6, y * s + 6, `${d.txt}: ${tipDe(d)}`); };
    zona.addEventListener('pointerenter', mostrar);
    zona.addEventListener('click', mostrar);
  });
  svg.addEventListener('pointerleave', () => verTip(caja));
}

// Línea de ritmo por carrera; más rápido (menos segundos por km) arriba.
function graficaRitmo(caja, puntos, color) {
  graficaLinea(caja, puntos, {
    color, invertir: true, paso: 15, fmtEje: fmtTiempo,
    fmtP: (p) => `${diaMes(p.f)} ${mesCorto(p.f)} · ${fmtTiempo(p.v)} min/km · ${nf(p.km, 1)} km`,
    vacio: 'Hacen falta al menos 2 carreras con ritmo en este periodo.',
  });
}

// Línea por fecha. puntos: [{ f: 'AAAA-MM-DD', v }] ordenados. invertir: valores
// bajos arriba (ritmo). paso: redondeo del eje. fmtEje / fmtP: textos del eje y al tocar.
function graficaLinea(caja, puntos, { color, invertir, paso, fmtEje, fmtP, vacio }) {
  caja.innerHTML = '';
  if (puntos.length < 2) { caja.innerHTML = `<p class="sinDatos">${esc(vacio)}</p>`; return; }
  const W = Math.max(280, caja.clientWidth - 12), H = 190, L = 42, R = 12, T = 12, B = 26;
  const vs = puntos.map((p) => p.v);
  const lo = Math.max(0, Math.floor(Math.min(...vs) / paso) * paso - paso), hi = Math.ceil(Math.max(...vs) / paso) * paso + paso;
  const t0 = aFecha(puntos[0].f).getTime(), t1 = Math.max(aFecha(puntos.at(-1).f).getTime(), t0 + 864e5);
  const X = (f) => L + (W - L - R) * (aFecha(f) - t0) / (t1 - t0);
  const Y = (v) => (invertir ? T + (H - T - B) * (v - lo) / (hi - lo) : H - B - (H - T - B) * (v - lo) / (hi - lo));
  const svg = nodo('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': puntos.map(fmtP).join('; ') }, caja);
  for (let i = 0; i <= 4; i++) {
    const v = lo + (hi - lo) * i / 4, y = Y(v);
    nodo('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'gl' }, svg);
    nodo('text', { x: L - 6, y: y + 4, 'text-anchor': 'end' }, svg).textContent = fmtEje(v);
  }
  nodo('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'base' }, svg);
  [puntos[0], puntos.at(-1)].forEach((p, i) => {
    nodo('text', { x: X(p.f), y: H - 8, 'text-anchor': i ? 'end' : 'start' }, svg).textContent = `${diaMes(p.f)} ${mesCorto(p.f)}`;
  });
  nodo('polyline', { points: puntos.map((p) => `${X(p.f)},${Y(p.v)}`).join(' '), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
  puntos.forEach((p) => {
    nodo('circle', { cx: X(p.f), cy: Y(p.v), r: 4, fill: color, stroke: 'var(--card)', 'stroke-width': 2 }, svg);
    const zona = nodo('circle', { cx: X(p.f), cy: Y(p.v), r: 14, class: 'hit' }, svg);
    const mostrar = () => { const s = caja.getBoundingClientRect().width / W; verTip(caja, X(p.f) * s + 6, (Y(p.v) - 4) * s + 10, fmtP(p)); };
    zona.addEventListener('pointerenter', mostrar);
    zona.addEventListener('click', mostrar);
  });
  svg.addEventListener('pointerleave', () => verTip(caja));
}

// Barras horizontales: [{ nombre, v, t }] con el color del tipo t.
function barrasHSimple(lista, fmt) {
  const max = Math.max(1, ...lista.map((x) => x.v));
  return lista.map((x) => `<div class="hb"><span>${esc(x.nombre)}</span><span class="tr"><i class="${x.t ? `t-${x.t}` : ''}" style="width:${x.v / max * 100}%"></i></span><b>${fmt(x)}</b></div>`).join('');
}

// Apartado visible: General, Fuerza, Cardio u Otros (ADR 0028).
function verApartado() {
  document.querySelectorAll('#apartado button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.a === est.apartado)));
  document.querySelectorAll('#estDatos .bloque').forEach((b) => { b.hidden = b.dataset.a !== est.apartado; });
}

const casillas = (id, lista) => { $(id).innerHTML = lista.map(([v, t]) => `<div class="tile"><b>${v}</b><small>${t}</small></div>`).join(''); };

// ---- Pantalla -------------------------------------------------------------
function pintarEstadisticas() {
  const h = hoy();
  if (!est.ref) est.ref = h;
  // Solo cuentan los entrenamientos de hoy o anteriores (los futuros son planes).
  // Los estiramientos no cuentan como día entrenado (ADR 0022).
  const regs = leer().filter((r) => r.fecha && r.fecha <= h && r.tipo !== 'estiramientos');
  document.querySelectorAll('#periodo button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === est.modo)));
  const rango = rangoPeriodo(regs), [a, b] = rango;
  $('pTexto').textContent = textoPeriodo(rango);
  $('pPrev').disabled = est.modo === 'todo';
  $('pNext').disabled = est.modo === 'todo' || b >= h;

  verApartado();
  const hay = regs.length > 0;
  $('estVacio').hidden = hay;
  $('estDatos').hidden = !hay;
  if (!hay) return;

  const enPeriodo = regs.filter((r) => r.fecha >= a && r.fecha <= b);
  const grupos = gruposPeriodo(rango), unidad = unidadGrupo();
  const dentro = (r, g) => r.fecha >= g.ini && r.fecha <= g.fin;

  // Constancia: un día cuenta si tiene cualquier registro, de cualquier tipo.
  const dias = new Set(enPeriodo.map((r) => r.fecha));
  const todos = new Set(regs.map((r) => r.fecha));
  const fin = b > h ? h : b;
  const transcurridos = Math.max(1, Math.round((aFecha(fin) - aFecha(a)) / 864e5) + 1);
  const diasSemana = (w) => [0, 1, 2, 3, 4, 5, 6].filter((i) => todos.has(sumarDias(w, i))).length;
  // Racha: semanas seguidas con DIAS_MIN o más días. La semana en curso suma si ya llega.
  let racha = diasSemana(lunesDe(h)) >= DIAS_MIN ? 1 : 0;
  for (let w = sumarDias(lunesDe(h), -7); diasSemana(w) >= DIAS_MIN; w = sumarDias(w, -7)) racha++;
  casillas('tConst', [
    [dias.size, dias.size === 1 ? 'día entrenado' : 'días entrenados'],
    [`${Math.round(dias.size / transcurridos * 100)} %`, est.modo === 'todo' ? 'de los días desde el primero' : 'de los días del periodo'],
    [racha, `${racha === 1 ? 'semana seguida' : 'semanas seguidas'} con ${DIAS_MIN}+ días`],
  ]);
  $('hDias').hidden = $('gDias').hidden = est.modo === 'semana';
  if (est.modo !== 'semana') {
    $('hDias').textContent = `Días entrenados por ${unidad}`;
    graficaBarras($('gDias'), grupos.map((g) => ({ ...g, v: new Set(enPeriodo.filter((r) => dentro(r, g)).map((r) => r.fecha)).size })),
      { color: 'var(--c-general)', fmt: (v) => `${v} ${v === 1 ? 'día' : 'días'}`, max: est.modo === 'mes' ? 7 : undefined });
  }
  // Calendario (semana y mes)
  $('calBloque').hidden = !(est.modo === 'mes' || est.modo === 'semana');
  if (!$('calBloque').hidden) {
    // Días con un entrenamiento planificado pendiente, recuadrados en naranja (ADR 0033).
    const planes = typeof diasPlanificados === 'function' ? diasPlanificados(a, b) : new Set();
    let html = 'LMXJVSD'.split('').map((c) => `<span>${c}</span>`).join('');
    for (let i = 0; i < (aFecha(a).getUTCDay() + 6) % 7; i++) html += '<i></i>';
    for (let f = a; f <= b; f = sumarDias(f, 1)) {
      const plan = planes.has(f) && !dias.has(f);
      const cl = [dias.has(f) && 'si', plan && 'plan', f === h && 'hoy', f > h && 'fut'].filter(Boolean).join(' ');
      html += `<div class="${cl}" aria-label="${diaMes(f)} ${mesCorto(f)}${dias.has(f) ? ', entrenado' : plan ? ', planificado' : ''}">${diaMes(f)}</div>`;
    }
    $('cal').innerHTML = html;
  }
  // Sesiones de cada tipo en el periodo (los estiramientos van en su pestaña).
  const filasTipos = ['barras', 'gimnasio', 'correr', 'otros'].map((t) => ({ nombre: TIPOS[t].nombre, v: enPeriodo.filter((r) => r.tipo === t).length, t, u: 's' }));
  $('gTipos').innerHTML = barrasHSimple(filasTipos, (x) => nf(x.v));

  // Fuerza (ADR 0028): Barras + Gimnasio. Barras se mide en reps (series × reps;
  // en Relojito, el total guardado, ADR 0017). Gimnasio en kg (peso × series ×
  // reps); sus reps también suman en las reps totales.
  const barras = enPeriodo.filter((r) => r.tipo === 'barras');
  const gym = enPeriodo.filter((r) => r.tipo === 'gimnasio');
  const ejGym = (r) => (Array.isArray(r.ejercicios) ? r.ejercicios : []).filter(Boolean);
  const repsBarras = (r) => ejerciciosBarras(r).reduce((s, { e }) => s + volumenEjercicio(e), 0);
  const repsGym = (r) => ejGym(r).reduce((s, e) => s + repsGimnasio(e), 0);
  const kgGym = (r) => ejGym(r).reduce((s, e) => s + kgGimnasio(e), 0);
  const repsTotal = barras.reduce((s, r) => s + repsBarras(r), 0) + gym.reduce((s, r) => s + repsGym(r), 0);
  const kgTotal = gym.reduce((s, r) => s + kgGym(r), 0);
  const sesiones = barras.length + gym.length;
  casillas('tFuerza', [
    [sesiones, sesiones === 1 ? 'sesión' : 'sesiones'],
    [nf(repsTotal), 'reps totales'],
    [nf(kgTotal), 'kg levantados'],
  ]);
  $('hVol').textContent = `Reps por ${unidad}`;
  graficaBarras($('gVol'), grupos.map((g) => ({ ...g, vs: [
    barras.filter((r) => dentro(r, g)).reduce((s, r) => s + repsBarras(r), 0),
    gym.filter((r) => dentro(r, g)).reduce((s, r) => s + repsGym(r), 0),
  ] })), { colores: ['var(--c-barras)', 'var(--c-gimnasio)'], nombres: ['Barras', 'Gimnasio'], fmt: (v) => `${nf(v)} reps` });
  $('hKg').textContent = `Kg levantados en Gimnasio por ${unidad}`;
  graficaBarras($('gKg'), grupos.map((g) => ({ ...g, v: gym.filter((r) => dentro(r, g)).reduce((s, r) => s + kgGym(r), 0) })),
    { color: 'var(--c-gimnasio)', fmt: (v) => `${nf(v)} kg` });

  // Volumen por ejercicio: Barras en reps (los fijos siempre; los propios, agrupados
  // por nombre, si tienen volumen) y Gimnasio en kg (o reps, si no lleva peso).
  const porEj = new Map(BARRAS.map(([k, n]) => [k, { nombre: n, v: 0, t: 'barras' }]));
  for (const r of barras) {
    for (const { clave, nombre, e } of ejerciciosBarras(r)) {
      if (!porEj.has(clave)) porEj.set(clave, { nombre, v: 0, t: 'barras' });
      porEj.get(clave).v += volumenEjercicio(e);
    }
  }
  const filasEj = [...porEj.entries()].filter(([k, x]) => !k.startsWith('x:') || x.v > 0).map(([, x]) => x);
  const porGym = new Map();
  for (const r of gym) {
    for (const e of ejGym(r)) {
      const nombre = String(e.nombre || '').trim() || 'Ejercicio', k = nombre.toLowerCase();
      if (!porGym.has(k)) porGym.set(k, { nombre, kg: 0, reps: 0 });
      porGym.get(k).kg += kgGimnasio(e);
      porGym.get(k).reps += repsGimnasio(e);
    }
  }
  const filasGym = [...porGym.values()].filter((x) => x.kg > 0 || x.reps > 0)
    .map((x) => (x.kg > 0 ? { nombre: x.nombre, v: x.kg, t: 'gimnasio', u: 'kg' } : { nombre: x.nombre, v: x.reps, t: 'gimnasio', u: 'reps' }))
    .sort((x, y) => y.v - x.v);
  const barrasH = (lista, fmt) => {
    // Cada unidad (reps o kg) se escala con su propio máximo.
    const maxU = {};
    for (const x of lista) maxU[x.u || ''] = Math.max(maxU[x.u || ''] || 1, x.v);
    return lista.map((x) => `<div class="hb"><span>${esc(x.nombre)}</span><span class="tr"><i class="${x.t ? `t-${x.t}` : ''}" style="width:${x.v / maxU[x.u || ''] * 100}%"></i></span><b>${fmt(x)}</b></div>`).join('');
  };
  $('gEj').innerHTML = barrasH(filasEj.map((x) => ({ ...x, u: 'reps' })).concat(filasGym), (x) => `${nf(x.v)}${x.u === 'kg' ? ' kg' : ''}`);

  // Progreso de peso: peso máximo de cada día del ejercicio elegido, en el periodo.
  const conPeso = new Map();
  for (const r of regs) if (r.tipo === 'gimnasio') for (const e of ejGym(r)) {
    const n = String(e.nombre || '').trim();
    if (n && e.peso > 0 && !conPeso.has(n.toLowerCase())) conPeso.set(n.toLowerCase(), n);
  }
  const opciones = [...conPeso.entries()].sort((x, y) => x[1].localeCompare(y[1], 'es'));
  if (!conPeso.has(est.ejProg)) est.ejProg = opciones[0]?.[0] || null;
  $('selEj').innerHTML = opciones.map(([k, n]) => `<option value="${esc(k)}" ${k === est.ejProg ? 'selected' : ''}>${esc(n)}</option>`).join('');
  $('selEj').disabled = !opciones.length;
  const maxDia = new Map();
  for (const r of gym) for (const e of ejGym(r)) {
    if (String(e.nombre || '').trim().toLowerCase() === est.ejProg && e.peso > 0) maxDia.set(r.fecha, Math.max(maxDia.get(r.fecha) || 0, e.peso));
  }
  graficaLinea($('gProg'), [...maxDia.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([f, v]) => ({ f, v })), {
    color: 'var(--c-gimnasio)', paso: 2.5, fmtEje: (v) => nf(v, v % 1 ? 1 : 0),
    fmtP: (p) => `${diaMes(p.f)} ${mesCorto(p.f)} · ${nf(p.v, 2)} kg`,
    vacio: opciones.length ? 'Hacen falta al menos 2 días con peso de este ejercicio en el periodo.' : 'Apunta ejercicios de gimnasio con peso para ver su progreso.',
  });

  // Cardio (ADR 0027): km de todas las modalidades; el ritmo solo de Running.
  // En Running, con dos de los tres datos se calcula el tercero (datosCarrera).
  const cardio = enPeriodo.filter((r) => r.tipo === 'correr');
  const kmDe = (r) => (modalidad(r) === 'running' ? datosCarrera(r).km || 0 : (r.km > 0 ? r.km : 0));
  const carreras = cardio.filter((r) => modalidad(r) === 'running').map((r) => ({ fecha: r.fecha, ...datosCarrera(r) }));
  const km = cardio.reduce((s, r) => s + kmDe(r), 0);
  const completas = carreras.filter((c) => !c.falta).sort((x, y) => (x.fecha < y.fecha ? -1 : 1));
  const kmC = completas.reduce((s, c) => s + c.km, 0);
  const ritmoMedio = kmC ? completas.reduce((s, c) => s + c.segundos, 0) / kmC : null;
  casillas('tRun', [
    [cardio.length, cardio.length === 1 ? 'sesión' : 'sesiones'],
    [nf(km, 1), 'km'],
    [ritmoMedio ? fmtTiempo(ritmoMedio) : '–', 'ritmo medio running min/km'],
  ]);
  $('hKm').textContent = `Kilómetros por ${unidad}`;
  graficaBarras($('gKm'), grupos.map((g) => ({ ...g, v: cardio.filter((r) => dentro(r, g)).reduce((s, r) => s + kmDe(r), 0) })),
    { color: 'var(--c-correr)', fmt: (v) => `${nf(v, 1)} km` });
  const porMod = new Map();
  for (const r of cardio) {
    const nombre = modalidad(r) === 'otro' ? (String(r.nombre || '').trim() || 'Otro') : MODALIDADES[modalidad(r)].nombre;
    porMod.set(nombre, (porMod.get(nombre) || 0) + kmDe(r));
  }
  const filasMod = [...porMod.entries()].map(([nombre, v]) => ({ nombre, v })).sort((x, y) => y.v - x.v);
  $('gMod').innerHTML = filasMod.length ? barrasH(filasMod.map((x) => ({ ...x, t: 'correr' })), (x) => `${nf(x.v, 1)} km`) : '<p class="sinDatos">Sin cardio en este periodo.</p>';
  graficaRitmo($('gRitmo'), completas.map((c) => ({ f: c.fecha, v: c.ritmo, km: c.km })), 'var(--c-correr)');
  const faltan = carreras.filter((c) => c.falta).length;
  $('avisoRun').innerHTML = faltan
    ? `<div class="aviso"><span aria-hidden="true">⚠</span><span><b>${faltan} ${faltan === 1 ? 'carrera' : 'carreras'} sin datos suficientes</b> en este periodo: no ${faltan === 1 ? 'cuenta' : 'cuentan'} para el ritmo. Están en amarillo en Registros para completarlas.</span></div>`
    : '';

  // Otros (ADR 0028): sesiones, días y actividades (por título).
  const otros = enPeriodo.filter((r) => r.tipo === 'otros');
  const porAct = new Map();
  for (const r of otros) {
    const n = String(r.titulo || '').trim() || 'Sin título', k = n.toLowerCase();
    if (!porAct.has(k)) porAct.set(k, { nombre: n, v: 0, t: 'otros' });
    porAct.get(k).v++;
  }
  casillas('tOtros', [
    [otros.length, otros.length === 1 ? 'sesión' : 'sesiones'],
    [new Set(otros.map((r) => r.fecha)).size, 'días'],
    [porAct.size, porAct.size === 1 ? 'actividad' : 'actividades'],
  ]);
  $('hOtros').textContent = `Sesiones por ${unidad}`;
  graficaBarras($('gOtros'), grupos.map((g) => ({ ...g, v: otros.filter((r) => dentro(r, g)).length })),
    { color: 'var(--c-otros)', enteros: true, fmt: (v) => `${v} ${v === 1 ? 'sesión' : 'sesiones'}` });
  const filasAct = [...porAct.values()].sort((x, y) => y.v - x.v);
  $('gOtrosAct').innerHTML = filasAct.length ? barrasHSimple(filasAct, (x) => nf(x.v)) : '<p class="sinDatos">Sin otros entrenamientos en este periodo.</p>';
}

function moverPeriodo(dir) {
  const d = aFecha(est.ref);
  if (est.modo === 'semana') est.ref = sumarDias(est.ref, 7 * dir);
  else if (est.modo === 'mes') est.ref = aTexto(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + dir, 1, 12)));
  else est.ref = `${d.getUTCFullYear() + dir}-06-01`;
  if (est.ref > hoy()) est.ref = hoy();
  pintarEstadisticas();
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('#periodo button').forEach((b) => b.addEventListener('click', () => {
    est.modo = b.dataset.p;
    est.ref = hoy();
    pintarEstadisticas();
  }));
  document.querySelectorAll('#apartado button').forEach((b) => b.addEventListener('click', () => {
    est.apartado = b.dataset.a;
    pintarEstadisticas(); // las gráficas se dibujan visibles para medir su ancho
    window.scrollTo(0, 0);
  }));
  $('selEj').addEventListener('change', (e) => { est.ejProg = e.target.value; pintarEstadisticas(); });
  $('pPrev').addEventListener('click', () => moverPeriodo(-1));
  $('pNext').addEventListener('click', () => moverPeriodo(1));
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (!$('v-estad').hidden) pintarEstadisticas(); }, 150); });
});
