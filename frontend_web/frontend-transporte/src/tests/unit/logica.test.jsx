import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api/api.js'
import Registro, { validarRegistro } from '../../components/Registro.jsx'
import Pagination from '../../components/ui/Pagination.jsx'
import { buildPayload, validateValues } from '../../lib/form.js'
import { compareValues, formatValue } from '../../lib/format.js'
import { guardarUsuario, leerUsuario, limpiarUsuario } from '../../lib/session.js'
import {
  errorContrasena,
  errorDocumento,
  fortaleza,
  limpiarDecimal,
  limpiarDocumento,
  limpiarNombre,
  limpiarTelefono,
  quitarMascara
} from '../../lib/validaciones.js'

// Igual que en components.test.jsx: el backend se simula y getErrorMessage
// / getFieldErrors siguen siendo los reales.
jest.mock('../../api/api.js', () => {
  const real = jest.requireActual('../../api/api.js')
  return {
    __esModule: true,
    ...real,
    default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() }
  }
})

beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
})

const registroValido = () => ({
  nombre: 'Laura',
  apellido: 'Gómez',
  tipo_documento: 'CC',
  numero_documento: '1023456789',
  telefono: '3101234567',
  correo: 'laura@dviaje.com',
  contrasena: 'ClaveSegura1',
  confirmar: 'ClaveSegura1'
})

// Rellena el formulario de registro en pantalla.
function llenarRegistro(datos = registroValido()) {
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: datos.nombre } })
  fireEvent.change(screen.getByLabelText('Apellido'), { target: { value: datos.apellido } })
  fireEvent.change(screen.getByLabelText('Número de documento'), { target: { value: datos.numero_documento } })
  fireEvent.change(screen.getByLabelText('Teléfono'), { target: { value: datos.telefono } })
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: datos.correo } })
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: datos.contrasena } })
  fireEvent.change(screen.getByLabelText('Repite la contraseña'), { target: { value: datos.confirmar } })
}

const crearCuenta = () => fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))

