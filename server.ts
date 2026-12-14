import express from "express";
import { createClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import { createHash, randomUUID } from "node:crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || "super-secret-key-for-dev";

// Supabase Client Initialization
const supabaseUrl = process.env.SUPABASE_URL || "";
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!supabaseUrl || !supabaseServiceKey) {
  console.error("ERRO CRITICO: SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY não configurados nas variáveis de ambiente!");
}

const supabase = supabaseUrl && supabaseServiceKey 
  ? createClient(supabaseUrl, supabaseServiceKey) 
  : ({} as any); // Previne crash imediato para a página poder retornar um erro mais legível

// ─── Cache em memória (server-side) ──────────────────────────────────────────
// Guarda as respostas das APIs principais para evitar round-trips ao Supabase
// a cada request. Invalida automaticamente após o TTL.
interface MemCacheEntry { data: any; expiresAt: number; }
const memCache = new Map<string, MemCacheEntry>();
const MEM_TTL_MS = 2 * 60 * 1000; // 2 minutos

function getCached(key: string): any | null {
  const entry = memCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) { memCache.delete(key); return null; }
  return entry.data;
}
function setCache(key: string, data: any, ttl = MEM_TTL_MS) {
  memCache.set(key, { data, expiresAt: Date.now() + ttl });
}
function invalidateCache(...keys: string[]) {
  keys.forEach(k => memCache.delete(k));
}

async function readSongPages(userId?: number) {
  const forFavorites = userId !== undefined;
  const key = forFavorites ? 'songId' : 'id';
  const pageSize = 500;
  const rows = [];
  let lastId: number | undefined;
  for (;;) {
    let query = forFavorites
      ? supabase.from('user_favorites').select('songId').eq('userId', userId)
      : supabase.from('songs').select('*');
    query = query.order(key).limit(pageSize);
    if (lastId !== undefined) query = query.gt(key, lastId);
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
    lastId = data[data.length - 1][key];
  }
}

class SongCoverError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function storeSongCover(value: string | null, restoredCovers?: Map<string, string>) {
  if (value == null) return value;
  if (typeof value !== 'string') throw new SongCoverError(400, 'A capa da música precisa ser uma imagem ou URL.');
  const dataUrl = value.trimStart();
  if (!/^data:/i.test(dataUrl)) return value;

  const comma = dataUrl.indexOf(',');
  const header = dataUrl.slice(5, comma).split(';');
  let mime = header.shift()!.toLowerCase();
  if (comma < 0 || !/^image\/[a-z0-9][a-z0-9.+-]*$/.test(mime)) {
    throw new SongCoverError(400, 'A capa da música tem um formato de imagem inválido.');
  }
  if (mime === 'image/jpg' || mime === 'image/pjpeg') mime = 'image/jpeg';
  if (mime === 'image/x-png') mime = 'image/png';
  const payload = dataUrl.slice(comma + 1);
  let bytes: Buffer;
  try {
    if (header.at(-1)?.toLowerCase() === 'base64') {
      bytes = Buffer.from(atob(payload.includes('%') ? decodeURIComponent(payload) : payload), 'latin1');
    } else {
      // Decode percent escapes as individual bytes, including non-UTF-8 formats.
      // Unescaped characters in text formats such as SVG retain their UTF-8 bytes.
      bytes = Buffer.from(payload.replace(/%([\da-f]{2})|[^%]+/gi, (part, hex) =>
        hex ? String.fromCharCode(parseInt(hex, 16)) : Buffer.from(part).toString('latin1')), 'latin1');
    }
    if (!bytes.length) throw Error();
  } catch {
    throw new SongCoverError(400, 'Os dados da imagem da capa estão vazios ou inválidos.');
  }

  const extensions: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
    'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/tiff': 'tif',
    'image/heic': 'heic', 'image/heif': 'heif', 'image/apng': 'apng', 'image/jxl': 'jxl',
    'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico',
  };
  const hash = createHash('sha256').update(bytes).digest('hex');
  const key = `songs/covers/${hash}.${extensions[mime] ?? 'img'}`;
  const existing = restoredCovers?.get(key);
  if (existing) return existing;
  const bucket = supabase.storage.from('images');
  const { error } = await bucket.upload(key, bytes, { contentType: mime, cacheControl: '31536000', upsert: false });
  if (error && !['ResourceAlreadyExists', 'KeyAlreadyExists', 'Duplicate'].includes(error.statusCode) &&
      !/already exists/i.test(error.message)) {
    throw new SongCoverError(502, 'Não foi possível armazenar a capa da música.');
  }
  const { publicUrl } = bucket.getPublicUrl(key).data;
  restoredCovers?.set(key, publicUrl);
  return publicUrl;
}


