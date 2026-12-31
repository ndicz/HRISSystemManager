-- Request-only logins (role EMPLOYEE = Permintaan Barang page only).
-- Initial password: password123 — change it after the first login.
-- Skips any account whose username or email already exists.
INSERT INTO "User" ("id", "email", "username", "passwordHash", "name", "role", "active", "updatedAt") VALUES
  ('req_rendi', 'rendi@request.local', 'rendi', '$2b$10$VEQ0Pl6hUL165rLBC8rZ8ubpXu.rqmwRpmDbhrhlxVjXGw9GvYFxC', 'Rendi', 'EMPLOYEE', true, CURRENT_TIMESTAMP),
  ('req_dede', 'dede@request.local', 'dede', '$2b$10$VEQ0Pl6hUL165rLBC8rZ8ubpXu.rqmwRpmDbhrhlxVjXGw9GvYFxC', 'Dede', 'EMPLOYEE', true, CURRENT_TIMESTAMP),
  ('req_audi', 'audi@request.local', 'audi', '$2b$10$VEQ0Pl6hUL165rLBC8rZ8ubpXu.rqmwRpmDbhrhlxVjXGw9GvYFxC', 'Audi', 'EMPLOYEE', true, CURRENT_TIMESTAMP),
  ('req_spvgarden', 'spvgarden@request.local', 'spvgarden', '$2b$10$VEQ0Pl6hUL165rLBC8rZ8ubpXu.rqmwRpmDbhrhlxVjXGw9GvYFxC', 'SPV Garden', 'EMPLOYEE', true, CURRENT_TIMESTAMP),
  ('req_spvpantri', 'spvpantri@request.local', 'spvpantri', '$2b$10$VEQ0Pl6hUL165rLBC8rZ8ubpXu.rqmwRpmDbhrhlxVjXGw9GvYFxC', 'SPV Pantri', 'EMPLOYEE', true, CURRENT_TIMESTAMP),
  ('req_generaladmin', 'generaladmin@request.local', 'generaladmin', '$2b$10$VEQ0Pl6hUL165rLBC8rZ8ubpXu.rqmwRpmDbhrhlxVjXGw9GvYFxC', 'General Admin', 'EMPLOYEE', true, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
