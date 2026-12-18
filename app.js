'use strict';

// ---- Configuración de tipos de entrenamiento ----------------------------
// Ejercicios de barras en el parque (se apuntan series y repeticiones de cada uno).
const BARRAS = [
  ['dominadas', 'Dominadas'],
  ['flexiones', 'Flexiones'],
  ['fondos', 'Fondos'],
  ['abdominales', 'Abdominales'],
  ['australianas', 'Australianas'],
  ['bulgara', 'Sentadilla búlgara'],
];

// Barras admite además ejercicios propios en cada registro (campo «extra», ADR 0027).

// Cardio (clave interna «correr», ADR 0027): modalidades y qué datos lleva cada una.
const MODALIDADES = {
  running: { nombre: 'Running' },
  cycling: { nombre: 'Cycling' },
  otro: { nombre: 'Otro' },
};
// Modalidad de un registro de cardio; los antiguos (sin modalidad) son Running.
const modalidad = (r) => (MODALIDADES[r?.modalidad] ? r.modalidad : 'running');

const TIPOS = {
  barras: { nombre: 'Barras', corto: 'B' },
  gimnasio: { nombre: 'Gimnasio', corto: 'G' },
  correr: { nombre: 'Cardio', corto: 'C' },
  estiramientos: { nombre: 'Estiramientos', corto: 'E' },
  otros: { nombre: 'Otros', corto: 'O' },
};

const KEY = 'myfollowin.registros.v1';

// ---- Utilidades ---------------------------------------------------------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoy = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// Fecha corta para las listas: 2026-12-31 -> 31/12/2026 (ADR 0029).
const fmtFecha = (s) => {
  const [y, m, d] = String(s || '').split('-');
  return d ? `${d}/${m}/${y}` : String(s || '');
};

// ---- Campos de tiempo -----------------------------------------------------
// Casillas numéricas separadas (h, min, s) para no tener que escribir ":",
// que no está en el teclado numérico del móvil.
function campoTiempo(clase, etiqueta, conHoras) {
  const casilla = (u, max, ph) => `<input class="${clase}-${u}" type="number" inputmode="numeric" min="0" ${max ? `max="${max}"` : ''} step="1" placeholder="${ph}" aria-label="${etiqueta}: ${ph}">`;
  return `<div class="tiempo ${clase}" role="group" aria-label="${esc(etiqueta)}">
    <span class="tLabel">${esc(etiqueta)}</span>
    <div class="tCasillas">${conHoras ? casilla('h', 0, 'h') + '<span>:</span>' : ''}${casilla('m', conHoras ? 59 : 0, 'min')}<span>:</span>${casilla('s', 59, 's')}</div>
  </div>`;
}
// Lee un campo de tiempo -> segundos, o null si está vacío.
function leerTiempo(raiz, clase) {
  const v = (u) => { const el = raiz.querySelector(`.${clase}-${u}`); return el && el.value !== '' ? Math.max(0, parseInt(el.value, 10) || 0) : null; };
  const h = v('h'), m = v('m'), sg = v('s');
  if (h === null && m === null && sg === null) return null;
  return (h || 0) * 3600 + (m || 0) * 60 + (sg || 0);
}
function ponerTiempo(raiz, clase, seg) {
  if (seg == null) return;
  seg = Math.round(seg);
  const hEl = raiz.querySelector(`.${clase}-h`);
  const h = hEl ? Math.floor(seg / 3600) : 0;
  const m = Math.floor((seg - h * 3600) / 60), sg = seg % 60;
  if (hEl) hEl.value = h || '';
  raiz.querySelector(`.${clase}-m`).value = m || (h ? 0 : '');
  raiz.querySelector(`.${clase}-s`).value = sg;
}
const num = (el) => (el && el.value !== '' ? Number(el.value) : null);
const entero = (el) => { const n = num(el); return n === null || Number.isNaN(n) ? null : Math.max(0, Math.round(n)); };
function fmtTiempo(seg) {
  seg = Math.round(seg);
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function leer() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
function guardar(lista) {
  localStorage.setItem(KEY, JSON.stringify(lista));
  // Los recordatorios se saltan los días ya registrados (ADR 0031).
  if (window.programarRecordatorios) window.programarRecordatorios();
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('on'), 2200);
}

// ---- Formulario ---------------------------------------------------------
let tipo = 'barras';
let editando = null; // registro que se está editando, o null si es nuevo

function pintarTipos() {
  $('types').insertAdjacentHTML('beforeend', Object.entries(TIPOS).map(([k, v]) =>
    `<label class="type"><input type="radio" name="tipo" value="${k}" ${k === tipo ? 'checked' : ''}><span class="dot t-${k}">${v.corto}</span>${esc(v.nombre)}</label>`
  ).join(''));
  $('types').addEventListener('change', (e) => {
    if (e.target.name === 'tipo') { tipo = e.target.value; pintarCampos(); }
  });
}

// ---- Relojito -------------------------------------------------------------
// Pirámide de repeticiones: 1, 2, … N y de vuelta hasta 1, siendo N las series.
// El pico cuenta una vez: 1+2+…+N+…+2+1 = N².
// Con multiplicador m cada serie se multiplica: total = N² × m (ADR 0017).
const MULTIPLICADORES = [1, 2, 3, 4, 5];
const totalRelojito = (n, m = 1) => (n > 0 ? n * n * m : null);
// Multiplicador de un ejercicio guardado: 1 si no tiene o no es válido.
const multRelojito = (e) => (MULTIPLICADORES.includes(e?.multiplicador) ? e.multiplicador : 1);

// Casilla "Relojito" para un grupo de series y repeticiones.
const chipRelojito = (marcado) =>
  `<label class="chip reloj"><input type="checkbox" class="cReloj" ${marcado ? 'checked' : ''}>Relojito</label>`;

// Selector único x1…x5 del multiplicador; solo se ve con Relojito marcado.
const selectorMult = (k) =>
  `<div class="modo mult" role="radiogroup" aria-label="Multiplicador" hidden>${MULTIPLICADORES.map((m) =>
    `<label class="chip"><input type="radio" class="cMult" name="mult_${k}" value="${m}" ${m === 1 ? 'checked' : ''}>x${m}</label>`).join('')}</div>`;

