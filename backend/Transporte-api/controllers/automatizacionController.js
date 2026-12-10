// ============================================================
// AUTOMATIZACION (Centro de control del panel web)
// ------------------------------------------------------------
// Vigila sin intervencion del administrador:
//   · documentos de vehiculos (SOAT, tecnomecanica...) por vencer,
//   · licencias de conduccion por vencer,
//   · mantenimientos programados por vencer.
// Con cada revision (cada hora, o al pulsar "Revisar ahora"):
//   · crea una alerta por cada vencimiento y la sube de prioridad a
//     los 30, 15 y 7 dias; la cierra sola cuando se resuelve,
//   · marca como no vigentes los documentos ya vencidos,
//   · finaliza los servicios con llegada registrada y les crea el
//     enlace de evaluacion para el cliente.
// ============================================================
import { randomBytes } from 'node:crypto';
import { supabase } from '../config/supabase.js';

export const VENTANA_DIAS = 30;
const DIA_MS = 86400000;
const DESFASE_BOGOTA_MS = -5 * 60 * 60 * 1000;
export const DIAS_PARA_EVALUAR = 15;

// Clave que identifica en la tabla alertas las creadas por la automatizacion.
const PREFIJO = 'auto:';

// Id de tipos_alerta segun el nombre (asi no depende de numeros fijos).
const TIPO_ALERTA = {
  documento: /documento/i,
  licencia: /licencia/i,
  mantenimiento: /mantenimiento/i
};

const PRIORIDAD = { vencido: 5, critico: 4, pronto: 3, aviso: 2 };

export const hoyEnBogota = () => new Date(Date.now() + DESFASE_BOGOTA_MS).toISOString().slice(0, 10);

const diasEntre = (desde, hasta) =>
  Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / DIA_MS);

export const semaforo = (dias) => (dias < 0 ? 'vencido' : dias <= 7 ? 'critico' : dias <= 15 ? 'pronto' : 'aviso');

const soloFecha = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

const placa = (v) => String(v?.placa ?? '').toUpperCase();

const nombreCompleto = (c) => [c?.nombre, c?.apellido].filter(Boolean).join(' ') || 'Conductor sin nombre';

// Error de Postgres/PostgREST cuando la tabla no existe (sin migrar).
const esTablaFaltante = (error) =>
  error?.code === 'PGRST205' || error?.code === '42P01' || /could not find the table|does not exist/i.test(error?.message || '');

async function leer(tabla, columnas = '*') {
  const { data, error } = await supabase.from(tabla).select(columnas);
  if (error) throw error;
  return data || [];
}

// ------------------------------------------------------------------
// 1. VENCIMIENTOS (lo que ve el Centro de control)
// ------------------------------------------------------------------
export async function calcularVencimientos(hoy = hoyEnBogota()) {
  const [documentos, tiposDoc, vehiculos, conductores, mantenimientos] = await Promise.all([
    leer('documentos_vehiculo'),
    leer('tipos_documentos'),
    leer('vehiculos'),
    leer('conductor'),
    leer('mantenimientos')
  ]);

  const vehiculoPorId = new Map(vehiculos.map((v) => [String(v.id_vehiculo), v]));
  const tipoDocPorId = new Map(tiposDoc.map((t) => [String(t.id_tipo_documento), t]));
  const lista = [];

  const agregar = (item) => {
    if (!item.fecha) return;
    const dias = diasEntre(hoy, item.fecha);
    if (dias > VENTANA_DIAS) return;
    lista.push({ ...item, dias, estado: semaforo(dias) });
  };

  // Documentos: por vehiculo y tipo solo cuenta el mas reciente. Asi un
  // SOAT renovado "tapa" al vencido y su alerta se cierra sola.
  const ultimoDoc = new Map();
  for (const d of documentos) {
    const fecha = soloFecha(d.fecha_vencimiento);
    if (!fecha) continue;
    const clave = `${d.id_vehiculo}|${d.id_tipo_documento ?? d.tipo_documento_legal}`;
    const previo = ultimoDoc.get(clave);
    if (!previo || fecha > previo.fecha) ultimoDoc.set(clave, { doc: d, fecha });
  }
  for (const { doc, fecha } of ultimoDoc.values()) {
    const vehiculo = vehiculoPorId.get(String(doc.id_vehiculo));
    const tipo = doc.tipo_documento_legal || tipoDocPorId.get(String(doc.id_tipo_documento))?.nombre_tipo || 'Documento';
    agregar({
      tipo: 'documento',
      id: doc.id_documento,
      titulo: doc.numero_documento ? `${tipo} · ${doc.numero_documento}` : tipo,
      referencia: vehiculo ? `Vehículo ${placa(vehiculo)}` : 'Vehículo sin registrar',
      fecha,
      id_vehiculo: doc.id_vehiculo ?? null,
      id_destino: vehiculo?.id_conductor_asignado ?? null
    });
  }

  // Licencias de conductores activos.
  for (const c of conductores) {
    if (c.activo === false) continue;
    agregar({
      tipo: 'licencia',
      id: c.id_conductor,
      titulo: c.categoria_licencia ? `Licencia de conducción ${String(c.categoria_licencia).toUpperCase()}` : 'Licencia de conducción',
      referencia: nombreCompleto(c),
      fecha: soloFecha(c.fecha_vencimiento_licencia),
      id_vehiculo: null,
      id_destino: c.id_conductor
    });
  }

  // Mantenimientos: la fecha del vehiculo o, si no tiene, la proxima
  // registrada en su ultimo mantenimiento.
  const proximoPorVehiculo = new Map();
  for (const m of mantenimientos) {
    const fecha = soloFecha(m.proximo_mantenimiento);
    const ultimo = proximoPorVehiculo.get(String(m.id_vehiculo));
    if (fecha && (!ultimo || soloFecha(m.fecha_mantenimiento) >= ultimo.realizado)) {
      proximoPorVehiculo.set(String(m.id_vehiculo), { fecha, realizado: soloFecha(m.fecha_mantenimiento) ?? '' });
    }
  }
  for (const v of vehiculos) {
    agregar({
      tipo: 'mantenimiento',
      id: v.id_vehiculo,
      titulo: 'Mantenimiento programado',
      referencia: `Vehículo ${placa(v)}`,
      fecha: soloFecha(v.fecha_proximo_mantenimiento) ?? proximoPorVehiculo.get(String(v.id_vehiculo))?.fecha ?? null,
      id_vehiculo: v.id_vehiculo,
      id_destino: v.id_conductor_asignado ?? null
    });
  }

  return lista.sort((a, b) => a.dias - b.dias);
}

