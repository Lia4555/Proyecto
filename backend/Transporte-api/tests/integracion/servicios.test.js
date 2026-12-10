// PRUEBAS DE INTEGRACION: ciclo de vida de los servicios
// (RF010 asignar, RF011 consultar, RF013 novedades, RF014 estados, RF021 reporte).
// Tecnica: caja negra sobre la API HTTP (Supertest) con la base en memoria.
//
// Los casos con test.todo son reglas de negocio que la API todavia no
// implementa: quedan listados para no perderlos de vista.
import { beforeEach, describe, expect, test } from '@jest/globals';
import request from 'supertest';
import { AUTH, cargarApp } from '../helpers/app.js';
import { IDS } from '../helpers/datos.js';

const ctx = await cargarApp();
const { app, bd } = ctx;
beforeEach(() => ctx.reiniciar());

const nuevoServicio = (cambios = {}) => ({
  fecha_salida: '2025-02-01T13:00:00+00:00',
  fecha_llegada_estimada: '2025-02-01T19:00:00+00:00',
  numero_pasajeros: 12,
  precio_total: 450000,
  id_conductor: IDS.fichaConductor2,
  id_vehiculo: 2,
  id_estado: 1,
  origen: 'Bogotá',
  destino: 'Tunja',
  ...cambios
});

const crear = (cuerpo, auth = AUTH.admin()) =>
  request(app).post('/api/servicios').set('Authorization', auth).send(cuerpo);

const editar = (ruta, cuerpo, auth) => request(app).put(ruta).set('Authorization', auth).send(cuerpo);

const servicio = (id) => bd.tablas.servicios.find((s) => s.id_servicio === id);
const vehiculo = (id) => bd.tablas.vehiculos.find((v) => v.id_vehiculo === id);

// "AAAA-MM-DD" de hoy en Bogota (UTC-5), igual que el reporte.
const hoyEnBogota = () => new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

