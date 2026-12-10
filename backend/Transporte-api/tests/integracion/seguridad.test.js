// PRUEBAS DE INTEGRACION: requisitos de seguridad
// (RF002 inicio de sesion, RF030 cierre de sesion y RNF004/013/015/016/017).
// Tecnica: caja negra sobre la API HTTP (Supertest) con la base en memoria.
//
// Las pruebas marcadas "(pendiente)" usan test.failing: describen el
// comportamiento CORRECTO, que la API todavia no cumple. Mientras el
// defecto exista, Jest las da por buenas; cuando se corrija, fallaran
// para recordar que hay que quitarles el .failing.
import { beforeEach, describe, expect, test } from '@jest/globals';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { AUTH, bearer, cargarApp } from '../helpers/app.js';
import { CLAVES, IDS } from '../helpers/datos.js';

const ctx = await cargarApp();
const { app, bd } = ctx;
beforeEach(() => ctx.reiniciar());

const FRONTEND = 'http://localhost:5173';

const login = (correo, contrasena, cabeceras = {}) =>
  request(app).post('/api/auth/login').set(cabeceras).send({ correo, contrasena });

const cookieDeSesion = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith('token=')) || '';

const tokenDeLaCookie = (res) => /^token=([^;]+)/.exec(cookieDeSesion(res))?.[1];

// Ejecuta una prueba con NODE_ENV cambiado y lo restaura siempre.
async function conEntorno(nodeEnv, fn) {
  const anterior = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    return await fn();
  } finally {
    process.env.NODE_ENV = anterior;
  }
}

describe('RF002 · inicio de sesion', () => {
  test('CP-RF002-01 la cookie del administrador es HttpOnly, SameSite=Lax y el token no va en el JSON', async () => {
    const res = await login('admin@dviaje.com', CLAVES.admin);

    expect(res.status).toBe(200);
    const cookie = cookieDeSesion(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(res.body).not.toHaveProperty('token');
    expect(JSON.stringify(res.body)).not.toContain(tokenDeLaCookie(res));
  });

  test('CP-RF002-02 el conductor entra con su rol y el UUID de su ficha', async () => {
    const res = await login('conductor1@dviaje.com', CLAVES.conductor);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      rol: 'Conductor',
      nivel_permiso: 2,
      id_conductor: IDS.fichaConductor1
    });
  });

  test('CP-RF002-06 una cuenta pendiente con clave erronea recibe 401 generico (no revela que esta pendiente)', async () => {
    const pendiente = await login('pendiente@dviaje.com', 'clave-equivocada');
    const otraCuenta = await login('admin@dviaje.com', 'clave-equivocada');

    expect(pendiente.status).toBe(401);
    expect(pendiente.body.error).toBe(otraCuenta.body.error);
    expect(pendiente.body.error).not.toMatch(/activa|aprob|pendiente/i);
  });

  test('el token emitido caduca a las 8 horas', async () => {
    const res = await login('admin@dviaje.com', CLAVES.admin);
    const datos = jwt.decode(tokenDeLaCookie(res));

    expect(datos.exp - datos.iat).toBe(8 * 60 * 60);
  });
});

describe('RF030 · cierre de sesion', () => {
  test('CP-RF030-01 el logout expira la cookie "token" manteniendo HttpOnly', async () => {
    const res = await request(app).post('/api/auth/logout');
    const cookie = cookieDeSesion(res);

    expect(res.status).toBe(200);
    expect(cookie).toMatch(/^token=;/);
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(cookie).toMatch(/HttpOnly/i);
  });

  test('CP-RF030-03 una ruta protegida sin sesion responde 401 con mensaje claro', async () => {
    const res = await request(app).get('/api/servicios');

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('No hay sesion activa. Inicia sesion.');
  });

  // PENDIENTE: el JWT no se revoca al cerrar sesion; un token copiado
  // sigue valido hasta que caduca (8 h). Ver analisis de seguridad.
  test.failing('CP-RF030-02 un token copiado deja de servir despues del logout (pendiente)', async () => {
    const entrada = await login('admin@dviaje.com', CLAVES.admin);
    const token = tokenDeLaCookie(entrada);

    await request(app).post('/api/auth/logout').set('Cookie', `token=${token}`);
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(401);
  });
});

