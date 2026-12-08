import { registerAs } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';

export default registerAs('database', (): TypeOrmModuleOptions => {
  const config = {
    type: 'postgres',
    host: process.env.POSTGRESQL_HOST || 'localhost',
    port: parseInt(process.env.POSTGRESQL_PORT || '5432', 10),
    database: process.env.POSTGRESQL_DATABASE || 'postgres',
    username: process.env.POSTGRESQL_USERNAME || 'postgres',
    password: process.env.POSTGRESQL_PASSWORD || 'postgres',
    autoLoadEntities: true,
    // Auto-sync rewrites the schema to match the entities on every start,
    // which can drop columns/data. Never in production; elsewhere it can be
    // turned off with DB_SYNCHRONIZE=false. Use migrations for production.
    synchronize:
      process.env.NODE_ENV !== 'production' &&
      process.env.DB_SYNCHRONIZE !== 'false',
  } as TypeOrmModuleOptions;

  // if (process.env.POSTGRESQL_HOST) {
  //   return {
  //     ...config,
  //     synchronize: false,
  //   };
  // }

  return config;
});