// ------------------------------------------------------------------
// 2. REVISION (crea y cierra alertas, finaliza servicios...)
// ------------------------------------------------------------------
const cuandoVence = (v) =>
  v.dias < 0
    ? `venció hace ${-v.dias} día${v.dias === -1 ? '' : 's'}`
    : v.dias === 0
      ? 'vence hoy'
      : `vence en ${v.dias} día${v.dias === 1 ? '' : 's'} (${v.fecha})`;

// "Vehículo ABC123" -> "vehículo ABC123" (la placa conserva sus mayúsculas).
const enFrase = (texto) => texto.charAt(0).toLowerCase() + texto.slice(1);

const descripcionAlerta = (v) =>
  v.tipo === 'licencia'
    ? `${v.titulo} de ${v.referencia}: ${cuandoVence(v)}.`
    : v.tipo === 'mantenimiento'
      ? `Mantenimiento programado del ${enFrase(v.referencia)}: ${cuandoVence(v)}.`
      : `${v.titulo} del ${enFrase(v.referencia)}: ${cuandoVence(v)}.`;

async function sincronizarAlertas(vencimientos) {
  const [alertas, tipos] = await Promise.all([leer('alertas'), leer('tipos_alerta')]);
  const idTipo = (tipo) => tipos.find((t) => TIPO_ALERTA[tipo].test(t.nombre_tipo ?? ''))?.id_tipo_alerta ?? null;

  const abiertas = new Map(
    alertas
      .filter((a) => !a.estado_resuelta && String(a.tipo_alerta ?? '').startsWith(PREFIJO))
      .map((a) => [a.tipo_alerta, a])
  );

  let creadas = 0;
  let actualizadas = 0;
  const vigentes = new Set();

  for (const v of vencimientos) {
    const clave = `${PREFIJO}${v.tipo}:${v.id}`;
    vigentes.add(clave);
    const fila = {
      descripcion: descripcionAlerta(v),
      prioridad: PRIORIDAD[v.estado],
      fecha_limite: v.fecha
    };
    const existente = abiertas.get(clave);

    if (!existente) {
      const { error } = await supabase.from('alertas').insert([{
        ...fila,
        tipo_alerta: clave,
        estado_resuelta: false,
        id_tipo_alerta: idTipo(v.tipo),
        id_usuario_destino: v.id_destino,
        id_vehiculo_relacionado: v.id_vehiculo
      }]);
      if (error) throw error;
      creadas++;
    } else if (existente.prioridad !== fila.prioridad || existente.descripcion !== fila.descripcion) {
      const { error } = await supabase.from('alertas').update(fila).eq('id_alerta', existente.id_alerta);
      if (error) throw error;
      actualizadas++;
    }
  }

  // Lo que ya no vence (renovado, reprogramado, conductor desactivado...).
  const resueltas = [...abiertas.values()].filter((a) => !vigentes.has(a.tipo_alerta));
  if (resueltas.length) {
    const { error } = await supabase
      .from('alertas')
      .update({ estado_resuelta: true, fecha_resolucion: new Date().toISOString() })
      .in('id_alerta', resueltas.map((a) => a.id_alerta));
    if (error) throw error;
  }

  return { alertasCreadas: creadas, alertasActualizadas: actualizadas, alertasCerradas: resueltas.length };
}