// Ajusta un ejercicio de Barras (.ej) según esté marcado Relojito.
// recalcular: rellena las repeticiones totales a partir de las series.
function aplicarRelojito(grupo, recalcular) {
  const chk = grupo.querySelector('.cReloj');
  if (!chk) return;
  const on = chk.checked;
  const reps = grupo.querySelector('.cReps');
  const txt = grupo.querySelector('.cRepsTxt');
  if (txt) txt.textContent = on ? 'Repeticiones totales' : 'Repeticiones';
  reps.classList.toggle('auto', on);
  const mult = grupo.querySelector('.mult');
  if (mult) mult.hidden = !on;
  if (on && recalcular) {
    const n = entero(grupo.querySelector('.cSeries'));
    const t = totalRelojito(n, leerMult(grupo));
    reps.value = t ?? '';
  }
}

// Multiplicador elegido en un ejercicio (.ej) del formulario.
const leerMult = (grupo) => Number(grupo.querySelector('.cMult:checked')?.value) || 1;

function pintarCampos() {
  $('err').textContent = '';
  let html = '';
  if (tipo === 'barras') {
    html = `<p class="hint">Series y repeticiones por serie de cada ejercicio (deja en blanco los que no hayas hecho).</p>
      <div class="ejs">${BARRAS.map(([k, n]) => `<div class="ej" role="group" aria-label="${esc(n)}"><b>${esc(n)}</b><div class="grid">
        <label>Series<input class="cSeries" data-ej="${k}" data-campo="series" type="number" inputmode="numeric" min="0" step="1" placeholder="0"></label>
        <label><span class="cRepsTxt">Repeticiones</span><input class="cReps" data-ej="${k}" data-campo="reps" type="number" inputmode="numeric" min="0" step="1" placeholder="0"></label>
      </div>${chipRelojito(false)}${selectorMult(k)}</div>`).join('')}</div>
      ${datalistNombres('bxNombres', nombresUsados('barras', (r) => r.extra))}
      <div class="ejs" id="bxList"></div>
      <button type="button" class="secondary" id="bxAdd">+ Añadir ejercicio</button>`;
  } else if (tipo === 'gimnasio') {
    html = `<p class="hint">Añade cada ejercicio con su peso, series y repeticiones. Si cambias de peso, añádelo otra vez.</p>
      ${datalistNombres('gymNombres', nombresUsados('gimnasio', (r) => r.ejercicios))}
      <div class="ejs" id="gymList"></div>
      <button type="button" class="secondary" id="gymAdd">+ Añadir ejercicio</button>`;
  } else if (tipo === 'correr') {
    const otros = [...new Set(leer().filter((x) => x.tipo === 'correr' && modalidad(x) === 'otro').map((x) => String(x.nombre || '').trim()).filter(Boolean))];
    html = `<div class="modo" id="fModalidad" role="radiogroup" aria-label="Tipo de cardio">${Object.entries(MODALIDADES).map(([k, v]) =>
        `<label class="chip"><input type="radio" class="cModalidad" name="modalidad" value="${k}" ${k === 'running' ? 'checked' : ''}>${esc(v.nombre)}</label>`).join('')}</div>
      <div class="ejs">
        <label id="gNombreCardio" hidden>Nombre<input id="fNombreCardio" list="cardioNombres" maxlength="60" placeholder="Ej. Elíptica, remo, natación"></label>
        ${datalistNombres('cardioNombres', otros)}
        <label>Kilómetros<input id="fKm" type="number" inputmode="decimal" min="0" step="0.01" placeholder="5.0"></label>
        ${campoTiempo('fTiempo', 'Tiempo total', true)}
        <div id="fGrupoRitmo">${campoTiempo('fRitmo', 'Tiempo medio por km', false)}</div>
        <p class="pace" id="fVelocidad" hidden></p>
      </div>`;
  } else if (tipo === 'estiramientos') {
    const nombres = [...new Set(leer().filter((x) => x.tipo === 'estiramientos').flatMap((x) => (x.estiramientos || []).map((e) => e.nombre)).filter(Boolean))];
    html = `<p class="hint">Añade cada estiramiento con sus series y repeticiones o tiempo.</p>
      <datalist id="estNombres">${nombres.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="ejs" id="estList"></div>
      <button type="button" class="secondary" id="estAdd">+ Añadir estiramiento</button>`;
  } else {
    html = `<label>Título<input id="fTitulo" maxlength="80" placeholder="Ej. Natación"></label>
      <label>Descripción<textarea id="fDesc" rows="4" placeholder="Qué has hecho, cómo te has sentido…"></textarea></label>`;
  }
  $('fields').innerHTML = html;
  // Relojito: recalcula al cambiar las series o al marcar la casilla.
  $('fields').oninput = (e) => {
    if (['cSeries', 'cReloj', 'cMult'].some((c) => e.target.classList.contains(c))) {
      aplicarRelojito(e.target.closest('.ej'), true);
    }
    if (tipo === 'correr') actualizarVelocidad();
  };
  if (tipo === 'barras') {
    $('bxAdd').addEventListener('click', () => filaExtraBarras());
    $('bxList').addEventListener('click', (e) => { if (e.target.closest('.estDel')) e.target.closest('.ej').remove(); });
  }
  if (tipo === 'gimnasio') {
    $('gymAdd').addEventListener('click', () => filaGimnasio());
    $('gymList').addEventListener('click', (e) => { if (e.target.closest('.estDel')) e.target.closest('.ej').remove(); });
    filaGimnasio();
  }
  if (tipo === 'correr') {
    $('fModalidad').addEventListener('change', actualizarModalidad);
    actualizarModalidad();
  }
  if (tipo === 'estiramientos') {
    $('estAdd').addEventListener('click', () => filaEstiramiento());
    $('estList').addEventListener('click', (e) => {
      if (e.target.closest('.estDel')) e.target.closest('.est').remove();
    });
    $('estList').addEventListener('change', (e) => {
      if (e.target.classList.contains('estModo')) actualizarModo(e.target.closest('.est'));
    });
    filaEstiramiento();
  }
}

