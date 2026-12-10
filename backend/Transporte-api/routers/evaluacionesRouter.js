import { Router } from 'express';
import { listar, responder, verPublica } from '../controllers/evaluacionesController.js';
import authMiddleware from '../middleware/authMiddleware.js';
import { limitarIntentos } from '../middleware/limitador.js';
import { soloAdmin } from '../middleware/permisos.js';

export const evaluacionesRouter = Router();

// Enlace publico que recibe el cliente: sin sesion, protegido por el
// token aleatorio del enlace y con pocos intentos por IP.
const limitePublico = limitarIntentos({
  maximo: 30,
  ventanaMs: 15 * 60 * 1000,
  mensaje: 'Demasiadas solicitudes de evaluación desde esta conexión.'
});
evaluacionesRouter.get('/publica/:token', limitePublico, verPublica);
evaluacionesRouter.post('/publica/:token', limitePublico, responder);

// Listado y resumen: solo el administrador.
evaluacionesRouter.get('/', authMiddleware, soloAdmin, listar);
