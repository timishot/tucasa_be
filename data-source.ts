// TypeORM data source for the migration CLI (npm run migration:*).
// The app itself connects through src/config/database.config.ts; both read
// the same POSTGRESQL_* variables.
import 'dotenv/config';
import 'reflect-metadata';
import { DataSource } from 'typeorm';

export default new DataSource({
  type: 'postgres',
  host: process.env.POSTGRESQL_HOST || 'localhost',
  port: parseInt(process.env.POSTGRESQL_PORT || '5432', 10),
  database: process.env.POSTGRESQL_DATABASE || 'postgres',
  username: process.env.POSTGRESQL_USERNAME || 'postgres',
  password: process.env.POSTGRESQL_PASSWORD || 'postgres',
  entities: ['src/database/entities/**/*.entity.ts'],
  migrations: ['src/database/migrations/*.ts'],
  synchronize: false,
});