const app = express();
const PORT = 3000;

  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ limit: '100mb', extended: true }));
  app.use(cookieParser());

  // Global middleware to track activity
  app.use(async (req, res, next) => {
    const token = req.cookies.token;
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET) as any;
        await supabase.from('users').update({ last_active: new Date().toISOString() }).eq('id', decoded.id);
      } catch (e) {
        // Ignore invalid tokens
      }
    }
    next();
  });

  // API routes
  app.post("/api/auth/register", async (req, res) => {
    const { username, email, password, name, adminCode } = req.body;
    
    if (!username || !password || !name) {
      return res.status(400).json({ error: "Todos os campos são obrigatórios" });
    }

    try {
      const hashedPassword = bcrypt.hashSync(password, 10);
      
      const { count: userCount } = await supabase.from('users').select('*', { count: 'exact', head: true });
      let role = userCount === 0 ? 'admin' : 'user';
      
      if (adminCode === (process.env.ADMIN_REGISTRATION_CODE || "JUMAS_ADMIN")) {
        role = 'admin';
      }

      const { data: newUser, error } = await supabase
        .from('users')
        .insert([{ username, email, password: hashedPassword, name, role }])
        .select()
        .single();

      if (error) throw error;
      
      const token = jwt.sign({ id: newUser.id, username, email, name, role }, JWT_SECRET, { expiresIn: "7d" });
      
      res.cookie("token", token, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
      });
      
      res.json({ user: { id: newUser.id, username, email, name, role } });
    } catch (error: any) {
      if (error.code === "23505") { // Postgres unique violation
        if (error.message.includes("email")) {
          return res.status(400).json({ error: "E-mail já cadastrado" });
        }
        return res.status(400).json({ error: "Nome de usuário já cadastrado" });
      }
      console.error("Register error:", error);
      res.status(500).json({ error: "Erro interno do servidor" });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ error: "Usuário e senha são obrigatórios" });
    }

    try {
      const { data: user, error } = await supabase
        .from('users')
        .select('*')
        .eq('username', username)
        .single();

      if (error || !user || !bcrypt.compareSync(password, user.password)) {
        return res.status(401).json({ error: "Credenciais inválidas" });
      }

      const token = jwt.sign({ id: user.id, username: user.username, name: user.name, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
      
      res.cookie("token", token, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
      });
      
      res.json({ user: { id: user.id, username: user.username, name: user.name, role: user.role } });
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({ error: "Erro interno do servidor" });
    }
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    const { username, email, password } = req.body;
    
    if (!username || !email || !password) {
      return res.status(400).json({ error: "Usuário, e-mail e nova senha são obrigatórios" });
    }

    try {
      const { data: user, error } = await supabase
        .from('users')
        .select('id')
        .eq('username', username)
        .eq('email', email)
        .single();

      if (error || !user) {
        return res.status(400).json({ error: "Nome de usuário ou e-mail incorretos" });
      }

      const hashedPassword = bcrypt.hashSync(password, 10);
      
      const { error: updateError } = await supabase
        .from('users')
        .update({ password: hashedPassword })
        .eq('id', user.id);

      if (updateError) {
        throw updateError;
      }

      res.json({ success: true, message: "Senha redefinida com sucesso" });
    } catch (error) {
      console.error("Reset password error:", error);
      res.status(500).json({ error: "Erro ao redefinir a senha" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    res.clearCookie("token");
    res.json({ success: true });
  });

  app.get("/api/auth/me", async (req, res) => {
    const token = req.cookies.token;
    
    if (!token) {
      return res.status(401).json({ error: "Não autenticado" });
    }

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const { data: user, error } = await supabase
        .from('users')
        .select('id, username, email, name, role, photoUrl')
        .eq('id', decoded.id)
        .single();
      
      if (error || !user) {
        res.clearCookie("token");
        return res.status(401).json({ error: "Usuário não encontrado" });
      }
      
      res.json({ user });
    } catch (error) {
      res.clearCookie("token");
      res.status(401).json({ error: "Token inválido ou expirado" });
    }
  });

  // Admin middleware
  const isAdmin = async (req: any, res: any, next: any) => {
    const token = req.cookies.token;
    if (!token) {
      console.log("Admin check failed: No token found");
      return res.status(401).json({ error: "Não autenticado" });
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const { data: user, error } = await supabase
        .from('users')
        .select('role, username')
        .eq('id', decoded.id)
        .single();

      if (error || !user) {
        console.log(`Admin check failed: User ID ${decoded.id} not found in database`);
        return res.status(403).json({ error: "Usuário não encontrado" });
      }
      if (user.role !== 'admin') {
        console.log(`Admin check failed: User ${user.username} has role ${user.role}, not admin`);
        return res.status(403).json({ error: "Acesso negado" });
      }
      console.log(`Admin check passed for user: ${user.username}`);
      req.user = decoded;
      next();
    } catch (error) {
      console.log("Admin check failed: Token verification error", error);
      res.status(401).json({ error: "Token inválido" });
    }
  };

  // User management routes
  app.get("/api/users", isAdmin, async (req, res) => {
    try {
      const { data: users, error } = await supabase
        .from('users')
        .select('id, username, email, name, role, last_active, city, age, photoUrl')
        .order('id', { ascending: false });
      
      if (error) throw error;
      res.json({ users });
    } catch (error) {
      res.status(500).json({ error: "Erro ao buscar usuários" });
    }
  });

  app.patch("/api/users/:id", isAdmin, async (req: any, res: any) => {
    const { id } = req.params;
    const body = req.body;

    try {
      const { data: existingUser, error: getError } = await supabase
        .from('users')
        .select('*')
        .eq('id', id)
        .single();

      if (getError || !existingUser) {
        return res.status(404).json({ error: "Usuário não encontrado" });
      }

      const updates: any = {};
      if (body.username !== undefined) updates.username = body.username;
      if (body.email !== undefined) updates.email = body.email;
      if (body.name !== undefined) updates.name = body.name;
      if (body.role !== undefined) updates.role = body.role;
      if (body.city !== undefined) updates.city = body.city;
      if (body.age !== undefined) updates.age = body.age;
      if (body.photoUrl !== undefined) updates.photoUrl = body.photoUrl;
      if (body.password !== undefined && body.password !== "") updates.password = bcrypt.hashSync(body.password, 10);

      if (updates.role && updates.role !== existingUser.role) {
        console.log(`[ADMIN ACTION] User ${req.user.username} is changing role of user id ${id} from ${existingUser.role} to ${updates.role}`);
      }

      const { error: updateError } = await supabase
        .from('users')
        .update(updates)
        .eq('id', id);

      if (updateError) throw updateError;
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error updating user:", error);
      if (error.code === "23505") {
        if (error.message.includes("email")) {
          return res.status(400).json({ error: "E-mail já cadastrado" });
        }
        return res.status(400).json({ error: "Nome de usuário já cadastrado" });
      }
      res.status(500).json({ error: "Erro ao atualizar usuário" });
    }
  });

  // Artist management routes
  app.get("/api/artists", async (req, res) => {
    const cached = getCached('artists');
    if (cached) return res.json({ artists: cached });
    try {
      const { data: artists, error } = await supabase.from('artists').select('*');
      if (error) throw error;
      setCache('artists', artists);
      res.json({ artists });
    } catch (error) {
      res.status(500).json({ error: "Erro ao buscar artistas" });
    }
  });

  app.post("/api/artists", isAdmin, async (req, res) => {
    const { name, photoUrl, biography } = req.body;
    try {
      const { data: artist, error } = await supabase
        .from('artists')
        .insert([{ name, photoUrl, biography }])
        .select()
        .single();
      if (error) throw error;
      invalidateCache('artists');
      res.json({ artist });
    } catch (error) {
      res.status(500).json({ error: "Erro ao criar artista" });
    }
  });

  app.put("/api/artists/:id", isAdmin, async (req, res) => {
    const { id } = req.params;
    const { name, photoUrl, biography } = req.body;
    try {
      const { error } = await supabase
        .from('artists')
        .update({ name, photoUrl, biography })
        .eq('id', id);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao atualizar artista" });
    }
  });

  app.delete("/api/artists/:id", isAdmin, async (req, res) => {
    const { id } = req.params;
    try {
      await supabase.from('songs').update({ artistId: null }).eq('artistId', id);
      const { error } = await supabase.from('artists').delete().eq('id', id);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao excluir artista" });
    }
  });

  // Songbook management routes
  app.get("/api/songbooks", async (req, res) => {
    const cached = getCached('songbooks');
    if (cached) return res.json({ songbooks: cached });
    try {
      const { data: songbooks, error } = await supabase.from('songbooks').select('*');
      if (error) throw error;
      setCache('songbooks', songbooks);
      res.json({ songbooks });
    } catch (error) {
      res.status(500).json({ error: "Erro ao buscar cancioneiros" });
    }
  });

  app.post(
    "/api/songbooks/pdf-upload",
    (_req, res, next) => {
      res.set("Cache-Control", "no-store");
      next();
    },
    isAdmin,
    async (_req, res) => {
      try {
        const pdfs = supabase.storage.from("pdfs");
        const objectPath = `songbooks/${randomUUID()}.pdf`;
        const { data, error } = await pdfs.createSignedUploadUrl(objectPath);
        if (error) throw error;
        const { publicUrl } = pdfs.getPublicUrl(objectPath).data;
        res.json({ path: objectPath, token: data.token, publicUrl });
      } catch {
        res.status(502).json({ error: "Não foi possível preparar o envio do PDF." });
      }
    }
  );

  app.post("/api/songbooks", isAdmin, async (req, res) => {
    const { name, image, pdfUrl } = req.body;
    try {
      const { data: songbook, error } = await supabase
        .from('songbooks')
        .insert([{ name, image, pdfUrl }])
        .select()
        .single();
      if (error) throw error;
      invalidateCache('songbooks');
      res.json({ songbook });
    } catch (error) {
      res.status(500).json({ error: "Erro ao criar cancioneiro" });
    }
  });

  app.patch("/api/songbooks/:id", isAdmin, async (req, res) => {
    const { id } = req.params;
    const { name, image, pdfUrl } = req.body;
    try {
      const { error } = await supabase
        .from('songbooks')
        .update({ name, image, pdfUrl })
        .eq('id', id);
      if (error) throw error;
      invalidateCache('songbooks');
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao atualizar cancioneiro" });
    }
  });

  app.delete("/api/songbooks/:id", isAdmin, async (req, res) => {
    const { id } = req.params;
    try {
      await supabase.from('user_favorites').delete().in('songId', (await supabase.from('songs').select('id').eq('songbookId', id)).data?.map(s => s.id) || []);
      await supabase.from('playlist_songs').delete().in('songId', (await supabase.from('songs').select('id').eq('songbookId', id)).data?.map(s => s.id) || []);
      await supabase.from('songs').delete().eq('songbookId', id);
      const { error } = await supabase.from('songbooks').delete().eq('id', id);
      if (error) throw error;
      invalidateCache('songbooks', 'songs_base');
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao excluir cancioneiro" });
    }
  });

  // Song management routes
  app.get("/api/songs", async (req, res) => {
    const token = req.cookies.token;
    let userId: number | null = null;

    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET) as any;
        userId = decoded.id;
      } catch (e) {}
    }

    try {
      // Cache base songs (sem favoritos — favoritos são por usuário)
      let songs = getCached('songs_base');
      if (!songs) {
        songs = await readSongPages();
        setCache('songs_base', songs);
      }

      const favorites = userId == null ? [] : await readSongPages(userId);
      const favoriteSongIds = new Set(favorites.map(f => f.songId));

      const mappedSongs = songs.map((song: any) => ({
        ...song,
        isFavorite: favoriteSongIds.has(song.id),
        videoUrls: song.videoUrls || []
      }));

      res.json({ songs: mappedSongs });
    } catch (error) {
      console.error("Error fetching songs:", error);
      res.status(500).json({ error: "Erro ao buscar músicas" });
    }
  });

  app.post("/api/songs/:id/favorite", async (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Não autenticado" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const userId = decoded.id;
      const songId = parseInt(req.params.id, 10);

      const { data: existing, error: checkError } = await supabase
        .from('user_favorites')
        .select('*')
        .eq('userId', userId)
        .eq('songId', songId)
        .single();

      if (existing) {
        await supabase.from('user_favorites').delete().eq('userId', userId).eq('songId', songId);
        res.json({ isFavorite: false });
      } else {
        await supabase.from('user_favorites').insert([{ userId, songId }]);
        res.json({ isFavorite: true });
      }
    } catch (error) {
      console.error('Error in toggleFavorite:', error);
      res.status(500).json({ error: "Erro ao favoritar música" });
    }
  });

  app.post("/api/songs/:id/view", async (req, res) => {
    const { id } = req.params;
    try {
      const { data: song } = await supabase.from('songs').select('view_count').eq('id', id).single();
      const currentCount = song?.view_count || 0;
      await supabase.from('songs').update({ view_count: currentCount + 1 }).eq('id', id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao registrar visualização" });
    }
  });

  app.post("/api/songs", isAdmin, async (req, res) => {
    const { title, category, number, content, content_simplified, content_lyrics, songbookId, artistId, artistIds, isFavorite, imageUrl, videoUrl, videoUrls } = req.body;
    try {
      const { data: song, error } = await supabase
        .from('songs')
        .insert([{ 
          title, 
          category, 
          number, 
          content, 
          content_simplified: content_simplified || null, 
          content_lyrics: content_lyrics || null, 
          songbookId, 
          artistId, 
          artistIds: artistIds || [],
          isFavorite: !!isFavorite, 
          imageUrl: await storeSongCover(imageUrl ?? null),
          videoUrl: videoUrl || null, 
          videoUrls: videoUrls || [] 
        }])
        .select()
        .single();
      
      if (error) throw error;
      invalidateCache('songs_base');
      res.json({ song });
    } catch (error) {
      if (error instanceof SongCoverError) return res.status(error.status).json({ error: error.message });
      console.error('Error creating song:', error);
      res.status(500).json({ error: "Erro ao criar música" });
    }
  });

  app.patch("/api/songs/:id", isAdmin, async (req, res) => {
    const { id } = req.params;
    const updates = { ...req.body };
    delete updates.id;

    try {
      if ('imageUrl' in updates) updates.imageUrl = await storeSongCover(updates.imageUrl);
      const { error } = await supabase.from('songs').update(updates).eq('id', id);
      if (error) throw error;
      invalidateCache('songs_base');
      res.json({ success: true, imageUrl: updates.imageUrl });
    } catch (error) {
      if (error instanceof SongCoverError) return res.status(error.status).json({ error: error.message });
      console.error('Error updating song:', error);
      res.status(500).json({ error: "Erro ao atualizar música" });
    }
  });

  app.delete("/api/songs/:id", isAdmin, async (req, res) => {
    const { id } = req.params;
    try {
      await supabase.from('user_favorites').delete().eq('songId', id);
      await supabase.from('playlist_songs').delete().eq('songId', id);
      const { error } = await supabase.from('songs').delete().eq('id', id);
      if (error) throw error;
      invalidateCache('songs_base');
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao excluir música" });
    }
  });

  // Playlist routes
  app.get("/api/playlists", async (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Não autenticado" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const userId = decoded.id;
      
      const { data: playlists, error } = await supabase
        .from('playlists')
        .select('*')
        .eq('userId', userId)
        .order('createdAt', { ascending: false });
      
      if (error) throw error;
      res.json({ playlists });
    } catch (error) {
      res.status(500).json({ error: "Erro ao buscar listas" });
    }
  });

  app.post("/api/playlists", async (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Não autenticado" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const userId = decoded.id;
      const { name, description, date } = req.body;
      
      const shareId = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
      
      const { data: playlist, error } = await supabase
        .from('playlists')
        .insert([{ name, description, date, userId, shareId }])
        .select()
        .single();
      
      if (error) throw error;
      res.json({ playlist });
    } catch (error) {
      res.status(500).json({ error: "Erro ao criar lista" });
    }
  });

  app.post("/api/playlists/create-favorites", async (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Não autenticado" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const userId = decoded.id;
      
      const shareId = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
      
      const { data: playlist, error } = await supabase
        .from('playlists')
        .insert([{ name: 'Favoritas', description: 'Minhas músicas favoritas', userId, shareId }])
        .select()
        .single();

      if (error) throw error;

      const { data: favoriteSongs } = await supabase.from('user_favorites').select('songId').eq('userId', userId);
      
      if (favoriteSongs && favoriteSongs.length > 0) {
        const playlistSongs = favoriteSongs.map((fav, index) => ({
          playlistId: playlist.id,
          songId: fav.songId,
          position: index + 1
        }));
        await supabase.from('playlist_songs').insert(playlistSongs);
      }
      
      res.json({ playlist });
    } catch (error) {
      res.status(500).json({ error: "Erro ao criar lista de favoritas" });
    }
  });

  app.get("/api/playlists/:id", async (req, res) => {
    const { id } = req.params;
    try {
      // Try both id and shareId
      let query = supabase.from('playlists').select('*');
      if (isNaN(Number(id))) {
        query = query.eq('shareId', id);
      } else {
        query = query.or(`id.eq.${id},shareId.eq.${id}`);
      }
      
      const { data: playlist, error } = await query.single();
      if (error || !playlist) return res.status(404).json({ error: "Lista não encontrada" });
      
      const { data: playlistSongs, error: songsError } = await supabase
        .from('playlist_songs')
        .select('songs(*), position')
        .eq('playlistId', playlist.id)
        .order('position', { ascending: true });
      
      if (songsError) throw songsError;
      
      const songs = playlistSongs.map((ps: any) => ({
        ...ps.songs,
        position: ps.position
      }));
      
      res.json({ playlist, songs });
    } catch (error) {
      res.status(500).json({ error: "Erro ao buscar lista" });
    }
  });

  app.delete("/api/playlists/:id", async (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Não autenticado" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const userId = decoded.id;
      const { id } = req.params;
      
      const { data: playlist } = await supabase.from('playlists').select('userId').eq('id', id).single();
      if (!playlist || playlist.userId !== userId) return res.status(403).json({ error: "Acesso negado" });
      
      await supabase.from('playlist_songs').delete().eq('playlistId', id);
      await supabase.from('playlists').delete().eq('id', id);
      
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao excluir lista" });
    }
  });

  app.post("/api/playlists/:id/songs", async (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Não autenticado" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const userId = decoded.id;
      const { id } = req.params;
      const { songId } = req.body;
      
      const { data: playlist } = await supabase.from('playlists').select('userId').eq('id', id).single();
      if (!playlist || playlist.userId !== userId) return res.status(403).json({ error: "Acesso negado" });
      
      const { data: maxPosData } = await supabase
        .from('playlist_songs')
        .select('position')
        .eq('playlistId', id)
        .order('position', { ascending: false })
        .limit(1);
        
      const position = (maxPosData?.[0]?.position || 0) + 1;
      
      const { error } = await supabase.from('playlist_songs').insert([{ playlistId: id, songId, position }]);
      if (error) {
        if (error.code === '23505') return res.status(400).json({ error: "Música já está na lista" });
        throw error;
      }
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao adicionar música à lista" });
    }
  });

  app.delete("/api/playlists/:id/songs/:songId", async (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Não autenticado" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const userId = decoded.id;
      const { id, songId } = req.params;
      
      const { data: playlist } = await supabase.from('playlists').select('userId').eq('id', id).single();
      if (!playlist || playlist.userId !== userId) return res.status(403).json({ error: "Acesso negado" });
      
      await supabase.from('playlist_songs').delete().eq('playlistId', id).eq('songId', songId);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao remover música da lista" });
    }
  });

  app.put("/api/playlists/:id/songs/reorder", async (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Não autenticado" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const userId = decoded.id;
      const { id } = req.params;
      const { songIds } = req.body; 
      
      const { data: playlist } = await supabase.from('playlists').select('userId').eq('id', id).single();
      if (!playlist || playlist.userId !== userId) return res.status(403).json({ error: "Acesso negado" });
      
      // Update positions
      for (let i = 0; i < songIds.length; i++) {
        await supabase
          .from('playlist_songs')
          .update({ position: i + 1 })
          .eq('playlistId', id)
          .eq('songId', songIds[i]);
      }
      
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao reordenar músicas" });
    }
  });

  app.patch("/api/users/:id/role", isAdmin, async (req: any, res: any) => {
    const { id } = req.params;
    const { role } = req.body;

    if (!['admin', 'user'].includes(role)) {
      return res.status(400).json({ error: "Papel inválido" });
    }

    try {
      const { data: user, error: getError } = await supabase.from('users').select('username').eq('id', id).single();
      if (getError || !user) return res.status(404).json({ error: "Usuário não encontrado" });

      console.log(`[ADMIN ACTION] User ${req.user.username} is toggling role of user ${user.username} (id ${id}) to ${role}`);
      
      const { error } = await supabase.from('users').update({ role }).eq('id', id);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      console.error("Error toggling user role:", error);
      res.status(500).json({ error: "Erro ao atualizar papel" });
    }
  });

  app.delete("/api/users/:id", isAdmin, async (req: any, res: any) => {
    const { id } = req.params;
    const adminId = req.user.id;

    if (parseInt(id) === adminId) {
      return res.status(400).json({ error: "Você não pode excluir sua própria conta." });
    }

    try {
      const { data: user, error: getError } = await supabase.from('users').select('username, role').eq('id', id).single();
      if (getError || !user) return res.status(404).json({ error: "Usuário não encontrado" });

      console.log(`[ADMIN ACTION] User ${req.user.username} is deleting account of user ${user.username} (id ${id})`);

      // Clean up related data
      await supabase.from('user_favorites').delete().eq('userId', id);
      const { data: playlists } = await supabase.from('playlists').select('id').eq('userId', id);
      if (playlists && playlists.length > 0) {
        const playlistIds = playlists.map((p: any) => p.id);
        await supabase.from('playlist_songs').delete().in('playlistId', playlistIds);
        await supabase.from('playlists').delete().eq('userId', id);
      }

      const { error } = await supabase.from('users').delete().eq('id', id);
      if (error) throw error;

      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting user:", error);
      res.status(500).json({ error: "Erro ao excluir usuário" });
    }
  });

  app.patch("/api/auth/profile", async (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Não autenticado" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const { name, username, email, password, city, age, photoUrl } = req.body;

      const updates: any = { name, username, email, city, age, photoUrl };

      if (password) {
        updates.password = bcrypt.hashSync(password, 10);
      }

      const { error } = await supabase.from('users').update(updates).eq('id', decoded.id);
      if (error) throw error;

      // Generate new token with updated info
      const userPayload = { id: decoded.id, username, email, name, role: decoded.role, city, age, photoUrl };
      const newToken = jwt.sign(userPayload, JWT_SECRET, { expiresIn: "7d" });
      
      res.cookie("token", newToken, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        maxAge: 7 * 24 * 60 * 60 * 1000
      });

      res.json({ user: userPayload });
    } catch (error: any) {
      if (error.code === "23505") {
        if (error.message.includes("email")) {
          return res.status(400).json({ error: "E-mail já cadastrado" });
        }
        return res.status(400).json({ error: "Nome de usuário já cadastrado" });
      }
      res.status(500).json({ error: "Erro ao atualizar perfil" });
    }
  });

  // App Settings routes
  app.get("/api/backup", isAdmin, async (req, res) => {
    try {
      const { data: artists } = await supabase.from('artists').select('*');
      const { data: songbooks } = await supabase.from('songbooks').select('*');
      const songs = await readSongPages();
      const { data: academy } = await supabase.from('academy').select('*');
      const { data: playlists } = await supabase.from('playlists').select('*');
      const { data: playlist_songs } = await supabase.from('playlist_songs').select('*');
      const { data: user_favorites } = await supabase.from('user_favorites').select('*');
      res.json({ artists, songbooks, songs, academy, playlists, playlist_songs, user_favorites });
    } catch (error) {
      res.status(500).json({ error: "Erro ao gerar backup" });
    }
  });

  app.post("/api/restore", isAdmin, async (req: any, res: any) => {
    const { artists, songbooks, songs, academy, playlists, playlist_songs, user_favorites } = req.body;
    
    if (!req.body || Object.keys(req.body).length === 0) {
      return res.status(400).json({ error: "O arquivo de backup está vazio ou em formato inválido." });
    }

    // Helper: delete all rows from a table in small batches to avoid timeout
    const deleteAllInBatches = async (table: string, idCol = 'id') => {
      while (true) {
        const { data, error } = await (supabase as any).from(table).select(idCol).limit(100);
        if (error || !data || data.length === 0) break;
        const ids = data.map((r: any) => r[idCol]);
        await (supabase as any).from(table).delete().in(idCol, ids);
        if (data.length < 100) break;
      }
    };

    // Helper: insert an array in small chunks
    const insertInChunks = async (table: string, rows: any[], chunkSize = 20) => {
      const results: any[] = [];
      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const { data, error } = await (supabase as any).from(table).insert(chunk).select();
        if (error) throw new Error(`${table} insert error: ${error.message}`);
        if (data) results.push(...data);
      }
      return results;
    };

    try {
      const restoredCovers = new Map<string, string>();
      for (const song of songs ?? []) {
        if ('imageUrl' in song) song.imageUrl = await storeSongCover(song.imageUrl, restoredCovers);
      }
      // Clear existing data in dependency order (small batches to avoid timeout)
      await deleteAllInBatches('playlist_songs', 'songId');
      await deleteAllInBatches('user_favorites', 'songId');
      await deleteAllInBatches('songs');
      await deleteAllInBatches('songbooks');
      await deleteAllInBatches('artists');
      await deleteAllInBatches('academy');
      await deleteAllInBatches('playlists');

      const artistMap = new Map();
      if (artists && artists.length > 0) {
        const toInsert = artists.map(({ id, ...rest }: any) => rest);
        const inserted = await insertInChunks('artists', toInsert);
        inserted.forEach((row: any, i: number) => artistMap.set(artists[i].id, row.id));
      }

      const songbookMap = new Map();
      if (songbooks && songbooks.length > 0) {
        const toInsert = songbooks.map(({ id, ...rest }: any) => rest);
        const inserted = await insertInChunks('songbooks', toInsert);
        inserted.forEach((row: any, i: number) => songbookMap.set(songbooks[i].id, row.id));
      }

      const songMap = new Map();
      if (songs && songs.length > 0) {
        const toInsert = songs.map((s: any) => {
          const { id, ...rest } = s;
          if (rest.artistId) rest.artistId = artistMap.get(rest.artistId) || null;
          if (rest.songbookId) rest.songbookId = songbookMap.get(rest.songbookId) || null;
          if (rest.artistIds && Array.isArray(rest.artistIds)) {
            rest.artistIds = rest.artistIds.map((aid: number) => artistMap.get(aid)).filter(Boolean);
          }
          rest.videoUrls = rest.videoUrls
            ? (typeof rest.videoUrls === 'string' ? JSON.parse(rest.videoUrls) : rest.videoUrls)
            : [];
          return rest;
        });
        const inserted = await insertInChunks('songs', toInsert, 20);
        inserted.forEach((row: any, i: number) => songMap.set(songs[i].id, row.id));
      }

      if (academy && academy.length > 0) {
        const toInsert = academy.map(({ id, ...rest }: any) => rest);
        await insertInChunks('academy', toInsert);
      }

      const playlistMap = new Map();
      if (playlists && playlists.length > 0) {
        const toInsert = playlists.map(({ id, ...rest }: any) => rest);
        const inserted = await insertInChunks('playlists', toInsert);
        inserted.forEach((row: any, i: number) => playlistMap.set(playlists[i].id, row.id));
      }

      if (playlist_songs && playlist_songs.length > 0) {
        const mapped = playlist_songs
          .map((ps: any) => ({ playlistId: playlistMap.get(ps.playlistId), songId: songMap.get(ps.songId), position: ps.position }))
          .filter((ps: any) => ps.playlistId && ps.songId);
        if (mapped.length > 0) await insertInChunks('playlist_songs', mapped, 100);
      }

      if (user_favorites && user_favorites.length > 0) {
        const mapped = user_favorites
          .map((uf: any) => ({ userId: uf.userId, songId: songMap.get(uf.songId) }))
          .filter((uf: any) => uf.userId && uf.songId);
        if (mapped.length > 0) await insertInChunks('user_favorites', mapped, 100);
      }



      invalidateCache('artists', 'songbooks', 'songs_base', 'academy');
      res.json({ success: true });
    } catch (error: any) {
      if (error instanceof SongCoverError) return res.status(error.status).json({ error: error.message });
      console.error("RESTORE error:", error);
      res.status(500).json({ error: `Falha na restauração: ${error.message}`, details: error.message });
    }
  });

  app.get("/api/settings/loading-image", async (req, res) => {
    try {
      const { data: setting } = await supabase.from('app_settings').select('value').eq('key', 'loading_image').single();
      res.json({ url: setting?.value || "https://i0.wp.com/schoenstatt.org.br/wp-content/uploads/2017/10/Mater-Admirabilis.jpg?fit=400%2C400&ssl=1" });
    } catch (error) {
      res.status(500).json({ error: "Erro ao buscar imagem de carregamento" });
    }
  });

  app.post("/api/settings/loading-image", isAdmin, async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: "URL é obrigatória" });

    try {
      await supabase.from('app_settings').upsert({ key: 'loading_image', value: url });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao atualizar imagem de carregamento" });
    }
  });

  app.get("/api/settings/app-icon", async (req, res) => {
    try {
      const { data: setting } = await supabase.from('app_settings').select('value').eq('key', 'app_icon').single();
      res.json({ url: setting?.value || "https://i0.wp.com/schoenstatt.org.br/wp-content/uploads/2017/10/Mater-Admirabilis.jpg?fit=400%2C400&ssl=1" });
    } catch (error) {
      res.status(500).json({ error: "Erro ao buscar ícone do app" });
    }
  });

  app.post("/api/settings/app-icon", isAdmin, async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: "URL é obrigatória" });

    try {
      await supabase.from('app_settings').upsert({ key: 'app_icon', value: url });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao atualizar ícone do app" });
    }
  });

  // Academy routes
  app.get("/api/academy", async (req, res) => {
    try {
      const { data: items, error } = await supabase.from('academy').select('*').order('createdAt', { ascending: false });
      if (error) throw error;
      res.json({ items });
    } catch (error) {
      res.status(500).json({ error: "Erro ao buscar itens do Academy" });
    }
  });

  app.post("/api/academy", isAdmin, async (req, res) => {
    const { title, description, videoUrl, content, type } = req.body;
    try {
      const { data: item, error } = await supabase
        .from('academy')
        .insert([{ title, description, videoUrl, content, type }])
        .select()
        .single();
      if (error) throw error;
      res.json({ item });
    } catch (error) {
      res.status(500).json({ error: "Erro ao criar item no Academy" });
    }
  });

  app.patch("/api/academy/:id", isAdmin, async (req, res) => {
    const { id } = req.params;
    const { title, description, videoUrl, content, type } = req.body;
    try {
      const { error } = await supabase
        .from('academy')
        .update({ title, description, videoUrl, content, type })
        .eq('id', id);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao atualizar item no Academy" });
    }
  });

  app.delete("/api/academy/:id", isAdmin, async (req, res) => {
    const { id } = req.params;
    try {
      const { error } = await supabase.from('academy').delete().eq('id', id);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Erro ao excluir item no Academy" });
    }
  });

  // Vite middleware for development & Vercel Export
  if (!process.env.VERCEL) {
    async function startViteServer() {
      if (process.env.NODE_ENV !== "production") {
        const { createServer: createViteServer } = await import("vite");
        const vite = await createViteServer({
          server: { middlewareMode: true },
          appType: "spa",
          root: process.cwd(),
        });
        app.use(vite.middlewares);
      } else {
        app.use(express.static(path.join(__dirname, "dist")));
        app.use("*", (req, res) => {
          res.sendFile(path.resolve(__dirname, "dist", "index.html"));
        });
      }

      app.listen(PORT, "0.0.0.0", () => {
        console.log(`Server running on http://localhost:${PORT}`);
      });
    }

    startViteServer().catch(err => {
      console.error("CRITICAL: Failed to start server:", err);
      process.exit(1);
    });
  }

  export default app;
