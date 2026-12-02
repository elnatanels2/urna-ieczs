import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { UrnaService, type UsuarioToken } from './urna.service.js';

@Controller()
export class UrnaController {
  constructor(private readonly urna: UrnaService) {}

  @Post('auth/login')
  login(@Body() body: { matricula?: string; login?: string; cpf?: string; senha?: string }, @Req() req: Request) {
    return this.urna.login(body, req.ip);
  }

  @Post('auth/refresh')
  refresh(@Body() body: { refreshToken: string }) {
    return this.urna.refresh(body.refreshToken);
  }

  @Get('eleicoes/atual')
  atual(@Req() req: Request) {
    this.auth(req);
    return this.urna.atual();
  }

  @Get('eleicoes/:id/chapas')
  chapas(@Param('id') id: string, @Req() req: Request) {
    this.auth(req);
    return this.urna.chapas(id);
  }

  @Get('eleicoes/:id/chapas/:numero')
  chapa(@Param('id') id: string, @Param('numero') numero: string, @Req() req: Request) {
    this.auth(req);
    return this.urna.chapa(id, Number(numero));
  }

  @Get('fotos/:arquivo')
  foto(@Param('arquivo') arquivo: string) {
    return this.urna.abrirFoto(arquivo);
  }

  @Post('eleicoes/:id/voto/iniciar')
  iniciar(
    @Param('id') id: string,
    @Body() body: { escolhas?: { candidatoId?: string; escolha?: string }[] },
    @Headers('idempotency-key') key: string,
    @Req() req: Request,
  ) {
    return this.urna.iniciar(this.auth(req), id, body, key, req.ip);
  }

  @Post('eleicoes/:id/voto/:pendenteId/aceitar')
  aceitar(
    @Param('id') id: string,
    @Param('pendenteId') pendenteId: string,
    @Body() body: { codigo?: string },
    @Req() req: Request,
  ) {
    return this.urna.aceitar(this.auth(req), id, pendenteId, body.codigo, req.ip, req.headers['user-agent']);
  }

  @Post('eleicoes/:id/voto/:pendenteId/rejeitar')
  rejeitar(@Param('id') id: string, @Param('pendenteId') pendenteId: string, @Req() req: Request) {
    return this.urna.rejeitar(this.auth(req), id, pendenteId, req.ip);
  }

  @Get('eleicoes/:id/comprovante')
  comprovante(@Param('id') id: string, @Req() req: Request) {
    return this.urna.comprovante(this.auth(req), id);
  }

  @Post('mesario/eleicoes/:id/liberar')
  liberar(@Param('id') id: string, @Body() body: { cpf?: string; identificador?: string }, @Req() req: Request) {
    return this.urna.liberar(this.perfil(req, 'MESARIO'), id, body.cpf ?? '', body.identificador ?? '', req.ip);
  }

  @Get('urnas')
  urnas(@Req() req: Request) {
    this.perfil(req, 'MESARIO');
    return this.urna.listarUrnas();
  }

  @Get('urnas/:identificador/aguardando')
  aguardando(@Param('identificador') identificador: string) {
    return this.urna.aguardando(identificador);
  }

  @Get('urnas/:identificador/zeresima')
  zeresimaUrna(
    @Param('identificador') identificador: string,
    @Query('computador') computador: string | undefined,
    @Req() req: Request,
  ) {
    return this.urna.zeresimaPublica(identificador, this.ipCliente(req), computador);
  }

  @Post('urnas/:identificador/presenca')
  presenca(
    @Param('identificador') identificador: string,
    @Body() body: { etapa?: string; indice?: number; total?: number },
    @Req() req: Request,
  ) {
    return this.urna.presenca(this.perfil(req, 'MESARIO'), identificador, body);
  }

  @Post('urnas/:identificador/abrir')
  abrirUrna(
    @Param('identificador') identificador: string,
    @Body() body: { computador?: string },
    @Req() req: Request,
  ) {
    return this.urna.abrirUrna(this.perfil(req, 'MESARIO'), identificador, this.ipCliente(req), body?.computador);
  }

  @Get('urnas/:identificador/boletim')
  boletimUrna(@Param('identificador') identificador: string) {
    return this.urna.boletimDaUrna(identificador);
  }