describe('RNF004 · cookies y HTTPS en produccion', () => {
  test('CP-RNF004-01 en produccion se envia Strict-Transport-Security', async () => {
    const res = await conEntorno('production', () => request(app).get('/health'));
    expect(res.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
  });

  test('fuera de produccion no se envia HSTS', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['strict-transport-security']).toBeUndefined();
  });
});

describe('RNF013 · manejo de errores', () => {
  test('CP-RNF013-02 un JSON mal formado responde 400 en JSON', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"correo": "admin@dviaje.com",');

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.error).toEqual(expect.any(String));
  });

  test('CP-RNF013-03 un cuerpo de ~200 KB responde 413 con mensaje claro', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ correo: 'x'.repeat(200 * 1024), contrasena: 'x' });

    expect(res.status).toBe(413);
    expect(res.body.error).toBe('Los datos enviados son demasiado grandes.');
  });

  test('CP-RNF013-04 con la base de datos caida una consulta responde 503 sin detalles internos', async () => {
    bd.fallos.servicios = { message: 'TypeError: fetch failed (supabase.falso.local:443)' };
    const res = await request(app).get('/api/servicios').set('Authorization', AUTH.admin());

    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/base de datos/);
    expect(JSON.stringify(res.body)).not.toMatch(/fetch failed|supabase|TypeError/i);
  });
});

describe('RNF015 · JWT', () => {
  test('CP-RNF015-01 un token firmado con otro secreto responde 401', async () => {
    const falso = jwt.sign({ id_usuario: IDS.admin }, 'otro-secreto', { expiresIn: '1h' });
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${falso}`);
    expect(res.status).toBe(401);
  });

  test('un token con un id_usuario que no es UUID responde 401', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', bearer("1' OR '1'='1"));
    expect(res.status).toBe(401);
  });

  test('un token de una cuenta que ya no existe responde 401', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', bearer('99999999-9999-4999-8999-999999999999'));
    expect(res.status).toBe(401);
  });

  test('una cabecera Authorization sin "Bearer " se ignora (401)', async () => {
    const token = AUTH.admin().slice('Bearer '.length);
    const res = await request(app).get('/api/auth/me').set('Authorization', token);
    expect(res.status).toBe(401);
  });
});

describe('RNF016 · cabeceras, CORS e inyeccion', () => {
  test('CP-RNF016-03 una ruta de la API lleva CSP restrictiva y no se guarda en cache', async () => {
    const res = await request(app).get('/api/auth/me');

    expect(res.headers['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  test('CP-RNF016-02 CORS permite credenciales al frontend configurado', async () => {
    const res = await request(app).get('/health').set('Origin', FRONTEND);

    expect(res.headers['access-control-allow-origin']).toBe(FRONTEND);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  test('CP-RNF016-01 un origen no permitido no recibe Access-Control-Allow-Origin', async () => {
    const res = await request(app).get('/health').set('Origin', 'https://sitio-malicioso.com');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('CP-RNF016-04 una inyeccion SQL en el correo del login responde 401', async () => {
    const res = await login("admin@dviaje.com' OR '1'='1' --", 'cualquiera');

    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  test('las observaciones con HTML se guardan como texto, sin ejecutarse en el servidor', async () => {
    const html = '<script>alert("xss")</script>';
    const res = await request(app)
      .put('/api/servicios/1')
      .set('Authorization', AUTH.conductor1())
      .send({ observaciones: html });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(bd.tablas.servicios.find((s) => s.id_servicio === 1).observaciones).toBe(html);
  });
});

describe('RNF017 · privacidad', () => {
  test('CP-RNF017-02 ninguna cuenta del listado trae la contraseña ni un hash', async () => {
    const res = await request(app).get('/api/cuentas').set('Authorization', AUTH.admin());

    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    for (const cuenta of res.body) expect(cuenta).not.toHaveProperty('contrasena');
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
  });

  test('el conductor ve su licencia enmascarada', async () => {
    const res = await request(app).get('/api/conductor').set('Authorization', AUTH.conductor1());

    expect(res.status).toBe(200);
    expect(res.body[0].licencia_conduccion).toBe('••••5432');
    expect(JSON.stringify(res.body)).not.toContain('LIC98765432');
  });
});
