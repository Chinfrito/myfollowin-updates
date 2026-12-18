// Actualizaciones en vivo con @capgo/capacitor-updater en modo autoalojado.
// Cada merge a main publica el código web (www/) como un zip en las Releases
// del repo público Chinfrito/myfollowin-updates.
// La app consulta la última release, la descarga en segundo plano y la aplica
// la próxima vez que la app pase a segundo plano o se vuelva a abrir.
// En Ajustes se ve la versión y el botón «Buscar actualización» busca al
// momento y, si hay una nueva, ofrece aplicarla ya (recargando la app) tras
// pedir confirmación. Si hay una descargada, el icono de Ajustes lleva un punto.
(function () {
  const REPO = 'Chinfrito/myfollowin-updates';
  const TAG_PREFIX = 'web-';
  const ZIP_NAME = 'web.zip';
  const INTERVALO_MS = 60 * 60 * 1000; // como mucho una comprobación por hora

  const actual = window.APP_WEB_VERSION || 'dev';
  const cap = window.Capacitor;
  const Updater = cap && cap.Plugins && cap.Plugins.CapacitorUpdater;
  const nativo = !!(cap && cap.isNativePlatform && cap.isNativePlatform() && Updater);

  // Confirmar cuanto antes que este código arranca bien. Si no se llama en
  // 10 s, el plugin descarta la versión y vuelve a la anterior.
  if (nativo) Updater.notifyAppReady().catch(() => {});

  // Compara versiones tipo 1.0.42. Devuelve true si a es mayor que b.
  function esMayor(a, b) {
    const pa = String(a).split('.').map(Number);
    const pb = String(b).split('.').map(Number);
    if (pa.some(isNaN) || pb.some(isNaN)) return false;
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0;
      const y = pb[i] || 0;
      if (x !== y) return x > y;
    }
    return false;
  }

  // Pinta la pantalla de Ajustes y el punto del menú.
  function pintar(estado) {
    const el = document.getElementById('ver');
    if (!el) return;
    el.textContent = 'Versión ' + actual;
    document.getElementById('verEstado').textContent = estado ||
      (preparada ? 'Versión ' + preparada.version + ' descargada. Se aplicará la próxima vez que abras la app.' : '');
    document.getElementById('buscarUpd').textContent = preparada ? 'Actualizar a la versión ' + preparada.version : 'Buscar actualización';
    document.getElementById('badge').hidden = !preparada;
  }

  function aviso(msg) {
    if (typeof window.toast === 'function') window.toast(msg);
  }

  let ultima = 0;
  let enCurso = null; // promesa de la comprobación en marcha
  let preparada = null; // { id, version } descargada y pendiente de aplicar

  // Busca la última release y, si es más nueva, la descarga y la deja como
  // siguiente versión. Devuelve 'nueva', 'al-dia' o lanza un error.
  async function buscar() {
    const res = await fetch('https://api.github.com/repos/' + REPO + '/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('GitHub respondió ' + res.status);
    const rel = await res.json();
    if (!rel.tag_name || !rel.tag_name.startsWith(TAG_PREFIX)) return 'al-dia';
    const remota = rel.tag_name.slice(TAG_PREFIX.length);
    if (!esMayor(remota, actual)) return 'al-dia';
    if (preparada && preparada.version === remota) return 'nueva';

    const zip = (rel.assets || []).find((a) => a.name === ZIP_NAME);
    if (!zip) throw new Error('La release ' + rel.tag_name + ' no tiene ' + ZIP_NAME);
    const m = /sha256:\s*([0-9a-f]{64})/i.exec(rel.body || '');

    // Si ya está descargada de una comprobación anterior, no repetir.
    const { bundles = [] } = await Updater.list();
    let bundle = bundles.find((b) => b.version === remota && b.status === 'success');
    if (!bundle) {
      bundle = await Updater.download({
        url: zip.browser_download_url,
        version: remota,
        checksum: m ? m[1].toLowerCase() : undefined,
      });
    }
    await Updater.next({ id: bundle.id });

    // Borrar descargas antiguas que ya no se van a usar.
    const { bundle: enUso } = await Updater.current();
    for (const b of bundles) {
      if (b.id !== bundle.id && b.id !== 'builtin' && (!enUso || b.id !== enUso.id)) {
        await Updater.delete({ id: b.id }).catch(() => {});
      }
    }
    preparada = { id: bundle.id, version: remota };
    pintar();
    return 'nueva';
  }

  function comprobar(forzar) {
    if (enCurso) return enCurso;
    if (!forzar && Date.now() - ultima < INTERVALO_MS) return Promise.resolve(null);
    ultima = Date.now();
    enCurso = buscar()
      .catch((e) => {
        console.warn('No se pudo comprobar la actualización', e);
        pintar('Error al buscar actualización: ' + ((e && e.message) || e));
        throw e;
      })
      .finally(() => { enCurso = null; });
    return enCurso;
  }

  // Comprobación automática: al abrir y al volver a primer plano, máximo 1/hora.
  function automatica() {
    if (!nativo || actual === 'dev') return;
    comprobar(false).catch(() => {});
  }

  // ---- Buscar actualización a mano (botón de Ajustes) ---------------------
  function mostrarConfirmacion(mostrar) {
    const barra = document.getElementById('upd');
    if (!barra) return;
    if (mostrar) document.getElementById('updMsg').textContent = 'Versión ' + preparada.version + ' lista. Si actualizas ahora, se perderá lo que no hayas guardado.';
    barra.hidden = !mostrar;
  }

  async function manual() {
    if (!nativo && !cap && actual !== 'dev') {
      // Versión web (ADR 0032): la página se publica sola en GitHub Pages;
      // basta con recargar para traer la última.
      aviso('Cargando la última versión…');
      setTimeout(() => location.reload(), 600);
      return;
    }
    if (!nativo || actual === 'dev') {
      aviso('Solo disponible en la app instalada');
      return;
    }
    if (!preparada) aviso('Buscando actualización…');
    try {
      const r = await comprobar(true);
      if (r === 'nueva') mostrarConfirmacion(true);
      else aviso('Ya tienes la última versión');
    } catch (e) {
      aviso('No se pudo comprobar. Revisa la conexión');
    }
  }

  async function aplicarAhora() {
    mostrarConfirmacion(false);
    try {
      await Updater.set({ id: preparada.id }); // recarga la app con la versión nueva
    } catch (e) {
      pintar('Error al aplicar la actualización: ' + ((e && e.message) || e));
      aviso('No se pudo aplicar la actualización');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    pintar();
    document.getElementById('buscarUpd').addEventListener('click', manual);
    document.getElementById('updYes').addEventListener('click', aplicarAhora);
    document.getElementById('updNo').addEventListener('click', () => {
      mostrarConfirmacion(false);
      aviso('Se aplicará la próxima vez que abras la app');
    });
    automatica();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') automatica();
  });
})();