describe('Nivel 1: Pruebas Unitarias - Frontend (lógica y formularios)', () => {
  test('UT-12: validaciones debe limpiar nombres y teléfonos mientras se escribe', () => {
    expect(limpiarNombre('Ana2  María')).toBe('Ana María')
    expect(limpiarNombre(' Ana@')).toBe('Ana')
    expect(limpiarTelefono('+57 (300) abc-123')).toBe('+57 300 123')
    expect(limpiarTelefono('300+123')).toBe('300123')
  })

  test('UT-13: validaciones debe aplicar la regla del documento según su tipo', () => {
    expect(limpiarDocumento('10.23A4', 'CC')).toBe('10234')
    expect(limpiarDocumento('ab-123 45', 'PA')).toBe('AB12345')
    expect(errorDocumento('1023456789', 'CC')).toBeNull()
    expect(errorDocumento('1234', 'CC')).toMatch(/entre 5 y 15/)
    expect(errorDocumento('AB12345', 'PA')).toBeNull()
    expect(errorDocumento('AB12345', 'CC')).not.toBeNull()
  })

  test('UT-14: validaciones debe aplicar los límites de la contraseña (8 a 72)', () => {
    expect(errorContrasena('')).toBe('Escribe la contraseña.')
    expect(errorContrasena('A'.repeat(7))).toMatch(/al menos 8/)
    expect(errorContrasena('A'.repeat(8))).toBeNull()
    expect(errorContrasena('A'.repeat(72))).toBeNull()
    expect(errorContrasena('A'.repeat(73))).toMatch(/como máximo 72/)
  })

  test('UT-15: fortaleza debe calificar la contraseña como débil, aceptable o fuerte', () => {
    expect(fortaleza('')).toBeNull()
    expect(fortaleza('Ab1').nivel).toBe('debil')
    expect(fortaleza('abcdefgh').nivel).toBe('debil')
    expect(fortaleza('Abcdefg1')).toEqual({ nivel: 'media', texto: 'Aceptable' })
    expect(fortaleza('Abcdefgh123!').nivel).toBe('fuerte')
  })

  test('UT-16: validaciones debe aceptar la coma decimal y reemplazar los datos enmascarados', () => {
    expect(limpiarDecimal('1234,5')).toBe('1234.5')
    expect(limpiarDecimal('12.3.4x')).toBe('12.34')
    // Lo escrito sobre "••••6589" reemplaza a la máscara, no se mezcla con ella.
    expect(quitarMascara('••••65891', '••••6589')).toBe('1')
    expect(quitarMascara('••••658', '••••6589')).toBe('')
    expect(quitarMascara('123', '1')).toBe('123')
  })

  test('UT-17: validarRegistro debe aceptar datos válidos y señalar cada campo incorrecto', () => {
    expect(validarRegistro(registroValido())).toEqual({})

    const errores = validarRegistro({
      ...registroValido(),
      nombre: '',
      numero_documento: '12A',
      telefono: '123',
      correo: 'sin-arroba',
      contrasena: 'corta',
      confirmar: 'otra'
    })
    expect(Object.keys(errores).sort()).toEqual(
      ['confirmar', 'contrasena', 'correo', 'nombre', 'numero_documento', 'telefono'].sort()
    )
    expect(errores.nombre).toBe('Escribe tu nombre.')
  })

  test('UT-18: Registro debe mostrar "Las contraseñas no coinciden" y no llamar al backend', () => {
    render(<Registro onIrALogin={jest.fn()} onVolver={jest.fn()} />)
    llenarRegistro({ ...registroValido(), confirmar: 'OtraClave99' })
    crearCuenta()

    expect(screen.getByText('Las contraseñas no coinciden.')).toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()
  })

  test('UT-19: Registro debe filtrar letras del nombre y del teléfono al escribir', () => {
    render(<Registro onIrALogin={jest.fn()} onVolver={jest.fn()} />)

    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'L4ura' } })
    fireEvent.change(screen.getByLabelText('Teléfono'), { target: { value: '310abc1234567' } })

    expect(screen.getByLabelText('Nombre')).toHaveValue('Lura')
    expect(screen.getByLabelText('Teléfono')).toHaveValue('3101234567')
  })

  test('UT-20: Registro debe enviar la solicitud sin "confirmar" y mostrar que falta la aprobación', async () => {
    api.post.mockResolvedValue({ data: { message: 'Solicitud enviada.' } })
    render(<Registro onIrALogin={jest.fn()} onVolver={jest.fn()} />)
    llenarRegistro()
    crearCuenta()

    expect(await screen.findByText('Falta un paso: la aprobación.')).toBeInTheDocument()
    const { confirmar: _omitida, ...esperado } = registroValido()
    expect(api.post).toHaveBeenCalledWith('/auth/register', esperado)
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('confirmar')
  })

  test('UT-21: Registro debe mostrar el error 409 del servidor junto al campo correo', async () => {
    const mensaje = 'Ya existe una cuenta o una solicitud con ese correo.'
    api.post.mockRejectedValue({
      response: { status: 409, data: { error: mensaje, detalles: [{ campo: 'correo', mensaje }] } }
    })
    render(<Registro onIrALogin={jest.fn()} onVolver={jest.fn()} />)
    llenarRegistro()
    crearCuenta()

    await waitFor(() => expect(screen.getByLabelText('Correo')).toHaveAttribute('aria-invalid', 'true'))
    // Debajo del campo y en el aviso general.
    expect(document.getElementById('reg-correo-error')).toHaveTextContent(mensaje)
    expect(screen.getByRole('alert')).toHaveTextContent(mensaje)
  })

  test('UT-22: validateValues debe detectar obligatorios, números mínimos y valores repetidos', () => {
    const campos = [
      { name: 'placa', label: 'Placa', required: true, unique: true, format: 'placa' },
      { name: 'capacidad', label: 'Capacidad', type: 'number', min: 1, integer: true },
      { name: 'marca', label: 'Marca', required: true }
    ]
    const filas = [{ id_vehiculo: 1, placa: 'ABC123' }]

    const errores = validateValues(campos, { placa: 'abc123', capacidad: '0', marca: '' }, { filas, pk: 'id_vehiculo' })
    expect(errores.marca).toBe('Este campo es obligatorio.')
    expect(errores.capacidad).toBe('El valor mínimo es 1.')
    // "abc123" no pasa el formato de placa (minúsculas): ese error va primero.
    expect(errores.placa).toBeDefined()

    const repetida = validateValues(campos, { placa: 'ABC123', capacidad: '2', marca: 'Kia' }, { filas, pk: 'id_vehiculo' })
    expect(repetida.placa).toMatch(/Debe ser único/)

    // Al editar, la propia fila no cuenta como repetida.
    const editando = validateValues(campos, { placa: 'ABC123', capacidad: '2', marca: 'Kia' }, {
      filas,
      pk: 'id_vehiculo',
      fila: { id_vehiculo: 1 }
    })
    expect(editando).toEqual({})
  })

  test('UT-23: validateValues debe exigir que origen y destino sean distintos y las fechas en orden', () => {
    const campos = [
      { name: 'origen', label: 'Origen', required: true },
      { name: 'destino', label: 'Destino', required: true, distinctFrom: 'origen' },
      { name: 'fecha_salida', label: 'Salida', type: 'datetime', required: true },
      { name: 'fecha_llegada', label: 'Llegada', type: 'datetime', required: true, after: 'fecha_salida' }
    ]
    const errores = validateValues(campos, {
      origen: 'Bogotá',
      destino: ' bogotá ',
      fecha_salida: '2025-02-01T10:00',
      fecha_llegada: '2025-02-01T08:00'
    })
    expect(errores.destino).toBe('Debe ser distinto de «Origen».')
    expect(errores.fecha_llegada).toBe('No puede ser anterior a «Salida».')
  })

  test('UT-24: buildPayload debe convertir tipos y omitir automáticos, vacíos opcionales y enmascarados', () => {
    const campos = [
      { name: 'codigo', auto: true },
      { name: 'nombre', format: 'nombre', required: true },
      { name: 'capacidad', type: 'number' },
      { name: 'activo', type: 'checkbox' },
      { name: 'direccion' },
      { name: 'numero_documento', required: true },
      { name: 'correo', required: true }
    ]
    const payload = buildPayload(campos, {
      codigo: 'SVC-0001',
      nombre: '  Ana   María ',
      capacidad: '19',
      activo: 1,
      direccion: '',
      numero_documento: '••••5678',
      correo: ''
    })
    expect(payload).toEqual({ nombre: 'Ana María', capacidad: 19, activo: true, correo: '' })
  })

  test('UT-25: format debe mostrar fechas, booleanos y vacíos de forma legible', () => {
    expect(formatValue('2026-03-05', { type: 'date' })).toBe('05/03/2026')
    expect(formatValue(true)).toBe('Sí')
    expect(formatValue(false)).toBe('No')
    expect(formatValue(null)).toBe('—')
    expect(formatValue('')).toBe('—')
    expect(formatValue('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).toBe('—')
    expect(formatValue('x'.repeat(50))).toBe('x'.repeat(44) + '…')
  })

  test('UT-26: compareValues debe ordenar números, texto y dejar los vacíos al final', () => {
    expect([10, 2, 33].sort(compareValues)).toEqual([2, 10, 33])
    expect(['Bus 10', 'bus 2', 'Auto'].sort(compareValues)).toEqual(['Auto', 'bus 2', 'Bus 10'])
    expect(['b', null, 'a', ''].sort(compareValues)).toEqual(['a', 'b', null, ''])
  })

  test('UT-27: session debe guardar y borrar la copia local del usuario sin guardar el token', () => {
    const usuario = { correo: 'admin@dviaje.com', nombre: 'Ana', nivel_permiso: 3 }
    guardarUsuario(usuario)

    expect(leerUsuario()).toEqual(usuario)
    // El token vive solo en la cookie httpOnly: nunca en localStorage.
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/token/i)

    limpiarUsuario()
    expect(leerUsuario()).toBeNull()
  })

  test('UT-28: Pagination debe mostrar el rango visible y cambiar de página', () => {
    const onPagina = jest.fn()
    render(<Pagination pagina={2} tamano={10} total={45} etiqueta="vehículos" onPagina={onPagina} onTamano={jest.fn()} />)

    expect(screen.getByText(/Mostrando/)).toHaveTextContent('Mostrando 11–20 de 45 vehículos')
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }))
    expect(onPagina).toHaveBeenCalledWith(3)
    fireEvent.click(screen.getByRole('button', { name: 'Última página' }))
    expect(onPagina).toHaveBeenCalledWith(5)
  })
})
