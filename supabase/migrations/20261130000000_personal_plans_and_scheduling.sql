-- ============================================================
-- VITAL FITNESS
-- Personal Workout Plans & Scheduling System Migration
-- ============================================================

-- 1. Create personal_workout_plans table
CREATE TABLE IF NOT EXISTS public.personal_workout_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL CHECK (length(btrim(name)) > 0),
  description VARCHAR(1000) NOT NULL DEFAULT '',
  objective VARCHAR(60) NOT NULL DEFAULT 'general_fitness'
    CHECK (objective IN ('muscle_building', 'fat_loss', 'strength', 'endurance', 'general_fitness', 'athletic', 'custom')),
  difficulty VARCHAR(20) NOT NULL DEFAULT 'Intermediate'
    CHECK (difficulty IN ('Beginner', 'Intermediate', 'Advanced')),
  start_date DATE,
  end_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT false,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  weekly_structure JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (
      CASE
        WHEN jsonb_typeof(weekly_structure) = 'array'
        THEN jsonb_array_length(weekly_structure) BETWEEN 1 AND 7
        ELSE FALSE
      END
    ),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  client_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Indexes for personal_workout_plans
CREATE INDEX IF NOT EXISTS personal_workout_plans_user_active_idx
  ON public.personal_workout_plans(user_id, is_active);

CREATE INDEX IF NOT EXISTS personal_workout_plans_user_archived_idx
  ON public.personal_workout_plans(user_id, is_archived);

CREATE INDEX IF NOT EXISTS personal_workout_plans_user_updated_idx
  ON public.personal_workout_plans(user_id, updated_at DESC);

-- 3. Trigger for updated_at
DROP TRIGGER IF EXISTS personal_workout_plans_set_updated_at
  ON public.personal_workout_plans;

CREATE TRIGGER personal_workout_plans_set_updated_at
  BEFORE UPDATE ON public.personal_workout_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. Enable RLS and create policies for personal_workout_plans
ALTER TABLE public.personal_workout_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS personal_workout_plans_own ON public.personal_workout_plans;
CREATE POLICY personal_workout_plans_own
  ON public.personal_workout_plans
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.personal_workout_plans TO authenticated;

-- 5. Create scheduled_workouts table
CREATE TABLE IF NOT EXISTS public.scheduled_workouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES public.personal_workout_plans(id) ON DELETE SET NULL,
  date DATE NOT NULL,
  title VARCHAR(120) NOT NULL CHECK (length(btrim(title)) > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED', 'COMPLETED', 'SKIPPED')),
  day_name VARCHAR(40),
  is_rest_day BOOLEAN NOT NULL DEFAULT false,
  exercises JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(exercises) = 'array'),
  notes TEXT NOT NULL DEFAULT '',
  completed_workout_id UUID REFERENCES public.workouts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Indexes for scheduled_workouts
CREATE INDEX IF NOT EXISTS scheduled_workouts_user_date_idx
  ON public.scheduled_workouts(user_id, date);

CREATE INDEX IF NOT EXISTS scheduled_workouts_user_status_idx
  ON public.scheduled_workouts(user_id, status);

-- 7. Trigger for updated_at on scheduled_workouts
DROP TRIGGER IF EXISTS scheduled_workouts_set_updated_at
  ON public.scheduled_workouts;

CREATE TRIGGER scheduled_workouts_set_updated_at
  BEFORE UPDATE ON public.scheduled_workouts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 8. Enable RLS and create policies for scheduled_workouts
ALTER TABLE public.scheduled_workouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS scheduled_workouts_own ON public.scheduled_workouts;
CREATE POLICY scheduled_workouts_own
  ON public.scheduled_workouts
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.scheduled_workouts TO authenticated;

-- 9. Enhance fitness_goals with archive flag and current value
ALTER TABLE public.fitness_goals
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS current_value DOUBLE PRECISION DEFAULT 0;