// Nombres ya usados en registros de un tipo, para sugerirlos (datalist).
function nombresUsados(t, lista) {
  return [...new Set(leer().filter((x) => x.tipo === t).flatMap((x) => (Array.isArray(lista(x)) ? lista(x) : []).map((e) => String(e?.nombre || '').trim())).filter(Boolean))];
}
const datalistNombres = (id, nombres) => `<datalist id="${id}">${nombres.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`;
const cabeceraFila = (titulo, quitar) =>
  `<div class="estHead"><b>${esc(titulo)}</b><button type="button" class="estDel" aria-label="${esc(quitar)}">✕</button></div>`;

let filaSeq = 0;
// Barras: ejercicio propio, además de los fijos (ADR 0027). Con Relojito, como los fijos.
function filaExtraBarras(d = {}) {
  const k = `x${++filaSeq}`;
  $('bxList').insertAdjacentHTML('beforeend', `<div class="ej est bx" role="group" aria-label="Otro ejercicio">
    ${cabeceraFila('Otro ejercicio', 'Quitar ejercicio')}
    <label>Nombre<input class="bxNombre" list="bxNombres" maxlength="60" placeholder="Ej. Muscle up" value="${esc(d.nombre || '')}"></label>
    <div class="grid">
      <label>Series<input class="cSeries" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${d.series ?? ''}"></label>
      <label><span class="cRepsTxt">Repeticiones</span><input class="cReps" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${d.reps ?? ''}"></label>
    </div>${chipRelojito(!!d.relojito)}${selectorMult(k)}</div>`);
  const grupo = $('bxList').lastElementChild;
  const radio = grupo.querySelector(`.cMult[value="${multRelojito(d)}"]`);
  if (radio) radio.checked = true;
  aplicarRelojito(grupo, false);
}

// Gimnasio: un ejercicio con peso (kg), series y repeticiones (ADR 0027).
function filaGimnasio(d = {}) {
  $('gymList').insertAdjacentHTML('beforeend', `<div class="ej est gym" role="group" aria-label="Ejercicio">
    ${cabeceraFila('Ejercicio', 'Quitar ejercicio')}
    <label>Nombre<input class="gymNombre" list="gymNombres" maxlength="60" placeholder="Ej. Press de banca" value="${esc(d.nombre || '')}"></label>
    <div class="grid g3">
      <label>Peso (kg)<input class="gymPeso" type="number" inputmode="decimal" min="0" step="0.25" placeholder="0" value="${d.peso ?? ''}"></label>
      <label>Series<input class="gymSeries" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${d.series ?? ''}"></label>
      <label>Reps<input class="gymReps" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${d.reps ?? ''}"></label>
    </div>
  </div>`);
}

// Cardio: muestra el nombre en «Otro» y el ritmo solo en Running.
function actualizarModalidad() {
  const m = document.querySelector('.cModalidad:checked')?.value || 'running';
  $('gNombreCardio').hidden = m !== 'otro';
  $('fGrupoRitmo').hidden = m !== 'running';
  actualizarVelocidad();
}
// Cycling: velocidad media calculada con km y tiempo total.
function actualizarVelocidad() {
  const p = $('fVelocidad');
  if (!p) return;
  const m = document.querySelector('.cModalidad:checked')?.value;
  const v = m === 'cycling' ? velocidad(num($('fKm')), leerTiempo(document, 'fTiempo')) : null;
  p.hidden = m !== 'cycling';
  p.innerHTML = v ? `Velocidad media: <b>${esc(fmtVel(v))}</b>` : 'La velocidad media (km/h) se calcula con los km y el tiempo total.';
}
const velocidad = (km, seg) => (km > 0 && seg > 0 ? km / (seg / 3600) : null);
const fmtVel = (v) => `${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })} km/h`;

let estSeq = 0;
// Añade una fila de estiramiento al formulario (vacía o con datos para editar).
function filaEstiramiento(d = {}) {
  const i = ++estSeq;
  const modo = d.modo || 'reps';
  $('estList').insertAdjacentHTML('beforeend', `<div class="ej est">
    <div class="estHead"><b>Estiramiento</b><button type="button" class="estDel" aria-label="Quitar estiramiento">✕</button></div>
    <label>Nombre<input class="estNombre" list="estNombres" maxlength="60" placeholder="Ej. Isquiotibiales" value="${esc(d.nombre || '')}"></label>
    <label>Descripción<textarea class="estDesc" rows="2" placeholder="Opcional">${esc(d.descripcion || '')}</textarea></label>
    <div class="modo" role="radiogroup" aria-label="Medir por">
      <label class="chip"><input type="radio" class="estModo" name="modo${i}" value="reps" ${modo === 'reps' ? 'checked' : ''}>Repeticiones</label>
      <label class="chip"><input type="radio" class="estModo" name="modo${i}" value="tiempo" ${modo === 'tiempo' ? 'checked' : ''}>Tiempo</label>
    </div>
    <div class="grid">
      <label>Series<input class="estSeries" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${d.series ?? ''}"></label>
      <label class="gReps">Repeticiones<input class="estReps" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${d.reps ?? ''}"></label>
    </div>
    <div class="gTiempo">${campoTiempo('estTiempo', 'Tiempo por serie', false)}</div>
  </div>`);
  actualizarModo($('estList').lastElementChild);
}

function actualizarModo(fila) {
  const modo = fila.querySelector('.estModo:checked').value;
  fila.querySelector('.gReps').hidden = modo !== 'reps';
  fila.querySelector('.gTiempo').hidden = modo !== 'tiempo';
}

