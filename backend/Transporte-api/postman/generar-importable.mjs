// ============================================================
// Genera la coleccion de Postman lista para IMPORTAR (formato v2.1)
// a partir de las peticiones en YAML de postman/collections.
//
//   node postman/generar-importable.mjs
//
// Crea en postman/importar/:
//   DViaje-API.postman_collection.json        (todas las rutas)
//   DViaje-servidor.postman_environment.json  (Postman en el servidor: localhost:3000)
//   DViaje-remoto.postman_environment.json    (Postman en otro PC: IP publica)
// ============================================================
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const raiz = fileURLToPath(new URL('.', import.meta.url));
const carpetaYaml = join(raiz, 'collections');
const salida = join(raiz, 'importar');

const IP_PUBLICA = '52.22.207.110';
const CORREO_ADMIN = 'liarcila@gmail.com';

const leerYaml = (ruta) => yaml.load(readFileSync(ruta, 'utf8'));

const AUTH_BEARER = { type: 'bearer', bearer: [{ key: 'token', value: '{{auth_token}}', type: 'string' }] };
const SIN_AUTH = { type: 'noauth' };

// URL de Postman a partir de "{{baseUrl}}/ruta?x=1".
function url(texto) {
  const [ruta, consulta] = texto.split('?');
  const resultado = { raw: texto, host: ['{{baseUrl}}'], path: ruta.replace('{{baseUrl}}', '').split('/').filter(Boolean) };
  if (consulta) {
    resultado.query = consulta.split('&').map((par) => {
      const [key, value = ''] = par.split('=');
      return { key, value };
    });
  }
  return resultado;
}

function peticion({ nombre, metodo, ruta, cuerpo, auth = 'bearer', cabeceras = {}, descripcion, scriptRespuesta }) {
  const item = {
    name: nombre,
    request: {
      method: metodo,
      header: Object.entries(cabeceras).map(([key, value]) => ({ key, value })),
      url: url(ruta),
      auth: auth === 'bearer' ? AUTH_BEARER : SIN_AUTH
    }
  };
  if (descripcion) item.request.description = descripcion;
  if (cuerpo !== undefined) {
    item.request.body = {
      mode: 'raw',
      raw: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo, null, 2),
      options: { raw: { language: 'json' } }
    };
  }
  if (scriptRespuesta) {
    item.event = [{ listen: 'test', script: { type: 'text/javascript', exec: scriptRespuesta.split('\n') } }];
  }
  return item;
}

// ---- 1. Peticiones existentes (YAML) -----------------------------------
function desdeYaml(carpeta) {
  const items = [];
  for (const archivo of readdirSync(carpeta)) {
    if (!archivo.endsWith('.request.yaml')) continue;
    const r = leerYaml(join(carpeta, archivo));
    const despues = (r.scripts || []).find((s) => s.type === 'afterResponse');
    items.push({
      orden: r.order ?? 0,
      item: peticion({
        nombre: archivo.replace('.request.yaml', ''),
        metodo: r.method,
        ruta: r.url,
        cuerpo: r.body?.type === 'json' ? r.body.content : undefined,
        auth: r.auth?.type === 'noauth' ? 'noauth' : 'bearer',
        cabeceras: r.headers || {},
        descripcion: r.description,
        scriptRespuesta: despues?.code
      })
    });
  }
  return items.sort((a, b) => a.orden - b.orden).map((x) => x.item);
}

const carpetas = readdirSync(carpetaYaml)
  .filter((n) => statSync(join(carpetaYaml, n)).isDirectory())
  .sort((a, b) => (a === 'USUARIO' ? -1 : b === 'USUARIO' ? 1 : a.localeCompare(b, 'es')))
  .map((n) => ({ name: n, item: desdeYaml(join(carpetaYaml, n)) }))
  .filter((c) => c.item.length);

// ---- 2. Rutas que no tenian peticion en YAML ----------------------------
const TOKEN_EVALUACION = 'pega-aqui-el-token-del-enlace';

