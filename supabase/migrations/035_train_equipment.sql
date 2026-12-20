-- Saved equipment for Train: bars ticked, plates owned and the bar for each lift.
-- Null means none saved, so weights round by step exactly as before.
ALTER TABLE train_settings ADD COLUMN equipment jsonb;

COMMENT ON COLUMN train_settings.equipment IS
  'Equipment: { bars: number[], plates: {kg, count}[], liftBars: Record<liftKey, kg> }. Null = no saved equipment (step loading).';