// Rellena el formulario con un registro existente para editarlo.
// comoNuevo: usa el registro solo como plantilla (planificados, ADR 0033) y guarda uno nuevo.
function cargarEnFormulario(r, comoNuevo) {
  editando = comoNuevo ? null : r;
  tipo = r.tipo;
  $('fDate').value = r.fecha;
  document.querySelector(`input[name=tipo][value=${r.tipo}]`).checked = true;
  pintarCampos();
  if (r.tipo === 'barras') {
    Object.entries(r.ejercicios || {}).forEach(([k, v]) => {
      const s = document.querySelector(`[data-ej="${k}"][data-campo=series]`);
      const rp = document.querySelector(`[data-ej="${k}"][data-campo=reps]`);
      if (s) s.value = v.series ?? '';
      if (rp) rp.value = v.reps ?? '';
      const chk = s?.closest('.ej').querySelector('.cReloj');
      if (chk) {
        const grupo = chk.closest('.ej');
        chk.checked = !!v.relojito;
        const radio = grupo.querySelector(`.cMult[value="${multRelojito(v)}"]`);
        if (radio) radio.checked = true;
        aplicarRelojito(grupo, false);
      }
    });
    (r.extra || []).forEach((e) => filaExtraBarras(e));
  } else if (r.tipo === 'gimnasio') {
    $('gymList').innerHTML = '';
    (r.ejercicios || []).forEach((e) => filaGimnasio(e));
    if (!$('gymList').children.length) filaGimnasio();
  } else if (r.tipo === 'correr') {
    document.querySelector(`.cModalidad[value=${modalidad(r)}]`).checked = true;
    $('fNombreCardio').value = r.nombre || '';
    $('fKm').value = r.km ?? '';
    ponerTiempo(document, 'fTiempo', r.segundos);
    ponerTiempo(document, 'fRitmo', r.ritmo);
    actualizarModalidad();
  } else if (r.tipo === 'estiramientos') {
    $('estList').innerHTML = '';
    (r.estiramientos || []).forEach((e) => filaEstiramiento(e));
  } else {
    $('fTitulo').value = r.titulo || '';
    $('fDesc').value = r.descripcion || '';
  }
  modoEdicion();
}

function modoEdicion() {
  // Planificar (ADR 0033): mismo formulario con hora y días de repetición.
  const plan = typeof planEnCurso !== 'undefined' && planEnCurso;
  $('planCampos').hidden = !plan;
  if (typeof actualizarTextoFecha === 'function') actualizarTextoFecha();
  const boton = plan ? 'Guardar planificación' : editando ? 'Guardar cambios' : 'Guardar registro';
  $('save').setAttribute('aria-label', boton);
  $('saveAbajo').textContent = boton;
  if (vista === 'nuevo') {
    $('hTitle').textContent = plan ? (plan.id ? 'Editar planificación' : 'Planificar entrenamiento') : editando ? 'Editar registro' : 'Nuevo registro';
  }
}

// Ningún campo es obligatorio: lo que se deja en blanco no se guarda.
function leerFormulario() {
  const fecha = $('fDate').value || hoy();
  const base = editando
    ? { id: editando.id, fecha, tipo, creado: editando.creado, editado: new Date().toISOString() }
    : { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), fecha, tipo, creado: new Date().toISOString() };

  if (tipo === 'barras') {
    const ejercicios = {};
    for (const [k] of BARRAS) {
      const sEl = document.querySelector(`[data-ej="${k}"][data-campo=series]`);
      const series = entero(sEl);
      const reps = entero(document.querySelector(`[data-ej="${k}"][data-campo=reps]`));
      const grupo = sEl.closest('.ej');
      const relojito = grupo.querySelector('.cReloj').checked;
      if (series === null && reps === null) continue;
      if (!relojito) { ejercicios[k] = { series, reps }; continue; }
      // reps guarda el total ya multiplicado; multiplicador solo si es mayor que 1.
      const multiplicador = leerMult(grupo);
      ejercicios[k] = multiplicador > 1 ? { series, reps, relojito, multiplicador } : { series, reps, relojito };
    }
    // Ejercicios propios: se guardan solo si tienen algún dato.
    const extra = [];
    for (const g of document.querySelectorAll('#bxList .bx')) {
      const nombre = g.querySelector('.bxNombre').value.trim();
      const series = entero(g.querySelector('.cSeries'));
      const reps = entero(g.querySelector('.cReps'));
      const relojito = g.querySelector('.cReloj').checked;
      if (!nombre && series === null && reps === null) continue;
      const e = { nombre, series, reps };
      if (relojito) { e.relojito = true; const m = leerMult(g); if (m > 1) e.multiplicador = m; }
      extra.push(e);
    }
    return extra.length ? { ...base, ejercicios, extra } : { ...base, ejercicios };
  }
  if (tipo === 'gimnasio') {
    const ejercicios = [];
    for (const f of document.querySelectorAll('#gymList .gym')) {
      const nombre = f.querySelector('.gymNombre').value.trim();
      const p = num(f.querySelector('.gymPeso'));
      const peso = p === null || Number.isNaN(p) ? null : Math.max(0, p);
      const series = entero(f.querySelector('.gymSeries'));
      const reps = entero(f.querySelector('.gymReps'));
      if (!nombre && peso === null && series === null && reps === null) continue; // fila vacía
      ejercicios.push({ nombre, peso, series, reps });
    }
    return { ...base, ejercicios };
  }
  if (tipo === 'correr') {
    const m = document.querySelector('.cModalidad:checked')?.value || 'running';
    const k = num($('fKm'));
    const km = k === null || Number.isNaN(k) ? null : k;
    const segundos = leerTiempo(document, 'fTiempo');
    if (m === 'running') return { ...base, modalidad: m, km, segundos, ritmo: leerTiempo(document, 'fRitmo') };
    if (m === 'cycling') return { ...base, modalidad: m, km, segundos };
    return { ...base, modalidad: m, nombre: $('fNombreCardio').value.trim(), km, segundos };
  }
  if (tipo === 'estiramientos') {
    const estiramientos = [];
    for (const f of document.querySelectorAll('#estList .est')) {
      const nombre = f.querySelector('.estNombre').value.trim();
      const descripcion = f.querySelector('.estDesc').value.trim();
      const series = entero(f.querySelector('.estSeries'));
      const modo = f.querySelector('.estModo:checked').value;
      const reps = entero(f.querySelector('.estReps'));
      const segundos = leerTiempo(f, 'estTiempo');
      if (!nombre && !descripcion && series === null && reps === null && segundos === null) continue; // fila vacía
      estiramientos.push(modo === 'reps' ? { nombre, descripcion, series, modo, reps } : { nombre, descripcion, series, modo, segundos });
    }
    return { ...base, estiramientos };
  }
  return { ...base, titulo: $('fTitulo').value.trim(), descripcion: $('fDesc').value.trim() };
}

