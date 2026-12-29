/** The database password. Only a development copy may do without one of its own. */
export function dbPassword(env: NodeJS.ProcessEnv = process.env): string {
  if (env.POSTGRESQL_PASSWORD) return env.POSTGRESQL_PASSWORD;
  if (env.NODE_ENV === 'production') throw new Error('POSTGRESQL_PASSWORD must be set');
  return 'postgres';
}
