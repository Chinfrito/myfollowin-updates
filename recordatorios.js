'use strict';

// ---- Recordatorios (ADR 0031) ----------------------------------------------
// Dos avisos diarios configurables desde la campana de la cabecera:
//  - «noche»: registrar el entrenamiento; se salta los días que ya tienen algún registro.
//  - «estirar»: se salta los días que ya tienen un registro de Estiramientos.
// Son notificaciones locales (plugin nativo @capacitor/local-notifications, que
// llega con la APK 1.0.N que lo incluye). Android las muestra aunque la app esté
// cerrada, pero la app no puede ejecutar nada en el momento del aviso: por eso
// se programan avisos sueltos para los próximos días y se reprograman cada vez
// que cambian los registros, los ajustes o se vuelve a abrir la app.

const KEY_REC = 'myfollowin.recordatorios.v1';
const DIAS_PROGRAMADOS = 28; // días por delante con avisos programados
const CANAL_REC = 'recordatorios';

const RECORDATORIOS = {
  noche: {
    base: 1000, // ids 1000…1027
    hora: '21:30',
    titulo: '¿Has entrenado hoy?',
    texto: 'Registra tu entrenamiento',
    hecho: () => true, // cualquier registro del día cuenta
  },
  estirar: {
    base: 2000, // ids 2000…2027
    hora: '19:00',
    titulo: 'Hora de estirar 🧘',
    texto: 'Unos minutos de estiramientos',
    hecho: (r) => r.tipo === 'estiramientos',
  },
};
// También los avisos de entrenamientos planificados (ADR 0033, planificados.js).
const esIdRec = (id) => Object.values(RECORDATORIOS).some((d) => id >= d.base && id < d.base + DIAS_PROGRAMADOS) || esIdPlan(id);

const capRec = window.Capacitor;
const LN = capRec && capRec.isNativePlatform && capRec.isNativePlatform() && capRec.Plugins && capRec.Plugins.LocalNotifications;
// Con una APK anterior al plugin, Capacitor devuelve un proxy cuyos métodos fallan.
const hayPluginRec = () => !!(LN && capRec.isPluginAvailable && capRec.isPluginAvailable('LocalNotifications'));

const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
function leerRec() {
  let g = {};
  try { g = JSON.parse(localStorage.getItem(KEY_REC) || '{}') || {}; } catch { g = {}; }
  const conf = {};
  for (const [k, d] of Object.entries(RECORDATORIOS)) {
    const c = g[k] || {};
    conf[k] = { activo: c.activo === true, hora: HORA_RE.test(c.hora) ? c.hora : d.hora };
  }
  return conf;
}
function guardarRec(conf) {
  localStorage.setItem(KEY_REC, JSON.stringify(conf));
}

// Fecha local AAAA-MM-DD de un Date.
const ymdRec = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Avisos a programar desde «ahora»: uno por día y recordatorio activo, saltando
// los días ya cumplidos y las horas que ya han pasado.
function avisosPendientes(conf, registros, ahora = new Date()) {
  const avisos = [];
  for (const [k, d] of Object.entries(RECORDATORIOS)) {
    if (!conf[k].activo) continue;
    const [h, m] = conf[k].hora.split(':').map(Number);
    for (let i = 0; i < DIAS_PROGRAMADOS; i++) {
      const at = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + i, h, m, 0, 0);
      if (at <= ahora) continue;
      const fecha = ymdRec(at);
      if (registros.some((r) => r.fecha === fecha && d.hecho(r))) continue;
      avisos.push({
        id: d.base + i,
        title: d.titulo,
        body: d.texto,
        channelId: CANAL_REC,
        // Alarma no exacta: no pide el permiso «Alarmas y recordatorios» y puede
        // retrasarse unos minutos; allowWhileIdle la deja sonar en reposo.
        isExactNotification: false,
        schedule: { at, allowWhileIdle: true },
        extra: { rec: k },
      });
    }
  }
  return avisos;
}

// Cancela los avisos de la app y vuelve a programarlos. Las llamadas se encadenan
// para que dos reprogramaciones seguidas no se pisen.
let colaRec = Promise.resolve();
function programarRecordatorios() {
  colaRec = colaRec.then(reprogramar, reprogramar);
  return colaRec;
}
async function reprogramar() {
  if (!hayPluginRec()) return;
  try {
    const { notifications = [] } = await LN.getPending();
    const nuestros = notifications.filter((n) => esIdRec(Number(n.id))).map((n) => ({ id: Number(n.id) }));
    if (nuestros.length) await LN.cancel({ notifications: nuestros });
    const conf = leerRec();
    const registros = leer();
    const planes = limpiarPlanes(registros);
    if (!Object.values(conf).some((c) => c.activo) && !planes.length) return;
    if ((await LN.checkPermissions()).display !== 'granted') return;
    const avisos = avisosPendientes(conf, registros).concat(avisosPlanificados(registros));
    if (avisos.length) await LN.schedule({ notifications: avisos });
  } catch (e) {
    console.warn('No se han podido programar los recordatorios', e);
  }
}

