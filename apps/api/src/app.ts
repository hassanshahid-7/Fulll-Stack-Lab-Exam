import 'reflect-metadata';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Module, ValidationPipe } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ApiController } from './controllers';
import { Auth, AuthGuard } from './auth';
import { dbOptions } from './db';
import { Cache, Metrics, Plans, Scores, Shows } from './services';
import { INSTANCE, env } from './config';

@Catch()
class Errors implements ExceptionFilter {
  catch(e: any, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest(),
      res = http.getResponse();
    const dbDown =
      /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|terminating connection|starting up|shutting down|Connection terminated|timeout exceeded when trying to connect|not connected/i.test(
        e?.message ?? '',
      );
    const status = e instanceof HttpException ? e.getStatus() : e?.status >= 400 && e.status < 500 ? e.status : dbDown ? 503 : 500;
    const body: any = e instanceof HttpException ? e.getResponse() : null;
    const message = body?.message ?? body ?? (status === 503 ? 'database unavailable' : status < 500 ? e.message : 'internal error');
    if (status >= 500) console.error(JSON.stringify({ level: 'error', requestId: req.requestId, instance: INSTANCE, error: e?.message }));
    res.status(status).json({ statusCode: status, error: HttpErrorName[status] ?? 'Error', message, requestId: req.requestId });
  }
}
const HttpErrorName: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

@Module({
  imports: [TypeOrmModule.forRootAsync({ useFactory: () => ({ ...dbOptions(), retryAttempts: 10, retryDelay: 1000 }) })],
  controllers: [ApiController],
  providers: [Auth, Metrics, Cache, Plans, Scores, Shows, { provide: APP_GUARD, useClass: AuthGuard }],
})
class AppModule {}

export async function createApp() {
  env('JWT_SECRET');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'] });
  const metrics = app.get(Metrics);
  app.use((req: any, res: any, next: () => void) => {
    const incoming = String(req.headers['x-request-id'] ?? '');
    req.requestId = /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', req.requestId);
    res.setHeader('x-instance-id', INSTANCE);
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const route = req.route?.path ?? 'static';
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      metrics.requests.inc({ method: req.method, route, status: String(res.statusCode) });
      metrics.latency.observe({ route }, seconds);
      if (route !== '/metrics' && route !== '/health')
        console.log(
          JSON.stringify({
            time: new Date().toISOString(),
            requestId: req.requestId,
            instance: INSTANCE,
            method: req.method,
            route,
            path: req.path,
            status: res.statusCode,
            ms: Math.round(seconds * 1000),
            actor: req.user?.sub,
            outcome: res.statusCode < 400 ? 'ok' : 'refused',
          }),
        );
    });
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: false }));
  app.useGlobalFilters(new Errors());
  const web = resolve('dist/web');
  if (existsSync(web)) {
    app.useStaticAssets(web);
    app.use((req: any, res: any, next: () => void) =>
      req.method === 'GET' && /^\/(stage|editor|journal|policy|studio|lab)(\/|$)/.test(req.path) && req.accepts('html') && !req.headers.authorization
        ? res.sendFile(resolve(web, 'index.html'))
        : next(),
    );
  }
  app.enableShutdownHooks();
  return app;
}
