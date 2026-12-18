'use strict';

// ---- Entrenamientos planificados (ADR 0033) ----------------------------------
// Se planifica un entrenamiento de cualquier tipo, con los mismos campos que un
// registro (todos opcionales), una hora y, si se quiere, días de la semana en
// los que se repite. 5 minutos antes llega una notificación («¡A CORREH!» en
// Running) con el mismo canal y la misma alarma no exacta que los
// recordatorios (ADR 0031). Al tocarla se abre el formulario con esos campos.
// Un entrenamiento suelto desaparece al registrarlo o al acabar su día; en uno
// que se repite, solo se salta el aviso de los días ya registrados.

const KEY_PLAN = 'myfollowin.planificados.v1';
const AVISO_ANTES_MIN = 5;
const PLAN_ID_BASE = 10000; // ids de notificación 10000…10399
const PLAN_MAX_AVISOS = 400; // Android admite unas 500 alarmas por app
const DIAS_SEMANA = ['L', 'M', 'X', 'J', 'V', 'S', 'D']; // 1 = lunes … 7 = domingo
const NOMBRES_DIA = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const esIdPlan = (id) => id >= PLAN_ID_BASE && id < PLAN_ID_BASE + PLAN_MAX_AVISOS;

let planEnCurso = null; // planificación abierta en el formulario ({} si es nueva), o null

function leerPlanes() {
  try {
    const l = JSON.parse(localStorage.getItem(KEY_PLAN) || '[]');
    return Array.isArray(l) ? l.filter((p) => p && p.registro && TIPOS[p.registro.tipo] && FECHA_RE.test(p.fecha)) : [];
  } catch { return []; }
}
function guardarPlanes(lista) {
  localStorage.setItem(KEY_PLAN, JSON.stringify(lista));
  if (window.pintarCampana) pintarCampana();
  if (window.programarRecordatorios) programarRecordatorios();
}

// ---- Fechas -------------------------------------------------------------------
const diaIso = (f) => { const d = new Date(`${f}T12:00:00`).getDay(); return d === 0 ? 7 : d; };
const masDias = (f, n) => { const d = new Date(`${f}T12:00:00`); d.setDate(d.getDate() + n); return ymdRec(d); };
const momento = (f, hora) => new Date(`${f}T${hora}:00`);

// Días (AAAA-MM-DD) entre desde y hasta, ambos incluidos, en los que toca el plan.
function ocurrencias(p, desde, hasta) {
  const ini = p.fecha > desde ? p.fecha : desde;
  if (!p.dias?.length) return p.fecha >= desde && p.fecha <= hasta ? [p.fecha] : [];
  const res = [];
  for (let f = ini; f <= hasta; f = masDias(f, 1)) if (p.dias.includes(diaIso(f))) res.push(f);
  return res;
}

// ¿Ese día ya hay un registro del mismo entrenamiento? Mismo tipo; en Cardio,
// misma modalidad (y nombre en «Otro», si se puso); en Otros, mismo título, si se puso.
const minus = (s) => String(s || '').trim().toLowerCase();
function mismoEntreno(r, plan) {
  if (r.tipo !== plan.tipo) return false;
  if (plan.tipo === 'correr') {
    if (modalidad(r) !== modalidad(plan)) return false;
    return modalidad(plan) !== 'otro' || !minus(plan.nombre) || minus(r.nombre) === minus(plan.nombre);
  }
  if (plan.tipo === 'otros') return !minus(plan.titulo) || minus(r.titulo) === minus(plan.titulo);
  return true;
}
const hechoEl = (p, fecha, registros) => registros.some((r) => r.fecha === fecha && mismoEntreno(r, p.registro));

// Quita los planes sueltos ya registrados o cuyo día ya ha pasado.
function limpiarPlanes(registros = leer()) {
  const h = hoy();
  const lista = leerPlanes();
  const quedan = lista.filter((p) => p.dias?.length || (p.fecha >= h && !hechoEl(p, p.fecha, registros)));
  if (quedan.length !== lista.length) localStorage.setItem(KEY_PLAN, JSON.stringify(quedan));
  return quedan;
}

