-- Schema `farm` of OrionFarm. Contract version 1.
--
-- Part 1 is what the ant models of OrionFarm must make: tables, columns, types, defaults,
-- checks and unique indexes. The names of constraints and indexes are not part of the contract.
-- Part 2 is the hand-written grants migration, word for word.
--
-- Before this file: the roles and the schema exist (farm-bootstrap.sql).
-- Enums are `text` columns with a CHECK. Times are `timestamptz` in UTC.
-- Weights are milligrams, as integers. `material_ref` is the id of an Orion `print_material`.
-- Each *_actor column is the email of a staff member, or `button:<id>`, or `system`.

SET ROLE orionfarm;
SET search_path = farm;

-- ---------------------------------------------------------------------------------------------
-- Part 1: tables
-- ---------------------------------------------------------------------------------------------

-- One row for each printer, also for a removed one: the prints and the attempts refer to it.
CREATE TABLE printer (
  id               text        PRIMARY KEY CHECK (id ~ '^[a-z0-9-]{1,32}$'),
  mode             text        NOT NULL DEFAULT 'observe'
                               CHECK (mode IN ('observe', 'control', 'maintenance')),
  mode_actor       text        NOT NULL DEFAULT 'system',
  mode_note        text        NOT NULL DEFAULT '',
  mode_changed_at  timestamptz NOT NULL DEFAULT now(),
  checks           text[]      NOT NULL DEFAULT '{}'
                               CHECK (checks <@ ARRAY['start_unknown', 'print_unknown', 'print_found', 'start_up']),
  bed_state        text        NOT NULL DEFAULT 'needs_clear'
                               CHECK (bed_state IN ('clear', 'occupied', 'needs_clear', 'clear_pending')),
  bed_rev          integer     NOT NULL DEFAULT 0 CHECK (bed_rev >= 0),
  last_report_at   timestamptz,
  removed_at       timestamptz
);

