-- ============================================================================
-- FINCA ALCÁNTARA - Script de configuración y corrección en Supabase
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Tabla de configuración general (para guardar la tarifa por libra en la nube)
CREATE TABLE IF NOT EXISTS public.configuracion (
  clave TEXT PRIMARY KEY,
  valor_numerico NUMERIC(10, 2) NOT NULL,
  valor_texto TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.configuracion (clave, valor_numerico, valor_texto)
VALUES ('tarifa_por_libra', 3.50, 'Tarifa por libra de café cortada (L.)')
ON CONFLICT (clave) DO NOTHING;

-- 2. Tabla opcional de tarifas por semana (guarda la tarifa aplicada a una semana específica)
CREATE TABLE IF NOT EXISTS public.tarifas_semanales (
  semana_inicio DATE PRIMARY KEY,
  tarifa NUMERIC(10, 2) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Índices de rendimiento para consultas diarias, semanales e historial por trabajador
CREATE INDEX IF NOT EXISTS idx_cortes_diarios_fecha
  ON public.cortes_diarios (fecha);

CREATE INDEX IF NOT EXISTS idx_cortes_diarios_trabajador_fecha
  ON public.cortes_diarios (trabajador_id, fecha);

-- 4. Llave foránea con ON DELETE CASCADE para que al borrar un trabajador
-- también se limpien sus registros asociados de forma atómica
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_schema = 'public'
      AND table_name = 'cortes_diarios'
      AND constraint_type = 'FOREIGN KEY'
  ) THEN
    -- Si ya existe una FK, asegúrate de recrearla con ON DELETE CASCADE solo si conoces su nombre;
    -- este bloque intenta agregarla si aún no existe ninguna FK en trabajador_id.
    NULL;
  ELSE
    ALTER TABLE public.cortes_diarios
      ADD CONSTRAINT fk_cortes_trabajador
      FOREIGN KEY (trabajador_id)
      REFERENCES public.trabajadores (id)
      ON DELETE CASCADE;
  END IF;
END $$;

-- 5. Habilitar RLS y asegurar políticas completas (SELECT, INSERT, UPDATE, DELETE)
-- Nota: Como la app actualmente no usa login de Supabase Auth, se permiten operaciones
-- para el rol anon/authenticated. Si luego agregas autenticación, cambia USING (true)
-- por auth.role() = 'authenticated'.

ALTER TABLE public.trabajadores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cortes_diarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tarifas_semanales ENABLE ROW LEVEL SECURITY;

-- Políticas para trabajadores
DROP POLICY IF EXISTS "trabajadores_select_all" ON public.trabajadores;
DROP POLICY IF EXISTS "trabajadores_insert_all" ON public.trabajadores;
DROP POLICY IF EXISTS "trabajadores_update_all" ON public.trabajadores;
DROP POLICY IF EXISTS "trabajadores_delete_all" ON public.trabajadores;

CREATE POLICY "trabajadores_select_all" ON public.trabajadores
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "trabajadores_insert_all" ON public.trabajadores
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "trabajadores_update_all" ON public.trabajadores
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "trabajadores_delete_all" ON public.trabajadores
  FOR DELETE TO anon, authenticated USING (true);

-- Políticas para cortes_diarios
DROP POLICY IF EXISTS "cortes_select_all" ON public.cortes_diarios;
DROP POLICY IF EXISTS "cortes_insert_all" ON public.cortes_diarios;
DROP POLICY IF EXISTS "cortes_update_all" ON public.cortes_diarios;
DROP POLICY IF EXISTS "cortes_delete_all" ON public.cortes_diarios;

CREATE POLICY "cortes_select_all" ON public.cortes_diarios
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "cortes_insert_all" ON public.cortes_diarios
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "cortes_update_all" ON public.cortes_diarios
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "cortes_delete_all" ON public.cortes_diarios
  FOR DELETE TO anon, authenticated USING (true);

-- Políticas para configuracion
DROP POLICY IF EXISTS "configuracion_select_all" ON public.configuracion;
DROP POLICY IF EXISTS "configuracion_insert_all" ON public.configuracion;
DROP POLICY IF EXISTS "configuracion_update_all" ON public.configuracion;

CREATE POLICY "configuracion_select_all" ON public.configuracion
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "configuracion_insert_all" ON public.configuracion
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "configuracion_update_all" ON public.configuracion
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

-- Políticas para tarifas_semanales
DROP POLICY IF EXISTS "tarifas_semanales_select_all" ON public.tarifas_semanales;
DROP POLICY IF EXISTS "tarifas_semanales_insert_all" ON public.tarifas_semanales;
DROP POLICY IF EXISTS "tarifas_semanales_update_all" ON public.tarifas_semanales;

CREATE POLICY "tarifas_semanales_select_all" ON public.tarifas_semanales
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "tarifas_semanales_insert_all" ON public.tarifas_semanales
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "tarifas_semanales_update_all" ON public.tarifas_semanales
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