  @Get('publico/voto-impresso/:codigo')
  publico(@Param('codigo') codigo: string) {
    return this.urna.validarPublico(codigo);
  }

  @Get('eleicoes/:id/boletim')
  boletim(@Param('id') id: string) {
    return this.urna.boletim(id);
  }

  @Post('admin/eleicoes')
  criar(@Body() body: { titulo: string; descricao?: string; inicio: string; fim: string }, @Req() req: Request) {
    return this.urna.criarEleicao(this.perfil(req, 'ADMIN'), body);
  }

  @Get('admin/eleicoes/:id/candidatos')
  candidatosAdmin(@Param('id') id: string, @Req() req: Request) {
    this.perfil(req, 'ADMIN');
    return this.urna.listarCandidatos(id);
  }

  @Post('admin/eleicoes/:id/candidatos')
  criarCandidato(
    @Param('id') id: string,
    @Body() body: { nome?: string; cargo?: string; fotoBase64?: string; integrantes?: { nome?: string; cargo?: string; fotoBase64?: string; fotoUrl?: string | null }[] },
    @Req() req: Request,
  ) {
    return this.urna.criarCandidato(this.perfil(req, 'ADMIN'), id, body);
  }

  @Patch('admin/eleicoes/:id/candidatos/ordem')
  reordenarCandidatos(@Param('id') id: string, @Body() body: { ids?: string[] }, @Req() req: Request) {
    return this.urna.reordenarCandidatos(this.perfil(req, 'ADMIN'), id, body.ids ?? []);
  }

  @Patch('admin/eleicoes/:id/candidatos/:candidatoId')
  atualizarCandidato(
    @Param('id') id: string,
    @Param('candidatoId') candidatoId: string,
    @Body() body: { nome?: string; cargo?: string; fotoBase64?: string; integrantes?: { nome?: string; cargo?: string; fotoBase64?: string; fotoUrl?: string | null }[] },
    @Req() req: Request,
  ) {
    return this.urna.atualizarCandidato(this.perfil(req, 'ADMIN'), id, candidatoId, body);
  }

  @Delete('admin/eleicoes/:id/candidatos/:candidatoId')
  removerCandidato(@Param('id') id: string, @Param('candidatoId') candidatoId: string, @Req() req: Request) {
    return this.urna.removerCandidato(this.perfil(req, 'ADMIN'), id, candidatoId);
  }

  @Post('admin/membros/importar')
  importar(@Body() body: { csv: string }, @Req() req: Request) {
    return this.urna.importar(this.perfil(req, 'ADMIN'), body.csv ?? '');
  }

  @Get('admin/usuarios')
  usuarios(@Req() req: Request) {
    this.perfil(req, 'ADMIN');
    return this.urna.listarUsuarios();
  }

  @Post('admin/usuarios')
  criarUsuario(
    @Body() body: { nome?: string; login?: string; senha?: string; perfil?: string },
    @Req() req: Request,
  ) {
    return this.urna.criarUsuario(this.perfil(req, 'ADMIN'), body);
  }

  @Patch('admin/usuarios/:id')
  atualizarUsuario(
    @Param('id') id: string,
    @Body() body: { senha?: string; ativo?: boolean },
    @Req() req: Request,
  ) {
    return this.urna.atualizarUsuario(this.perfil(req, 'ADMIN'), id, body);
  }

  @Post('admin/eleicoes/:id/zeresima')
  zeresima(@Param('id') id: string, @Req() req: Request) {
    return this.urna.zeresima(this.perfil(req, 'ADMIN'), id);
  }

  @Post('admin/eleicoes/:id/abrir')
  abrir(@Param('id') id: string, @Req() req: Request) {
    return this.urna.mudarStatus(this.perfil(req, 'ADMIN'), id, 'ABERTA');
  }

  @Get('admin/eleicoes/:id/urnas')
  urnasAdmin(@Param('id') id: string, @Req() req: Request) {
    this.perfil(req, 'ADMIN');
    return this.urna.listarUrnasDaEleicao(id);
  }

  @Post('admin/eleicoes/:id/urnas')
  criarUrna(
    @Param('id') id: string,
    @Body() body: { identificador?: string; local?: string },
    @Req() req: Request,
  ) {
    return this.urna.criarUrna(this.perfil(req, 'ADMIN'), id, body);
  }