// ---- Cálculos compartidos con Estadísticas ------------------------------
// Running: con dos de los tres datos (km, tiempo total, ritmo) se calcula el
// tercero. Con menos, «falta» es true: se marca en amarillo y no cuenta para
// el ritmo en las estadísticas (ADR 0018).
function datosCarrera(r) {
  const ok = (v) => typeof v === 'number' && v > 0;
  let km = ok(r.km) ? r.km : null, segundos = ok(r.segundos) ? r.segundos : null, ritmo = ok(r.ritmo) ? r.ritmo : null;
  const calculado = { km: false, segundos: false, ritmo: false };
  if (!km && segundos && ritmo) { km = Math.round(segundos / ritmo * 100) / 100; calculado.km = true; }
  if (!segundos && km && ritmo) { segundos = Math.round(km * ritmo); calculado.segundos = true; }
  if (!ritmo && km && segundos) { ritmo = Math.round(segundos / km); calculado.ritmo = true; }
  return { km, segundos, ritmo, calculado, falta: !(km && segundos && ritmo) };
}

// Barras: volumen de un ejercicio = series × repeticiones. Con Relojito,
// «reps» ya es el total (multiplicador incluido): se usa tal cual.
function volumenEjercicio(e) {
  if (!e) return 0;
  if (e.relojito) return Math.max(0, Number(e.reps) || 0);
  return Math.max(0, Number(e.series) || 0) * Math.max(0, Number(e.reps) || 0);
}

// Gimnasio (ADR 0028): reps = series × reps; kg = peso × series × reps.
// Sin peso (ejercicios con el propio cuerpo) suma reps pero no kg.
const pos = (v) => Math.max(0, Number(v) || 0);
const repsGimnasio = (e) => pos(e?.series) * pos(e?.reps);
const kgGimnasio = (e) => pos(e?.peso) * repsGimnasio(e);

// ---- Lista de registros -------------------------------------------------
// Resumen de una fila en una sola línea, con la mínima información (ADR 0029):
// los nombres de los 2 primeros ejercicios y «+N» si hay más; en Cardio, km y
// tiempo; en Otros, la descripción. Lo que no cabe se corta con «…».
const MAX_EJERCICIOS_LISTA = 2;
function nombresEjercicios(r) {
  if (r.tipo === 'barras') return ejerciciosBarras(r).map(({ nombre }) => nombre);
  if (r.tipo === 'gimnasio') return (r.ejercicios || []).map((e) => String(e.nombre || '').trim() || 'Ejercicio');
  if (r.tipo === 'estiramientos') return (r.estiramientos || []).map((e) => String(e.nombre || '').trim() || 'Estiramiento');
  return null;
}

function resumen(r) {
  const nombres = nombresEjercicios(r);
  if (nombres) {
    return { texto: nombres.slice(0, MAX_EJERCICIOS_LISTA).join(' · '), resto: Math.max(0, nombres.length - MAX_EJERCICIOS_LISTA) };
  }
  if (r.tipo === 'correr') {
    const c = modalidad(r) === 'running' ? datosCarrera(r) : { km: hayNum(r.km) ? r.km : null, segundos: hayNum(r.segundos) ? r.segundos : null };
    return { texto: [c.km != null ? `${c.km.toLocaleString('es-ES')} km` : '', c.segundos != null ? fmtTiempo(c.segundos) : ''].filter(Boolean).join(' · '), resto: 0 };
  }
  return { texto: String(r.descripcion || '').trim(), resto: 0 };
}

// Ejercicios de un registro de Barras: los fijos que se hicieron y los propios.
function ejerciciosBarras(r) {
  const fijos = BARRAS.filter(([k]) => r.ejercicios?.[k]).map(([k, n]) => ({ clave: k, nombre: n, e: r.ejercicios[k] }));
  const propios = (Array.isArray(r.extra) ? r.extra : []).filter(Boolean).map((e) => {
    const nombre = String(e.nombre || '').trim();
    return { clave: `x:${nombre.toLowerCase()}`, nombre: nombre || 'Otro ejercicio', e };
  });
  return fijos.concat(propios);
}

// "relojito 5 (25 reps)", "relojito 3 x2 (18 reps)"
function txtRelojito(e) {
  const m = multRelojito(e);
  return ['relojito', e.series ?? '', m > 1 ? `x${m}` : '', e.reps != null ? `(${e.reps} reps)` : ''].filter((x) => x !== '').join(' ');
}

// "4×8", "4 series", "8 reps"… según lo que se haya apuntado.
function sxr(series, valor) {
  const s1 = series != null && series !== '', v1 = valor != null && valor !== '';
  if (s1 && v1) return `${series}×${valor}`;
  if (s1) return `${series} series`;
  if (v1) return String(valor);
  return '';
}

// Qué pedir para completar una carrera (hacen falta dos de los tres datos).
function queFalta(c) {
  const hay = [c.km && 'km', c.segundos && 'tiempo', c.ritmo && 'ritmo'].filter(Boolean);
  if (!hay.length) return 'añade dos de estos: km, tiempo total o ritmo';
  if (hay[0] === 'km') return 'añade el tiempo total o el ritmo';
  if (hay[0] === 'tiempo') return 'añade los km o el ritmo';
  return 'añade los km o el tiempo total';
}

