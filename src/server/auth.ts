import type { Express, Request, Response, RequestHandler } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { recoveryMailer, requestCloudRecovery } from './recovery.js';

const profileFields = 'id,username,email,name,role,city,age,photoUrl';
const accountFields = profileFields + ',password';
const sessionDuration = 7 * 24 * 60 * 60 * 1000;

interface Account {
  id: number;
  username: string;
  email: string | null;
  name: string;
  role: 'user' | 'admin';
  password: string;
  city?: string;
  age?: number;
  photoUrl?: string;
}

const errors = {
  required: 'Preencha todos os campos.',
  username: 'Use um nome de usuário de até 64 caracteres, sem @.',
  email: 'Informe um e-mail válido.',
  name: 'Informe o nome.',
  password: 'Use pelo menos 8 caracteres e no máximo 72 bytes na nova senha.',
  currentPassword: 'Confira a senha atual.',
  credentials: 'Confira o e-mail ou nome de usuário e a senha.',
  duplicate: 'Esse e-mail ou nome de usuário já está em uso.',
  limit: 'Muitas tentativas. Aguarde um pouco e tente novamente.',
  invalidCode: 'O link é inválido ou expirou. Solicite outro link.',
  mailUnavailable: 'O envio de e-mails está indisponível. Fale com um administrador do JUMAS.',
  unavailable: 'Não foi possível concluir. Tente novamente.',
  unauthorized: 'Entre novamente para continuar.',
  denied: 'Acesso negado.',
  notFound: 'Usuário não encontrado.',
};

function fail(res: Response, status: number, code: keyof typeof errors) {
  return res.status(status).json({ code, error: errors[code] });
}

function route(action: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res) => {
    action(req, res).catch((err) => {
      if (err?.code === '23505') return fail(res, 409, 'duplicate');
      return fail(res, 503, 'unavailable');
    });
  };
}

function clean(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function validEmail(email: string) {
  return email.length <= 254 && /^[^@\s<>,;:"\\]+@[^@\s<>,;:"\\]+\.[^@\s<>,;:"\\]+$/u.test(email);
}

function validUsername(username: string) {
  return username.length > 0 && username.length <= 64 && !/[@\p{Cc}]/u.test(username);
}

function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && !!value.trim() && !bcrypt.truncates(value);
}

function cookieOptions(req: Request) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname);
  return { httpOnly: true, secure: !local || req.secure, sameSite: 'lax' as const, path: '/' };
}

function profile(account: Account) {
  const { id, username, name, email, role, city, age, photoUrl } = account;
  return { id, username, name, email, role, city, age, photoUrl };
}

// Limite por instância. As chaves expiram e não guardam endereços nem nomes.
const attempts = new Map<string, { count: number; until: number }>();
function overLimit(key: string, limit: number, interval = 60000) {
  const digest = createHash('sha256').update(key).digest('hex');
  const now = Date.now();
  const entry = attempts.get(digest);
  if (entry && entry.until > now) return ++entry.count > limit;
  if (attempts.size >= 5000) {
    for (const [k, item] of attempts) if (item.until <= now) attempts.delete(k);
    if (attempts.size >= 5000) return true;
  }
  attempts.set(digest, { count: 1, until: now + interval });
  return false;
}

export const requireUser: RequestHandler = (_req, res, next) => {
  if (!res.locals.account) return fail(res, 401, 'unauthorized');
  next();
};

export const isAdmin: RequestHandler = (_req, res, next) => {
  if (!res.locals.account) return fail(res, 401, 'unauthorized');
  if (res.locals.account.role !== 'admin') return fail(res, 403, 'denied');
  next();
};