  @Delete('admin/eleicoes/:id/urnas/:urnaId')
  removerUrna(@Param('id') id: string, @Param('urnaId') urnaId: string, @Req() req: Request) {
    return this.urna.removerUrna(this.perfil(req, 'ADMIN'), id, urnaId);
  }

  @Post('admin/eleicoes/:id/encerrar')
  encerrar(@Param('id') id: string, @Body() body: { senha?: string }, @Req() req: Request) {
    return this.urna.encerrar(this.perfil(req, 'ADMIN'), id, body.senha ?? '');
  }

  @Post('admin/eleicoes/:id/apurar')
  apurar(@Param('id') id: string, @Req() req: Request) {
    return this.urna.apurar(this.perfil(req, 'ADMIN'), id);
  }

  @Get('admin/eleicoes/:id/andamento')
  andamento(@Param('id') id: string, @Req() req: Request) {
    this.perfil(req, 'ADMIN', 'MESARIO');
    return this.urna.andamento(id);
  }

  @Post('admin/urnas-fisicas/:id/lacre')
  lacre(
    @Param('id') id: string,
    @Body() body: { acao: 'COLOCAR' | 'ROMPER' | 'ABRIR'; numeroLacre: string },
    @Req() req: Request,
  ) {
    return this.urna.lacre(this.perfil(req, 'ADMIN', 'MESARIO'), id, body);
  }

  @Post('admin/divergencias/:id/decisao')
  decisao(@Param('id') id: string, @Body() body: { decisao: string }, @Req() req: Request) {
    return this.urna.decidir(this.perfil(req, 'ADMIN'), id, body.decisao);
  }

  @Get('auditoria/logs')
  logs(@Req() req: Request) {
    this.perfil(req, 'AUDITOR');
    return this.urna.logs();
  }

  @Get('auditoria/verificar-integridade')
  integridade(@Req() req: Request) {
    this.perfil(req, 'AUDITOR');
    return this.urna.integridade();
  }

  @Get('auditoria/eleicoes/:id/preparo')
  preparo(@Param('id') id: string, @Req() req: Request) {
    this.perfil(req, 'AUDITOR');
    return this.urna.preparoAuditoria(id);
  }

  @Post('auditoria/eleicoes/:id/papeis')
  papeis(@Param('id') id: string, @Body() body: { senha?: string }, @Req() req: Request) {
    return this.urna.confirmarPapeis(this.perfil(req, 'AUDITOR'), id, body.senha ?? '');
  }

  @Get('auditoria/eleicoes/:id/codigos-aceitos')
  codigos(@Param('id') id: string, @Req() req: Request) {
    this.perfil(req, 'AUDITOR');
    return this.urna.codigosAceitos(id);
  }

  @Post('auditoria/conciliacao')
  conciliar(
    @Body()
    body: {
      eleicaoId: string;
      modo: 'COMPLETO' | 'AMOSTRAGEM';
      percentual?: number;
      seed?: string;
      itens: { codigoValidacao: string; assinatura?: string }[];
    },
    @Req() req: Request,
  ) {
    return this.urna.conciliar(this.perfil(req, 'AUDITOR'), body);
  }

  @Get('auditoria/conciliacao/:id/relatorio')
  relatorio(@Param('id') id: string, @Req() req: Request) {
    this.perfil(req, 'AUDITOR');
    return this.urna.relatorio(id);
  }

  private ipCliente(req: Request) {
    const direto = (req.ip ?? '').replace(/^::ffff:/, '');
    const encaminhado = req.headers['x-forwarded-for'];
    const bruto = Array.isArray(encaminhado) ? encaminhado[0] : encaminhado;
    const origem = (bruto ?? '').split(',')[0].trim().replace(/^::ffff:/, '');
    if (origem && (direto === '127.0.0.1' || direto === '::1' || direto === '')) return origem;
    return direto;
  }

  private auth(req: Request): UsuarioToken {
    return this.urna.verificarToken(req.headers.authorization);
  }

  private perfil(req: Request, ...perfis: UsuarioToken['perfil'][]) {
    const user = this.auth(req);
    if (!perfis.includes(user.perfil)) throw new ForbiddenException('perfil sem acesso');
    return user;
  }
}
