import { Catch, type ExceptionFilter, type ArgumentsHost, HttpException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';

@Catch()
class ErroFiltro implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<{ status: (code: number) => { json: (body: unknown) => void } }>();
    const pg = exception as { code?: string };
    if (pg?.code === '23505') {
      response.status(409).json({ message: 'conflito de unicidade' });
      return;
    }
    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json({ message: exception.message });
      return;
    }
    console.error(exception);
    response.status(500).json({ message: 'erro interno' });
  }
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.useBodyParser('json', { limit: '20mb' });
  app.useBodyParser('urlencoded', { limit: '20mb', extended: true });
  app.enableCors({ origin: true });
  app.useGlobalFilters(new ErroFiltro());
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
