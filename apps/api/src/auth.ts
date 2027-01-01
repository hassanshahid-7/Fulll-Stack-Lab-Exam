import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException, ForbiddenException, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { DataSource } from 'typeorm';
import { env } from './config';
import { RevokedRow } from './db';
import type { Role } from './show.logic';

export const Public = () => SetMetadata('public', true);
export const Roles = (...r: Role[]) => SetMetadata('roles', r);
export interface User {
  sub: string;
  role: Role;
  jti: string;
  exp: number;
}

@Injectable()
export class Auth {
  constructor(@InjectDataSource() private db: DataSource) {}
  login(username: string, password: string) {
    const roles: Role[] = ['director', 'operator', 'critic'];
    const role = roles.find((r) => r === username);
    const digest = (s: string) => createHash('sha256').update(s).digest();
    if (!role || !timingSafeEqual(digest(password), digest(env(`${role.toUpperCase()}_PASSWORD`)))) throw new UnauthorizedException('invalid credentials');
    const ttl = Number(process.env.TOKEN_TTL_SECONDS ?? 1800);
    return {
      token: jwt.sign({ role }, env('JWT_SECRET'), { subject: username, jwtid: randomUUID(), expiresIn: ttl, algorithm: 'HS256' }),
      role,
      expiresIn: ttl,
    };
  }
  async verify(token: string): Promise<User> {
    let user: User;
    try {
      user = jwt.verify(token, env('JWT_SECRET'), { algorithms: ['HS256'] }) as User;
    } catch {
      throw new UnauthorizedException('token is invalid or expired');
    }
    if (await this.db.getRepository(RevokedRow).existsBy({ jti: user.jti })) throw new UnauthorizedException('session was signed out');
    return user;
  }
  async logout(u: User) {
    await this.db.getRepository(RevokedRow).upsert({ jti: u.jti, expiresAt: new Date(u.exp * 1000) }, ['jti']);
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private reflector: Reflector,
    @Inject(Auth) private auth: Auth,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('public', targets)) return true;
    const req = ctx.switchToHttp().getRequest();
    const header: string = req.headers.authorization ?? '';
    if (!header.startsWith('Bearer ')) throw new UnauthorizedException('bearer token required');
    req.user = await this.auth.verify(header.slice(7));
    const roles = this.reflector.getAllAndOverride<Role[]>('roles', targets);
    if (roles && !roles.includes(req.user.role)) throw new ForbiddenException(`requires role ${roles.join(' or ')}`);
    return true;
  }
}
