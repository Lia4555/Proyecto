import { Router } from 'express';
import { ejecutar, resumen } from '../controllers/automatizacionController.js';
import authMiddleware from '../middleware/authMiddleware.js';
import { soloAdmin } from '../middleware/permisos.js';

// Centro de control: vencimientos y alertas automaticas (solo administrador).
export const automatizacionRouter = Router();

automatizacionRouter.use(authMiddleware, soloAdmin);

automatizacionRouter.get('/resumen', resumen);
automatizacionRouter.post('/ejecutar', ejecutar);
