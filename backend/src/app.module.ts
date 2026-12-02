import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DbService } from './db.service.js';
import { UrnaController } from './urna.controller.js';
import { UrnaService } from './urna.service.js';

@Module({
  imports: [],
  controllers: [AppController, UrnaController],
  providers: [AppService, DbService, UrnaService],
})
export class AppModule {}
