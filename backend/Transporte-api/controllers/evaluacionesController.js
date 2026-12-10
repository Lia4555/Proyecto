// ============================================================
// EVALUACIONES DE SERVICIO
// ------------------------------------------------------------
//   GET  /api/evaluaciones                 (administrador) listado + resumen
//   GET  /api/evaluaciones/publica/:token  (cliente, sin sesion) datos del viaje
//   POST /api/evaluaciones/publica/:token  (cliente, sin sesion) responder
// Los enlaces los crea la automatizacion al finalizar cada servicio.
// Si la tabla aun no existe (sql/automatizacion-evaluaciones.sql), el
// listado responde vacio con migracionPendiente: true.
// ============================================================
import { z } from 'zod';
import { supabase } from '../config/supabase.js';
import { esTablaFaltante } from './automatizacionController.js';
import { completarServicios } from './reglasTablas.js';

const RE_TOKEN = /^[a-f0-9]{32,64}$/;

const nombreCompleto = (c) => [c?.nombre, c?.apellido].filter(Boolean).join(' ') || null;
// Para el cliente: "Diana T." (no se le muestra el apellido completo).
const nombreCorto = (c) => (c?.nombre ? `${c.nombre}${c.apellido ? ` ${c.apellido[0]}.` : ''}` : null);

const estadoDe = (e) =>
  e.respondida_en ? 'respondida' : Date.parse(e.vence_en) < Date.now() ? 'vencida' : 'pendiente';

const promedio = (filas, campo) => {
  const valores = filas.map((f) => f[campo]).filter((v) => typeof v === 'number');
  return valores.length ? Math.round((valores.reduce((a, b) => a + b, 0) / valores.length) * 100) / 100 : null;
};

// Origen de la web desde la que se abre el panel, para armar el enlace.
function origenWeb(req) {
  const origenesPermitidos = (process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const origen = req.get('origin');
  if (origen && origenesPermitidos.includes(origen)) return origen;
  return origenesPermitidos.find((o) => !/localhost|127\.0\.0\.1/.test(o)) ?? origenesPermitidos[0];
}

async function datosRelacionados(ids) {
  if (!ids.length) return { servicios: new Map(), conductores: new Map(), vehiculos: new Map() };
  const { data: servicios, error } = await supabase.from('servicios').select('*').in('id_servicio', ids);
  if (error) throw error;
  await completarServicios(servicios || []);

  const idsConductor = [...new Set((servicios || []).map((s) => s.id_conductor).filter(Boolean))];
  const idsVehiculo = [...new Set((servicios || []).map((s) => s.id_vehiculo).filter((v) => v != null))];
  const [conductores, vehiculos] = await Promise.all([
    idsConductor.length
      ? supabase.from('conductor').select('id_conductor, nombre, apellido').in('id_conductor', idsConductor)
      : { data: [] },
    idsVehiculo.length
      ? supabase.from('vehiculos').select('id_vehiculo, placa, marca, linea').in('id_vehiculo', idsVehiculo)
      : { data: [] }
  ]);
  if (conductores.error) throw conductores.error;
  if (vehiculos.error) throw vehiculos.error;

  return {
    servicios: new Map((servicios || []).map((s) => [String(s.id_servicio), s])),
    conductores: new Map((conductores.data || []).map((c) => [String(c.id_conductor), c])),
    vehiculos: new Map((vehiculos.data || []).map((v) => [String(v.id_vehiculo), v]))
  };
}

const resumenVacio = () => ({
  enviadas: 0,
  respondidas: 0,
  tasaRespuesta: 0,
  promedio: null,
  puntualidad: null,
  trato_conductor: null,
  estado_vehiculo: null,
  recomendarian: null,
  distribucion: [0, 0, 0, 0, 0],
  porConductor: []
});

// GET /api/evaluaciones
export const listar = async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('evaluaciones').select('*');
    if (error) {
      if (esTablaFaltante(error)) return res.json({ resumen: resumenVacio(), evaluaciones: [], migracionPendiente: true });
      throw error;
    }

    const filas = data || [];
    const rel = await datosRelacionados(filas.map((e) => e.id_servicio));
    const base = origenWeb(req);

    const evaluaciones = filas
      .map((e) => {
        const s = rel.servicios.get(String(e.id_servicio));
        const c = s ? rel.conductores.get(String(s.id_conductor)) : null;
        const estado = estadoDe(e);
        return {
          id_evaluacion: e.id_evaluacion,
          id_servicio: e.id_servicio,
          codigo_servicio: s?.codigo_servicio ?? null,
          ruta: s ? [s.origen, s.destino].filter(Boolean).join(' → ') || null : null,
          conductor: nombreCompleto(c) ?? 'Sin conductor',
          id_conductor: s?.id_conductor ?? null,
          fecha_salida: s?.fecha_salida ?? null,
          estado,
          calificacion: e.calificacion ?? null,
          puntualidad: e.puntualidad ?? null,
          trato_conductor: e.trato_conductor ?? null,
          estado_vehiculo: e.estado_vehiculo ?? null,
          recomendaria: e.recomendaria ?? null,
          comentario: e.comentario ?? null,
          respondida_en: e.respondida_en ?? null,
          enlace: estado === 'pendiente' ? `${base}/?evaluar=${e.token}` : null
        };
      })
      .sort((a, b) => String(b.fecha_salida ?? '').localeCompare(String(a.fecha_salida ?? '')));

    const respondidas = evaluaciones.filter((e) => e.estado === 'respondida');
    const porConductor = new Map();
    for (const e of respondidas) {
      const grupo = porConductor.get(e.id_conductor) ?? { id_conductor: e.id_conductor, conductor: e.conductor, notas: [] };
      grupo.notas.push(e.calificacion);
      porConductor.set(e.id_conductor, grupo);
    }

    const resumen = {
      ...resumenVacio(),
      enviadas: evaluaciones.length,
      respondidas: respondidas.length,
      tasaRespuesta: evaluaciones.length ? Math.round((respondidas.length / evaluaciones.length) * 100) : 0,
      promedio: promedio(respondidas, 'calificacion'),
      puntualidad: promedio(respondidas, 'puntualidad'),
      trato_conductor: promedio(respondidas, 'trato_conductor'),
      estado_vehiculo: promedio(respondidas, 'estado_vehiculo'),
      distribucion: [1, 2, 3, 4, 5].map((n) => respondidas.filter((e) => e.calificacion === n).length),
      porConductor: [...porConductor.values()]
        .map(({ notas, ...g }) => ({ ...g, cantidad: notas.length, promedio: notas.reduce((a, b) => a + b, 0) / notas.length }))
        .sort((a, b) => b.promedio - a.promedio)
    };
    const conOpinion = respondidas.filter((e) => typeof e.recomendaria === 'boolean');
    if (conOpinion.length) {
      resumen.recomendarian = Math.round((conOpinion.filter((e) => e.recomendaria).length / conOpinion.length) * 100);
    }

    return res.json({ resumen, evaluaciones, migracionPendiente: false });
  } catch (error) {
    next(error);
  }
};