const sumarDias = (fecha, dias) => {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

const pedirReporte = (desde, auth = AUTH.admin()) => {
  const peticion = request(app)
    .get('/api/reportes/servicios-semanal')
    .query({ desde })
    .buffer(true)
    .parse((res, callback) => {
      const partes = [];
      res.on('data', (p) => partes.push(p));
      res.on('end', () => callback(null, Buffer.concat(partes)));
    });
  return auth ? peticion.set('Authorization', auth) : peticion;
};

const errorJson = (res) => JSON.parse(res.body.toString()).error;

describe('RF010 · asignar servicios (administrador)', () => {
  test('CP-RF010-01 asignar un servicio a un conductor lo deja visible para ese conductor', async () => {
    const res = await crear(nuevoServicio());
    expect(res.status).toBe(201);

    const lista = await request(app).get('/api/servicios').set('Authorization', AUTH.conductor2());
    expect(lista.body.map((s) => s.codigo_servicio)).toContain(res.body.data.codigo_servicio);
    // Y no aparece para otro conductor.
    const otro = await request(app).get('/api/servicios').set('Authorization', AUTH.conductor1());
    expect(otro.body.map((s) => s.codigo_servicio)).not.toContain(res.body.data.codigo_servicio);
  });

  test('CP-RF010-07 una llave foranea inexistente (conductor) responde 400 con mensaje claro', async () => {
    bd.fallosAlEscribir.servicios = { code: '23503', message: 'violates foreign key constraint "servicios_id_conductor_fkey"' };
    const res = await crear(nuevoServicio({ id_conductor: '99999999-9999-4999-8999-999999999999' }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Referencia inválida: el id relacionado no existe.');
    expect(JSON.stringify(res.body)).not.toMatch(/fkey/);
  });

  test('un id_conductor que no es UUID responde 400 en ese campo', async () => {
    const res = await crear(nuevoServicio({ id_conductor: '15' }));

    expect(res.status).toBe(400);
    expect(res.body.detalles.map((d) => d.campo)).toContain('id_conductor');
  });

  test('sin origen responde 400 pidiendo escribirlo', async () => {
    const { origen: _sinOrigen, ...cuerpo } = nuevoServicio();
    const res = await crear(cuerpo);

    expect(res.status).toBe(400);
    expect(res.body.detalles).toEqual([{ campo: 'origen', mensaje: 'Escribe el origen del servicio.' }]);
  });

  test('origen y destino iguales sin importar mayusculas ni espacios responde 400', async () => {
    const res = await crear(nuevoServicio({ origen: 'Bogotá', destino: '  BOGOTÁ  ' }));

    expect(res.status).toBe(400);
    expect(res.body.detalles[0].campo).toBe('destino');
  });

  test('un codigo de servicio repetido responde 409', async () => {
    const res = await crear(nuevoServicio({ codigo_servicio: 'SVC-0001' }));

    expect(res.status).toBe(409);
    expect(res.body.detalles[0].campo).toBe('codigo_servicio');
  });

  test.todo('CP-RF010-04 un conductor con otro servicio en el mismo horario responde 409');
  test.todo('CP-RF010-05 un vehiculo con el SOAT vencido no se puede asignar (400)');
  test.todo('CP-RF010-06 un conductor con la licencia vencida no se puede asignar (400)');
  test.todo('CP-RF010-08 un conductor desactivado no se puede asignar (400)');
});

describe('RF011 · el conductor consulta y actualiza sus servicios', () => {
  test('CP-RF011-01 los servicios del conductor traen origen y destino en texto', async () => {
    const res = await request(app).get('/api/servicios').set('Authorization', AUTH.conductor1());

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ origen: 'Bogotá', destino: 'Medellín' });
  });

  test('CP-RF011-03 un conductor sin servicios recibe 200 con una lista vacia', async () => {
    bd.tablas.servicios = bd.tablas.servicios.filter((s) => s.id_conductor !== IDS.fichaConductor1);
    const res = await request(app).get('/api/servicios').set('Authorization', AUTH.conductor1());

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  test('CP-RF011-06 enviar solo el precio (campo prohibido) responde 400 y no cambia nada', async () => {
    const res = await editar('/api/servicios/1', { precio_total: 1 }, AUTH.conductor1());

    expect(res.status).toBe(400);
    expect(servicio(1).precio_total).toBe(500000);
  });

  test('CP-RF011-07 un estado que no es numero responde 400 en el campo id_estado', async () => {
    const res = await editar('/api/servicios/1', { id_estado: 'En ruta' }, AUTH.conductor1());

    expect(res.status).toBe(400);
    expect(res.body.detalles[0].campo).toBe('id_estado');
    expect(servicio(1).id_estado).toBe(3);
  });

  test('el conductor registra la hora real de llegada de su servicio', async () => {
    const llegada = '2025-01-07T19:45:00+00:00';
    const res = await editar('/api/servicios/1', { fecha_llegada_real: llegada }, AUTH.conductor1());

    expect(res.status).toBe(200);
    expect(servicio(1).fecha_llegada_real).toBe(llegada);
  });

  test('una fecha de llegada que no es fecha responde 400', async () => {
    const res = await editar('/api/servicios/1', { fecha_llegada_real: 'ayer en la tarde' }, AUTH.conductor1());

    expect(res.status).toBe(400);
    expect(res.body.detalles[0].campo).toBe('fecha_llegada_real');
  });
});

describe('RF013 · el conductor reporta novedades', () => {
  test('CP-RF013-01 una novedad en observaciones queda guardada en el servicio', async () => {
    const novedad = 'Pinchazo en la vía, 30 minutos de retraso.';
    const res = await editar('/api/servicios/1', { observaciones: novedad }, AUTH.conductor1());

    expect(res.status).toBe(200);
    expect(servicio(1).observaciones).toBe(novedad);
  });

  test('CP-RF013-02 reporta su vehiculo como no operativo', async () => {
    const res = await editar('/api/vehiculos/1', { estado_operativo: false }, AUTH.conductor1());

    expect(res.status).toBe(200);
    expect(vehiculo(1).estado_operativo).toBe(false);
  });

  test('CP-RF013-03 no puede reportar el vehiculo de otro conductor (404)', async () => {
    const res = await editar('/api/vehiculos/2', { estado_operativo: false }, AUTH.conductor1());

    expect(res.status).toBe(404);
    expect(vehiculo(2).estado_operativo).toBe(true);
  });

  test('CP-RF013-04 un estado operativo en texto ("no") responde 400', async () => {
    const res = await editar('/api/vehiculos/1', { estado_operativo: 'no' }, AUTH.conductor1());

    expect(res.status).toBe(400);
    expect(vehiculo(1).estado_operativo).toBe(true);
  });

  test('el conductor no puede cambiar la placa de su vehiculo', async () => {
    const res = await editar('/api/vehiculos/1', { placa: 'ZZZ999' }, AUTH.conductor1());

    expect(res.status).toBe(400);
    expect(vehiculo(1).placa).toBe('ABC123');
  });
});

describe('RF014 · el administrador cambia el estado de un servicio', () => {
  test('CP-RF014-01 el administrador cambia el estado y el servicio sigue en el listado', async () => {
    const res = await editar('/api/servicios/2', { id_estado: 2 }, AUTH.admin());
    expect(res.status).toBe(200);

    const lista = await request(app).get('/api/servicios').set('Authorization', AUTH.admin());
    expect(lista.body.find((s) => s.id_servicio === 2).id_estado).toBe(2);
  });

  test.todo('CP-RF014-02 solo el cliente o el administrador pueden cancelar (403 al conductor)');
  test.todo('CP-RF014-03 un servicio finalizado no se puede cancelar (400)');
});

describe('RF021 · reporte semanal (casos adicionales)', () => {
  test('CP-RF021-02 una fecha con formato DD/MM/AAAA responde 400 con mensaje claro', async () => {
    const res = await pedirReporte('06/01/2025');

    expect(res.status).toBe(400);
    expect(errorJson(res)).toMatch(/AAAA-MM-DD/);
  });

  test('CP-RF021-04 sin sesion responde 401', async () => {
    const res = await pedirReporte('2025-01-06', null);
    expect(res.status).toBe(401);
  });

  test('CP-RF021-06 una semana futura explica que todavia no ha empezado', async () => {
    const res = await pedirReporte(sumarDias(hoyEnBogota(), 14));

    expect(res.status).toBe(400);
    expect(errorJson(res)).toMatch(/todavía no ha empezado/);
  });

  test('CP-RF021-07 la semana en curso llega solo hasta hoy', async () => {
    const hoy = hoyEnBogota();
    const diaSemana = new Date(`${hoy}T00:00:00Z`).getUTCDay(); // 0 = domingo
    const lunes = sumarDias(hoy, -((diaSemana + 6) % 7));

    const res = await pedirReporte(lunes);

    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain(`reporte-servicios_${lunes}_a_${hoy}.xlsx`);
  });
});