-- The address of each present printer. Orion has no right to read this table: it has the access codes.
CREATE TABLE printer_connection (
  printer_id   text        PRIMARY KEY REFERENCES printer (id),
  name         text        NOT NULL,
  model        text        NOT NULL,
  host         text        NOT NULL,
  serial       text        NOT NULL UNIQUE,
  access_code  text        NOT NULL,
  mqtt_port    integer     NOT NULL,
  ftps_port    integer     NOT NULL,
  camera_port  integer     NOT NULL DEFAULT 0,
  camera_url   text        NOT NULL DEFAULT '',
  added_at     timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- One row for each change of a bed state. `bed_rev` is the number after the change.
CREATE TABLE bed_change (
  printer_id  text        NOT NULL REFERENCES printer (id),
  bed_rev     integer     NOT NULL,
  bed_state   text        NOT NULL CHECK (bed_state IN ('clear', 'occupied', 'needs_clear', 'clear_pending')),
  actor       text        NOT NULL,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (printer_id, bed_rev)
);

-- One row. `dispatch_on = false` stops all automatic starts.
CREATE TABLE settings (
  id                   boolean     PRIMARY KEY DEFAULT true CHECK (id),
  dispatch_on          boolean     NOT NULL DEFAULT false,
  dispatch_reason      text        NOT NULL DEFAULT 'restore' CHECK (dispatch_reason IN ('staff', 'restore')),
  dispatch_actor       text        NOT NULL DEFAULT 'system',
  dispatch_note        text        NOT NULL DEFAULT '',
  dispatch_changed_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO settings DEFAULT VALUES;

-- One wanted physical print: one copy of one plate. Orion inserts the row with the id of its
-- `print_job` row, in the same transaction. Orion writes only the wanted columns.
CREATE TABLE job (
  id                     uuid        PRIMARY KEY,

  -- Wanted columns (Orion)
  file_path              text        NOT NULL CHECK (file_path !~ '(^/|\.\.)'),
  file_sha256            text        NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  plate_index            integer     NOT NULL CHECK (plate_index >= 1),
  name                   text        NOT NULL CHECK (name <> ''),
  printer_model          text        NOT NULL CHECK (printer_model <> ''),
  target_printer_id      text,
  materials              jsonb       NOT NULL CHECK (jsonb_typeof(materials) = 'array' AND jsonb_array_length(materials) >= 1),
  planned_seconds        integer     NOT NULL CHECK (planned_seconds >= 0),
  bed_leveling           boolean     NOT NULL DEFAULT true,
  flow_calibration       boolean     NOT NULL DEFAULT false,
  vibration_calibration  boolean     NOT NULL DEFAULT false,
  timelapse              boolean     NOT NULL DEFAULT false,
  position               integer     NOT NULL,
  hold                   boolean     NOT NULL DEFAULT false,
  cancelled              boolean     NOT NULL DEFAULT false,

  -- Run columns (OrionFarm)
  run_state              text        NOT NULL DEFAULT 'waiting'
                                     CHECK (run_state IN ('waiting', 'transferring', 'starting', 'printing', 'review', 'blocked', 'ended')),
  printer_id             text        REFERENCES printer (id),
  waiting_reason         text        CHECK (waiting_reason IN ('no_free_printer', 'bed_not_clear', 'needs_material', 'printer_offline', 'check')),
  blocked_reason         text        CHECK (blocked_reason IN ('transfer_failed', 'refused')),
  created_at             timestamptz NOT NULL DEFAULT now(),
  changed_at             timestamptz NOT NULL DEFAULT now(),

  CHECK (waiting_reason IS NULL OR run_state = 'waiting'),
  CHECK ((blocked_reason IS NOT NULL) = (run_state = 'blocked')),
  CHECK (printer_id IS NOT NULL OR run_state = 'waiting')
);
CREATE INDEX job_queue_idx ON job (position, created_at) WHERE run_state = 'waiting';
CREATE INDEX job_printer_idx ON job (printer_id) WHERE run_state NOT IN ('waiting', 'ended');

-- `materials` is an array with one object for each filament that the plate uses:
--   [{"filament_index": 0, "material_ref": "<id>", "milligrams": 12500}]
-- `filament_index` starts at 0 and is the index in the filament list of the project.
-- `milligrams` is the slicer value (3.5). `plate_index` is the N of `Metadata/plate_N.gcode`.
-- `file_path` is relative to the folder of the sliced files. `name` is the print name (4.3).
-- `position`: the lowest number starts first. `printer_id` is the printer of the last claim.

-- One start attempt.
CREATE TABLE attempt (
  task_id        integer     PRIMARY KEY CHECK (task_id >= 1),
  job_id         uuid        NOT NULL REFERENCES job (id),
  printer_id     text        NOT NULL REFERENCES printer (id),
  state          text        NOT NULL DEFAULT 'transferring'
                             CHECK (state IN ('transferring', 'starting', 'confirmed', 'transfer_failed', 'abandoned', 'refused', 'unknown')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  start_sent_at  timestamptz,
  ended_at       timestamptz,
  error          text        NOT NULL DEFAULT '',
  CHECK ((ended_at IS NULL) = (state IN ('transferring', 'starting')))
);
CREATE UNIQUE INDEX attempt_open_printer_idx ON attempt (printer_id) WHERE state IN ('transferring', 'starting');
CREATE UNIQUE INDEX attempt_open_job_idx ON attempt (job_id) WHERE state IN ('transferring', 'starting');
CREATE INDEX attempt_job_idx ON attempt (job_id);

-- One print that a printer did. `job_id` and `task_id` are empty for a print that is not ours.
CREATE TABLE print (
  id              uuid        PRIMARY KEY,
  printer_id      text        NOT NULL REFERENCES printer (id),
  job_id          uuid        REFERENCES job (id),
  task_id         integer     UNIQUE,
  name            text        NOT NULL DEFAULT '',
  state           text        NOT NULL DEFAULT 'preparing'
                              CHECK (state IN ('preparing', 'printing', 'paused', 'unknown', 'finished', 'failed', 'cancelled')),
  started_at      timestamptz NOT NULL DEFAULT now(),
  ended_at        timestamptz,
  end_uncertain   boolean     NOT NULL DEFAULT false,
  ended_by        text        CHECK (ended_by IN ('printer', 'command', 'answer')),
  ended_actor     text,
  error_code      text,
  percent         integer     NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  active_seconds  integer     NOT NULL DEFAULT 0 CHECK (active_seconds >= 0),
  slot_map        jsonb       NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(slot_map) = 'array'),
  use             jsonb       NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(use) = 'array'),
  CHECK ((ended_at IS NULL) = (state IN ('preparing', 'printing', 'paused', 'unknown'))),
  CHECK ((ended_by IS NULL) = (ended_at IS NULL))
);
CREATE UNIQUE INDEX print_open_printer_idx ON print (printer_id) WHERE ended_at IS NULL;
CREATE INDEX print_printer_idx ON print (printer_id, started_at DESC);
CREATE INDEX print_job_idx ON print (job_id);

-- `slot_map`: [{"filament_index": 0, "slot": 2, "material_ref": "<id>"}]
-- `use`: [{"filament_index": 0, "material_ref": "<id>", "milligrams": 8125, "source": "percent"}]
-- `source` is one of: slicer, percent, time, manual. A print with no job has an empty `use`.

-- One AMS slot. `slot` = ams_id x 4 + tray_id. The external spool is slot 254 (ams_id 255, tray_id 254).
CREATE TABLE slot (
  printer_id            text        NOT NULL REFERENCES printer (id),
  slot                  integer     NOT NULL CHECK (slot >= 0),
  ams_id                integer     NOT NULL,
  tray_id               integer     NOT NULL,
  state                 text        NOT NULL DEFAULT 'empty'
                                    CHECK (state IN ('empty', 'loaded_unknown', 'assigned', 'mismatch')),
  material_ref          text,
  reported_type         text        NOT NULL DEFAULT '',
  reported_color        text        NOT NULL DEFAULT '',
  reported_filament_id  text        NOT NULL DEFAULT '',
  reported_tag          text        NOT NULL DEFAULT '',
  setting               jsonb,
  setting_written       boolean     NOT NULL DEFAULT true,
  changed_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (printer_id, slot),
  CHECK (state NOT IN ('assigned', 'mismatch') OR material_ref IS NOT NULL)
);

-- `setting` is the `SlotSetting` object of farm-api.yaml that Orion sent with the material.
-- `setting_written = false`: the printer refused the setting during a print (2.8).

-- One error of a printer, from its raise to its clear.
CREATE TABLE error (
  id            uuid        PRIMARY KEY,
  printer_id    text        NOT NULL REFERENCES printer (id),
  print_id      uuid        REFERENCES print (id),
  source        text        NOT NULL CHECK (source IN ('hms', 'print_error')),
  code          text        NOT NULL,
  level         text        NOT NULL CHECK (level IN ('stop', 'info')),
  state         text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'action_sent', 'cleared')),
  text          text        NOT NULL DEFAULT '',
  actions       jsonb       NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(actions) = 'array'),
  actions_sent  jsonb       NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(actions_sent) = 'array'),
  raised_at     timestamptz NOT NULL DEFAULT now(),
  cleared_at    timestamptz,
  clear_seen    boolean     NOT NULL DEFAULT true,
  CHECK ((cleared_at IS NOT NULL) = (state = 'cleared'))
);
CREATE UNIQUE INDEX error_active_idx ON error (printer_id, source, code) WHERE cleared_at IS NULL;