export function installAuth(app: Express, db: SupabaseClient) {
  const configured = process.env.JWT_SECRET?.trim();
  if (process.env.NODE_ENV === 'production' && (!configured || configured.length < 32)) {
    throw new Error('Configure JWT_SECRET no servidor.');
  }
  const secret = configured || randomBytes(48).toString('base64url');
  const sendRecovery = recoveryMailer();
  const dummyHash = bcrypt.hashSync(randomBytes(24).toString('hex'), 10);

  // Os dois tipos de token não são intercambiáveis. Trocar a senha invalida ambos.
  function signature(account: Account, purpose: 'session' | 'reset') {
    const email = purpose === 'reset' ? account.email : null;
    return createHmac('sha256', secret)
      .update(JSON.stringify([purpose, account.id, account.password, email]))
      .digest('base64url');
  }

  function verify(token: unknown, audience: 'session' | 'reset') {
    if (typeof token !== 'string' || token.length > 2048) return null;
    try {
      const data = jwt.verify(token, secret, { algorithms: ['HS256'], audience });
      if (typeof data === 'object' && Number.isSafeInteger(data.id) && data.exp) return data;
    } catch { /* token incorreto ou expirado */ }
    return null;
  }

  function startSession(req: Request, res: Response, account: Account) {
    const token = jwt.sign({ id: account.id, version: signature(account, 'session') }, secret,
      { audience: 'session', expiresIn: '7d', jwtid: randomUUID() });
    res.cookie('token', token, { ...cookieOptions(req), maxAge: sessionDuration });
    return res.json({ user: profile(account) });
  }

  // Há cadastros antigos com espaços nas pontas. A comparação é literal, inclusive
  // para nomes com pontos, sublinhados e outros caracteres especiais.
  async function matching(field: 'username' | 'email', value: string, fields: string) {
    const literal = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = '^[[:space:]]*' + literal + '[[:space:]]*$';
    const { data, error } = await db.from('users').select(fields).filter(field, 'imatch', pattern).limit(2);
    if (error) throw error;
    return data as unknown as Account[];
  }

  async function findAccount(field: 'username' | 'email', value: string) {
    const matches = await matching(field, value, accountFields);
    if (matches.length === 1) return matches[0];
    return matches.find(account => account[field] === value);
  }

  async function alreadyUsed(field: 'username' | 'email', value: string, ownId?: number) {
    const matches = await matching(field, value, 'id');
    return matches.some(account => account.id !== ownId);
  }

  app.use(['/api/auth', '/api/users'], (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (req.method !== 'GET' && req.get('sec-fetch-site') === 'cross-site') return fail(res, 403, 'denied');
    next();
  });

  app.use(['/api/auth/login', '/api/auth/register', '/api/auth/forgot-password', '/api/auth/reset-password'],
    (req, res, next) => {
      if (req.method !== 'POST') return next();
      if (!req.is('application/json') || !req.body || typeof req.body !== 'object') return fail(res, 400, 'required');
      const ip = process.env.VERCEL_ENV ? req.get('x-vercel-forwarded-for') || req.ip : req.ip;
      if (overLimit(req.baseUrl + ':' + ip, 25)) return fail(res, 429, 'limit');
      next();
    });

  app.post('/api/auth/register', route(async (req, res) => {
    const username = clean(req.body.username);
    const email = clean(req.body.email).toLowerCase();
    const { password } = req.body;
    if (!validUsername(username)) return fail(res, 400, 'username');
    if (!validEmail(email)) return fail(res, 400, 'email');
    if (!validPassword(password)) return fail(res, 400, 'password');
    const collisions = await Promise.all([alreadyUsed('username', username), alreadyUsed('email', email)]);
    if (collisions.some(Boolean)) return fail(res, 409, 'duplicate');

    // As colunas são UNIQUE. Gravar o identificador normalizado também trata cadastros simultâneos.
    const { data, error } = await db.from('users').insert({
      username: username.toLowerCase(), email, name: clean(req.body.name) || username,
      password: await bcrypt.hash(password, 10), role: 'user',
    }).select(accountFields).single();
    if (error) throw error;
    return startSession(req, res, data as unknown as Account);
  }));

  app.post('/api/auth/login', route(async (req, res) => {
    const identifier = clean(req.body.identifier ?? req.body.username ?? req.body.email);
    const { password } = req.body;
    if (!identifier || identifier.length > 254 || typeof password !== 'string' || !password) {
      return fail(res, 400, 'required');
    }
    if (overLimit('login:' + identifier.toLowerCase(), 10)) return fail(res, 429, 'limit');
    const field = identifier.includes('@') ? 'email' : 'username';
    const account = await findAccount(field, identifier);
    const correct = await bcrypt.compare(password, account?.password || dummyHash);
    if (!account || !correct) return fail(res, 401, 'credentials');
    return startSession(req, res, account);
  }));

  app.post('/api/auth/forgot-password', route(async (req, res) => {
    const email = clean(req.body.email).toLowerCase();
    if (!validEmail(email)) return fail(res, 400, 'email');
    const language = req.body.language === 'es' ? 'es' : 'pt';
    if (overLimit('mail:' + email, 3, 15 * 60000)) return fail(res, 429, 'limit');
    if (process.env.JUMAS_DESKTOP_RECOVERY === '1' && !process.env.VERCEL_ENV) {
      const status = await requestCloudRecovery(email, language).catch(() => 503);
      if (status === 429) return fail(res, 429, 'limit');
      if (status !== 200) return fail(res, 503, 'mailUnavailable');
      return res.json({ success: true });
    }
    if (!sendRecovery) return fail(res, 503, 'mailUnavailable');
    const account = await findAccount('email', email);
    if (account?.email) {
      const token = jwt.sign({ id: account.id, version: signature(account, 'reset') }, secret,
        { audience: 'reset', expiresIn: '15m', jwtid: randomUUID() });
      try {
        await sendRecovery(account.email.trim(), token, language);
      } catch {
        return fail(res, 503, 'mailUnavailable');
      }
    }
    return res.json({ success: true });
  }));

  app.post('/api/auth/reset-password', route(async (req, res) => {
    const decoded = verify(req.body.token, 'reset');
    if (!decoded) return fail(res, 400, 'invalidCode');
    if (!validPassword(req.body.password)) return fail(res, 400, 'password');
    const { data, error } = await db.from('users').select('id,email,password').eq('id', decoded.id).maybeSingle();
    if (error) throw error;
    if (!data || decoded.version !== signature(data as Account, 'reset')) return fail(res, 400, 'invalidCode');
    // Apenas o primeiro envio com a mesma versão de senha pode concluir a troca.
    const result = await db.from('users').update({ password: await bcrypt.hash(req.body.password, 10) })
      .eq('id', data.id).eq('email', data.email).eq('password', data.password).select('id').maybeSingle();
    if (result.error) throw result.error;
    if (!result.data) return fail(res, 400, 'invalidCode');
    res.clearCookie('token', cookieOptions(req));
    return res.json({ success: true });
  }));

  app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('token', cookieOptions(req));
    res.json({ success: true });
  });

  app.use('/api', async (req, res, next) => {
    if (!req.cookies.token) return next();
    const decoded = verify(req.cookies.token, 'session');
    if (!decoded) {
      res.clearCookie('token', cookieOptions(req));
      return next();
    }
    try {
      const needsProfile = req.path === '/auth/me' || req.path === '/auth/profile';
      const fields = needsProfile ? accountFields : 'id,username,role,password';
      const { data, error } = await db.from('users').select(fields + ',last_active').eq('id', decoded.id).maybeSingle();
      if (error) throw error;
      const account = data as unknown as Account & { last_active: string };
      if (!account || decoded.version !== signature(account, 'session')) {
        res.clearCookie('token', cookieOptions(req));
        return next();
      }
      res.locals.account = account;
      if (!account.last_active || Date.now() - Date.parse(account.last_active) > 60000) {
        await db.from('users').update({ last_active: new Date().toISOString() }).eq('id', account.id);
      }
      next();
    } catch {
      return fail(res, 503, 'unavailable');
    }
  });

  app.get('/api/auth/me', requireUser, (_req, res) => {
    res.json({ user: profile(res.locals.account) });
  });

  app.get('/api/auth/session', requireUser, (_req, res) => {
    const { id, role } = res.locals.account;
    res.json({ id, role });
  });

  async function updateProfile(req: Request, res: Response, admin: boolean) {
    const body = req.body;
    const id = admin ? Number(req.params.id) : res.locals.account.id;
    const current: Account = res.locals.account;
    const ownAccount = id === current.id;
    if (ownAccount && body.role !== undefined && body.role !== current.role) {
      return fail(res, 403, 'denied');
    }
    const changes: Partial<Account> = {};
    if (body.name !== undefined) {
      const name = clean(body.name);
      if (!name) return fail(res, 400, 'name');
      changes.name = name;
    }
    if (body.email !== undefined && (admin || clean(body.email).toLowerCase() !== clean(current.email).toLowerCase())) {
      const email = clean(body.email).toLowerCase();
      if (!validEmail(email)) return fail(res, 400, 'email');
      if (await alreadyUsed('email', email, id)) return fail(res, 409, 'duplicate');
      changes.email = email;
    }
    if (body.username !== undefined && (admin || clean(body.username).toLowerCase() !== clean(current.username).toLowerCase())) {
      const username = clean(body.username).toLowerCase();
      if (!validUsername(username)) return fail(res, 400, 'username');
      if (await alreadyUsed('username', username, id)) return fail(res, 409, 'duplicate');
      changes.username = username;
    }
    if (ownAccount && (body.password || changes.email || changes.username)) {
      if (typeof body.currentPassword !== 'string' || !await bcrypt.compare(body.currentPassword, current.password)) {
        return fail(res, 403, 'currentPassword');
      }
    }
    if (body.password) {
      if (!validPassword(body.password)) return fail(res, 400, 'password');
      changes.password = await bcrypt.hash(body.password, 10);
    }
    if (admin && body.role !== undefined) {
      if (!['admin', 'user'].includes(body.role)) return fail(res, 400, 'denied');
      changes.role = body.role;
    }
    if (body.city !== undefined) changes.city = body.city;
    if (body.age !== undefined) changes.age = body.age;
    // O endereço interno da miniatura é só para leitura, inclusive em clientes antigos.
    if (body.photoUrl !== undefined && body.photoUrl !== `/api/users/${id}/photo`) changes.photoUrl = body.photoUrl;
    let query = db.from('users').update(changes).eq('id', id);
    if (ownAccount) query = query.eq('password', current.password);
    const { data, error } = await query.select(accountFields).maybeSingle();
    if (error) throw error;
    if (!data) return admin ? fail(res, 404, 'notFound') : fail(res, 401, 'unauthorized');
    const updated = data as unknown as Account;
    if (!ownAccount) return res.json({ success: true, user: profile(updated) });
    return startSession(req, res, updated);
  }

  app.patch('/api/auth/profile', requireUser, route((req, res) => updateProfile(req, res, false)));
  app.patch('/api/users/:id', isAdmin, route((req, res) => updateProfile(req, res, true)));
}