// Registros sin información suficiente (ADR 0020): devuelve qué falta, o
// null si el registro está completo. Se marcan en amarillo en Registros y el
// icono de Registros del menú muestra cuántos hay.
const hayNum = (v) => typeof v === 'number' && v > 0;
function faltaInformacion(r) {
  if (r.tipo === 'barras') {
    // Un ejercicio sin series no se hizo ese día: se ignora.
    const hechos = ejerciciosBarras(r).filter(({ e }) => hayNum(e.series));
    if (!hechos.length) return 'añade las series y repeticiones de los ejercicios que hiciste';
    const sinReps = hechos.filter(({ e }) => !hayNum(e.reps)).map(({ nombre }) => nombre);
    return sinReps.length ? `faltan las repeticiones de ${sinReps.join(', ')}` : null;
  }
  if (r.tipo === 'gimnasio') {
    // El peso es opcional (ejercicios con el propio cuerpo).
    const lista = r.ejercicios || [];
    if (!lista.length) return 'añade algún ejercicio';
    return lista.some((e) => !String(e.nombre || '').trim() || !hayNum(e.series) || !hayNum(e.reps)) ? 'falta el nombre, las series o las repeticiones de algún ejercicio' : null;
  }
  if (r.tipo === 'correr' && modalidad(r) === 'cycling') {
    return hayNum(r.km) && hayNum(r.segundos) ? null : 'añade los km y el tiempo total';
  }
  if (r.tipo === 'correr' && modalidad(r) === 'otro') {
    if (!String(r.nombre || '').trim()) return 'añade el nombre';
    return hayNum(r.segundos) ? null : 'añade el tiempo total';
  }
  if (r.tipo === 'correr') {
    const c = datosCarrera(r);
    return c.falta ? queFalta(c) : null;
  }
  if (r.tipo === 'estiramientos') {
    const lista = r.estiramientos || [];
    if (!lista.length) return 'añade algún estiramiento';
    return lista.some((e) => !String(e.nombre || '').trim() || !hayNum(e.series)) ? 'falta el nombre o las series de algún estiramiento' : null;
  }
  if (r.tipo === 'otros') return String(r.titulo || '').trim() ? null : 'añade un título';
  return null;
}

// Los estiramientos tienen su propia sección, Estiramientos (ADR 0022): no salen
// en Registros ni cuentan en sus pendientes.
const esStretch = (r) => r.tipo === 'estiramientos';
// Primero los incompletos y, dentro de cada grupo, del más reciente al más antiguo (ADR 0030).
const ordenar = (lista) => lista.sort((a, b) => (!faltaInformacion(a) - !faltaInformacion(b)) || (b.fecha + b.creado).localeCompare(a.fecha + a.creado));

// Número rojo con los registros incompletos: en Registros y en Estiramientos.
function ponerPendientes(id, n) {
  const b = $(id);
  b.hidden = !n;
  b.textContent = n > 99 ? '99+' : String(n);
  b.setAttribute('aria-label', `${n} ${n === 1 ? 'registro incompleto' : 'registros incompletos'}`);
}
function actualizarPendientes(lista = leer()) {
  const inc = lista.filter(faltaInformacion);
  ponerPendientes('pendientes', inc.filter((r) => !esStretch(r)).length);
  ponerPendientes('sPendientes', inc.filter(esStretch).length);
}

function pintarLista() {
  const todos = leer();
  actualizarPendientes(todos);
  const lista = ordenar(todos.filter((r) => !esStretch(r)));
  $('list').innerHTML = lista.length ? lista.map(filaRegistro).join('')
    : '<li class="empty">Aún no hay registros. Pulsa + para apuntar tu primer entrenamiento.</li>';
}

// Estiramientos: calendario del mes con los días que hubo estiramientos y, debajo,
// la lista de sesiones (todas, no solo las del mes).
let mesStretch = hoy().slice(0, 7); // 'AAAA-MM'
function pintarEstiramientos() {
  const todos = leer();
  actualizarPendientes(todos);
  const lista = ordenar(todos.filter(esStretch));
  const dias = new Set(lista.map((r) => r.fecha));
  const h = hoy();
  const [y, m] = mesStretch.split('-').map(Number);
  const primero = `${mesStretch}-01`;
  const nDias = new Date(y, m, 0).getDate();
  $('sTexto').textContent = new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  $('sNext').disabled = mesStretch >= h.slice(0, 7);
  let html = 'LMXJVSD'.split('').map((c) => `<span>${c}</span>`).join('');
  for (let i = 0; i < (new Date(y, m - 1, 1).getDay() + 6) % 7; i++) html += '<i></i>';
  for (let d = 1; d <= nDias; d++) {
    const f = `${primero.slice(0, 8)}${String(d).padStart(2, '0')}`;
    const cl = [dias.has(f) && 'si', f === h && 'hoy', f > h && 'fut'].filter(Boolean).join(' ');
    html += `<div class="${cl}" aria-label="${d}${dias.has(f) ? ', con estiramientos' : ''}">${d}</div>`;
  }
  $('sCal').innerHTML = html;
  $('sList').innerHTML = lista.length ? lista.map(filaRegistro).join('')
    : '<li class="empty">Aún no hay estiramientos. Pulsa + y elige Estiramientos para apuntar el primero.</li>';
}
function moverMesStretch(dir) {
  const [y, m] = mesStretch.split('-').map(Number);
  const d = new Date(y, m - 1 + dir, 1);
  mesStretch = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  pintarEstiramientos();
}

// Duplica un registro con la fecha de hoy (botón ⧉, ADR 0022).
function copiarRegistro(id) {
  const lista = leer();
  const r = lista.find((x) => x.id === id);
  if (!r) return;
  const copia = JSON.parse(JSON.stringify(r));
  delete copia.editado;
  copia.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  copia.fecha = hoy();
  copia.creado = new Date().toISOString();
  lista.push(copia);
  guardar(lista);
  toast('Copiado con fecha de hoy');
}

// «Cardio · Running», «Cardio · Elíptica»…
const nombreCardio = (r) => `Cardio · ${modalidad(r) === 'otro' ? (String(r.nombre || '').trim() || 'Otro') : MODALIDADES[modalidad(r)].nombre}`;

