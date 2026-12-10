-- ============================================================
-- Evaluaciones de servicio (enlace que recibe el cliente)
-- ------------------------------------------------------------
-- Ejecutar una sola vez en Supabase (SQL Editor). Mientras no se
-- ejecute, el Centro de control funciona igual y solo avisa de que
-- los enlaces de evaluación están en pausa.
-- ============================================================

CREATE TABLE IF NOT EXISTS evaluaciones (
  id_evaluacion   SERIAL PRIMARY KEY,
  id_servicio     INT NOT NULL UNIQUE REFERENCES servicios (id_servicio) ON DELETE CASCADE,
  token           VARCHAR(64) NOT NULL UNIQUE,
  creada_en       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  vence_en        TIMESTAMPTZ NOT NULL,
  respondida_en   TIMESTAMPTZ,
  calificacion    SMALLINT CHECK (calificacion BETWEEN 1 AND 5),
  puntualidad     SMALLINT CHECK (puntualidad BETWEEN 1 AND 5),
  trato_conductor SMALLINT CHECK (trato_conductor BETWEEN 1 AND 5),
  estado_vehiculo SMALLINT CHECK (estado_vehiculo BETWEEN 1 AND 5),
  recomendaria    BOOLEAN,
  comentario      VARCHAR(500)
);

-- El acceso es solo a traves de la API (clave de servicio): sin
-- politicas, la clave anonima no puede leer ni escribir la tabla.
ALTER TABLE evaluaciones ENABLE ROW LEVEL SECURITY;
