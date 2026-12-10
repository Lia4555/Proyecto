// PRUEBAS DE INTEGRACION: registro publico de conductores (RF001)
// Tecnicas: particion de equivalencia, valores limite y casos de seguridad.
//
// El registro admite 5 solicitudes por hora y por IP. Para que los casos
// no se estorben, cada peticion llega desde una IP distinta (la API confia
// en un proxy: toma la IP de X-Forwarded-For). El caso CP-RF001-25 usa
// una IP fija para comprobar justamente ese limite.
//
// "(pendiente)" + test.failing: describe el comportamiento CORRECTO que
// la API aun no cumple; cuando se corrija, la prueba fallara para
// recordar que hay que quitarle el .failing.
import { beforeEach, describe, expect, test } from '@jest/globals';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { cargarApp } from '../helpers/app.js';

const ctx = await cargarApp();
const { app, bd } = ctx;
beforeEach(() => ctx.reiniciar());

let ultimaIp = 0;
const ipNueva = () => `10.0.${Math.floor(++ultimaIp / 250)}.${(ultimaIp % 250) + 1}`;

const registrar = (cuerpo, ip = ipNueva()) =>
  request(app).post('/api/auth/register').set('X-Forwarded-For', ip).send(cuerpo);

const solicitud = (cambios = {}) => ({
  nombre: 'Laura',
  apellido: 'Gómez',
  tipo_documento: 'CC',
  numero_documento: '1023456789',
  telefono: '3101234567',
  correo: 'laura@dviaje.com',
  contrasena: 'ClaveSegura1',
  ...cambios
});

const cuenta = (correo) => bd.tablas.usuario.find((u) => u.correo === correo);
const ficha = (correo) => bd.tablas.conductor.find((c) => c.email === correo);
const camposConError = (res) => (res.body.detalles || []).map((d) => d.campo);

describe('RF001 · flujo principal', () => {
  test('CP-RF001-01 datos validos: 201, cuenta y ficha creadas apagadas', async () => {
    const res = await registrar(solicitud());

    expect(res.status).toBe(201);
    expect(res.body.message).toMatch(/administrador debe aprobar/);
    expect(cuenta('laura@dviaje.com')).toMatchObject({ activo: false, id_rol: 2 });
    expect(ficha('laura@dviaje.com')).toMatchObject({ activo: false, numero_documento: '1023456789' });
  });

  test('RNF003-01 la contraseña se guarda cifrada con bcrypt, nunca en texto plano', async () => {
    await registrar(solicitud());
    const guardada = cuenta('laura@dviaje.com').contrasena;

    expect(guardada).not.toBe('ClaveSegura1');
    expect(guardada).toMatch(/^\$2[aby]\$10\$/);
    expect(await bcrypt.compare('ClaveSegura1', guardada)).toBe(true);
  });

  test('CP-RF001-26 se ignoran id_rol y activo enviados por el cliente', async () => {
    const res = await registrar(solicitud({ id_rol: 1, activo: true, nivel_permiso: 3 }));

    expect(res.status).toBe(201);
    expect(cuenta('laura@dviaje.com')).toMatchObject({ activo: false, id_rol: 2 });
    expect(ficha('laura@dviaje.com')).toMatchObject({ activo: false, id_rol: 2 });
  });
});

describe('RF001 · nombre y apellido', () => {
  test('CP-RF001-02 un nombre con numeros responde 400 en el campo nombre', async () => {
    const res = await registrar(solicitud({ nombre: 'L4ura' }));
    expect(res.status).toBe(400);
    expect(camposConError(res)).toEqual(['nombre']);
  });

  test('CP-RF001-03 un apellido con simbolos responde 400 en el campo apellido', async () => {
    const res = await registrar(solicitud({ apellido: 'Gómez#' }));
    expect(res.status).toBe(400);
    expect(camposConError(res)).toEqual(['apellido']);
  });

  test('CP-RF001-04 un nombre de 1 caracter (minimo 2) responde 400', async () => {
    const res = await registrar(solicitud({ nombre: 'L' }));
    expect(res.status).toBe(400);
    expect(camposConError(res)).toEqual(['nombre']);
  });

  test('CP-RF001-05 un nombre de 61 caracteres (maximo 60) responde 400', async () => {
    const res = await registrar(solicitud({ nombre: 'A'.repeat(61) }));
    expect(res.status).toBe(400);
    expect(camposConError(res)).toEqual(['nombre']);
  });

  test('CP-RF001-06 nombres compuestos con tildes, apostrofo y guion se aceptan y se limpian', async () => {
    const res = await registrar(solicitud({ nombre: '  María   José ', apellido: "O'Connor-Pérez" }));

    expect(res.status).toBe(201);
    expect(cuenta('laura@dviaje.com')).toMatchObject({ nombre: 'María José', apellido: "O'Connor-Pérez" });
  });

  test('CP-RF001-21 un <script> en el nombre se rechaza y no se guarda', async () => {
    const res = await registrar(solicitud({ nombre: '<script>alert(1)</script>' }));

    expect(res.status).toBe(400);
    expect(cuenta('laura@dviaje.com')).toBeUndefined();
    expect(ficha('laura@dviaje.com')).toBeUndefined();
  });
});