// Pide el permiso de notificaciones (Android 13+). Devuelve true si está concedido.
async function permisoRec() {
  let p = await LN.checkPermissions();
  if (p.display === 'prompt' || p.display === 'prompt-with-rationale') p = await LN.requestPermissions();
  return p.display === 'granted';
}

// ---- Pantalla «Recordatorios» ------------------------------------------------
function pintarRecordatorios() {
  const conf = leerRec();
  const plugin = hayPluginRec();
  for (const k of Object.keys(RECORDATORIOS)) {
    const chk = $(`rec-${k}`), hora = $(`rec-${k}-hora`);
    chk.checked = conf[k].activo;
    chk.disabled = !plugin;
    hora.value = conf[k].hora;
    hora.disabled = !plugin;
  }
  pintarPlanificados();
  const aviso = $('recAviso');
  if (!plugin) {
    aviso.hidden = false;
    aviso.textContent = !capRec?.isNativePlatform?.()
      ? 'Los recordatorios y los avisos de los entrenamientos planificados solo funcionan en la app de Android. Aquí puedes planificar, pero no sonará nada.'
      : 'Para usar los recordatorios instala la última APK de myFollowin. Esta versión no incluye las notificaciones.';
    return;
  }
  aviso.hidden = true;
  LN.checkPermissions().then((p) => {
    if (p.display === 'denied' && (Object.values(leerRec()).some((c) => c.activo) || leerPlanes().length)) {
      aviso.hidden = false;
      aviso.textContent = 'Las notificaciones de myFollowin están desactivadas. Actívalas en los ajustes de Android (Aplicaciones › myFollowin › Notificaciones).';
    }
  }).catch(() => {});
}

// Campana de la cabecera: rellena si hay algún recordatorio activo o algún entrenamiento planificado.
function pintarCampana() {
  const on = Object.values(leerRec()).some((c) => c.activo) || leerPlanes().length > 0;
  $('bell').classList.toggle('on', on);
  $('bell').setAttribute('aria-label', on ? 'Recordatorios (activados)' : 'Recordatorios');
}

async function alCambiarRec(k) {
  const conf = leerRec();
  const chk = $(`rec-${k}`);
  const hora = $(`rec-${k}-hora`);
  if (chk.checked && !conf[k].activo) {
    let ok = false;
    try { ok = await permisoRec(); } catch { ok = false; }
    if (!ok) {
      chk.checked = false;
      toast('Sin permiso para enviar notificaciones');
      pintarRecordatorios();
      $('recAviso').hidden = false;
      $('recAviso').textContent = 'Android no deja a myFollowin enviar notificaciones. Actívalas en los ajustes de Android (Aplicaciones › myFollowin › Notificaciones) y vuelve a intentarlo.';
      return;
    }
  }
  conf[k] = { activo: chk.checked, hora: HORA_RE.test(hora.value) ? hora.value : conf[k].hora };
  guardarRec(conf);
  pintarRecordatorios();
  pintarCampana();
  await programarRecordatorios();
  if (chk.checked) toast(`Recordatorio a las ${conf[k].hora}`);
}

// Al tocar un aviso: el nocturno abre el formulario; el de estirar, Estiramientos;
// el de un entrenamiento planificado, el formulario con sus campos (ADR 0033).
function alTocarAviso(ev) {
  const extra = ev?.notification?.extra || {};
  const k = extra.rec;
  if (extra.plan) {
    abrirDesdeAviso(extra.plan, extra.fecha);
  } else if (k === 'noche') {
    abrirFormulario();
  } else if (k === 'estirar') {
    if (vista === 'nuevo') cerrarFormulario('stretch');
    else ver('stretch');
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  pintarCampana();
  for (const k of Object.keys(RECORDATORIOS)) {
    $(`rec-${k}`).addEventListener('change', () => alCambiarRec(k));
    $(`rec-${k}-hora`).addEventListener('change', () => alCambiarRec(k));
  }
  if (!hayPluginRec()) return;
  try {
    await LN.createChannel({ id: CANAL_REC, name: 'Recordatorios', description: 'Avisos para registrar el entrenamiento, para estirar y de los entrenamientos planificados', importance: 4 });
  } catch { /* el canal ya existe o Android < 8 */ }
  LN.addListener('localNotificationActionPerformed', alTocarAviso);
  // Al volver a la app (puede haber cambiado el día) se reprograma.
  if (AppNativa) AppNativa.addListener('resume', programarRecordatorios);
  programarRecordatorios();
});