carpetas.push(
  {
    name: 'CENTRO DE CONTROL',
    item: [
      peticion({
        nombre: 'Resumen (vencimientos y alertas)',
        metodo: 'GET',
        ruta: '{{baseUrl}}/automatizacion/resumen',
        descripcion: 'Documentos, licencias y mantenimientos que vencen en los próximos 30 días, conteos y estado de la revisión automática. Solo administrador.'
      }),
      peticion({
        nombre: 'Revisar ahora',
        metodo: 'POST',
        ruta: '{{baseUrl}}/automatizacion/ejecutar',
        descripcion: 'Ejecuta la revisión al momento: crea, actualiza y cierra alertas, marca documentos vencidos, finaliza servicios con llegada registrada y crea enlaces de evaluación. Solo administrador.'
      })
    ]
  },
  {
    name: 'EVALUACIONES',
    item: [
      peticion({
        nombre: 'Listar evaluaciones y resumen',
        metodo: 'GET',
        ruta: '{{baseUrl}}/evaluaciones',
        descripcion: 'Listado de evaluaciones con promedios por conductor. Solo administrador.'
      }),
      peticion({
        nombre: 'Ver enlace público (cliente)',
        metodo: 'GET',
        ruta: `{{baseUrl}}/evaluaciones/publica/${TOKEN_EVALUACION}`,
        auth: 'noauth',
        descripcion: 'Lo que ve el cliente al abrir su enlace. No requiere sesión. Copia el token del campo "enlace" del listado.'
      }),
      peticion({
        nombre: 'Responder evaluación (cliente)',
        metodo: 'POST',
        ruta: `{{baseUrl}}/evaluaciones/publica/${TOKEN_EVALUACION}`,
        auth: 'noauth',
        cuerpo: { calificacion: 5, puntualidad: 5, trato_conductor: 5, estado_vehiculo: 4, recomendaria: true, comentario: 'Muy buen servicio.' },
        descripcion: 'Calificaciones de 1 a 5. Solo calificacion es obligatoria. Un enlace solo se puede responder una vez.'
      })
    ]
  },
  {
    name: 'REPORTES',
    item: [
      peticion({
        nombre: 'Reporte semanal de servicios (Excel)',
        metodo: 'GET',
        ruta: '{{baseUrl}}/reportes/servicios-semanal?desde=2026-11-30',
        descripcion: 'Descarga un Excel. "desde" es el lunes de la semana (AAAA-MM-DD). En Postman usa "Send and Download". Solo administrador.'
      })
    ]
  },
  {
    name: 'MI PERFIL',
    item: [
      peticion({ nombre: 'Quién soy (sesión actual)', metodo: 'GET', ruta: '{{baseUrl}}/auth/me' }),
      peticion({ nombre: 'Ver mi foto', metodo: 'GET', ruta: '{{baseUrl}}/perfil/foto' }),
      peticion({
        nombre: 'Cambiar mi contraseña',
        metodo: 'PUT',
        ruta: '{{baseUrl}}/perfil/contrasena',
        cuerpo: { actual: '{{contrasena}}', nueva: 'NuevaClave123' }
      }),
      peticion({ nombre: 'Cerrar sesión', metodo: 'POST', ruta: '{{baseUrl}}/auth/logout', auth: 'noauth' })
    ]
  }
);

const coleccion = {
  info: {
    name: "D' VIAJE · API",
    description:
      '1. Elige el entorno **DViaje · servidor** (o **DViaje · remoto**).\n' +
      '2. Escribe tu contraseña en la variable `contrasena` del entorno.\n' +
      '3. Ejecuta **USUARIO › Admin login**: guarda el token en `auth_token` y todas las demás peticiones lo usan solas (dura 8 horas).',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
  },
  auth: AUTH_BEARER,
  item: carpetas
};

const entorno = (nombre, baseUrl) => ({
  name: nombre,
  values: [
    { key: 'baseUrl', value: baseUrl, type: 'default', enabled: true },
    { key: 'correo', value: CORREO_ADMIN, type: 'default', enabled: true },
    { key: 'contrasena', value: '', type: 'secret', enabled: true },
    { key: 'auth_token', value: '', type: 'secret', enabled: true },
    { key: 'id_cuenta', value: 'pega-aqui-el-id_usuario', type: 'default', enabled: true }
  ],
  _postman_variable_scope: 'environment'
});

mkdirSync(salida, { recursive: true });
const escribir = (archivo, datos) => writeFileSync(join(salida, archivo), `${JSON.stringify(datos, null, 2)}\n`);
escribir('DViaje-API.postman_collection.json', coleccion);
escribir('DViaje-servidor.postman_environment.json', entorno('DViaje · servidor', 'http://localhost:3000/api'));
escribir('DViaje-remoto.postman_environment.json', entorno('DViaje · remoto', `http://${IP_PUBLICA}:5173/api`));

const total = carpetas.reduce((n, c) => n + c.item.length, 0);
console.log(`${basename(salida)}/: ${carpetas.length} carpetas, ${total} peticiones.`);