describe('RF001 · documento de identidad', () => {
  test('CP-RF001-07 un tipo de documento no permitido (TI) responde 400', async () => {
    const res = await registrar(solicitud({ tipo_documento: 'TI' }));
    expect(res.status).toBe(400);
    expect(camposConError(res)).toContain('tipo_documento');
  });

  test('CP-RF001-08 una cedula con letras responde 400', async () => {
    const res = await registrar(solicitud({ numero_documento: '10AB345' }));
    expect(res.status).toBe(400);
    expect(camposConError(res)).toEqual(['numero_documento']);
  });

  // Valores limite de la cedula: 5 a 15 digitos.
  test.each([
    ['09', '1234', 400],
    ['10', '12345', 201],
    ['11', '1234567890123456', 400]
  ])('CP-RF001-%s cedula %j -> %i', async (_caso, numero, esperado) => {
    const res = await registrar(solicitud({ numero_documento: numero }));
    expect(res.status).toBe(esperado);
  });

  test('CP-RF001-12 el pasaporte admite letras', async () => {
    const res = await registrar(solicitud({ tipo_documento: 'PA', numero_documento: 'AB123456' }));

    expect(res.status).toBe(201);
    expect(ficha('laura@dviaje.com').numero_documento).toBe('AB123456');
  });

  test('CP-RF001-13 un documento con puntos se acepta y se guarda sin ellos', async () => {
    const res = await registrar(solicitud({ numero_documento: '1.023.456.789' }));

    expect(res.status).toBe(201);
    expect(ficha('laura@dviaje.com').numero_documento).toBe('1023456789');
  });
});

describe('RF001 · telefono, correo y contraseña', () => {
  test('CP-RF001-14 un telefono con letras responde 400', async () => {
    const res = await registrar(solicitud({ telefono: '310abc4567' }));
    expect(res.status).toBe(400);
    expect(camposConError(res)).toEqual(['telefono']);
  });

  test('CP-RF001-15 un telefono de 6 digitos (minimo 7) responde 400', async () => {
    const res = await registrar(solicitud({ telefono: '310123' }));
    expect(res.status).toBe(400);
    expect(camposConError(res)).toEqual(['telefono']);
  });

  test('CP-RF001-16 un correo sin dominio responde 400', async () => {
    const res = await registrar(solicitud({ correo: 'laura@' }));
    expect(res.status).toBe(400);
    expect(camposConError(res)).toEqual(['correo']);
  });

  // Valores limite de la contraseña: 8 a 72 caracteres.
  test.each([
    ['17', 'Abc1234', 400],
    ['18', 'Abc12345', 201],
    ['19', 'A'.repeat(73), 400]
  ])('CP-RF001-%s contraseña de %j caracteres -> %i', async (_caso, clave, esperado) => {
    const res = await registrar(solicitud({ contrasena: clave }));
    expect(res.status).toBe(esperado);
  });

  test('CP-RF001-20 un cuerpo vacio responde 400 con un detalle por cada campo obligatorio', async () => {
    const res = await registrar({});

    expect(res.status).toBe(400);
    expect(camposConError(res).sort()).toEqual(
      ['apellido', 'contrasena', 'correo', 'nombre', 'numero_documento', 'telefono', 'tipo_documento'].sort()
    );
  });
});

describe('RF001 · duplicados', () => {
  test('CP-RF001-22 el mismo correo con otro documento responde 409', async () => {
    expect((await registrar(solicitud())).status).toBe(201);
    const res = await registrar(solicitud({ numero_documento: '1099999999' }));

    expect(res.status).toBe(409);
    expect(camposConError(res)).toEqual(['correo']);
  });

  // PENDIENTE: el registro compara el correo distinguiendo mayusculas,
  // asi que "LAURA@DVIAJE.COM" crea una segunda cuenta.
  test.failing('CP-RF001-23 el correo en mayusculas tambien cuenta como repetido (pendiente)', async () => {
    expect((await registrar(solicitud())).status).toBe(201);
    const res = await registrar(solicitud({ correo: 'LAURA@DVIAJE.COM', numero_documento: '1099999999' }));

    expect(res.status).toBe(409);
  });

  test('CP-RF001-24 el mismo documento con otro correo responde 409', async () => {
    // Documento de un conductor que ya existe en los datos de prueba.
    const res = await registrar(solicitud({ numero_documento: '1012345678', correo: 'otra@dviaje.com' }));

    expect(res.status).toBe(409);
    expect(camposConError(res)).toEqual(['numero_documento']);
  });
});

describe('RF001 · seguridad e integridad', () => {
  test('CP-RF001-25 la 6.ª solicitud seguida desde la misma IP responde 429 con Retry-After', async () => {
    const ip = '203.0.113.25';
    for (let i = 1; i <= 5; i++) {
      const res = await registrar(solicitud({ correo: `solicitud${i}@dviaje.com`, numero_documento: `10000000${i}` }), ip);
      expect(res.status).toBe(201);
    }

    const sexta = await registrar(solicitud({ correo: 'solicitud6@dviaje.com', numero_documento: '100000006' }), ip);
    expect(sexta.status).toBe(429);
    expect(Number(sexta.headers['retry-after'])).toBeGreaterThan(0);
    expect(cuenta('solicitud6@dviaje.com')).toBeUndefined();
  });

  test('RNF009-01 si falla la creacion de la cuenta se borra la ficha (no queda huerfana)', async () => {
    bd.fallosAlEscribir.usuario = { code: 'XX000', message: 'fallo simulado al insertar la cuenta' };
    const res = await registrar(solicitud());

    expect(res.status).toBe(500);
    expect(ficha('laura@dviaje.com')).toBeUndefined();
    expect(cuenta('laura@dviaje.com')).toBeUndefined();
  });
});