// Próximo día pendiente (sin registrar) de un plan desde hoy, o null.
function proximoDia(p, registros) {
  const h = hoy();
  return ocurrencias(p, h, masDias(h, 366)).find((f) => !hechoEl(p, f, registros)) || null;
}

// ---- Textos -------------------------------------------------------------------
function gritoPlan(r) {
  if (r.tipo === 'correr') return { running: '¡A CORREH!', cycling: '¡A PEDALEAH!' }[modalidad(r)] || '¡A ENTRENAH!';
  return { barras: '¡A LAS BARRAH!', gimnasio: '¡AL GIMNASIOH!', estiramientos: '¡A ESTIRAH!' }[r.tipo] || '¡A ENTRENAH!';
}
function nombrePlan(r) {
  const t = TIPOS[r.tipo] || TIPOS.otros;
  if (r.tipo === 'correr') return nombreCardio(r);
  if (r.tipo === 'otros') return String(r.titulo || '').trim() ? `${t.nombre} · ${String(r.titulo).trim()}` : t.nombre;
  return t.nombre;
}
function textoDias(p) {
  if (!p.dias?.length) return fmtFecha(p.fecha);
  if (p.dias.length === 7) return 'Todos los días';
  const d = [...p.dias].sort();
  if (d.length === 1) return `Cada ${NOMBRES_DIA[d[0] - 1]}`;
  return d.map((x) => DIAS_SEMANA[x - 1]).join(' · ');
}

// ---- Avisos -------------------------------------------------------------------
// Avisos de los próximos días (como los recordatorios), 5 minutos antes de la
// hora, saltando los días ya registrados. Si faltan menos de 5 minutos para un
// entrenamiento que aún no ha empezado, avisa al momento.
function avisosPlanificados(registros, ahora = new Date()) {
  const h = ymdRec(ahora);
  const hasta = masDias(h, DIAS_PROGRAMADOS - 1);
  const avisos = [];
  for (const p of leerPlanes()) {
    for (const f of ocurrencias(p, h, hasta)) {
      const empieza = momento(f, p.hora);
      if (empieza <= ahora || hechoEl(p, f, registros)) continue;
      let at = new Date(empieza.getTime() - AVISO_ANTES_MIN * 60000);
      if (at <= ahora) at = new Date(ahora.getTime() + 5000);
      const res = resumen(p.registro).texto;
      avisos.push({
        title: gritoPlan(p.registro),
        body: [`${nombrePlan(p.registro)} a las ${p.hora}`, res].filter(Boolean).join(' · '),
        channelId: CANAL_REC,
        isExactNotification: false,
        schedule: { at, allowWhileIdle: true },
        extra: { plan: p.id, fecha: f },
      });
    }
  }
  avisos.sort((a, b) => a.schedule.at - b.schedule.at);
  return avisos.slice(0, PLAN_MAX_AVISOS).map((a, i) => ({ id: PLAN_ID_BASE + i, ...a }));
}

// Días planificados y pendientes entre dos fechas (para el calendario de Estadísticas).
function diasPlanificados(desde, hasta, registros = leer()) {
  const h = hoy();
  const dias = new Set();
  for (const p of leerPlanes()) {
    for (const f of ocurrencias(p, desde > h ? desde : h, hasta)) if (!hechoEl(p, f, registros)) dias.add(f);
  }
  return dias;
}

// ---- Pantalla Recordatorios: lista de planificados ------------------------------
function pintarPlanificados() {
  const registros = leer();
  const lista = limpiarPlanes(registros)
    .map((p) => ({ p, prox: proximoDia(p, registros) }))
    .sort((a, b) => ((a.prox || '9') + a.p.hora).localeCompare((b.prox || '9') + b.p.hora));
  $('planList').innerHTML = lista.length ? lista.map(({ p, prox }) => {
    const r = p.registro;
    const t = TIPOS[r.tipo] || TIPOS.otros;
    const res = resumen(r).texto;
    const siguiente = p.dias?.length && prox ? ` · próximo ${fmtFecha(prox)}` : '';
    return `<li class="item">
      <span class="dot t-${esc(r.tipo)}">${t.corto}</span>
      <div class="tx"><small class="date">${esc(textoDias(p))} · ${esc(p.hora)}${esc(siguiente)}</small><b>${esc(nombrePlan(r))}</b>${res ? `<small class="resumen"><span>${esc(res)}</span></small>` : ''}</div>
      <button type="button" class="edit" data-plan="${esc(p.id)}" aria-label="Editar planificación">✎</button>
      <button type="button" class="del" data-plan="${esc(p.id)}" aria-label="Borrar planificación">✕</button>
    </li>`;
  }).join('') : '<li class="empty">No hay entrenamientos planificados.</li>';
}

