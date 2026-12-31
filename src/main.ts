import { NestFactory } from '@nestjs/core';
import { corsOrigin } from '@/config/origins.config';
import { originCheck } from '@/common/middleware/origin-check';
import { requestLimit } from '@/common/middleware/request-limit';
import { securityHeaders } from '@/common/middleware/security-headers';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { apiReference } from '@scalar/nestjs-api-reference';

async function bootstrap() {
  console.log('🚀 Starting Tu Casa API...');

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    rawBody: true,
    bodyParser: true,
  });

  app.disable('x-powered-by');
  app.use(securityHeaders);

  // Cookies are SameSite=None, so only listed origins may make credentialed
  // requests — in development too (see config/origins.config.ts).
  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    // So the log-in page can count down the wait after too many tries.
    exposedHeaders: ['X-Retry-After'],
  });

  // Only our own proxy may say who a request is from, so nobody gets round a limit by making up an address.
  app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']);
  app.use(requestLimit());
  app.use(originCheck);

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );
  console.log('✅ Global validation pipe configured');

  // Swagger configuration
  if (process.env.NODE_ENV === 'production')
    console.log('ℹ️ API documentation is disabled in production');
  else {
    const config = new DocumentBuilder()
      .setTitle('Tu Casa API')
      .setDescription('API documentation for the Tu Casa application')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, config);

    app.use(
      '/api/reference',
      apiReference({
        cdn: 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.44.16',
        theme: 'purple',
        content: document,
      }),
    );
    console.log('📚 API reference documentation configured');
  }

  await app.listen(3001);

  const serverUrl = await app.getUrl();
  console.log('\n=== Tu Casa API Server Information ===');
  console.log(`🌍 Server URL: ${serverUrl}`);
  if (process.env.NODE_ENV !== 'production') console.log(`📖 API Documentation: ${serverUrl}/api/reference`);
  console.log(`🔒 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log('=========================================\n');
}

bootstrap().catch((error) => {
  console.error('❌ Error during bootstrap:', error);
  process.exit(1);
});
