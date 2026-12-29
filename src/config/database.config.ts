import { registerAs } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { join } from 'path';
import { dbPassword } from './db-password';

export default registerAs('database', (): TypeOrmModuleOptions => {
  const synchronize =
    process.env.NODE_ENV !== 'production' &&
    process.env.DB_SYNCHRONIZE === 'true';

  const config = {
    type: 'postgres',
    host: process.env.POSTGRESQL_HOST || 'localhost',
    port: parseInt(process.env.POSTGRESQL_PORT || '5432', 10),
    database: process.env.POSTGRESQL_DATABASE || 'postgres',
    username: process.env.POSTGRESQL_USERNAME || 'postgres',
    password: dbPassword(),
    autoLoadEntities: true,
    // Auto-sync rewrites the schema to match the entities on every start,
    // which can drop columns/data, and it misses what only the migrations add
    // (some columns, tables, indexes and starter rows). Never in production;
    // elsewhere it's off unless DB_SYNCHRONIZE=true.
    synchronize,
    // Everywhere else the schema comes from src/database/migrations, which
    // run on start (see docs/database-migrations.md).
    migrations: [join(__dirname, '..', 'database', 'migrations', '*.{ts,js}')],
    migrationsRun: !synchronize,
  } as TypeOrmModuleOptions;

  // if (process.env.POSTGRESQL_HOST) {
  //   return {
  //     ...config,
  //     synchronize: false,
  //   };
  // }

  return config;
});