function filaRegistro(r) {
  const t = TIPOS[r.tipo] || TIPOS.otros;
  // El título siempre empieza por el tipo (ADR 0029): «Otros · Yoga», «Cardio · Running».
  const tituloOtros = String(r.titulo || '').trim();
  const titulo = r.tipo === 'otros' ? (tituloOtros ? `${t.nombre} · ${tituloOtros}` : t.nombre) : r.tipo === 'correr' ? nombreCardio(r) : t.nombre;
  const res = resumen(r);
  const linea = res.texto || res.resto ? `<small class="resumen"><span>${esc(res.texto)}</span>${res.resto ? `<em>+${res.resto}</em>` : ''}</small>` : '';
  const que = faltaInformacion(r);
  // Solo el aviso, sin el detalle de qué falta (ADR 0030).
  const falta = que ? '<small class="falta">Falta información</small>' : '';
  return `<li class="item${falta ? ' incompleto' : ''}">
    <span class="dot t-${esc(r.tipo)}">${t.corto}</span>
    <div class="tx"><small class="date">${esc(fmtFecha(r.fecha))}</small><b>${esc(titulo)}</b>${linea}${falta}</div>
    <button type="button" class="copy" data-id="${esc(r.id)}" aria-label="Copiar con la fecha de hoy">⧉</button>
    <button type="button" class="edit" data-id="${esc(r.id)}" aria-label="Editar registro">✎</button>
    <button type="button" class="del" data-id="${esc(r.id)}" aria-label="Borrar registro">✕</button>
  </li>`;
}

// ---- Exportar registros al portapapeles -----------------------------------
// Copia todos los registros con el mismo envoltorio que acepta la importación,
// sin plugins nativos (ADR 0026).
function textoExportacion() {
  const registros = leer().sort((a, b) => (a.fecha + a.creado).localeCompare(b.fecha + b.creado));
  return JSON.stringify({ app: 'myfollowin', formato: 1, exportado: new Date().toISOString(), registros }, null, 2);
}
async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    // Alternativa para WebViews sin la API de portapapeles.
    const t = document.createElement('textarea');
    t.value = texto;
    t.setAttribute('readonly', '');
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    return ok;
  }
}
async function exportarRegistros() {
  const n = leer().length;
  if (!n) { toast('No hay registros que exportar'); return; }
  const ok = await copiarTexto(textoExportacion());
  toast(ok ? `${n === 1 ? '1 registro copiado' : `${n} registros copiados`} al portapapeles` : 'No se ha podido copiar al portapapeles');
}

// ---- Importar registros desde JSON ----------------------------------------
// Acepta el array de registros tal cual se guarda en localStorage o un objeto
// { app: 'myfollowin', formato: 1, registros: [...] }. Siempre fusiona: no
// borra ni modifica registros existentes (ADR 0016).
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
// En Cardio se distingue por modalidad (y nombre en «Otro»): una carrera y una bici el mismo día entran las dos.
const claveDia = (r) => {
  const extra = r.tipo === 'otros' ? String(r.titulo || '').trim().toLowerCase()
    : r.tipo === 'correr' ? `${modalidad(r)}|${modalidad(r) === 'otro' ? String(r.nombre || '').trim().toLowerCase() : ''}` : '';
  return `${r.fecha}|${r.tipo}|${extra}`;
};