// Busca la evaluacion de un enlace publico. Responde 404 si no sirve.
async function buscarPorToken(token, res) {
  if (!RE_TOKEN.test(String(token))) {
    res.status(404).json({ error: 'Este enlace de evaluación no es válido.' });
    return null;
  }
  const { data, error } = await supabase.from('evaluaciones').select('*').eq('token', token).maybeSingle();
  if (error) {
    if (esTablaFaltante(error)) {
      res.status(404).json({ error: 'Este enlace de evaluación no es válido.' });
      return null;
    }
    throw error;
  }
  if (!data) {
    res.status(404).json({ error: 'Este enlace de evaluación no es válido.' });
    return null;
  }
  return data;
}

// GET /api/evaluaciones/publica/:token
export const verPublica = async (req, res, next) => {
  try {
    const e = await buscarPorToken(req.params.token, res);
    if (!e) return undefined;

    const rel = await datosRelacionados([e.id_servicio]);
    const s = rel.servicios.get(String(e.id_servicio));
    const v = s ? rel.vehiculos.get(String(s.id_vehiculo)) : null;
    const estado = estadoDe(e);

    res.set('Cache-Control', 'no-store');
    return res.json({
      servicio: {
        codigo_servicio: s?.codigo_servicio ?? null,
        origen: s?.origen ?? null,
        destino: s?.destino ?? null,
        fecha_salida: s?.fecha_salida ?? null,
        conductor: s ? nombreCorto(rel.conductores.get(String(s.id_conductor))) : null,
        vehiculo: v ? [[v.marca, v.linea].filter(Boolean).join(' '), v.placa].filter(Boolean).join(' · ') : null
      },
      respondida: estado === 'respondida',
      vencida: estado === 'vencida',
      respuesta: e.respondida_en
        ? { calificacion: e.calificacion, respondida_en: e.respondida_en }
        : null
    });
  } catch (error) {
    next(error);
  }
};

const nota = z.number({ invalid_type_error: 'Debe ser un número del 1 al 5.' }).int().min(1, 'Mínimo 1.').max(5, 'Máximo 5.');

const esquemaRespuesta = z.object({
  calificacion: nota,
  puntualidad: nota.optional(),
  trato_conductor: nota.optional(),
  estado_vehiculo: nota.optional(),
  recomendaria: z.boolean().optional(),
  comentario: z.string().trim().max(500, 'El comentario admite como máximo 500 caracteres.').optional()
});

// POST /api/evaluaciones/publica/:token
export const responder = async (req, res, next) => {
  try {
    const e = await buscarPorToken(req.params.token, res);
    if (!e) return undefined;

    const estado = estadoDe(e);
    if (estado === 'respondida') return res.status(409).json({ error: 'Este viaje ya fue evaluado. ¡Gracias!' });
    if (estado === 'vencida') return res.status(410).json({ error: 'El plazo para evaluar este viaje terminó.' });

    const respuesta = esquemaRespuesta.parse(req.body ?? {});
    // Solo se actualiza si sigue sin responder (dos envios a la vez no se pisan).
    const { data, error } = await supabase
      .from('evaluaciones')
      .update({ ...respuesta, comentario: respuesta.comentario || null, respondida_en: new Date().toISOString() })
      .eq('id_evaluacion', e.id_evaluacion)
      .is('respondida_en', null)
      .select('id_evaluacion');
    if (error) throw error;
    if (!data?.length) return res.status(409).json({ error: 'Este viaje ya fue evaluado. ¡Gracias!' });

    return res.status(201).json({ success: true, message: '¡Gracias! Tu opinión nos ayuda a mejorar el servicio.' });
  } catch (error) {
    next(error);
  }
};