// ---- Formulario en modo «planificar» --------------------------------------------
function pintarDiasPlan() {
  $('pDias').insertAdjacentHTML('beforeend', DIAS_SEMANA.map((c, i) =>
    `<label class="chip"><input type="checkbox" class="pDia" value="${i + 1}" aria-label="${NOMBRES_DIA[i]}">${c}</label>`).join(''));
}
function actualizarTextoFecha() {
  const repite = [...document.querySelectorAll('.pDia')].some((c) => c.checked);
  $('fDateTxt').textContent = planEnCurso && repite ? 'Desde' : 'Fecha';
}

// Abre el formulario para planificar (nuevo, por defecto Cardio · Running) o editar un plan.
function abrirPlan(p) {
  const plantilla = p ? { ...p.registro, fecha: p.fecha } : { tipo: 'correr', modalidad: 'running', fecha: hoy() };
  abrirFormulario(plantilla, true);
  planEnCurso = p || {};
  $('pHora').value = p ? p.hora : '';
  document.querySelectorAll('.pDia').forEach((c) => { c.checked = !!p?.dias?.includes(Number(c.value)); });
  modoEdicion();
}

// Guarda lo que hay en el formulario como planificación. Devuelve el plan.
function leerPlanFormulario() {
  const hora = $('pHora').value;
  if (!HORA_RE.test(hora)) throw new Error('Pon la hora del entrenamiento.');
  const { id, fecha, creado, editado, ...registro } = leerFormulario();
  const dias = [...document.querySelectorAll('.pDia:checked')].map((c) => Number(c.value));
  if (!dias.length && momento(fecha, hora) <= new Date()) throw new Error('Esa fecha y hora ya han pasado.');
  return {
    id: planEnCurso.id || `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    fecha, hora, dias, registro,
    creado: planEnCurso.creado || new Date().toISOString(),
  };
}

async function guardarPlanFormulario() {
  const p = leerPlanFormulario();
  const nuevo = !planEnCurso.id;
  guardarPlanes(leerPlanes().filter((x) => x.id !== p.id).concat(p));
  let msg = nuevo ? 'Entrenamiento planificado' : 'Planificación guardada';
  if (hayPluginRec()) {
    let ok = false;
    try { ok = await permisoRec(); } catch { ok = false; }
    if (ok) programarRecordatorios();
    else msg += ', pero sin permiso para avisarte';
  }
  toast(msg);
}

// Al tocar el aviso: formulario de nuevo registro con los campos planificados.
function abrirDesdeAviso(planId, fecha) {
  const p = leerPlanes().find((x) => x.id === planId);
  if (!p) { abrirFormulario(); return; }
  planEnCurso = null;
  abrirFormulario({ ...p.registro, fecha: FECHA_RE.test(fecha) ? fecha : hoy() }, true);
}

document.addEventListener('DOMContentLoaded', () => {
  pintarDiasPlan();
  $('pDias').addEventListener('change', actualizarTextoFecha);
  $('planAdd').addEventListener('click', () => abrirPlan());
  let borrando = null;
  $('planList').addEventListener('click', (e) => {
    const ed = e.target.closest('.edit');
    if (ed) { const p = leerPlanes().find((x) => x.id === ed.dataset.plan); if (p) abrirPlan(p); return; }
    const b = e.target.closest('.del');
    if (!b) return;
    if (borrando !== b.dataset.plan) { borrando = b.dataset.plan; toast('Pulsa otra vez ✕ para borrar'); return; }
    borrando = null;
    guardarPlanes(leerPlanes().filter((x) => x.id !== b.dataset.plan));
    pintarPlanificados();
    toast('Planificación borrada');
  });
});