function analizarImportacion(texto) {
  let datos;
  try { datos = JSON.parse(texto); } catch { throw new Error('El archivo no es un JSON válido.'); }
  const entrada = Array.isArray(datos) ? datos : datos && Array.isArray(datos.registros) ? datos.registros : null;
  if (!entrada) throw new Error('El archivo no tiene registros de myFollowin.');
  const actuales = leer();
  const ids = new Set(actuales.map((r) => r.id));
  const dias = new Set(actuales.map(claveDia));
  const res = { nuevos: [], repetidos: 0, mismoDia: 0, invalidos: 0 };
  for (const r of entrada) {
    if (!r || typeof r !== 'object' || !FECHA_RE.test(r.fecha) || !TIPOS[r.tipo]) { res.invalidos++; continue; }
    const n = { ...r };
    if (!n.id) n.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (!n.creado) n.creado = new Date().toISOString();
    // Mismo id: ya se importó antes. Mismo día y tipo (y título en Otros, modalidad en Cardio): ya se apuntó a mano.
    if (ids.has(n.id)) { res.repetidos++; continue; }
    if (dias.has(claveDia(n))) { res.mismoDia++; continue; }
    ids.add(n.id);
    dias.add(claveDia(n));
    res.nuevos.push(n);
  }
  return res;
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
let importacion = null;

function mostrarImportacion(res) {
  const partes = [];
  if (res.repetidos) partes.push(plural(res.repetidos, 'ya estaba importado', 'ya estaban importados'));
  if (res.mismoDia) partes.push(plural(res.mismoDia, 'coincide con uno que ya tienes ese día', 'coinciden con otros que ya tienes ese día'));
  if (res.invalidos) partes.push(plural(res.invalidos, 'no se entiende', 'no se entienden'));
  const extra = partes.length ? ` Se saltan: ${partes.join(', ')}.` : '';
  if (!res.nuevos.length) { cerrarImportacion(); toast(`No hay registros nuevos.${extra}`); return; }
  importacion = res.nuevos;
  $('impMsg').textContent = `${plural(res.nuevos.length, 'registro nuevo', 'registros nuevos')} para añadir.${extra}`;
  $('impYes').textContent = `Importar ${res.nuevos.length}`;
  $('imp').hidden = false;
}
function cerrarImportacion() {
  importacion = null;
  $('imp').hidden = true;
  $('fImport').value = '';
}

// ---- Navegación ---------------------------------------------------------
// Menú inferior con «Registros», «Estadísticas», «Estiramientos» y «Ajustes». El formulario se abre a pantalla
// completa (sin menú) con + o ✎ y se cierra con ✕, al guardar o con el botón
// «atrás» de Android (se apila una entrada en el historial al abrirlo).
const TITULOS = { lista: 'Registros', estad: 'Estadísticas', stretch: 'Estiramientos', ajustes: 'Ajustes', recordatorios: 'Recordatorios' };
const INICIO = 'estad'; // pantalla al abrir la app (ADR 0025)
let vista = INICIO;
let anterior = INICIO; // pantalla a la que volver al cerrar el formulario con ✕
let antesDeRec = INICIO; // pantalla a la que vuelve la campana o «atrás» desde Recordatorios

function ver(v) {
  vista = v;
  $('v-nuevo').hidden = v !== 'nuevo';
  $('v-lista').hidden = v !== 'lista';
  $('v-estad').hidden = v !== 'estad';
  $('v-stretch').hidden = v !== 'stretch';
  $('v-ajustes').hidden = v !== 'ajustes';
  $('v-recordatorios').hidden = v !== 'recordatorios';
  // Campana de recordatorios arriba a la derecha, salvo en el formulario (ahí está ✓).
  $('bell').hidden = v === 'nuevo';
  $('bell').setAttribute('aria-pressed', v === 'recordatorios' ? 'true' : 'false');
  $('nav').hidden = v === 'nuevo';
  $('close').hidden = v !== 'nuevo';
  $('save').hidden = v !== 'nuevo';
  document.body.classList.toggle('conMenu', v !== 'nuevo');
  document.querySelectorAll('#nav [data-view]').forEach((b) => {
    if (b.dataset.view === v) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (v === 'nuevo') modoEdicion();
  else $('hTitle').textContent = TITULOS[v];
  if (v === 'lista') pintarLista();
  else if (v === 'stretch') pintarEstiramientos();
  else actualizarPendientes();
  if (v === 'estad') pintarEstadisticas();
  if (v === 'recordatorios') pintarRecordatorios();
  window.scrollTo(0, 0);
}

// Abre el formulario vacío o con un registro para editar (o, con comoNuevo, como plantilla).
function abrirFormulario(r, comoNuevo) {
  if (vista !== 'nuevo') {
    anterior = vista;
    history.pushState({ formulario: true }, '');
  }
  editando = null;
  if (typeof planEnCurso !== 'undefined') planEnCurso = null;
  $('fDate').value = hoy();
  if (!r && vista === 'stretch') {
    tipo = 'estiramientos';
    document.querySelector('input[name=tipo][value=estiramientos]').checked = true;
  }
  pintarCampos();
  ver('nuevo');
  if (r) cargarEnFormulario(r, comoNuevo);
}

// Cierra el formulario y vuelve a «destino» (por defecto, la pantalla anterior).
let destino = null;
function cerrarFormulario(a) {
  destino = a || anterior;
  if (history.state && history.state.formulario) history.back(); // dispara popstate
  else alCerrar();
}
function alCerrar() {
  editando = null;
  if (typeof planEnCurso !== 'undefined') planEnCurso = null;
  $('err').textContent = '';
  ver(destino || anterior);
  destino = null;
}
window.addEventListener('popstate', () => { if (vista === 'nuevo') alCerrar(); });

// ---- Botón «atrás» de Android ---------------------------------------------
// Necesita el plugin nativo @capacitor/app (APK 1.0.N con el plugin). Con una
// APK anterior el plugin no existe y «atrás» sigue cerrando la app.
// Orden: avisos (actualización, importar) > formulario > otras pestañas >
// salir (segundo plano) desde la pantalla de inicio (Estadísticas).
function atras() {
  if (!$('upd').hidden) { $('updNo').click(); return; }
  if (!$('imp').hidden) { $('impNo').click(); return; }
  if (vista === 'nuevo') { cerrarFormulario(); return; }
  if (vista === 'recordatorios') { ver(antesDeRec); return; }
  if (vista !== INICIO) { ver(INICIO); return; }
  AppNativa.minimizeApp().catch(() => AppNativa.exitApp());
}
const cap = window.Capacitor;
const AppNativa = cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.App;
if (AppNativa) AppNativa.addListener('backButton', atras);

// ---- Arranque -----------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  $('fDate').value = hoy();
  pintarTipos();
  pintarCampos();
  ver(INICIO);

  document.querySelectorAll('#nav [data-view]').forEach((b) => b.addEventListener('click', () => ver(b.dataset.view)));
  $('add').addEventListener('click', () => abrirFormulario());
  $('close').addEventListener('click', () => cerrarFormulario());
  $('bell').addEventListener('click', () => {
    if (vista === 'recordatorios') { ver(antesDeRec); return; }
    antesDeRec = vista;
    ver('recordatorios');
  });

  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (typeof planEnCurso !== 'undefined' && planEnCurso) {
      guardarPlanFormulario().then(() => cerrarFormulario('recordatorios')).catch((err) => { $('err').textContent = err.message; });
      return;
    }
    try {
      const r = leerFormulario();
      const lista = leer().filter((x) => x.id !== r.id);
      lista.push(r);
      guardar(lista);
      toast(editando ? 'Cambios guardados' : 'Registro guardado');
      cerrarFormulario(esStretch(r) ? 'stretch' : 'lista');
    } catch (err) {
      $('err').textContent = err.message;
    }
  });

  $('exportar').addEventListener('click', exportarRegistros);
  $('importar').addEventListener('click', () => $('fImport').click());
  $('fImport').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      mostrarImportacion(analizarImportacion(await f.text()));
    } catch (err) {
      toast(err.message);
      cerrarImportacion();
    }
  });
  $('impNo').addEventListener('click', cerrarImportacion);
  $('impYes').addEventListener('click', () => {
    const n = importacion ? importacion.length : 0;
    if (n) guardar(leer().concat(importacion));
    cerrarImportacion();
    toast(`${plural(n, 'registro importado', 'registros importados')}`);
    ver(INICIO);
  });

  $('sPrev').addEventListener('click', () => moverMesStretch(-1));
  $('sNext').addEventListener('click', () => moverMesStretch(1));

  // Botones de cada registro (copiar, editar, borrar), en Registros y en Estiramientos.
  let pendiente = null;
  const repintar = () => (vista === 'stretch' ? pintarEstiramientos() : pintarLista());
  const alTocarLista = (e) => {
    const cp = e.target.closest('.copy');
    if (cp) { copiarRegistro(cp.dataset.id); repintar(); return; }
    const ed = e.target.closest('.edit');
    if (ed) {
      const r = leer().find((x) => x.id === ed.dataset.id);
      if (r) abrirFormulario(r);
      return;
    }
    const b = e.target.closest('.del');
    if (!b) return;
    // Doble toque para borrar, sin diálogos del sistema.
    if (pendiente !== b.dataset.id) {
      pendiente = b.dataset.id;
      toast('Pulsa otra vez ✕ para borrar');
      return;
    }
    guardar(leer().filter((r) => r.id !== b.dataset.id));
    pendiente = null;
    repintar();
    toast('Registro borrado');
  };
  $('list').addEventListener('click', alTocarLista);
  $('sList').addEventListener('click', alTocarLista);
});
