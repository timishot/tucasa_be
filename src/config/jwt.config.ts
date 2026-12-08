import { registerAs } from '@nestjs/config';
import { JwtModuleOptions } from '@nestjs/jwt';

export default registerAs(
  'jwt',
  (): JwtModuleOptions => ({
    secret: process.env.JWT_SECRET || 'default-secret-change-in-production',
    signOptions: {
      // @ts-ignore
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    },
  }),
);