-- `actions`: [{"id": "continue", "label": "Continue"}]
-- `actions_sent`: [{"id": "continue", "actor": "<email>", "at": "<time>"}]

-- Results for Orion. OrionFarm inserts a row in the transaction of the state change.
-- Orion writes only `done_at`, `failures` and `last_error` (farm-events.md).
CREATE TABLE outbox (
  id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  type        text        NOT NULL
                          CHECK (type IN ('print.started', 'print.ended', 'job.blocked', 'error.raised',
                                          'printer.check', 'printer.connection', 'dispatch.changed')),
  job_id      uuid,
  payload     jsonb       NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  done_at     timestamptz,
  failures    timestamptz[] NOT NULL DEFAULT '{}',
  last_error  text        NOT NULL DEFAULT ''
);
CREATE INDEX outbox_open_idx ON outbox (id) WHERE done_at IS NULL;

-- One print button. `token_hash` is the SHA-256 of the token, as hex.
CREATE TABLE button (
  id               text        PRIMARY KEY CHECK (id ~ '^[a-z0-9]{6}$'),
  token_hash       text        NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  printer_id       text        UNIQUE REFERENCES printer (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_contact_at  timestamptz
);

-- ---------------------------------------------------------------------------------------------
-- Part 2: grants (the hand-written migration)
-- ---------------------------------------------------------------------------------------------

GRANT USAGE ON SCHEMA farm TO orion;

GRANT SELECT ON job TO orion;
GRANT INSERT (
  id, file_path, file_sha256, plate_index, name, printer_model, target_printer_id, materials,
  planned_seconds, bed_leveling, flow_calibration, vibration_calibration, timelapse,
  position, hold, cancelled
) ON job TO orion;
GRANT UPDATE (position, hold, cancelled, target_printer_id) ON job TO orion;

GRANT SELECT ON outbox TO orion;
GRANT UPDATE (done_at, failures, last_error) ON outbox TO orion;

RESET ROLE;