async function marcarDocumentosVencidos(hoy) {
  const vencidos = (await leer('documentos_vehiculo', 'id_documento, fecha_vencimiento, estado_vigente')).filter(
    (d) => d.estado_vigente !== false && soloFecha(d.fecha_vencimiento) && soloFecha(d.fecha_vencimiento) < hoy
  );
  if (!vencidos.length) return 0;
  const { error } = await supabase
    .from('documentos_vehiculo')
    .update({ estado_vigente: false })
    .in('id_documento', vencidos.map((d) => d.id_documento));
  if (error) throw error;
  return vencidos.length;
}

// Servicios con la llegada real registrada y un estado distinto de "Finalizado".
async function finalizarServicios() {
  const estados = await leer('estados_servicio');
  const finalizado = estados.find((e) => /finaliz/i.test(e.nombre_estado ?? ''));
  if (!finalizado) return 0;

  const pendientes = (await leer('servicios', 'id_servicio, fecha_llegada_real, id_estado')).filter(
    (s) => s.fecha_llegada_real && String(s.id_estado) !== String(finalizado.id_estado)
  );
  if (!pendientes.length) return 0;
  const { error } = await supabase
    .from('servicios')
    .update({ id_estado: finalizado.id_estado })
    .in('id_servicio', pendientes.map((s) => s.id_servicio));
  if (error) throw error;
  return pendientes.length;
}

export const nuevoTokenEvaluacion = () => randomBytes(24).toString('hex');

// Enlace de evaluacion para los servicios que terminaron hace poco.
// Devuelve null si la tabla evaluaciones todavia no existe.
async function crearEnlacesEvaluacion() {
  const { data: existentes, error } = await supabase.from('evaluaciones').select('id_servicio');
  if (error) {
    if (esTablaFaltante(error)) return null;
    throw error;
  }
  const conEnlace = new Set((existentes || []).map((e) => String(e.id_servicio)));
  const limite = Date.now() - DIAS_PARA_EVALUAR * DIA_MS;

  const nuevos = (await leer('servicios', 'id_servicio, fecha_llegada_real'))
    .filter((s) => s.fecha_llegada_real && Date.parse(s.fecha_llegada_real) >= limite)
    .filter((s) => !conEnlace.has(String(s.id_servicio)))
    .map((s) => ({
      id_servicio: s.id_servicio,
      token: nuevoTokenEvaluacion(),
      vence_en: new Date(Date.now() + DIAS_PARA_EVALUAR * DIA_MS).toISOString()
    }));

  if (nuevos.length) {
    const { error: errorAlta } = await supabase.from('evaluaciones').insert(nuevos);
    if (errorAlta) throw errorAlta;
  }
  return nuevos.length;
}

export async function revisar() {
  const hoy = hoyEnBogota();
  const documentosMarcadosVencidos = await marcarDocumentosVencidos(hoy);
  const serviciosFinalizados = await finalizarServicios();
  const alertas = await sincronizarAlertas(await calcularVencimientos(hoy));
  const enlaces = await crearEnlacesEvaluacion();

  return {
    ...alertas,
    documentosMarcadosVencidos,
    serviciosFinalizados,
    enlacesEvaluacionCreados: enlaces ?? 0,
    migracionPendiente: enlaces === null
  };
}

// ------------------------------------------------------------------
// 3. PROGRAMADOR (revision periodica mientras el servidor esta encendido)
// ------------------------------------------------------------------
const estado = {
  activa: false,
  intervaloMin: 0,
  enEjecucion: false,
  ultimaEjecucion: null,
  proximaEjecucion: null
};
let temporizador = null;

export async function ejecutarRevision() {
  if (estado.enEjecucion) {
    const err = new Error('Ya hay una revisión en curso. Espera unos segundos.');
    err.status = 409;
    throw err;
  }
  estado.enEjecucion = true;
  const inicio = new Date().toISOString();
  try {
    const resultado = await revisar();
    estado.ultimaEjecucion = { ok: true, inicio, fin: new Date().toISOString(), resultado };
    return resultado;
  } catch (error) {
    estado.ultimaEjecucion = { ok: false, inicio, fin: new Date().toISOString(), error: error.message || 'Error desconocido' };
    throw error;
  } finally {
    estado.enEjecucion = false;
  }
}

