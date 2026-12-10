// PRUEBAS UNITARIAS: estado de las cuentas, reglas de contraseña y
// opciones de la cookie de sesion.
// Tecnicas: tabla de decision (estadoCuenta) y valores limite (contraseña).
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { TIPOS_DOCUMENTO, esquemaContrasena, estadoCuenta } from '../../controllers/cuentasController.js';

describe('estadoCuenta (tabla de decision)', () => {
  test.each([
    [{ activo: true, aprobada_en: '2025-01-01' }, 'activa'],
    [{ activo: true, aprobada_en: null }, 'activa'],
    [{ activo: false, aprobada_en: '2025-01-01' }, 'desactivada'],
    [{ activo: false, aprobada_en: null }, 'pendiente'],
    [{ activo: false }, 'pendiente']
  ])('%O -> %s', (cuenta, esperado) => {
    expect(estadoCuenta(cuenta)).toBe(esperado);
  });
});

describe('esquemaContrasena (valores limite)', () => {
  // 7 y 73 caracteres quedan fuera; 8 y 72 son los limites validos.
  test.each([
    ['A'.repeat(7), false],
    ['A'.repeat(8), true],
    ['A'.repeat(72), true],
    ['A'.repeat(73), false]
  ])('una contraseña de %#-esimo caso (%j) -> valida: %s', (clave, esperado) => {
    expect(esquemaContrasena.safeParse(clave).success).toBe(esperado);
  });

  test('rechaza valores que no son texto con un mensaje claro', () => {
    const resultado = esquemaContrasena.safeParse(12345678);
    expect(resultado.success).toBe(false);
    expect(resultado.error.issues[0].message).toBe('La contraseña debe ser texto.');
  });

  test('sin contraseña pide que es obligatoria', () => {
    const resultado = esquemaContrasena.safeParse(undefined);
    expect(resultado.success).toBe(false);
    expect(resultado.error.issues[0].message).toBe('La contraseña es obligatoria.');
  });
});

describe('tipos de documento del registro', () => {
  test('solo admite CC, CE y PA', () => {
    expect(TIPOS_DOCUMENTO).toEqual(['CC', 'CE', 'PA']);
  });
});

describe('opciones de la cookie de sesion', () => {
  const entornoOriginal = { ...process.env };

  // config/cookies.js lee el entorno al cargarse: se importa de nuevo
  // con el entorno de cada caso.
  async function cookiesCon(entorno) {
    Object.assign(process.env, entorno);
    jest.resetModules();
    return import('../../config/cookies.js');
  }

  afterEach(() => {
    process.env.NODE_ENV = entornoOriginal.NODE_ENV;
    if (entornoOriginal.CROSS_SITE_COOKIES === undefined) delete process.env.CROSS_SITE_COOKIES;
    else process.env.CROSS_SITE_COOKIES = entornoOriginal.CROSS_SITE_COOKIES;
  });

  test('en desarrollo: httpOnly, SameSite=lax, sin secure y 8 horas de vida', async () => {
    const { cookieOptions } = await cookiesCon({ NODE_ENV: 'development', CROSS_SITE_COOKIES: 'false' });
    expect(cookieOptions).toMatchObject({ httpOnly: true, sameSite: 'lax', secure: false, path: '/' });
    expect(cookieOptions.maxAge).toBe(8 * 60 * 60 * 1000);
  });

  test('RNF004 en produccion la cookie es secure (solo HTTPS)', async () => {
    const { cookieOptions } = await cookiesCon({ NODE_ENV: 'production', CROSS_SITE_COOKIES: 'false' });
    expect(cookieOptions.secure).toBe(true);
    expect(cookieOptions.httpOnly).toBe(true);
  });

  test('con CROSS_SITE_COOKIES=true usa SameSite=none y secure', async () => {
    const { cookieOptions } = await cookiesCon({ NODE_ENV: 'development', CROSS_SITE_COOKIES: 'true' });
    expect(cookieOptions.sameSite).toBe('none');
    expect(cookieOptions.secure).toBe(true);
  });

  test('las opciones para borrar la cookie no llevan maxAge', async () => {
    const { clearCookieOptions } = await cookiesCon({ NODE_ENV: 'development', CROSS_SITE_COOKIES: 'false' });
    expect(clearCookieOptions).not.toHaveProperty('maxAge');
    expect(clearCookieOptions.httpOnly).toBe(true);
  });
});
