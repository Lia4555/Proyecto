// PRUEBAS UNITARIAS: esquemas del resto de tablas
// (schemas/genericSchema.js). Complementa esquemas.test.js.
// Tecnica: particion de equivalencia (un valor valido y uno invalido
// por regla) y valores limite.
import { describe, expect, test } from '@jest/globals';
import { schemas } from '../../schemas/genericSchema.js';

const UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const valido = (tabla, datos) => schemas[tabla].safeParse(datos).success;

const conductorValido = () => ({
  nombre: 'Carlos',
  apellido: 'Pérez',
  tipo_documento: 'CC',
  numero_documento: '1012345678',
  email: 'carlos@dviaje.com',
  telefono: '3001234567',
  fecha_nacimiento: '1990-05-01',
  licencia_conduccion: 'LIC123456',
  categoria_licencia: 'C2',
  fecha_expedicion_licencia: '2020-01-15',
  fecha_vencimiento_licencia: '2030-01-15',
  id_rol: 2
});

const reservaValida = () => ({
  asiento_asignado: '12A',
  clase_viaje: 1,
  precio_pagado: 85000,
  id_cliente: UUID
});

const mantenimientoValido = () => ({
  fecha_mantenimiento: '2025-02-10',
  tipo_mantenimiento: 'Preventivo',
  costo: 250000,
  id_vehiculo: 1
});

const documentoValido = () => ({
  numero_documento: 'SOAT-123',
  tipo_documento_legal: 'SOAT',
  fecha_expedicion: '2025-01-01',
  fecha_vencimiento: '2026-01-01',
  id_vehiculo: 1,
  id_tipo_documento: 1
});

const servicioValido = () => ({
  fecha_salida: '2025-02-01T13:00:00+00:00',
  fecha_llegada_estimada: '2025-02-01T19:00:00+00:00',
  numero_pasajeros: 10,
  precio_total: 350000,
  id_conductor: UUID,
  id_vehiculo: 1,
  id_estado: 1,
  origen: 'Bogotá',
  destino: 'Medellín'
});

describe('esquema de conductor', () => {
  test('acepta un conductor completo', () => {
    expect(valido('conductor', conductorValido())).toBe(true);
  });

  test('acepta la fecha de nacimiento como fecha o como fecha con zona horaria', () => {
    expect(valido('conductor', { ...conductorValido(), fecha_nacimiento: '1990-05-01' })).toBe(true);
    expect(valido('conductor', { ...conductorValido(), fecha_nacimiento: '1990-05-01T00:00:00+00:00' })).toBe(true);
  });

  test.each([
    ['email', 'no-es-correo'],
    ['telefono', '123'],
    ['nombre', 'C4rlos'],
    ['categoria_licencia', 'C1234X']
  ])('rechaza %s = %j', (campo, valor) => {
    expect(valido('conductor', { ...conductorValido(), [campo]: valor })).toBe(false);
  });
});

describe('esquema de cliente', () => {
  test('el telefono es opcional, pero si llega debe ser valido', () => {
    const cliente = {
      nombre: 'Laura',
      apellido: 'Gómez',
      tipo_documento: 'CC',
      numero_documento: '52123456',
      email: 'laura@correo.com'
    };
    expect(valido('cliente', cliente)).toBe(true);
    expect(valido('cliente', { ...cliente, telefono: '3104445566' })).toBe(true);
    expect(valido('cliente', { ...cliente, telefono: 'abc' })).toBe(false);
  });
});

describe('esquema de reservas', () => {
  test('pone el estado "Confirmada" por defecto y no exige servicio', () => {
    const datos = schemas.reservas.parse(reservaValida());
    expect(datos.estado_reserva).toBe('Confirmada');
    expect(datos.id_servicio).toBeUndefined();
  });

  test.each([
    ['precio_pagado', 0],
    ['asiento_asignado', 'AAAAAAAAAAA'],
    ['id_cliente', '123'],
    ['clase_viaje', 1.5]
  ])('rechaza %s = %j', (campo, valor) => {
    expect(valido('reservas', { ...reservaValida(), [campo]: valor })).toBe(false);
  });
});

describe('esquema de mantenimientos', () => {
  test('acepta un mantenimiento valido', () => {
    expect(valido('mantenimientos', mantenimientoValido())).toBe(true);
  });

  test.each([
    ['costo', 0],
    ['costo', -100],
    ['fecha_mantenimiento', '2025-02-30'],
    ['id_vehiculo', '1']
  ])('rechaza %s = %j', (campo, valor) => {
    expect(valido('mantenimientos', { ...mantenimientoValido(), [campo]: valor })).toBe(false);
  });
});

describe('esquema de documentos de vehiculo', () => {
  test('queda vigente por defecto', () => {
    expect(schemas.documentos_vehiculo.parse(documentoValido()).estado_vigente).toBe(true);
  });

  test('el archivo adjunto debe ser una URL', () => {
    expect(valido('documentos_vehiculo', { ...documentoValido(), archivo_url: 'https://archivos.dviaje.com/soat.pdf' })).toBe(true);
    expect(valido('documentos_vehiculo', { ...documentoValido(), archivo_url: 'soat.pdf' })).toBe(false);
  });

  test('exige la fecha de vencimiento', () => {
    const { fecha_vencimiento: _sinFecha, ...datos } = documentoValido();
    expect(valido('documentos_vehiculo', datos)).toBe(false);
  });
});

describe('esquema de historial de conductores', () => {
  const historial = () => ({ id_vehiculo: 1, id_conductor: UUID, fecha_asignacion: '2025-01-01' });

  test('la fecha de desasignacion puede ser null (asignacion vigente)', () => {
    expect(valido('historial_conductores', { ...historial(), fecha_desasignacion: null })).toBe(true);
  });

  test('el conductor debe ser un UUID', () => {
    expect(valido('historial_conductores', { ...historial(), id_conductor: '15' })).toBe(false);
  });
});

describe('esquemas de catalogos', () => {
  test.each([
    ['estados_servicio', { nombre_estado: 'X' }],
    ['tipos_vehiculo', { nombre_tipo: '' }],
    ['tipos_documentos', { nombre_tipo: 'SOAT', vigencia_meses: 0 }],
    ['destinos', { nombre_destino: 'Cali' }]
  ])('%s rechaza %O', (tabla, datos) => {
    expect(valido(tabla, datos)).toBe(false);
  });

  test('las clases de viaje tienen multiplicador 1 por defecto', () => {
    expect(schemas.clases_viaje.parse({ nombre_clase: 'Ejecutiva' }).multiplicador_precio).toBe(1);
  });

  test('los destinos nacen activos', () => {
    expect(schemas.destinos.parse({ nombre_destino: 'Cali', ciudad: 'Cali' }).activo).toBe(true);
  });

  test('los roles nacen con nivel de conductor (2)', () => {
    expect(schemas.roles.parse({ nombre_rol: 'Conductor' }).nivel_permiso).toBe(2);
  });
});

describe('esquema de servicios (fechas con zona horaria)', () => {
  test('acepta las fechas tal como las devuelve Postgres (+00:00)', () => {
    expect(valido('servicios', servicioValido())).toBe(true);
  });

  test('rechaza una fecha sin hora', () => {
    expect(valido('servicios', { ...servicioValido(), fecha_salida: '2025-02-01' })).toBe(false);
  });

  test('un origen de 1 caracter se rechaza', () => {
    expect(valido('servicios', { ...servicioValido(), origen: 'B' })).toBe(false);
  });
});