// Llamado desde server.js (no desde app.js, para que las pruebas no
// arranquen temporizadores). AUTOMATIZACION_MIN=0 la desactiva.
export function iniciarAutomatizacion(minutos = Number(process.env.AUTOMATIZACION_MIN ?? 60)) {
  detenerAutomatizacion();
  if (!Number.isFinite(minutos) || minutos <= 0) return estado;

  estado.activa = true;
  estado.intervaloMin = minutos;
  const programar = (ms) => {
    estado.proximaEjecucion = new Date(Date.now() + ms).toISOString();
    temporizador = setTimeout(async () => {
      try {
        const r = await ejecutarRevision();
        console.log(` Automatizacion: ${r.alertasCreadas} alertas nuevas, ${r.alertasCerradas} cerradas.`);
      } catch (error) {
        console.error(` Automatizacion: la revision fallo (${error.message}).`);
      }
      programar(minutos * 60000);
    }, ms);
    temporizador.unref?.();
  };
  programar(15000); // primera revision poco despues de arrancar
  return estado;
}

export function detenerAutomatizacion() {
  if (temporizador) clearTimeout(temporizador);
  temporizador = null;
  estado.activa = false;
  estado.proximaEjecucion = null;
}

// ------------------------------------------------------------------
// 4. CONTROLADORES HTTP (solo administrador)
// ------------------------------------------------------------------

// GET /api/automatizacion/resumen
export const resumen = async (req, res, next) => {
  try {
    const [vencimientos, alertas, conductores, vehiculos, tipos] = await Promise.all([
      calcularVencimientos(),
      leer('alertas'),
      leer('conductor', 'id_conductor, nombre, apellido'),
      leer('vehiculos', 'id_vehiculo, placa'),
      leer('tipos_alerta', 'id_tipo_alerta, nombre_tipo')
    ]);
    const cuenta = (filtro) => vencimientos.filter(filtro).length;
    const abiertas = alertas.filter((a) => !a.estado_resuelta);

    // Lista de alertas abiertas para la pestaña "Alertas abiertas":
    // primero las de mayor prioridad y, dentro de ellas, la fecha más cercana.
    const conductorPorId = new Map(conductores.map((c) => [String(c.id_conductor), c]));
    const vehiculoPorId = new Map(vehiculos.map((v) => [String(v.id_vehiculo), v]));
    const tipoPorId = new Map(tipos.map((t) => [String(t.id_tipo_alerta), t.nombre_tipo]));
    const hoy = hoyEnBogota();
    const listaAlertas = abiertas
      .map((a) => {
        const conductor = conductorPorId.get(String(a.id_usuario_destino));
        const vehiculo = vehiculoPorId.get(String(a.id_vehiculo_relacionado));
        const fecha = soloFecha(a.fecha_limite);
        return {
          id: a.id_alerta,
          tipo: tipoPorId.get(String(a.id_tipo_alerta)) ?? 'Alerta',
          descripcion: a.descripcion,
          destinatario: conductor ? nombreCompleto(conductor) : vehiculo ? `Vehículo ${placa(vehiculo)}` : 'Administrador',
          fecha,
          dias: fecha ? diasEntre(hoy, fecha) : null,
          prioridad: a.prioridad ?? 1,
          automatica: String(a.tipo_alerta ?? '').startsWith(PREFIJO)
        };
      })
      .sort((a, b) => b.prioridad - a.prioridad || String(a.fecha ?? '9999').localeCompare(String(b.fecha ?? '9999')));

    return res.json({
      automatizacion: { ...estado },
      conteos: {
        vencidos: cuenta((v) => v.estado === 'vencido'),
        documentosVencidos: cuenta((v) => v.tipo === 'documento' && v.estado === 'vencido'),
        licenciasVencidas: cuenta((v) => v.tipo === 'licencia' && v.estado === 'vencido'),
        mantenimientosAtrasados: cuenta((v) => v.tipo === 'mantenimiento' && v.estado === 'vencido'),
        porVencer: cuenta((v) => v.estado !== 'vencido'),
        criticos: cuenta((v) => v.estado === 'critico'),
        proximos: cuenta((v) => v.estado === 'pronto' || v.estado === 'aviso'),
        alertasAbiertas: abiertas.length,
        alertasUrgentes: abiertas.filter((a) => (a.prioridad ?? 0) >= 4).length
      },
      vencimientos: vencimientos.map(({ id_vehiculo: _v, id_destino: _d, ...v }) => v),
      alertas: listaAlertas
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/automatizacion/ejecutar
export const ejecutar = async (req, res, next) => {
  try {
    const resultado = await ejecutarRevision();
    return res.json({ success: true, resultado });
  } catch (error) {
    next(error);
  }
};

export { esTablaFaltante };
